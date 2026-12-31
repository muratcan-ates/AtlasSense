"""Offline checks of context training, the additional test and the two mobile releases."""
from hashlib import sha256
import json
from pathlib import Path
import sys
from tempfile import TemporaryDirectory
import unittest

import numpy as np
from PIL import Image
import onnxruntime as ort

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT/"ml"))
from compact_train import context_views, place, training_frames
from compact_eval import compact_compare, EXTERNAL_SHA, records
from distill_eval import model
from features import LABELS, read_rows
from mobile_eval import HERE, TEST_SHA, VALIDATION_SHA, signature
from mobile_metrics import CLASS_LIMITS


class CompactTests(unittest.TestCase):
    def test_external_photos_have_pinned_unique_credits_scenes_and_review_scope(self):
        path = HERE/"turkiye-external.jsonl"
        self.assertEqual(sha256(path.read_bytes()).hexdigest(), EXTERNAL_SHA)
        external, old = records(path), records(HERE/"turkiye.jsonl")
        for field in ("id", "group", "sha256", "url", "image"):
            values = {r[field] for r in external}
            self.assertEqual(len(values), len(external))
            self.assertTrue(values.isdisjoint(r[field] for r in old))
        for r in external:
            self.assertTrue(r["author"] and r["license"] and r["license_url"])
            self.assertTrue(r["reviewed"])
            for box in r["boxes"]:
                self.assertIn(box["label"], r["reviewed"])
                x, y, w, h = box["box"]
                self.assertTrue(x >= 0 and y >= 0 and w > 0 and h > 0 and max(x+w, y+h) <= 1.00001)

    def test_training_never_uses_forced_test_even_under_a_training_group(self):
        with TemporaryDirectory() as tmp:
            path = Path(tmp)
            photo = path/"source.png"
            Image.new("RGB", (80, 90)).save(photo)
            manifest = path/"data.jsonl"
            row = dict(id="fixture", source="Türkiye", path=str(photo), boxes=[], reviewed=["entrance"])
            from features import split
            row["group"] = next(str(i) for i in range(100) if split(str(i)) == "train")
            manifest.write_text(json.dumps(row))
            item, = read_rows([manifest])
            cache = [dict(item, view="frame")]
            self.assertEqual(list(training_frames([manifest], cache)), [item])
            with self.assertRaises(ValueError):
                list(training_frames([manifest], [dict(cache[0], reviewed=["traffic cone"])]))
            manifest.write_text(json.dumps(dict(row, external_test=True)))
            self.assertEqual(list(training_frames([manifest], cache)), [])
            held, = read_rows([manifest])
            self.assertEqual(held["fold"], "test")
            with self.assertRaises(ValueError):
                list(context_views(held, np.random.default_rng(0)))

    def test_all_image_edges_survive_resize_and_flip(self):
        boxes = [dict(label="entrance", box=[0., .25, .25, .75])]
        bounds = (32, 0, 128, 256)
        self.assertEqual(place(boxes, bounds, False)[0]["box"], [.125, .25, .125, .75])
        self.assertEqual(place(boxes, bounds, True)[0]["box"], [.5, .25, .125, .75])
        self.assertEqual(boxes[0]["box"], [0., .25, .25, .75])

    def test_paired_metrics_keep_new_and_previous_counts_distinct(self):
        box = dict(label="entrance", box=[.2, .2, .4, .4])
        found = dict(box, score=.9)
        record = dict(boxes=[box], reviewed=["entrance"])
        result = compact_compare([record], [[]], [[found]])
        for group in (result, result["micro"]):
            self.assertNotIn("v08", group)
        self.assertEqual(result["v09"]["entrance"]["fn"], 1)
        self.assertEqual(result["v010"]["entrance"]["tp"], 1)
        self.assertEqual(result["micro"]["delta"]["tp"], 1)

    def test_all_reports_refer_to_the_shipped_graphs_and_labels(self):
        def report(name):
            return json.loads((HERE/("compact-"+name+".json")).read_text(encoding="utf-8"))
        val, metrics, browser, speed = map(report, ("validation", "metrics", "browser", "speed"))
        paired = report("paired-speed")
        for key in ("test_ids", "warmup_id", "runs", "samples_per_model"):
            self.assertEqual(speed[key], paired[key])
        self.assertEqual(paired["samples_per_model"], len(paired["test_ids"])*paired["runs"])
        self.assertEqual(paired["v010_faster_pairs"], sum(
            after < before for before, after in zip(paired["v09"]["frames_ms"],
                                                     paired["v010"]["frames_ms"], strict=True)))
        self.assertEqual(val["validation_sha256"], VALIDATION_SHA)
        self.assertEqual(val["labels"], LABELS)
        for name, scores in val["validation"].items():
            self.assertGreater(scores["tp"], 0)
            self.assertLessEqual(scores["fp"], CLASS_LIMITS[name])
        self.assertEqual(val["selection"]["epoch"], max(val["selection"]["history"],
                         key=lambda m: m["macro_f1"])["epoch"])
        annotations = records(HERE/"turkiye-external.jsonl")
        ref = signature([dict(r, key="Türkiye/"+r["id"], digest=r["sha256"]) for r in annotations])
        for item in (browser, metrics):
            self.assertEqual(item["labels"], LABELS)
            self.assertEqual(item["test_sha256"], TEST_SHA)
            self.assertEqual(item["test"]["frames"], 242)
            self.assertEqual(item["external_test"]["frames"], len(annotations))
            self.assertEqual(item["external_sha256"], ref)
            for group in (item["test"], item["external_test"], *item["additional_test"].values()):
                for version in ("v09", "v010"):
                    m = group["micro"][version]
                    self.assertEqual(m["targets"], m["tp"]+m["fn"])
                    self.assertEqual(m["predictions"], m["tp"]+m["fp"])
        graphs = []
        for version, stem in (("v09", "mobile"), ("v010", "compact")):
            blob, info = model(ROOT/"demo"/(stem+"-weights.mjs"))
            graphs.append(blob)
            self.assertEqual(metrics[version], info)
            for item in (browser, speed, paired):
                for key, value in info.items():
                    self.assertEqual(item[version+"_"+key], value)
        self.assertNotEqual(graphs[0], graphs[1])
        self.assertLess(len(graphs[1]), 1_000_000)
        self.assertEqual(val["input_side"], 256)
        self.assertEqual(val["onnx_sha256"], sha256(graphs[1]).hexdigest())
        self.assertEqual(val["thresholds"], metrics["v010"]["thresholds"])
        opts = ort.SessionOptions()
        opts.intra_op_num_threads = 1
        session = ort.InferenceSession(graphs[1], opts, providers=["CPUExecutionProvider"])
        raw, = session.run(["raw"], {"rgb": np.zeros((1, 256, 256, 3), np.uint8)})
        self.assertTrue(np.isfinite(raw).all())
        self.assertEqual(raw.shape, (1, 32, 32, 4, 5))


if __name__ == "__main__":
    unittest.main()
