"""Offline checks for the optional RGB + DINOv2 head. Requires PyTorch and Node."""
import base64
import json
from pathlib import Path
import subprocess
import sys
from tempfile import TemporaryDirectory
import unittest

import numpy as np
from PIL import Image
import torch

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT/"ml"))

from detail_data import BASE, CLASSES, GRID, examples, target
from detail_metrics import decode, evaluate, f1
from detail_train import DetailHead, export, fused, gather, loss, restore
from features import crop_boxes, read_rows, split, views


CONE, SHOP = CLASSES
SMALL = dict(label=CONE, box=[.25, .375, .025, .05])
LARGE = dict(label=SHOP, box=[.125, .25, .5, .25])


def cache_fixture(folder, specs):
    """Write minimal manifests and feature files without invoking the encoder."""
    records, items = [], []
    for i, (source, fold, _) in enumerate(specs):
        path = folder/f"{i}.png"
        pixels = np.arange(40*76*3, dtype=np.uint8).reshape(40, 76, 3)
        Image.fromarray(pixels+i).save(path)
        group = next(f"group{j}" for j in range(100) if split(f"group{j}") == fold)
        records.append(dict(id=str(i), group=group, source=source, path=str(path), boxes=[SMALL]))
    manifest = folder/"data.jsonl"
    manifest.write_text("".join(json.dumps(r)+"\n" for r in records))
    for row, (_, _, view) in zip(read_rows([manifest]), specs, strict=True):
        _, crop, flip = next(v for v in views(row, 2) if v[0] == view)
        name = f"{row['digest']}-{view}.npy"
        np.save(folder/name, np.zeros((16, 16, 384), dtype="<f2"))
        items.append(dict(key=row["key"], source=row["source"], fold=row["fold"], view=view,
                          features=name, reviewed=None, boxes=crop_boxes(row["boxes"], crop, flip)))
    (folder/"features.jsonl").write_text("".join(json.dumps(r)+"\n" for r in items))
    return (manifest, folder), items


def read_packed(path):
    """Restore the browser's little-endian OHWI weights into a fused torch module."""
    text = path.read_text(encoding="utf-8")
    encoded = json.loads(text.split("export const detailWeights=")[1])
    flat = np.frombuffer(base64.b64decode(encoded, validate=True), dtype="<f2").astype("f")
    model = fused(DetailHead())
    for tensor in model.state_dict().values():
        dest = tensor.permute(0, 2, 3, 1) if tensor.ndim == 4 else tensor
        dest.copy_(torch.from_numpy(flat[:tensor.numel()]).view(dest.shape))
        flat = flat[tensor.numel():]
    if len(flat):
        raise ValueError("Trailing f16 parameters")
    return model


def inputs():
    # Asymmetric RGB and feature patterns expose HWC/CHW and patch-order bugs.
    feats = ((torch.arange(256*384)*7)%37-18).float()/8
    feats[::97] = 35.
    i = torch.arange(224*224*3)
    rgb = ((i*73+13*(i >> 9)) % 256).byte()
    return feats.view(1, 16, 16, 384), rgb.view(1, 224, 224, 3)


