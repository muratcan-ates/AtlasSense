"""Offline checks of the still-image replay protocol."""
from pathlib import Path
import sys
import unittest

sys.path.insert(0, str(Path(__file__).resolve().parents[1]/"ml"))
from sequence_eval import CROPS, LABEL, compare, selected


class SequenceTest(unittest.TestCase):
    def test_selection_keeps_negatives_and_excludes_other_folds(self):
        rows = []
        for source in ("Türkiye", "CMP Facade Database"):
            for index in range(24):
                rows.append(dict(source=source, fold="test" if index else "train", key=f"{index:02d}",
                                 reviewed=[] if index == 1 else [LABEL], boxes=[]))
        groups = selected(reversed(rows))
        self.assertEqual([len(g) for g in groups.values()], [11, 20])
        for group in groups.values():
            self.assertEqual(group[0]["key"], "02")
            self.assertTrue(all(row["fold"] == "test" for row in group))
        with self.assertRaises(ValueError):
            selected(rows[:24])

    def test_each_sequence_pays_for_its_own_first_frame(self):
        box = dict(label=LABEL, box=[.2, .3, .1, .2], score=.91)
        wrong = dict(label=LABEL, box=[.4, .3, .1, .2], score=.9)
        truth = dict(reviewed=[LABEL], boxes=[box])
        raw = [box, wrong]
        series = [(truth, dict(raw=raw, filtered=raw if i else [])) for i in range(len(CROPS))]
        sequence = dict(stationary=series, pan_zoom=series)
        scores = compare([sequence, sequence])["stationary"]
        n = 2*len(CROPS)
        self.assertEqual(scores["all_frames"]["targets"], n)
        self.assertEqual(scores["all_frames"]["raw"]["tp"], n)
        self.assertEqual(scores["all_frames"]["filtered"]["tp"], n-2)
        self.assertEqual(scores["after_first"]["frames"], n-2)
        self.assertEqual(scores["after_first"]["filtered"]["fp"], n-2)
        self.assertEqual(scores["after_first"]["filtered"], scores["after_first"]["raw"])
