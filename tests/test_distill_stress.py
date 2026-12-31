"""Stress protocol unit tests. Synthetic fixtures only, no trained models."""
from pathlib import Path
import sys
from tempfile import TemporaryDirectory
import unittest
from unittest.mock import patch

import numpy as np
from PIL import Image

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT/"ml"))
from distill_stress import CONDITIONS, evaluate, manifest_sha, reserved, variants

BOX = dict(label="traffic cone", box=[.2, .3, .3, .4])
ROW = dict(key="ROD v4/a", group="capture-A", source="ROD v4", digest="f"*64,
           fold="val", reviewed=["traffic cone"], boxes=[BOX])


class StressTest(unittest.TestCase):
    def setUp(self):
        folder = TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        path = Path(folder.name)/"fixture.png"
        pixels = np.full((32, 32, 3), 100, dtype=np.uint8)
        pixels[10:22, 10:22] = 200
        Image.fromarray(pixels).save(path)
        self.row = dict(ROW, path=path)

    def test_reservation_checks_every_group_and_fold(self):
        train = dict(ROW, key="ROD v4/b", group="capture-B", digest="a"*64, fold="train")
        with patch("distill_stress.MANIFEST_SHA", manifest_sha([ROW, train])):
            self.assertEqual(reserved([train, ROW])["ROD v4"], [ROW])
            for change in [dict(group=ROW["group"]), dict(fold="val"), dict(boxes=[]),
                           dict(digest="b"*64), dict(reviewed=[])]:
                with self.subTest(change=change), self.assertRaises(ValueError):
                    reserved([ROW, dict(train, **change)])

    def test_perturbations_are_independent_and_repeatable(self):
        views = {name: np.asarray(im) for name, im in variants(self.row)}
        self.assertEqual(set(views), set(CONDITIONS))
        for name, im in variants(self.row):
            self.assertEqual(im.size, (256, 256))
            np.testing.assert_array_equal(views[name], np.asarray(im))
        clean = views["clean"]
        np.testing.assert_array_equal(views["low_light"], np.rint(clean.astype(float)*.35))
        self.assertLess(np.std(views["blur"]), np.std(clean))
        self.assertGreater(np.std(views["noise"]), np.std(clean))
        other = dict(variants(dict(self.row, digest="a"*64)))
        self.assertFalse(np.array_equal(views["noise"], np.asarray(other["noise"])))

    def test_same_pixels_and_reviewed_rows_only(self):
        frames = []
        hit = dict(BOX, score=.9)
        unrelated = dict(hit, label="trash can")

        def first(data):
            frames.append(data.read())
            return [hit, hit, unrelated]

        def second(data):
            self.assertEqual(data.read(), frames[-1])
            return [unrelated]

        result = evaluate({"ROD v4": [self.row]}, {"v08": first, "v09": second})
        self.assertEqual(len(frames), 4)
        for pair in result.values():
            metrics = pair["ROD v4"]
            self.assertEqual(metrics["v08"], {"traffic cone": dict(images=1, targets=1, tp=1, fp=1, fn=0)})
            self.assertEqual(metrics["delta"], {"traffic cone": dict(tp=-1, fp=-1, fn=1)})


if __name__ == "__main__":
    unittest.main()
