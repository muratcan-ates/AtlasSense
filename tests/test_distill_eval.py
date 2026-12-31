"""Offline delta and uncertainty tests. Only miniature fixtures, no dataset access."""
import json
from pathlib import Path
import sys
from tempfile import TemporaryDirectory
import unittest
from unittest.mock import patch

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT/"ml"))

from distill_eval import LABELS, TEST_SHA, compare, model, verified_models

CONE, BIN, SHOP, DOOR = LABELS
A = dict(label=CONE, box=[.02, .1, .06, .2], score=.95)
B = dict(A, box=[.3, .2, .04, .2], score=.94)
C = dict(A, box=[.5, .4, .25, .25], score=.89)
D = dict(C, label=BIN, score=.9)


def frame(key, boxes, labels=(CONE,), source="first"):
    return dict(key=key, boxes=boxes, reviewed=labels, source=source)


class DistillEvalTest(unittest.TestCase):
    def test_swaps_are_visible_even_when_tp_unchanged(self):
        result = compare([frame("a", [A, B, C])], [[A, C]], [[B, B, C, D]])
        self.assertEqual(result["delta"][CONE]["tp"], 0)
        self.assertNotIn(BIN, result["paired"])
        self.assertEqual(result["paired"][CONE], dict(kept=1, gained=1, lost=1, missed_both=0,
                                                     small_kept=0, small_gained=1, small_lost=1,
                                                     small_missed_both=0))
        self.assertEqual(result["micro"]["delta"]["fp"], 1)
        self.assertEqual(result["micro"]["paired"], result["paired"][CONE])

    def test_half_iou_inclusive_and_negative_frames_count(self):
        half = dict(C, box=[.5, .4, .125, .25])
        rows = [frame("a", [C, B]), frame("b", []), frame("c", [D], [BIN])]
        report = compare(rows, [[C], [], []], [[half], [A], [D]])
        self.assertEqual(report["micro"]["paired"]["small_missed_both"], 1)
        self.assertEqual(report["micro"]["paired"]["kept"], 1)
        self.assertEqual(report["v09"][CONE]["images"], 2)
        self.assertEqual(report["v09"][CONE]["fp"], 1)
        self.assertEqual(report["micro"]["delta"]["tp"], 1)
        self.assertEqual(report["micro"]["v09"]["targets"], 3)

    def test_paired_source_bootstrap_keeps_images_and_labels_together(self):
        # Every resample must contain two of the first source and one of the second.
        rows = [frame("a", [A]), frame("b", [A]), frame("c", [A, D], [CONE, BIN], "other")]
        old, new = [[A], [], []], [[A], [], [A, D]]
        report = compare(rows, old, new, intervals=True)
        ci = report["micro"]["ci95"]
        self.assertEqual(ci["tp"], [2, 2])
        self.assertEqual(ci["fn"], [-2, -2])
        self.assertEqual(ci["recall"], [.5, .5])
        self.assertEqual(ci["small_recall"], [.3333, .3333])
        self.assertEqual(ci["precision"], [0, 0])
        self.assertEqual(report, compare(rows[::-1], old[::-1], new[::-1], intervals=True))
        self.assertEqual(report["micro"]["paired"]["gained"], 2)

    def test_bootstrap_with_no_positives_never_serializes_nan(self):
        report = compare([frame("a", [])], [[]], [[A]], intervals=True)
        ci = report["micro"]["ci95"]
        self.assertIsNone(ci["small_recall"])
        self.assertIsNone(ci["precision"])
        self.assertIsNone(ci["recall"])
        self.assertEqual(ci["fp"], [1, 1])
        json.dumps(report, allow_nan=False)

    def test_old_thresholds_and_graph_pinned_and_identical_student_rejected(self):
        with TemporaryDirectory() as tmp:
            old, new = Path(tmp)/"old.mjs", Path(tmp)/"new.mjs"
            exports = 'export const mobileWeights="YWJj"\nexport const mobileCuts=[0.7,0.72,0.6,0.66]\n'
            old.write_text(exports)
            new.write_text(exports.replace("YWJj", "YWJk"))
            ref = dict(model(old)[1], labels=LABELS, test_sha256=TEST_SHA)
            with patch("distill_eval.reference_report", return_value=ref):
                a, _, b, _ = verified_models(old, new)
                self.assertEqual((a, b), (b"abc", b"abd"))
                with self.assertRaisesRegex(ValueError, "student"):
                    verified_models(old, old)
                with self.assertRaisesRegex(ValueError, "original"):
                    verified_models(new, old)
                old.write_text(exports.replace("0.72", "0.8"))
                with self.assertRaisesRegex(ValueError, "original"):
                    verified_models(old, new)


if __name__ == "__main__":
    unittest.main()
