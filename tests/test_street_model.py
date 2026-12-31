"""Run with the optional training dependencies and Node, no external data needed."""
import base64
import json
from pathlib import Path
import subprocess
import sys
from tempfile import TemporaryDirectory
import unittest

import numpy as np
import torch

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT/"ml"))

from features import LABELS, crop_boxes, read_rows, views
from metrics import counts, decode, match
from photo import merge
from train import StreetHead, target


class ModelTest(unittest.TestCase):
    def test_split_before_augments_and_reject_duplicate(self):
        with TemporaryDirectory() as tmp:
            folder = Path(tmp)
            image = folder / "data.jpg"
            image.write_bytes(b"fixture")
            row = dict(source="local", id="01", path=str(image), boxes=[])
            file = folder / "data.jsonl"
            file.write_text(json.dumps(row))
            first, = read_rows([file])
            self.assertEqual(first["fold"], next(read_rows([file]))["fold"])
            self.assertEqual(len(list(views(dict(first, fold="test"), 2))), 1)
            with self.assertRaises(ValueError):
                list(read_rows([file, file]))
            row["boxes"] = [dict(label="trash can", box=[.9, .4, .2, .5])]
            file.write_text(json.dumps(row))
            with self.assertRaises(ValueError):
                list(read_rows([file]))

    def test_flip_and_edge_filter(self):
        boxes = [dict(label="storefront", box=[.125, .25, .125, .25]),
                 dict(label="entrance", box=[.49, .25, .2, .25])]
        result = crop_boxes(boxes, (0, 0, .5, .5), True)
        self.assertEqual(result, [dict(label="storefront", box=[.5, .5, .25, .5])])

    def test_targets_decode_and_keep_nested_labels(self):
        boxes = [dict(label=label, box=[.25, .25, .5, .5]) for label in LABELS]
        data = target(dict(boxes=boxes, source="synthetic"))
        raw = data[..., :5].copy()
        raw[..., 0] *= 8
        predictions = decode(raw, .6)
        self.assertEqual(len(predictions), 4)
        for p in predictions:
            np.testing.assert_allclose(p["box"], boxes[0]["box"], atol=1e-5)

    def test_unreviewed_and_duplicate_predictions(self):
        box = dict(label="entrance", box=[.25, .25, .5, .5])
        preds = [dict(box, score=.9), dict(box, score=.8)]
        rows = [dict(boxes=[box], reviewed=["entrance"]), dict(boxes=[], reviewed=["trash can"])]
        result = counts(match(rows, [preds, preds], "entrance"), .6)
        self.assertEqual(result["images"], 1)
        self.assertEqual(result["tp"], 1)
        self.assertEqual(result["precision"], .5)
        self.assertEqual(result["recall"], 1)

    def test_nearby_tiles_restore_full_coordinates(self):
        truncated = dict(label="storefront", box=[0., .4, .2, .2], score=.8)
        inside = dict(label="entrance", box=[.2, .3, .2, .4], score=.8)
        found = merge([[], [], [], [], [truncated, inside]])
        self.assertEqual(len(found), 1)
        np.testing.assert_allclose(found[0]["box"], [.544, .601, .114, .228])

    def test_browser_forward_matches_pytorch(self):
        # Test all 5120 outputs of the actual checked-in detector without downloading
        # the encoder. The same deterministic input is generated on both sides.
        code = """
        import {packed} from './demo/street-weights.mjs'
        import {unpack,predictHead} from './demo/street-head.mjs'
        const data=Float32Array.from({length:256*384},(_,i)=>((i*7)%37-18)/8)
        process.stdout.write(Buffer.from(predictHead(unpack(packed),data).buffer))
        """
        data = subprocess.check_output(["node", "--input-type=module", "-e", code], cwd=ROOT)
        actual = np.frombuffer(data, dtype="<f4")
        weights = (ROOT/"demo/street-weights.mjs").read_text(encoding="utf-8")
        encoded = json.loads(weights.split("export const packed=")[1])
        flat = np.frombuffer(base64.b64decode(encoded), dtype="<f2").astype(np.float32)
        net = StreetHead().eval()
        with torch.no_grad():
            for t in (net.mean, net.scale, net.project.weight, net.project.bias,
                      net.context.weight, net.context.bias, net.predict.weight, net.predict.bias):
                dest = t.permute(0, 2, 3, 1) if t.ndim == 4 else t
                dest.copy_(torch.from_numpy(flat[:t.numel()]).view(dest.shape))
                flat = flat[t.numel():]
            self.assertEqual(len(flat), 0)
            values = ((torch.arange(256*384)*7)%37-18).float()/8
            expected = net(values.view(1, 16, 16, 384)).numpy().ravel()
        np.testing.assert_allclose(actual, expected, atol=2e-5, rtol=2e-5)