class DetailDataTest(unittest.TestCase):
    def test_small_cone_is_positive_and_tiny_cone_is_ignored(self):
        # Less than .24 cells wide, or less than .14 cells in area.
        for w, h in ((.006, .025), (.01, .01)):
            tiny = dict(label=CONE, box=[.25, .375, w, h])
            t = target(dict(source=BASE[0], boxes=[tiny], reviewed=[CONE]))
            self.assertEqual(t[12, 8, 0, 5], 0.)
            self.assertEqual(t[12, 7, 0, 5], 1.)
            self.assertAlmostEqual(t[12, 8, 1, 5], .025)
            pred = torch.zeros((1, GRID, GRID, 2, 5), requires_grad=True)
            loss(pred, torch.from_numpy(t[None])).backward()
            self.assertEqual(pred.grad[0, 12, 8, 0].abs().sum().item(), 0.)
            self.assertGreater(pred.grad[0, 12, 7, 0, 0].item(), 0.)
            # The invisible label cannot erase a visible cone assigned to the same cell.
            data = target(dict(source="synthetic", boxes=[tiny, SMALL]))
            self.assertEqual(data[12, 8, 0, 0], 1.)
            self.assertAlmostEqual(data[12, 8, 0, 5], .32)
            raw = data[..., :5].copy()
            raw[..., 0] *= 8
            box, = decode(raw)
            np.testing.assert_allclose(box["box"], SMALL["box"], atol=1e-6)

    def test_training_excludes_test_and_unapproved_validation_sources(self):
        with TemporaryDirectory() as tmp:
            folder = Path(tmp)
            pair, _ = cache_fixture(folder, [
                ("local", "train", "crop-0"), (BASE[1], "val", "frame"),
                ("local", "val", "frame"), (BASE[0], "test", "frame")])
            rows, features, rgb, truth = gather([pair], folder/"rgb")
            self.assertEqual([(r["source"], r["fold"]) for r in rows],
                             [("local", "train"), (BASE[1], "val")])
            self.assertEqual(features.shape, (2, 16, 16, 384))
            self.assertEqual(truth.shape, (2, GRID, GRID, 2, 6))
            # The training crop is horizontally flipped, including the RGB stream.
            row = next(read_rows([pair[0]]))
            _, (x, y, w, h), flip = list(views(row, 2))[1]
            self.assertTrue(flip)
            with Image.open(row["path"]) as image:
                expected = image.resize((224, 224), Image.Resampling.BILINEAR,
                                        box=(x*76, y*40, (x+w)*76, (y+h)*40))
            np.testing.assert_array_equal(rgb[0].numpy(), np.asarray(expected)[:, ::-1])

    def test_forged_fold_or_stale_view_is_rejected(self):
        with TemporaryDirectory() as tmp:
            folder = Path(tmp)
            pair, (item,) = cache_fixture(folder, [(BASE[0], "test", "frame")])
            mutations = dict(fold="train", source=BASE[1], reviewed=[SHOP], features="other.npy", boxes=[])
            for key, value in mutations.items():
                with self.subTest(forged=key), self.assertRaises(ValueError):
                    (folder/"features.jsonl").write_text(json.dumps({**item, key: value}))
                    list(examples([pair], {"train", "test"}, folder/"rgb"))
            (folder/"features.jsonl").write_text((json.dumps(item)+"\n")*2)
            with self.assertRaisesRegex(ValueError, "Repeated crop"):
                list(examples([pair], {"test"}, folder/"rgb"))
            # Changing IDs between manifests must not disguise identical image bytes.
            other = folder/"duplicate"
            other.mkdir()
            duplicate, _ = cache_fixture(other, [("different", "train", "frame")])
            with self.assertRaisesRegex(ValueError, "Repeated frame"):
                list(examples([pair, duplicate], {"train"}, folder/"rgb"))


