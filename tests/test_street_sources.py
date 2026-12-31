"""Regression checks for split integrity. No photos or network required."""
from collections import Counter
import csv
import json
from pathlib import Path
from tempfile import TemporaryDirectory
import unittest

from ml.features import LABELS, split
from ml.prepare_cones import GROUNDS, MASKS, SCENES, SOURCE
from ml.prepare_turkiye import LABELS as COMMONS, prepare


class StreetSources(unittest.TestCase):
    def test_turkiye_groups_and_partial_annotations(self):
        rows = [json.loads(s) for s in COMMONS.read_text(encoding="utf-8").splitlines()]
        self.assertEqual(len(rows), 78)
        for field in ("id", "sha256"):
            self.assertEqual(len({row[field] for row in rows}), 78)
        self.assertEqual(len({r["group"] for r in rows}), 60)
        self.assertEqual(Counter(split(r["group"]) for r in rows), dict(train=62, val=5, test=11))
        for row in rows:
            self.assertTrue(row["author"] and row["license"] and row["license_url"])
            self.assertTrue(row["url"].startswith("https://commons.wikimedia.org/wiki/File:"))
            self.assertTrue(set(row["reviewed"]).issubset(LABELS))
            for obj in row["boxes"]:
                self.assertIn(obj["label"], row["reviewed"])
                x, y, w, h = obj["box"]
                self.assertTrue(0 <= x < x+w <= 1.00001 and 0 <= y < y+h <= 1.00001)
        targets = [o for r in rows if split(r["group"]) == "test" for o in r["boxes"]]
        self.assertEqual(sum(o["label"] == "storefront" for o in targets), 38)
        self.assertFalse(any(o["label"] == "traffic cone" for o in targets))

    def test_changed_commons_picture_requires_review(self):
        first = json.loads(COMMONS.read_text(encoding="utf-8").splitlines()[0])
        with TemporaryDirectory() as tmp:
            folder = Path(tmp)
            (folder/"images").mkdir()
            (folder/"images"/(first["id"]+".jpg")).write_bytes(b"unexpected")
            with self.assertRaisesRegex(ValueError, "Image changed"):
                next(prepare(folder, False))

    def test_every_composite_parent_was_already_in_training(self):
        with (COMMONS.parent/"image-credits.csv").open(encoding="utf-8") as stream:
            folds = {int(row["coco_id"]): row["partition"] for row in csv.DictReader(stream)}
        self.assertEqual(len(set(GROUNDS)), 67)
        self.assertEqual(len(set(MASKS)), 81)
        for image in set(GROUNDS) | {parent for _, parent in MASKS}:
            self.assertEqual(folds[image], "train")
            self.assertEqual(split(f"LVIS v1/{image:012d}"), "train")

    def test_camera_sequences_stay_together(self):
        self.assertEqual(len(SCENES), 14)
        self.assertEqual(sum(map(len, SCENES)), 50)
        self.assertEqual(len({image for group in SCENES for image in group}), 50)
        folds = Counter(split(f"{SOURCE}/sequence-{group[0]}") for group in SCENES for _ in group)
        self.assertEqual(folds, dict(train=40, val=3, test=7))
