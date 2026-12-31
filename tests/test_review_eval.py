"""Offline tests for local photo scoring, including the two bundled models."""
from base64 import b64decode
import json
from pathlib import Path
import sys
from tempfile import TemporaryDirectory
import unittest
from unittest.mock import patch

from PIL import Image, UnidentifiedImageError

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT/"ml"))
import review_eval as review

DOOR, BIN = "entrance", "trash can"
ENTRY = dict(label=DOOR, box=[.125, .6, .875, .4])
DOC = dict(version=1, reviewed=[BIN, DOOR], boxes=[ENTRY])


class ReviewTests(unittest.TestCase):
    def setUp(self):
        folder = TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.path = Path(folder.name)/"private.json"
        self.image = Path(folder.name)/"personal.jpg"

    def load(self, doc):
        self.path.write_text(json.dumps(doc), encoding="utf-8")
        return review.annotations(self.path)

    def test_schema_rejects_metadata_unreviewed_classes_and_duplicate_keys(self):
        for data in (None, [], dict(DOC, version=True), dict(DOC, version=1.0), dict(DOC, version=2),
                     dict(DOC, id="secret"), dict(DOC, reviewed=[]), dict(DOC, reviewed=[DOOR, DOOR]),
                     dict(DOC, reviewed=["person"]), dict(DOC, reviewed=[BIN]), dict(DOC, boxes={}),
                     dict(DOC, boxes=[dict(ENTRY, score=.9)]), dict(DOC, boxes=[ENTRY, ENTRY])):
            with self.subTest(data=data), self.assertRaises(ValueError):
                self.load(data)
        self.path.write_text('{"version":2,"version":1,"boxes":[],"reviewed":["entrance"]}')
        with self.assertRaises(ValueError):
            review.annotations(self.path)

    def test_exact_bounds_six_decimals_and_limit(self):
        for box in ([1, 0, .2, 1], [0, .5, 1, .500001], [0, 0, 0, .5], [0, 0, .5, -1], [1, 2, 3],
                    *([x, 0, .1, 1] for x in (True, "0", None, float("nan"), float("inf"), .0000001))):
            with self.subTest(box=box), self.assertRaises(ValueError):
                self.load(dict(DOC, boxes=[dict(ENTRY, box=box)]))
        entries = [dict(ENTRY, box=[i/100, 0, .01, 1]) for i in range(100)]
        self.assertEqual(self.load(dict(DOC, boxes=entries))["boxes"], entries)
        with self.assertRaises(ValueError):
            self.load(dict(DOC, boxes=entries+[ENTRY]))

    def test_orientation_rounding_and_no_metadata(self):
        exif = Image.Exif()
        exif[274], exif[315] = 6, "private"
        Image.new("RGB", (1536, 9)).save(self.image, exif=exif)
        with review.photo(self.image) as image:
            self.assertEqual(image.size, (5, 768))
            self.assertEqual(image.info, {})
        Image.new("RGB", (2, 3)).save(self.image, "GIF")
        with self.assertRaises(UnidentifiedImageError):
            review.photo(self.image)

    def test_bundled_models_score_local_jpeg_without_creating_files(self):
        scene = (ROOT/"demo"/"street-sample.mjs").read_text(encoding="utf-8")
        self.image.write_bytes(b64decode(scene.split("base64,", 1)[1].split('"', 1)[0], validate=True))
        cones = [dict(label="traffic cone",
                      box=[round(x/1008, 6), round(y/672, 6), round(w/1008, 6), round(h/672, 6)])
                 for x, y, w, h in ((234, 346, 44, 75), (315, 368, 39, 71))]
        self.load(dict(version=1, reviewed=["traffic cone"], boxes=cones))
        scored = review.evaluate(self.image, self.path)
        self.assertEqual(set(scored), {"v09", "v010"})
        for result in scored.values():
            self.assertEqual(set(result), {"traffic cone"})
            counts = result["traffic cone"]
            self.assertEqual(set(counts), {"tp", "fp", "fn"})
            self.assertEqual(counts["tp"] + counts["fn"], 2)
            self.assertTrue(all(type(n) is int and n >= 0 for n in counts.values()))
        self.assertEqual(set(self.path.parent.iterdir()), {self.path, self.image})

    def test_private_counts_ignore_unreviewed_predictions_and_include_negatives(self):
        Image.new("RGBA", (10, 8), (50, 100, 200, 0)).save(self.image, "PNG")
        self.load(DOC)
        first = [dict(ENTRY, score=.9), dict(ENTRY, label=BIN, score=.8),
                 dict(ENTRY, label="storefront", score=.9)]
        with patch.object(review, "detect", side_effect=[first, []]):
            result = review.evaluate(self.image, self.path)
        empty = dict(tp=0, fp=0, fn=0)
        self.assertEqual(result, {
            "v09": {BIN: dict(empty, fp=1), DOOR: dict(empty, tp=1)},
            "v010": {BIN: empty, DOOR: dict(empty, fn=1)}})
        self.load(dict(DOC, boxes=[], reviewed=[BIN]))
        with patch.object(review, "detect", side_effect=[[], first]):
            result = review.evaluate(self.image, self.path)
        self.assertEqual(result, {"v09": {BIN: empty}, "v010": {BIN: dict(empty, fp=1)}})
        self.assertEqual(set(self.path.parent.iterdir()), {self.path, self.image})


if __name__ == "__main__":
    unittest.main()
