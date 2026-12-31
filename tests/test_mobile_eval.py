"""Offline checks for the single-pass benchmark, without downloading any datasets."""
from pathlib import Path
import sys
from tempfile import TemporaryDirectory
import unittest
from unittest.mock import Mock

import numpy as np
from PIL import Image

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT/"ml"))

from mobile_eval import LABELS, artifact, compare, predict, signature

CONE, BIN, SHOP, DOOR = LABELS
SMALL = dict(label=CONE, box=[.125, .125, .0625, .125])
LARGE = dict(label=BIN, box=[.125, .25, .25, .25])
BASELINE = {
    CONE: dict(images=1, targets=1, predictions=0, tp=0, larger_targets=0, larger_tp=0),
    BIN: dict(images=2, targets=2, predictions=2, tp=1, larger_targets=2, larger_tp=1),
}
ROWS = [
    dict(reviewed=[CONE], boxes=[SMALL]),
    dict(reviewed=[BIN, DOOR], boxes=[LARGE, dict(LARGE, label=DOOR)]),
    dict(reviewed=[BIN], boxes=[LARGE]),
]


class MobileEvalTest(unittest.TestCase):
    def test_one_to_one_iou_reviewed_only_and_micro_counts(self):
        hit = dict(SMALL, score=.95)
        # The first bin is unreviewed. The second has IoU exactly .50.
        predictions = [[hit, hit, dict(LARGE, score=.9)],
                       [dict(LARGE, score=.8, box=[.125, .25, .125, .25]),
                        dict(LARGE, score=.9, label=DOOR)], []]
        result = compare(ROWS, predictions, BASELINE)
        self.assertNotIn(DOOR, result["v08"])
        self.assertEqual(result["mobile_only"][DOOR]["tp"], 1)
        self.assertEqual(result["v08"][CONE]["small_tp"], 1)
        self.assertEqual(result["v08"][CONE]["fp"], 1)
        self.assertEqual(result["v08"][BIN]["fp"], 0)
        self.assertIsNone(result["delta"][BIN]["small_recall"])
        current = result["micro"]["v08"]
        self.assertEqual([current[k] for k in ("tp", "fp", "fn")], [2, 1, 1])
        self.assertEqual(current["precision"], .6667)
        self.assertEqual(current["recall"], .6667)
        self.assertEqual(result["micro"]["delta"]["fn"], -1)
        self.assertEqual(result["delta"][CONE]["fp"], 1)

    def test_changed_coverage_is_not_comparable(self):
        for key in ("images", "targets", "larger_targets"):
            with self.subTest(key=key), self.assertRaisesRegex(ValueError, "coverage"):
                changed = {**BASELINE, CONE: {**BASELINE[CONE], key: 99}}
                compare(ROWS, [[], [], []], changed)

    def test_signature_ignores_paths_but_pins_annotations_and_images(self):
        a = dict(ROWS[0], key="a", digest="abc", path="/old")
        b = dict(ROWS[1], key="b", digest="def")
        self.assertEqual(signature([a, b]), signature([b, dict(a, path="/new")]))
        for change in (dict(digest="bad"), dict(boxes=[]), dict(reviewed=[BIN])):
            self.assertNotEqual(signature([a]), signature([dict(a, **change)]))

    def test_literal_exports_and_bad_thresholds(self):
        with TemporaryDirectory() as tmp:
            path = Path(tmp)/"weights.mjs"
            js = 'export const mobileWeights="YWJj"\nexport const mobileCuts='
            path.write_text(js+"[0.6,0.7,0.8,0.9];\n")
            self.assertEqual(artifact(path), (b"abc", [.6, .7, .8, .9]))
            for values in ("[0.59,1,1,1]", "[true,1,1,1]", "[0.7]", "select()"):
                path.write_text(js+values)
                with self.subTest(values=values), self.assertRaises(ValueError):
                    artifact(path)

    def test_onnx_input_contract_and_per_class_cutoffs(self):
        session = Mock()
        session.get_inputs.return_value = [Mock(shape=[1, 256, 256, 3])]
        raw = np.zeros((1, 32, 32, 4, 5), dtype="f")
        raw[0, 10, 10, :2, 0] = 1  # Each score is about .73.
        session.run.return_value = [raw]
        with TemporaryDirectory() as tmp:
            path = Path(tmp)/"frame.png"
            Image.new("RGB", (96, 48), (12, 34, 56)).save(path)
            found = predict(session, path, [.7, .8, .6, .6])
            self.assertEqual([o["label"] for o in found], [CONE])
            names, feeds = session.run.call_args.args
            self.assertEqual(names, ["raw"])
            self.assertEqual(feeds["rgb"].shape, (1, 256, 256, 3))
            self.assertEqual(feeds["rgb"].dtype, np.uint8)
            self.assertEqual(feeds["rgb"][0, 0, 0].tolist(), [12, 34, 56])
            raw[0, 0, 0, 0, 0] = np.nan
            with self.assertRaisesRegex(ValueError, "ONNX output"):
                predict(session, path, [.6]*4)


if __name__ == "__main__":
    unittest.main()
