"""Exercise both v0.8 decoders on identical float32 frames, without weights."""
import json
from math import exp, log
from pathlib import Path
import subprocess
import sys
import unittest

import numpy as np

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "ml"))
from mobile_metrics import decode

SHAPE = (32, 32, 4, 5)


def browser(raw, cuts):
    # Binary input preserves the rounded logit at the score floor and NaN/Inf.
    js = """
    import {readFileSync} from 'node:fs'
    import {decodeMobile} from './demo/mobile-head.mjs'
    const b=readFileSync(0), raw=new Float32Array(b.buffer,b.byteOffset,b.byteLength/4)
    const cuts=JSON.parse(process.argv[1])
    try{console.log(JSON.stringify(decodeMobile(raw,cuts)))}
    catch(e){
      if(!e.message.includes('Geçersiz mobil model'))throw e
      console.log('null')
    }
    """
    return json.loads(subprocess.check_output(
        ["node", "--input-type=module", "-e", js, json.dumps(cuts)],
        cwd=ROOT, input=raw.tobytes()))


class MobileDecodeTest(unittest.TestCase):
    def both(self, raw, cuts=(.6,)*4):
        expected = decode(raw, cuts)
        actual = browser(raw, cuts)
        self.assertEqual([d["label"] for d in actual], [d["label"] for d in expected])
        for a, b in zip(actual, expected, strict=True):
            self.assertAlmostEqual(a["score"], b["score"], places=12)
            np.testing.assert_allclose(a["box"], b["box"], rtol=0, atol=1e-12)
        return actual

    def test_overlapping_classes_keep_independent_inclusive_thresholds(self):
        raw = np.zeros(SHAPE, dtype="f")
        raw[12, 8, :, 0] = 1
        found = self.both(raw, [.74, 1/(1+exp(-1)), .6, .7])
        self.assertEqual([d["label"] for d in found], ["trash can", "storefront", "entrance"])

    def test_border_clipping_invalid_and_tiny_boxes(self):
        raw = np.zeros(SHAPE, dtype="f")
        raw[0, 0, 0, 0] = raw[-1, -1, 0, 0] = 2
        raw[5, 5, 0] = [3, 0, 0, -9, 0]
        raw[7, 7, 0] = [3, -10, 0, 0, 0]
        raw[9, 9, :, 0] = [np.inf, np.nan, 2, 2]
        raw[9, 9, 2, 1] = np.nan
        raw[9, 9, 3, 4] = np.inf
        edge = 1.5/32
        self.assertEqual([d["box"] for d in self.both(raw)],
                         [[0, 0, edge, edge], [1-edge, 1-edge, edge, edge]])

    def test_floor_is_checked_before_neighbour_votes(self):
        raw = np.zeros(SHAPE, dtype="f")
        raw[16, 16, 1, 0] = 2
        rounded = np.float32(log(.6/.4))  # just below the real-valued floor
        raw[16, 17, 1] = [rounded, -.5, 0, 0, 0]
        self.assertAlmostEqual(self.both(raw)[0]["box"][0], 15.5/32)
        raw[16, 17, 1, 0] = np.nextafter(rounded, np.float32(np.inf))
        self.assertGreater(self.both(raw)[0]["box"][0], 15.5/32)

    def test_cubic_votes_reduce_jitter_except_for_cones(self):
        raw = np.zeros(SHAPE, dtype="f")
        raw[12, 10, :, 0] = 2
        raw[12, 11, :] = [1, -.5, .25, .125, -.125]
        raw[22, 22, :, 0] = 1  # isolated weak hits cannot create a detection
        a = np.array([9.5, 11.5, 2, 2])/32
        w, h = exp(.125), exp(-.125)
        b = np.array([11-w, 12.75-h, 2*w, 2*h])/32
        left = self.both(raw, [.8]*4)
        raw[12, 10, :, 0], raw[12, 11, :, 0] = 1, 2
        right = self.both(raw, [.8]*4)
        self.assertEqual([d["label"] for d in left],
                         ["traffic cone", "trash can", "storefront", "entrance"])
        strong, weak = [(1/(1+exp(-z)))**3 for z in (2, 1)]
        for first, second in zip(left, right, strict=True):
            if first["label"] == "traffic cone":
                np.testing.assert_allclose(first["box"], a)
                np.testing.assert_allclose(second["box"], b)
            else:
                np.testing.assert_allclose(first["box"], (strong*a+weak*b)/(strong+weak))
                np.testing.assert_allclose(second["box"], (weak*a+strong*b)/(strong+weak))
                self.assertLess(abs(first["box"][0]-second["box"][0]), abs(a[0]-b[0]))

    def test_nms_runs_again_when_votes_bring_two_peaks_together(self):
        raw = np.zeros(SHAPE, dtype="f")
        raw[12, 10, 2, 0], raw[12, 11, 2, 0] = 3, 2  # IoU 1/3 < .35
        self.assertEqual(len(self.both(raw)), 2)
        raw[13, 11, 2] = [1, -.5, -.5, 0, 0]
        found = self.both(raw)
        self.assertEqual(len(found), 1)
        self.assertAlmostEqual(found[0]["score"], 1/(1+exp(-3)))

    def test_top_twenty_cap_precedes_class_cutoffs(self):
        raw = np.zeros(SHAPE, dtype="f")
        raw[2::5, 2::5, 0, 0] = 2
        raw[3, 3, 3, 0] = 1
        self.assertEqual(len(self.both(raw)), 20)
        self.assertEqual(self.both(raw, [.95, .6, .6, .6]), [])

    def test_bad_output_lengths_and_invalid_thresholds_are_rejected(self):
        raw = np.zeros(SHAPE, dtype="f")
        bad = [[.6]*3, [.6]*5] + [[.6, x, .6, .6] for x in (.599, 1.01, True, None, ".7")]
        for data, cuts in [(raw[:-1], [.6]*4), *((raw, cuts) for cuts in bad)]:
            with self.subTest(shape=data.shape, cuts=cuts):
                with self.assertRaises(ValueError):
                    decode(data, cuts)
                self.assertIsNone(browser(data, cuts))


if __name__ == "__main__":
    unittest.main()
