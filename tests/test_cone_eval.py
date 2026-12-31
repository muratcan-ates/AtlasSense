"""Geometry and report integrity for the opt-in cone policy."""
import json
from pathlib import Path
import sys
import unittest

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT/"ml"))
from cone_eval import CONE, CUTS, THRESHOLD, WINDOW, merge, project
from distill_eval import model
from mobile_eval import HERE, TEST_SHA, VALIDATION_SHA


def report(name):
    return json.loads((HERE/(name+".json")).read_text(encoding="utf-8"))


def box(x, y=.45, w=.10, h=.19, score=.8, label=CONE):
    return dict(label=label, score=score, box=[x,y,w,h])


class ConeTests(unittest.TestCase):
    def test_projection_keeps_real_edges_and_rejects_seams_and_large_boxes(self):
        local = [box(0), box(.9), box(.3, 0), box(.2, w=.16), box(.25, label='trash can')]
        left = list(project(local, 0, *WINDOW))
        right = list(project(local, .5, *WINDOW))
        self.assertEqual(len(left), 1)
        self.assertEqual(len(right), 1)
        self.assertAlmostEqual(left[0]['box'][1], .525)
        self.assertAlmostEqual(right[0]['box'][0], .95)
        self.assertAlmostEqual(right[0]['box'][2], .05)

    def test_base_preserved_and_supplement_has_no_cross_class_effect(self):
        original = [box(0), box(.3, label='trash can', score=.71),
                    box(.3, label='storefront', score=.64)]
        extra = [box(0, score=.99), box(.3, score=.73), box(.3, score=.74), box(.3, score=.95)]
        self.assertEqual(merge(original, extra), [original[0], original[2], extra[-1]])
        self.assertEqual(merge([], [extra[1]]), [])
        self.assertEqual(len(merge([box(i/100) for i in range(20)], [box(.85)])), 20)

    def test_identical_graph_and_policy_in_reports(self):
        val = report("cone-validation")
        cpu, web = report("cone-test"), report("cone-browser")
        graph = model(ROOT/"demo"/"mobile-weights.mjs")[1]
        self.assertEqual(val["validation_sha256"], VALIDATION_SHA)
        self.assertEqual(val["validation"]["frames"], 217)
        self.assertEqual(len(val["sweep"]), 28)
        for doc in (cpu, web, val):
            self.assertEqual(doc["model"], graph)
            policy = doc.get("policy", doc)
            self.assertEqual(policy["cuts"], CUTS)
            self.assertEqual(policy["threshold"], THRESHOLD)
            self.assertEqual(policy["crops"], [[0, *WINDOW],[.5, *WINDOW]])
        for doc, base in ((cpu,report("compact-metrics")), (web,report("compact-browser"))):
            self.assertEqual(doc["test_sha256"], TEST_SHA)
            self.assertEqual(doc["external_sha256"], base["external_sha256"])
            self.assertEqual(doc["test"]["mobile"], base["test"]["v09"])
            for key, n in (("test",242), ("external",8), ("rod",7), ("turkiye",11)):
                self.assertEqual(doc[key]["frames"], n)
                for mode in ("mobile","cones"):
                    m = doc[key]["micro"][mode]
                    self.assertEqual(m["targets"], m["tp"]+m["fn"])
                    self.assertEqual(m["tp"]+m["fp"], m["predictions"])
                if key == "test":
                    self.assertEqual(doc[key]["mobile"]["entrance"],doc[key]["cones"]["entrance"])
        self.assertEqual(web["pairs"], 231)

    def test_synthetic_motion_uses_original_test_split(self):
        experiment = report("temporal-obstacles")
        self.assertEqual(experiment["test_sha256"], TEST_SHA["LVIS v1"])
        self.assertEqual(experiment["stills"], 132)
        self.assertEqual(len(experiment["pan_zoom_crops_xywh"]),5)
        for key in ("mobile","compact","cones"):
            self.assertIn(key, experiment)


if __name__ == "__main__":
    unittest.main()
