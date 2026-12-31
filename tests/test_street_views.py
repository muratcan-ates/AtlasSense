"""Geometry and split checks for the street training augmenter. No network or photos."""
from copy import deepcopy
from pathlib import Path
import sys
from tempfile import TemporaryDirectory
import unittest

import numpy as np
from PIL import Image

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT/"ml"))
from features import split
from street_views import training_views


def group(fold):
    return next(str(i) for i in range(1000) if split(str(i)) == fold)


class StreetViewsTests(unittest.TestCase):
    def setUp(self):
        tmp = TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        path = Path(tmp.name)/"fixture.png"
        rgb = np.zeros((128, 320, 3), dtype="uint8")
        rgb[32:96, 8:48, 0] = 255
        Image.fromarray(rgb).save(path)
        self.row = dict(source="Türkiye", group=group("train"), fold="train",
                        path=str(path), reviewed=["entrance", "storefront"],
                        boxes=[dict(label="entrance", box=[8/320, .25, 40/320, .5])])

    def views(self, row, seed=13):
        return list(training_views(row, np.random.default_rng(seed)))

    def test_nontraining_or_forced_test_refused_before_image_read(self):
        missing = dict(self.row, path="does-not-exist")
        for overrides in (dict(fold="test"), dict(fold="val"), dict(external_test=True),
                          dict(group=group("test")), dict(group=group("val")),
                          dict(source="unverified")):
            with self.subTest(overrides=overrides), self.assertRaises(ValueError):
                self.views(dict(missing, **overrides))

    def test_seed_replays_views_without_mutating_source_or_review_scope(self):
        original = deepcopy(self.row)
        first = self.views(self.row)
        self.assertEqual(len(first), 8)
        self.assertEqual(len({rgb.tobytes() for rgb, _ in first}), 8)
        for (rgb, row), (pixels, replay) in zip(first, self.views(self.row), strict=True):
            self.assertEqual(rgb.shape, (256, 256, 3))
            self.assertEqual(rgb.dtype, np.uint8)
            np.testing.assert_array_equal(rgb, pixels)
            self.assertEqual(row, replay)
            for key in ("fold", "reviewed", "group", "source"):
                self.assertEqual(row[key], self.row[key])
        self.assertFalse(np.array_equal(first[0][0], self.views(self.row, 14)[0][0]))
        self.assertEqual(self.row, original)

    def test_labels_follow_visible_pixels_for_wide_and_tight_views(self):
        widths = []
        for rgb, row in self.views(self.row):
            box, = row["boxes"]
            self.assertEqual(box["label"], "entrance")
            x, y, w, h = box["box"]
            widths.append(w)
            ys, xs = np.where(rgb[..., 0] >= 100)
            observed = [xs.min(), ys.min(), xs.max()+1, ys.max()+1]
            expected = np.array([x, y, x+w, y+h])*256
            np.testing.assert_allclose(observed, expected, atol=2)
        self.assertLess(min(widths), .125)
        self.assertGreater(max(widths), .125)

    def test_negatives_remain_negative_and_other_sources_have_one_view(self):
        for source, n in (("Türkiye", 8), ("LVIS v1", 1), ("CMP Facade Database", 1)):
            views = self.views(dict(self.row, source=source, boxes=[]))
            self.assertEqual(len(views), n)
            self.assertTrue(all(not record["boxes"] for _, record in views))

    def test_tiny_cone_stays_whole_at_lower_right_and_doubles_in_size(self):
        box = dict(label="traffic cone", box=[.98, .96, .02, .04])
        row = dict(self.row, source="LVIS v1", reviewed=["traffic cone"], boxes=[box])
        (_, view), = self.views(row)
        cone, = view["boxes"]
        np.testing.assert_allclose(cone["box"], [.96, .92, .04, .08])
        self.assertEqual(view["reviewed"], ["traffic cone"])


if __name__ == "__main__":
    unittest.main()
