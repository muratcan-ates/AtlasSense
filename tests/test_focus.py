"""Offline parity of the v0.7 browser scan and the cone-only evaluation."""
import json
from pathlib import Path
import subprocess
import sys
import unittest

import numpy as np

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "ml"))
from focus_eval import CONE, POLICY, combine, metrics, project, regions


def detection(score, box, label=CONE):
    return {"label": label, "score": score, "box": box}


class FocusTest(unittest.TestCase):
    def test_published_policy_and_exact_proposals_match_browser(self):
        # Include a score that warrants a second look but cannot be emitted
        # as a detection, ties, nearby peaks, two corners and a border.
        peaks = [(0, 2), (33, 3), (480, .7), (528, 2), (544, .6),
                 (544+21, .64), (992, -.44), (1023, 1)]
        raw = np.full((32, 32, 2, 5), -10., dtype=np.float32)
        for i, z in peaks:
            raw[i//32, i%32, 0, 0] = z
        raw[3, 3, 1, 0] = 24  # a storefront, never grounds for a cone crop
        views = [
            detection(.85, [.12, .1, .19, .31]), detection(.88, [0, .1, .09, .3]),
            detection(.84, [.21, .13, .42, .55]), detection(.73, [.2, .5, .11, .21]),
            detection(.95, [.3, .3, .1, .2], "storefront"),
        ]
        js = """
        import {readFileSync} from 'node:fs'
        import {planFocus,projectCones,mergeFocus,focusPolicy} from './demo/cone-focus.mjs'
        const {peaks,views}=JSON.parse(readFileSync(0,'utf8'))
        const raw=new Float32Array(10240).fill(-10)
        for(const [i,z] of peaks)raw[i*10]=z
        raw[(3*32+3)*10+5]=24
        const results=[false,true].map(photo=>{
          const crops=planFocus(raw,photo)
          const boxes=crops.flatMap(c=>projectCones(views,c))
          return {crops,items:mergeFocus([boxes[0]],boxes)}
        })
        console.log(JSON.stringify({policy:focusPolicy,results}))
        """
        response = json.loads(subprocess.check_output(
            ["node", "--input-type=module", "-e", js], cwd=ROOT,
            input=json.dumps(dict(peaks=peaks, views=views)).encode()))
        self.assertEqual(response["policy"], POLICY)
        for mode, actual in zip(("live", "photo"), response["results"], strict=True):
            planned = regions(raw, POLICY["size"], **POLICY[mode])
            self.assertEqual(actual["crops"], [list(c[:3]) for c, _ in planned])
            scans = [(strength, list(project(views, crop))) for crop, strength in planned]
            expected = combine([scans[0][1][0]], scans, threshold=POLICY["threshold"], **POLICY[mode])
            self.assertEqual(actual["items"], expected)

    def test_only_reviewed_cone_frames_count(self):
        hit = detection(.92, [.4, .6, .05, .09])
        rows = [dict(boxes=[hit], reviewed=[CONE]), dict(boxes=[], reviewed=["storefront"])]
        stat = metrics(rows, [[hit, hit], [hit]])
        self.assertEqual((stat["images"], stat["small_targets"], stat["small_tp"], stat["fp"]),
                         (1, 1, 1, 1))

    def test_frozen_baseline_and_eligible_frame_budget(self):
        report = json.loads((ROOT/"ml/focus-metrics.json").read_text())
        previous = json.loads((ROOT/"ml/detail-metrics.json").read_text())
        self.assertEqual(report["policy"], POLICY)
        for fold in ("validation", "test"):
            for mode in ("live", "photo"):
                self.assertEqual(report[fold][mode]["v06"], previous[fold][mode][CONE])
                stats = report[fold][mode]["focus"]
                self.assertLessEqual(stats["frames_with_crop"], stats["images"])
                self.assertLessEqual(stats["additional_passes"], stats["frames_with_crop"]*POLICY[mode]["limit"])
                self.assertEqual(stats["tp"], stats["small_tp"]+stats["larger_tp"])
                self.assertEqual(stats["predictions"], stats["tp"]+stats["fp"])
