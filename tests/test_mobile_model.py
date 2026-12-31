"""Offline checks for training labels, calibration and the released browser model."""
from hashlib import sha256
import json
from pathlib import Path
import sys
import unittest

import numpy as np
import onnxruntime as ort
import torch

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT/"ml"))
from features import LABELS
from mobile_eval import VALIDATION_SHA, artifact
from mobile_metrics import CLASS_LIMITS, calibrate, select
from mobile_train import loss, target


def fixture():
    boxes = [dict(label=name, box=[.15, .15, .3, .3]) for name in LABELS]
    return dict(source="LVIS v1", fold="val", boxes=boxes)


class MobileModel(unittest.TestCase):
    def test_sparse_targets_and_finite_gradients(self):
        row = fixture()
        row["reviewed"] = [LABELS[0]]
        row["boxes"] = row["boxes"][:1]
        truth = target(row)
        self.assertGreater(truth[..., 0, 0].sum(), 1)
        self.assertEqual(truth[..., 1:, 0].sum(), 0)
        self.assertLess(truth[0, 0, 1, 5], truth[0, 0, 0, 5]*.05)
        for t in (truth, target(dict(row, boxes=[]))):
            for refine in (False, True):
                pred = torch.zeros((1, 32, 32, 4, 5), requires_grad=True)
                value = loss(pred, torch.from_numpy(t[None]), refine)
                value.backward()
                self.assertTrue(torch.isfinite(value))
                self.assertTrue(torch.isfinite(pred.grad).all())

    def test_budget_preserves_every_class_and_rejects_test_frames(self):
        row = fixture()
        high = [dict(obj, score=.89) for obj in row["boxes"]]
        false = dict(label=LABELS[0], box=[.6, .6, .2, .2], score=.75)
        weak = dict(label=LABELS[0], box=[.4, .6, .16, .15], score=.71)
        weak2 = dict(weak, box=[.1, .7, .12, .1])
        row["boxes"].extend([weak, weak2])
        found = [high+[false, weak, weak2]]
        _, free = select([row], found)
        self.assertEqual(free[LABELS[0]]["fp"], 1)
        cuts, constrained = calibrate([row], found, 0)
        self.assertGreater(cuts[0], false["score"])
        self.assertTrue(all(m["tp"] == 1 and m["fp"] == 0 for m in constrained.values()))
        with self.assertRaises(ValueError):
            calibrate([dict(row, fold="test")], found, 1)
        with self.assertRaises(ValueError):
            calibrate([row], [high[:-1]], 10)

    def test_release_matches_calibration_and_test_report(self):
        payload, cuts = artifact(ROOT/"demo"/"mobile-weights.mjs")
        self.assertLess(len(payload), 1_000_000)
        digest = sha256(payload).hexdigest()
        def report(name):
            return json.loads((ROOT/"ml"/(name+".json")).read_text(encoding="utf-8"))

        validation = report("distill-validation")
        self.assertEqual(validation["validation_sha256"], VALIDATION_SHA)
        metrics = report("distill-metrics")
        side = validation["input_side"]
        for item in (validation, metrics["v09"]):
            self.assertEqual(item["onnx_sha256"], digest)
            self.assertEqual(item["onnx_bytes"], len(payload))
            self.assertEqual(item["thresholds"], cuts)
        self.assertEqual(metrics["v09"]["side"], side)
        self.assertEqual(validation["labels"], LABELS)
        self.assertEqual(metrics["labels"], LABELS)
        for name, m in validation["validation"].items():
            self.assertLessEqual(m["fp"], CLASS_LIMITS[name])
            self.assertGreater(m["tp"], 0)
        for name in ("distill-speed", "distill-browser"):
            item = report(name)
            self.assertEqual(item["v09_onnx_sha256"], digest)
            self.assertEqual(item["v09_thresholds"], cuts)
            self.assertEqual(item["v09_side"], side)
            self.assertEqual(item["v08_onnx_sha256"], report("mobile-metrics")["onnx_sha256"])
        self.assertEqual(report("distill-stress")["models"]["v09"]["onnx_sha256"], digest)
        self.assertEqual(metrics["test"]["v08"], report("mobile-metrics")["test"]["v08"])
        self.assertEqual(len(report("distill-speed")["v09"]["frames_ms"]), 30)
        opts = ort.SessionOptions()
        opts.intra_op_num_threads = 1
        session = ort.InferenceSession(payload, opts, providers=["CPUExecutionProvider"])
        data = np.full((1, side, side, 3), 127, dtype=np.uint8)
        out, = session.run(["raw"], {"rgb": data})
        self.assertEqual(out.shape, (1, side//8, side//8, 4, 5))
        self.assertTrue(np.isfinite(out).all())


if __name__ == "__main__":
    unittest.main()
