"""Checks for validation-only selection and immutable operating points."""
import json
from pathlib import Path
import sys
import unittest

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT/"ml"))
from features import LABELS
from mobile_eval import TEST_SHA
from street13_policy import POLICY
from street13_select import BUDGET, HINTS, SIDES, collect, rank


def report(name):
    return json.loads((ROOT/"ml"/f"{name}.json").read_text(encoding="utf-8"))


class StreetSelectionTests(unittest.TestCase):
    def test_no_training_or_test_pixels_opened(self):
        for fold in ("test", "train"):
            with self.assertRaisesRegex(ValueError, "Only validation"):
                collect([dict(fold=fold)], self.fail, 32)

    def test_rank_limits_and_small_cone_priority(self):
        stats = dict(tp=6, targets=20, predictions=12, small_tp=4, small_targets=10, fp=6)
        self.assertGreater(rank(0, stats, None), rank(0, stats | dict(small_tp=3), None))
        for i, limit in enumerate(BUDGET):
            self.assertEqual(rank(i, stats | dict(fp=limit+1), stats), -1)
            self.assertEqual(rank(i, stats | dict(tp=0), stats), -1)
            self.assertGreater(rank(i, stats | dict(fp=limit), stats), 0)

    def test_all_candidates_and_combined_validation(self):
        a = report("street13-selection")
        v = report("street13-validation")
        for key in ("model", "policy", "validation_sha256", "turkiye_validation_sha256"):
            self.assertEqual(a[key], v[key])
        self.assertEqual(a["policy"], POLICY)
        self.assertEqual(a["limits"], list(BUDGET))
        self.assertEqual(set(a["candidates"]), {str(s) for s in SIDES})
        for key, option in a["candidates"].items():
            p = option["policy"]
            self.assertEqual(p["side"], int(key))
            self.assertIn(p["hint"], HINTS)
            self.assertGreaterEqual(p["threshold"], p["cuts"][0])
            scores = [rank(i, option["validation"][label], option["turkiye"].get(label))
                      for i, label in enumerate(LABELS)]
            self.assertGreaterEqual(min(scores), 0.)
            self.assertAlmostEqual(option["objective"], sum(q*w for q, w in zip(scores, (.3, .1, .3, .3))))
        top = max(c["objective"] for c in a["candidates"].values())
        side = min(int(k) for k, c in a["candidates"].items() if c["objective"] >= top-.005)
        chosen = a["candidates"][str(side)]
        self.assertEqual(chosen["policy"], POLICY)
        for key in ("validation", "turkiye"):
            self.assertEqual(chosen[key], v[key]["street13"])
        self.assertEqual(chosen["scanned"], 222-v["validation"]["crops"]["skipped"]-v["turkiye"]["crops"]["skipped"])

    def test_best_checkpoint_and_label_accounting(self):
        s = report("street13-selection")["selection"]
        self.assertEqual(s["epochs"], len(s["history"]))
        best = max(s["history"], key=lambda row: row["macro_f1"])
        self.assertEqual([s["macro_f1"], s["epoch"]], [best["macro_f1"], best["epoch"]])
        self.assertEqual(s["context_sources"], {"Türkiye": 62, "CMP Facade Database": 396, "LVIS v1": 494})
        self.assertEqual(s["turkiye_views"], 8*62)
        self.assertEqual(s["context_views"], 8*62+396+494)
        self.assertEqual(s["train_views"], 3863+s["context_views"])
        self.assertEqual(s["validation_frames"], 217)
        self.assertEqual(s["street_views"]["Türkiye"], {"storefront": 1538, "entrance": 222, "traffic cone": 8})

    def test_sequences_have_the_same_targets_and_motion(self):
        doc = report("street13-sequences")
        prior = report("adaptive-sequences")
        self.assertEqual(doc["policy"], POLICY)
        self.assertEqual(doc["model"], report("street13-selection")["model"])
        for key in ("test_sha256", "external_sha256", "pan_zoom_crops_xywh", "interval_ms"):
            self.assertEqual(doc[key], prior[key])
        for key in (*TEST_SHA, "external"):
            group = doc[key]
            self.assertEqual(group["stills"], prior[key]["stills"])
            self.assertEqual(sum(group["crops"].values()), group["stills"]*5)
            self.assertEqual(group["pan_zoom"].keys(), prior[key]["pan_zoom"].keys())
            for label, stats in group["pan_zoom"].items():
                self.assertEqual(stats["unique_targets"], prior[key]["pan_zoom"][label]["unique_targets"])
                self.assertEqual(stats["raw"]["seen"]-stats["lost"]+stats["gained"], stats["filtered"]["seen"])
                if label == "entrance":
                    self.assertEqual(stats["raw"], stats["filtered"])


if __name__ == "__main__":
    unittest.main()