class DetailModelTest(unittest.TestCase):
    def test_small_metrics_ignore_unreviewed_rows_and_freeze_thresholds(self):
        rows = [dict(boxes=[SMALL, LARGE], reviewed=[CONE, SHOP]),
                dict(boxes=[], reviewed=[SHOP])]
        predictions = [[dict(SMALL, score=.93), dict(SMALL, score=.71), dict(LARGE, score=.75)],
                       [dict(SMALL, score=.99)]]
        cuts, scores = evaluate(rows, predictions)
        self.assertEqual(cuts, [.72, .60])
        self.assertEqual(scores[CONE]["images"], 1)
        self.assertEqual(scores[CONE]["small_tp"], 1)
        self.assertEqual(scores[CONE]["small_targets"], 1)
        self.assertEqual(scores[SHOP]["larger_tp"], 1)
        self.assertEqual(f1(scores[CONE]), 1.)
        frozen, scores = evaluate(rows, predictions, [.60, .80])
        self.assertEqual(frozen, [.60, .80])
        self.assertEqual(scores[CONE]["fp"], 1)
        self.assertAlmostEqual(f1(scores[CONE]), 2/3)
        self.assertEqual(scores[SHOP]["tp"], 0)

    @torch.no_grad()
    def test_fusion_and_export(self):
        with torch.random.fork_rng(devices=[]):
            torch.manual_seed(600)
            model = DetailHead()
            features, rgb = inputs()
            model(features, rgb)  # Give the batch norms nontrivial running statistics.
            reference = model.eval()(features, rgb)
            quantized = fused(model)
            expected = quantized(features, rgb)
        torch.testing.assert_close(expected, reference, atol=.002, rtol=.002)
        with TemporaryDirectory() as tmp:
            output = Path(tmp)
            cuts = [.74, .86]
            export(quantized, cuts, output)
            path = output/"detail-weights.mjs"
            self.assertIn("export const liveCuts="+json.dumps(cuts), path.read_text())
            for restored in (restore(output/"detail.pt"), read_packed(path)):
                torch.testing.assert_close(restored(features, rgb), expected, rtol=0, atol=0)

    @torch.no_grad()
    def test_browser_forward_and_decoding_match_active_f16_weights(self):
        # Use the shipped weights, not a second copy or an unquantized training model.
        code = """
        import {predictDetail, unpackDetail, decodeDetail} from './demo/detail-head.mjs'
        import {detailWeights, liveCuts} from './demo/detail-weights.mjs'
        const features=Float32Array.from({length:256*384},(_,i)=>i%97?((i*7)%37-18)/8:35)
        const rgb=Uint8Array.from({length:224*224*3},(_,i)=>(i*73+13*(i>>9))%256)
        const raw=predictDetail(unpackDetail(detailWeights),features,rgb)
        if(!(raw instanceof Float32Array) || raw.length!==32*32*10)throw Error('Invalid raw output')
        // Force both classes, a duplicate and an edge crop even if this artificial
        // input produces no natural predictions on the active checkpoint.
        const sample=new Float32Array(raw.length)
        for(const [y,x,c,z,dx] of [[1,0,0,8,0],[1,1,0,7,-1],[1,0,1,6,0],[1,1,1,5,-.75],[5,9,0,.5,0]])
          sample.set([z,dx,0,-.25,.5],(y*32+x)*10+c*5)
        const checks=[raw,sample].map(a=>decodeDetail(a,liveCuts))
        const pack=a=>Buffer.from(a.buffer,a.byteOffset,a.byteLength).toString('base64')
        console.log(JSON.stringify({liveCuts,checks,outputs:[pack(raw),pack(sample)]}))
        """
        out = json.loads(subprocess.check_output(["node", "--input-type=module", "-e", code], cwd=ROOT))
        raw, sample = [np.frombuffer(base64.b64decode(b), dtype="<f4").reshape(GRID, GRID, 2, 5)
                       for b in out["outputs"]]
        net = read_packed(ROOT/"demo/detail-weights.mjs")
        expected = net(*inputs()).numpy()[0]
        self.assertTrue(np.isfinite(raw).all())
        np.testing.assert_allclose(raw, expected, atol=3e-5, rtol=2e-5)
        cuts = dict(zip(CLASSES, out["liveCuts"], strict=True))
        for tensor, browser in zip([raw, sample], out["checks"], strict=True):
            found = [p for p in decode(tensor) if p["score"] >= cuts[p["label"]]]
            self.assertEqual([p["label"] for p in browser], [p["label"] for p in found])
            for a, b in zip(browser, found, strict=True):
                self.assertAlmostEqual(a["score"], b["score"], places=6)
                np.testing.assert_allclose(a["box"], b["box"], atol=1e-6)
