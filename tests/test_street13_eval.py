"""Verify v0.13 split handling, baseline geometry and published paired counts."""
import json
from pathlib import Path
from types import SimpleNamespace
import sys
import unittest
from unittest.mock import patch

import numpy as np

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT/"ml"))
import street13_eval as evaluation
from cone_eval import compare_modes
from distill_eval import model
from mobile_eval import HERE, TEST_SHA, VALIDATION_SHA


def report(name):
    return json.loads((HERE/f"{name}.json").read_text(encoding="utf-8"))


class Street13Tests(unittest.TestCase):
    def test_validation_never_uses_test_rows_or_external_manifest(self):
        args = SimpleNamespace(objects="objects", facades="facades", turkiye="turkiye")
        rows = [[dict(fold=fold, digest=f"{i}-{fold}") for fold in ("train", "val", "test")] for i in range(2)]
        with (patch.object(evaluation, "read_rows", side_effect=rows),
              patch.object(evaluation, "check_validation", return_value=VALIDATION_SHA),
              patch.object(evaluation, "signature", return_value=evaluation.TR_VALIDATION),
              patch.object(evaluation, "external_rows", side_effect=AssertionError("test data opened"))):
            groups, signatures = evaluation.groups(args, validation=True)
        self.assertEqual(groups, {"validation": [rows[0][1]], "turkiye": [rows[1][1]]})
        self.assertNotIn("test_sha256", signatures)

    def test_test_set_rejects_repeated_external_image(self):
        args = SimpleNamespace(objects=1, facades=2, turkiye=3, cones=4, external=5)
        row = dict(key="a", digest="repeated", boxes=[], reviewed=[])
        pinned = {group: [] for group in TEST_SHA}
        pinned["Türkiye"] = [row]
        with (patch.object(evaluation, "held_out", return_value=pinned),
              patch.object(evaluation, "external_rows", return_value=[row])):
            with self.assertRaisesRegex(ValueError, "Repeated image"):
                evaluation.groups(args, validation=False)

    def test_baseline_crop_only_follows_cone_evidence(self):
        raw = np.zeros((48, 48, 4, 5), dtype=np.float32)
        reads = []

        def infer(image, box=None, *, return_raw=False):
            if return_raw:
                return raw
            reads.append(box)
            return [dict(label="traffic cone", score=.85, box=[.2, .4, .1, .12])]

        image = SimpleNamespace(size=(640, 480))
        self.assertEqual(evaluation.baseline(image, infer), ([], None))
        self.assertFalse(reads)
        raw[18, 19, 0, 0] = .6  # Sufficient to plan, insufficient to keep.
        hits, crop = evaluation.baseline(image, infer)
        self.assertEqual(crop, (.25, .30, .50))
        self.assertEqual(reads, [(160, 144, 480, 384)])
        self.assertEqual(hits[0]["box"], [.35, .5, .05, .06])

    def test_pairing_preserves_annotation_ids_and_checks_the_archive(self):
        one, two = ([x, .2, .05, .12] for x in (.1, .7))
        a, b = (dict(label="traffic cone", score=.8, box=box) for box in (one, two))
        rows = [dict(boxes=[a, b], reviewed=["traffic cone"])]
        # The counts alone hide the loss of one cone and gain of another.
        reference = compare_modes(rows, [[a]], [[a]], names=evaluation.NAMES)
        reference["crops"] = evaluation.describe_crops([None])
        pairs = [(([a], None), ([b], (.25, .30, .5)))]
        scored = evaluation.score(rows, pairs, reference)
        self.assertEqual(scored["micro"]["paired"]["lost"], 1)
        self.assertEqual(scored["micro"]["paired"]["gained"], 1)
        self.assertEqual(scored["crops"]["middle"], 1)
        for changed in (dict(reference, adaptive={}), dict(reference, crops={})):
            with self.assertRaisesRegex(ValueError, "archive"):
                evaluation.score(rows, pairs, changed)

    def test_frozen_reports_match_shipped_graphs_and_previous_baselines(self):
        models = [model(ROOT/f"demo/{name}-weights.mjs")[1] for name in ("mobile", "street13")]
        self.assertNotEqual(models[0]["onnx_sha256"], models[1]["onnx_sha256"])
        for suffix in ("validation", "test", "browser"):
            doc, prior = report("street13-"+suffix), report("adaptive-"+suffix)
            self.assertEqual([doc["baseline_model"], doc["model"]], models)
            self.assertEqual(doc["policy"], evaluation.POLICY)
            self.assertEqual(doc["baseline_policy"], prior["policy"])
            if suffix == "validation":
                self.assertEqual(doc["validation_sha256"], VALIDATION_SHA)
                self.assertEqual(doc["turkiye_validation_sha256"], evaluation.TR_VALIDATION)
                sizes = {"validation": 217, "turkiye": 5}
            else:
                self.assertEqual(doc["test_sha256"], TEST_SHA)
                self.assertEqual(doc["external_sha256"], prior["external_sha256"])
                sizes = {"test": 242, "turkiye": 11, "rod": 7, "external": 8}
            for group, count in sizes.items():
                current = doc[group]
                self.assertEqual(current["frames"], count)
                self.assertEqual(current["adaptive"], prior[group]["adaptive"])
                self.assertEqual(current["baseline_crops"], prior[group]["crops"])
                self.assertEqual(sum(current["crops"].values()), count)
                self.assertTrue(current["reproduced_base"])
                micro = current["micro"]
                for key, event in zip(evaluation.NAMES, ("lost", "gained")):
                    m, paired = micro[key], micro["paired"]
                    self.assertEqual(m["tp"], paired["kept"] + paired[event])
                    self.assertEqual(m["tp"]+m["fn"], micro["adaptive"]["targets"])
                    self.assertEqual(m["tp"]+m["fp"], m["predictions"])
        web = report("street13-browser")
        self.assertEqual(web["batch"], 12)
        self.assertEqual(web["pairs"], 221)
        self.assertTrue(0 <= web["faster_pairs"] <= web["pairs"])
        for name in evaluation.NAMES:
            self.assertTrue(0 < web["median_ms"][name] <= web["p90_ms"][name])


if __name__ == "__main__":
    unittest.main()
