"""Tests for the v0.15 verifier with no external photos or network access."""
from base64 import b64encode
from hashlib import sha256
import json
from pathlib import Path
import subprocess
import sys
import unittest

import numpy as np

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT/"ml"))

from cone15 import MODULE, PREFIX, SHAPES, unpack
from street15_candidates import patches, extras, weak
from street15_policy import CONE, POLICY, STRICT, evidence, load_verifier, select, shifted
from street15_eval import score
from traffic15 import REFERENCE_SHA, reference


def doc(stem):
    return json.loads((ROOT/"ml"/(stem+".json")).read_text(encoding="utf8"))


def run_js(code, args):
    return json.loads(subprocess.check_output(
        ["node", "--input-type=module", "-e", code], input=json.dumps(args), text=True, cwd=ROOT))


class TestStreet15(unittest.TestCase):
    def test_quantized_verifier_parity_including_clipped_edges_and_flips(self):
        rng = np.random.default_rng(1515)
        image = rng.integers(0, 256, size=(256, 256, 3), dtype=np.uint8)
        boxes = [[0, 0, .02, .07], [.966, .92, .034, .08], [.501, .12, .06, .08]]
        boxes += [[*rng.uniform(.12, .75, 2), *rng.uniform(.009, .079, 2)] for _ in range(16)]
        out = run_js("""
        import {readFileSync} from 'node:fs'
        import {coneEvidence} from './demo/cone15.mjs'
        const {image,boxes}=JSON.parse(readFileSync(0,'utf8'))
        const rgb=new Uint8Array(Buffer.from(image,'base64'))
        console.log(JSON.stringify(coneEvidence(rgb,boxes,true)))
        """, dict(image=b64encode(image.tobytes()).decode(), boxes=boxes))
        expected = evidence(image, boxes, load_verifier(), strict=True)
        np.testing.assert_allclose(out, expected, rtol=1e-5, atol=1e-5)
        self.assertEqual(patches(image, []).shape, (0, 24, 24, 3))
        self.assertEqual(evidence(image, [], None), [])

    def test_candidate_pool_is_bounded_and_has_identical_js_projection(self):
        raw = np.random.default_rng(15).normal(size=(32, 32, 4, 5)).astype(np.float32)
        region = [.25,.3,.5]
        raw[::2, :, 0, 0] = -3
        boxes = extras([], raw, raw, region)
        self.assertEqual(len(boxes), 16)
        self.assertGreater(len(list(weak(raw))), len(boxes))
        actual = run_js("""
        import {readFileSync} from 'node:fs'
        import {extraCones,weakCones} from './demo/street15.mjs'
        import {projectCones} from './demo/cone-focus.mjs'
        const {raw,region}=JSON.parse(readFileSync(0,'utf8'))
        const a=weakCones(new Float32Array(raw))
        console.log(JSON.stringify(extraCones([],a.concat(projectCones(a,region,0)))))
        """, dict(raw=raw.ravel().tolist(), region=region))
        for a, b in zip(boxes, actual, strict=True):
            self.assertEqual(a["label"], CONE)
            np.testing.assert_allclose(a["box"], b["box"], atol=1e-12)
            self.assertAlmostEqual(a["score"], b["score"])

    def test_validation_and_training_artifacts_match(self):
        training, selection = doc("cone15-training"), doc("street15-selection")
        module = MODULE.read_bytes()
        self.assertEqual(training["module_sha256"], sha256(module).hexdigest())
        self.assertEqual(training["module_bytes"], len(module))
        self.assertEqual(selection["sha256"], training["module_sha256"])
        self.assertEqual(selection["policy"], POLICY)
        self.assertEqual(training["train_views"], 3*sum(training["images"].values()))
        self.assertEqual(training["patches"], selection["runs"]["20"]["patches"])
        layers = load_verifier()
        self.assertEqual([w.shape for w, _ in layers], SHAPES)
        params = json.loads(module.decode()[len(PREFIX):])
        for broken in (params[:1], [{**params[0], "weights":"AQ=="}, *params[1:]],
                       [{**params[0], "scale":[0]*12}, *params[1:]]):
            with self.assertRaises(ValueError):
                unpack(broken)

    def test_box_deltas_stay_inside_image_and_unrelated_classes_are_untouched(self):
        for item in ([.95,.8,.05,.2], [0,0,.05,.2]):
            box = shifted(item, [-2.,3.,5.,100.], .5)
            x, y, w, h = box
            self.assertTrue(min(w,h)>0 and min(x,y)>=0 and max(x+w,y+h)<=1)
        other = dict(label="entrance", score=.94, box=[.1,.4,.07,.3])
        self.assertEqual(select([other],[True],[],[]),[other])
        self.assertEqual(select([other],[False],[],[]),[])
        with self.assertRaises(ValueError):
            score([dict(boxes=[])], [([other],[other],[],None)], {})
        with self.assertRaises(ValueError):
            score([dict(boxes=[])], [], {})

    def test_independent_report_uses_frozen_profiles_and_paired_labels(self):
        rows, report = reference(), doc("street15-fresh")
        self.assertEqual(report["reference_sha256"], REFERENCE_SHA)
        self.assertEqual(report["frames"], len(rows))
        self.assertEqual(report["negatives"], sum(not row["boxes"] for row in rows))
        self.assertEqual(report["verifier_sha256"], sha256(MODULE.read_bytes()).hexdigest())
        self.assertEqual(report["agreement"], STRICT)
        self.assertEqual(report["cone_policy"], POLICY)
        targets = [b["box"] for row in rows for b in row["boxes"]]
        for engine in ("python", "browser"):
            group = report[engine]
            baseline = group["street14"]
            for profile in ("street15", "strict15"):
                current, audit = group[profile], group[profile+"_vs_street14"]
                self.assertEqual(current["targets"], len(targets))
                self.assertEqual(current["small_targets"], sum(min(b[2:]) < .08 for b in targets))
                self.assertEqual(audit["kept"] + audit["lost"], baseline["tp"])
                self.assertEqual(audit["kept"] + audit["gained"], current["tp"])
                self.assertEqual(audit["small_kept"] + audit["small_lost"], baseline["small_tp"])
                self.assertEqual(audit["small_kept"] + audit["small_gained"], current["small_tp"])
                self.assertEqual(audit["fp_reduction"], baseline["fp"] - current["fp"])
                for event in ("lost", "gained"):
                    indices = audit[event+"_ids"]
                    self.assertEqual(len(indices), audit[event])
                    self.assertEqual(sum(min(rows[i]["boxes"][j]["box"][2:]) < .08 for i,j in indices),
                                     audit["small_"+event])

    def test_published_paired_counts_reproduce_each_group(self):
        for profile in ("street15","strict15"):
            self.check_profile(profile)

    def check_profile(self, profile):
        for mode in ("validation","test","browser"):
            report, older = doc(profile+"-"+mode), doc("street14-"+mode)
            self.assertEqual(report["profile"],profile)
            if profile=="strict15":
                self.assertEqual(report["agreement"],STRICT)
                self.assertIn("Exploratory",report["selection_context"])
            self.assertEqual(report["verifier_sha256"],doc("street15-selection")["sha256"])
            for key in ("filter","model","policy"):
                self.assertEqual(report[key],older[key])
            for group in (["validation","turkiye"] if mode=="validation" else
                          ["test","turkiye","rod","external","turkiye14"]):
                g = report[group]
                for key in ("street13","street14","frames","crops"):
                    self.assertEqual(g[key],older[group][key])
                for old in ("street13","street14"):
                    a, b = g["micro"][old], g["micro"][profile]
                    paired = g["vs_"+old]["micro"]
                    for prefix in ("", "small_"):
                        self.assertEqual(paired[prefix+"kept"]+paired[prefix+"lost"],a[prefix+"tp"])
                        self.assertEqual(paired[prefix+"kept"]+paired[prefix+"gained"],b[prefix+"tp"])
                    self.assertEqual(a["fp"]-b["fp"], paired["fp_reduction"])
                for category, values in g[profile].items():
                    if category != CONE:
                        self.assertEqual(g["street14"][category],values)
        val=doc(profile+"-validation")["validation"]
        self.assertEqual(val["vs_street14"]["micro"]["lost"],0)
        self.assertLess(val["micro"][profile]["fp"],val["micro"]["street14"]["fp"])
        self.assertEqual(doc(profile+"-browser")["pairs"],221)

        for mode in ("test","browser"):
            g=doc(profile+"-"+mode)["test"]
            self.assertEqual(g["vs_street14"]["micro"]["lost"],0)
            self.assertGreater(g[profile][CONE]["small_tp"],g["street14"][CONE]["small_tp"])

        replay=doc(profile+"-sequences")
        if profile=="strict15":
            self.assertIn("Exploratory",replay["selection_context"])
        for group in ("test","rod"):
            for stage in ("raw","filtered"):
                counts=replay[group]["paired_"+stage]
                self.assertEqual(counts["kept"]+counts["lost"],replay[group]["street14"][stage]["seen"])
                self.assertEqual(counts["kept"]+counts["gained"],replay[group][profile][stage]["seen"])


if __name__ == "__main__":
    unittest.main()
