"""Reproduce the deployed operating point and ensure that it can only remove boxes."""
import json
from pathlib import Path
import subprocess
import sys
import unittest

import numpy as np

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT/"ml"))
from features import LABELS
from mobile_eval import HERE, TEST_SHA, VALIDATION_SHA
from street13_eval import DEMO, model
from street14_eval import NAMES, score
from street14_fit import TRAIN_SHA, examples, fit, stats
from street14_policy import BASE, FEATURES, accept, features, parameters


def report(name):
    return json.loads((HERE/f"{name}.json").read_text(encoding="utf-8"))


class FilterTests(unittest.TestCase):
    def test_fit_excludes_non_training_images_before_decoding(self):
        for fold in ("train", "val"):
            for bad in (dict(fold="test"), dict(fold=fold, external_test=True),
                        dict(fold="val" if fold == "train" else "train")):
                with self.assertRaises(ValueError):
                    examples([bad], self.fail, {}, fold)

    def test_fit_stays_finite_for_constant_and_correlated_features(self):
        samples = [([.6+i*.01]+[.2]*8, int(i>=8), 0) for i in range(16)]
        w,b = fit(samples, len(FEATURES))
        self.assertTrue(np.isfinite([*w,b]).all())
        self.assertGreater(w[0], 0.)
        self.assertEqual(stats(samples, dict(bias=b, weights=w, cut=0.)), dict(tp=8, fp=0, small_tp=0))
        with self.assertRaises(ValueError):
            fit(samples[:4], 5)

    def test_filter_and_full_grid_signals_match_javascript(self):
        rng = np.random.default_rng(1400)
        heat = rng.normal(0., 2., size=(32,32,4)).astype(np.float32)
        boxes = [dict(label=label, box=coords, score=.65+i*.01)
                 for label in LABELS for i, coords in enumerate(
                     ([0., 0., .01, .01], [.95, .88, .05, .12], [0., 0., 1., 1.],
                      [.1, .3, .65, .45], [.25, .25, .125, .125]))]
        script = """
        import {readFileSync} from 'node:fs'
        import {signals,keepCandidate} from './demo/street14.mjs'
        const {raw,boxes}=JSON.parse(readFileSync(0,'utf8'))
        const heat=new Float32Array(raw)
        console.log(JSON.stringify(boxes.map(b=>[signals(b,heat),keepCandidate(b,heat)])))
        """
        data = json.dumps(dict(raw=heat.ravel().tolist(), boxes=boxes))
        results = json.loads(subprocess.check_output(["node","--input-type=module","-e",script],
                                                     input=data, cwd=ROOT, text=True))
        policy = parameters()
        for item,(js,accepted) in zip(boxes,results,strict=True):
            py = features(item, heat)
            np.testing.assert_allclose(js, py, rtol=1e-12, atol=1e-12)
            self.assertEqual(accept(py, policy[item["label"]]), accepted)

    def test_evaluation_rejects_new_rescored_or_reordered_predictions(self):
        box = dict(label="entrance", score=.9, box=[.1,.1,.3,.2])
        other = dict(box, score=.87)
        for proposed, region in (([box,box], None), ([dict(box, score=.8)], None),
                                 ([other,box], None), ([], (0,.3,.5))):
            with self.assertRaises(ValueError):
                score([{}], [(([box,other], None), (proposed, region))], None)

    def test_published_weights_and_validation(self):
        selection, val = report("street14-selection"), report("street14-validation")
        self.assertEqual(selection["filter"], parameters())
        self.assertEqual(selection["train_sha256"], TRAIN_SHA)
        self.assertEqual(sum(selection["images"].values()), 952)
        self.assertEqual(selection["train_views"], [952,2856])
        self.assertEqual(selection["features"], list(FEATURES))
        self.assertEqual(val["validation_sha256"], VALIDATION_SHA)
        for k in ("filter", "validation_sha256", "turkiye_validation_sha256", "model"):
            self.assertEqual(selection[k],val[k])
        for label,entry in selection["selection"].items():
            self.assertEqual(len(selection["filter"][label]["weights"]), len(FEATURES))
            picked = entry["candidates"][entry["selected"]]
            self.assertEqual(picked["cut"], selection["filter"][label]["cut"])
            for key in ("validation", "turkiye"):
                current = val[key]["street14"].get(label)
                if current:
                    self.assertEqual(picked[key], {k:current[k] for k in ("tp", "fp", "small_tp")})
            for k in ("tp", "small_tp"):
                self.assertGreaterEqual(picked["validation"][k], .8*entry["before"][k])

    def test_frozen_pairs_and_extra_split(self):
        graph = model(DEMO/"street13-weights.mjs")[1]
        policy = parameters()
        for mode in ("browser", "test", "validation"):
            doc, old = report("street14-"+mode), report("street13-"+mode)
            self.assertEqual(doc["model"], graph)
            self.assertEqual(doc["policy"], BASE)
            self.assertEqual(doc["filter"], policy)
            if mode == "validation":
                sizes = dict(validation=217, turkiye=5)
                self.assertNotIn("turkiye14", doc)
            else:
                self.assertEqual(doc["test_sha256"], TEST_SHA)
                self.assertEqual(doc["external_sha256"], old["external_sha256"])
                self.assertEqual(doc["turkiye14_sha256"],
                                 "f28b8e9ae7a9c5fa6c972240b525ccbf95f121afe545cc1a880569a399107d66")
                sizes = dict(test=242, turkiye=11, external=8, rod=7, turkiye14=13)
                self.assertEqual(doc["turkiye14"]["micro"]["street14"]["targets"],55)
            for name,n in sizes.items():
                group = doc[name]
                self.assertEqual(group["frames"],n)
                if name != "turkiye14":
                    self.assertTrue(group["reproduced_base"])
                    self.assertEqual(group["street13"], old[name]["street13"])
                    self.assertEqual(group["crops"], old[name]["crops"])
                else:
                    self.assertFalse(group["reproduced_base"])
                a,b = (group["micro"][k] for k in NAMES)
                self.assertEqual(a["targets"],b["targets"])
                self.assertLessEqual(b["predictions"],a["predictions"])
                self.assertEqual(b["tp"]+b["fn"],a["targets"])
                self.assertEqual(b["tp"]+b["fp"],b["predictions"])
        browser = report("street14-browser")
        self.assertEqual(browser["pairs"], 221)
        for key in NAMES:
            self.assertTrue(0 < browser["median_ms"][key] <= browser["p90_ms"][key])

    def test_replay_protocol(self):
        doc, old = report("street14-sequences"), report("street13-sequences")
        self.assertEqual(doc["filter"], parameters())
        for key in ("model","policy","external_sha256","test_sha256","pan_zoom_crops_xywh","interval_ms"):
            self.assertEqual(doc[key],old[key])
        for key in (*TEST_SHA, "external"):
            self.assertEqual(doc[key]["crops"], old[key]["crops"])
            for label,s in doc[key]["pan_zoom"].items():
                self.assertEqual(s["unique_targets"], old[key]["pan_zoom"][label]["unique_targets"])
                self.assertEqual(s["filtered"]["seen"], s["raw"]["seen"]-s["lost"]+s["gained"])


if __name__ == "__main__":
    unittest.main()
