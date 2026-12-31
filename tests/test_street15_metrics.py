"""Synthetic annotation-level regression checks. No evaluation images required."""
import json
from pathlib import Path
import sys
import unittest

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT/"ml"))

from cone_eval import compare_modes
from features import LABELS
from street15_metrics import paired

CONE, BIN, SHOP, DOOR = LABELS


def mark(x, w=.04, h=.25, label=CONE, score=.9):
    return dict(label=label, score=score, box=[x, .25, w, h])


def frame(*boxes, labels=(CONE,)):
    return dict(reviewed=labels, boxes=list(boxes))


class PairedTest(unittest.TestCase):
    def check_report(self, rows, old, new):
        snapshot = json.dumps([rows, old, new])
        values = paired(rows, old, new)
        self.assertEqual(json.dumps([rows, old, new]), snapshot)
        self.assertEqual(json.loads(json.dumps(values, allow_nan=False)), values)
        reference = compare_modes(rows, old, new, names=("old", "new"))
        self.assertEqual(set(values), set(reference["paired"]) | {"micro"})
        for name, item in values.items():
            if name == "micro":
                block = reference["micro"]
            else:
                block = {key: reference[key][name] for key in ("old", "new", "paired")}
                for change in ("lost", "gained"):
                    self.assertEqual(len(item[change+"_ids"]), item[change])
            for key, count in block["paired"].items():
                self.assertEqual(item[key], count, (name, key))
            self.assertEqual(item["base_fp"], block["old"]["fp"])
            self.assertEqual(item["new_fp"], block["new"]["fp"])
            self.assertEqual(item["fp_reduction"], item["base_fp"]-item["new_fp"])
        return values

    def test_equal_totals_can_hide_swaps_across_and_within_images(self):
        a, b, c = mark(.02), mark(.25), mark(.5, .08, .08)
        rows = [frame(mark(.6, label=BIN), a, c, b), frame(a), frame(b)]
        rows[0].update(path="private.jpg", group="not-for-reports")
        result = self.check_report(rows, [[a, c], [a], []], [[b, c], [], [b]])
        self.assertEqual(result[CONE]["lost_ids"], [[0, 1], [1, 0]])
        self.assertEqual(result[CONE]["gained_ids"], [[0, 3], [2, 0]])
        self.assertEqual(result["micro"]["small_lost"], 2)
        self.assertEqual(result["micro"]["small_gained"], 2)
        self.assertEqual(result["micro"]["small_kept"], 0)
        self.assertEqual(result["micro"]["kept"], 1)
        self.assertNotIn("private", json.dumps(result))
        self.assertNotIn("not-for-reports", json.dumps(result))

    def test_exact_iou_boundary_duplicates_and_size_come_from_truth(self):
        small_height, normal = mark(0, .25, .0625), mark(.5, .125)
        half = mark(.5, .0625)
        rows = [frame(small_height, normal)]
        result = self.check_report(rows, [[half, half]], [[normal, small_height]])
        self.assertEqual(result[CONE]["fp_reduction"], 1)
        self.assertEqual(result[CONE]["small_kept"], 0)
        self.assertEqual(result[CONE]["small_gained"], 1)
        self.assertEqual(result[CONE]["gained_ids"], [[0, 0]])

    def test_score_priority_stable_score_ties_and_last_truth_on_iou_tie(self):
        left, right, middle = mark(.0625, .25), mark(.1875, .25), mark(.125, .25)
        # Higher-scored middle takes the second truth when both overlaps are
        # equal. With tied scores, the first prediction claims it instead.
        before = [[dict(right, score=.5), middle]]
        after = [[right, middle]]
        result = self.check_report([frame(left, right)], before, after)
        self.assertEqual(result[CONE]["gained_ids"], [[0, 0]])
        self.assertEqual(result[CONE]["kept"], 1)

    def test_negative_images_and_per_frame_regressions_ignore_unreviewed_classes(self):
        cone, bin_box = mark(.01), mark(.1, label=BIN)
        shop, door = mark(.2, label=SHOP), mark(.3, label=DOOR)
        rows = [frame(labels=(CONE, BIN)), frame(), frame(labels=(BIN,)),
                dict(source="CMP Facade Database", boxes=[door])]
        old = [[cone], [cone, cone], [], [door, bin_box]]
        new = [[bin_box], [], [bin_box], [door, cone, shop]]
        result = self.check_report(rows, old, new)
        self.assertEqual(result[CONE]["fp_reduction"], 3)
        self.assertEqual(result[BIN]["fp_reduction"], -2)
        self.assertEqual(result[DOOR]["kept"], 1)
        self.assertEqual(result["micro"]["fp_reduction"], 0)
        # In the first frame a false alarm merely changed classes.
        self.assertEqual(result["micro"]["frames_with_fewer_fp"], 1)
        self.assertEqual(result["micro"]["frames_with_more_fp"], 2)

    def test_fail_closed_on_misalignment_or_invalid_model_score(self):
        with self.assertRaises(ValueError):
            paired([frame()], [[]], [])
        with self.assertRaises(ValueError):
            paired([], [[]], [[]])
        for score in (float("nan"), float("inf"), -.1, 1.01):
            with self.assertRaises(ValueError):
                paired([frame()], [[]], [[mark(.25, score=score)]])
        self.assertEqual(paired([], [], [])["micro"]["lost"], 0)


if __name__ == "__main__":
    unittest.main()
