"""Geometry, frozen splits and accounting for selective mobile scans."""
import json
from pathlib import Path
import sys
import unittest

import numpy as np

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT/"ml"))
from adaptive_eval import POLICY, TR_VALIDATION, describe_crops, keep_landmark, propose, refine
from distill_eval import model
from mobile_eval import HERE, TEST_SHA, VALIDATION_SHA
from mobile_metrics import decode


def report(name):
    return json.loads((HERE/(name+".json")).read_text(encoding="utf-8"))


class AdaptiveTests(unittest.TestCase):
    def test_hint_is_not_a_prediction(self):
        grid = np.zeros((48, 48, 4, 5), dtype=np.float32)
        grid[13, 2, 0, 0] = grid[38, 41, 0, 0] = grid[22, 10, 3, 0] = 1
        self.assertIsNone(propose(grid))
        grid.fill(0)
        grid[14, 12, 0, 0] = .6
        self.assertEqual(propose(grid), (.25, .30, .50))
        self.assertFalse(decode(grid, POLICY["cuts"], 48, accept=keep_landmark))
        grid[37, 47, 0, 0] = 2
        self.assertEqual(propose(grid), (.50, .30, .50))
        grid[37, 0, 0, 0] = 2
        self.assertEqual(propose(grid), (0, .30, .50))
        with self.assertRaises(ValueError):
            describe_crops([(0, .4, .5)])

    def test_votes_and_size_filter_are_opt_in(self):
        grid = np.zeros((48, 48, 4, 5), dtype=np.float32)
        grid[30, 24, 2] = [.6, 0, 0, 0, 0]
        grid[30, 24, 3] = [.5, 0, 0, 1, 1]
        self.assertEqual(len(decode(grid, POLICY["cuts"], 48)), 2)
        self.assertFalse(decode(grid, POLICY["cuts"], 48, accept=keep_landmark))
        grid[30, 24, 2, 0] = 1
        for x in (23, 25):
            grid[30, x, 3] = [.48, 24-x, 0, 1, 1]
        accepted = decode(grid, POLICY["cuts"], 48, accept=keep_landmark)
        self.assertEqual([p["label"] for p in accepted], ["storefront", "entrance"])

    def test_one_vote_per_cone_and_preserve_full_score(self):
        full = [dict(label="traffic cone", box=[.10, .45, .05, .1], score=.70)]
        extra = [dict(label="traffic cone", box=[x, .45, .05, .1], score=s)
                 for x, s in ((.115, .79), (.110, .9), (.50, .71), (.65, .72))]
        selected = refine(full, iter(extra))
        self.assertEqual(len(selected), 2)
        self.assertEqual(selected[0]["score"], .70)
        self.assertAlmostEqual(selected[0]["box"][0], .105)
        self.assertEqual(selected[1], extra[-1])
        self.assertEqual(full[0]["box"][0], .10)

    def test_archives_match_graph_and_frozen_data(self):
        graph = model(ROOT/"demo/mobile-weights.mjs")[1]
        val = report("adaptive-validation")
        self.assertEqual(val["validation_sha256"], VALIDATION_SHA)
        self.assertEqual(val["turkiye_validation_sha256"], TR_VALIDATION)
        self.assertEqual(val["validation"]["cones"], report("cone-validation")["validation"]["cones"])
        for suffix in ("validation", "test", "browser", "sequences"):
            doc = report("adaptive-"+suffix)
            self.assertEqual(doc["model"], graph)
            self.assertEqual(doc["policy"], POLICY)
            if suffix != "validation":
                self.assertEqual(doc["test_sha256"], TEST_SHA)
                self.assertEqual(doc["external_sha256"], report("cone-test")["external_sha256"])
        for suffix in ("test", "browser"):
            doc, ref = report("adaptive-"+suffix), report("cone-"+suffix)
            for group, n in (("test", 242), ("external", 8), ("turkiye", 11), ("rod", 7)):
                result = doc[group]
                self.assertEqual(result["frames"], n)
                self.assertEqual(result["cones"], ref[group]["cones"])
                self.assertEqual(sum(result["crops"].values()), n)
                micro = result["micro"]
                self.assertEqual(micro["adaptive"]["tp"]+micro["adaptive"]["fn"], micro["cones"]["targets"])
                self.assertEqual(micro["paired"]["kept"]+micro["paired"]["gained"], micro["adaptive"]["tp"])
        web = report("adaptive-browser")
        self.assertEqual(web["pairs"], 221)
        self.assertTrue(all(web["median_ms"][m] > 0 for m in ("adaptive", "cones")))

    def test_replay_preserves_distinct_target_counts(self):
        doc = report("adaptive-sequences")
        old = report("temporal-obstacles")
        self.assertEqual(doc["pan_zoom_crops_xywh"], old["pan_zoom_crops_xywh"])
        self.assertEqual(doc["interval_ms"], old["interval_ms"])
        for group in (*TEST_SHA, "external"):
            result = doc[group]
            self.assertEqual(sum(result["crops"].values()), result["stills"]*5)
            for label, stats in result["pan_zoom"].items():
                self.assertLessEqual(stats["raw"]["seen"], stats["unique_targets"])
                self.assertEqual(stats["raw"]["seen"]-stats["lost"]+stats["gained"], stats["filtered"]["seen"])
                if group == "LVIS v1":
                    self.assertEqual(stats["unique_targets"], old["cones"]["pan_zoom"][label]["unique_targets"])
                if label == "entrance":
                    self.assertEqual(stats["raw"], stats["filtered"])


if __name__ == "__main__":
    unittest.main()
