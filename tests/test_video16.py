"""Offline checks for the two video folds. No FFmpeg or external files required."""
from hashlib import sha256
from io import BytesIO
import json
from pathlib import Path
import sys
from tempfile import TemporaryDirectory
import unittest
from unittest.mock import patch

from PIL import Image

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT/"ml"))
import video16


class Video16Tests(unittest.TestCase):
    def test_reference_is_disjoint_and_counts_tracks_by_sequence(self):
        clips = video16.reference()
        self.assertEqual(len({c["author"] for c in clips}), 6)
        for clip in clips:
            self.assertTrue(clip["title"] and clip["license"])
            self.assertTrue(clip["url"].startswith("https://commons.wikimedia.org/wiki/File:"))
            self.assertTrue(clip["license_url"].startswith("https://creativecommons.org/"))
        totals = {"train": (58, 59, 35, 4, 20), "test": (46, 105, 104, 19, 24)}
        for fold, counts in totals.items():
            rows = [r for c in clips if c["fold"] == fold for r in video16.expected(c)]
            self.assertTrue(all(r["external_test"] == (fold == "test") for r in rows))
            boxes = [b for r in rows for b in r["boxes"]]
            tracks = {(r["sequence"], b["track_id"]) for r in rows for b in r["boxes"]}
            self.assertEqual({b["label"] for b in boxes}, {"traffic cone"})
            self.assertEqual((len(rows), len(boxes), sum(min(b["box"][2:]) < .08 for b in boxes),
                              len(tracks), sum(not r["boxes"] for r in rows)), counts)

    def test_invalid_or_duplicate_annotation_rejected(self):
        clip = video16.reference()[0]
        b = dict(xyxy=[1, 2, 12, 18], track_id=1)
        for boxes in ([b, b], [dict(b, xyxy=[-1, 0, 1, 9])], [dict(b, xyxy=[0, 0, 0, 9])]):
            with self.assertRaises(ValueError):
                list(video16.expected(dict(clip, frames=[dict(rgb="unused", boxes=boxes)])))

    def test_frozen_labels_and_credits(self):
        with TemporaryDirectory() as folder:
            path = Path(folder)/"video16.jsonl"
            path.write_bytes(video16.REFERENCE.read_bytes()+b" ")
            with patch.object(video16, "REFERENCE", path), self.assertRaises(ValueError):
                video16.reference()

    def test_prepare_verifies_media_pixels_order_and_fold(self):
        pixels = [Image.new("RGB", (25, 25), value) for value in ("red", "blue")]
        frames = [dict(rgb=sha256(im.tobytes()).hexdigest(), boxes=[]) for im in pixels]
        data = b"mock video"
        clip = dict(video16.reference()[0], width=25, height=25, fold="test", frames=frames,
                    sha256=sha256(data).hexdigest(), sequence="example")
        with (TemporaryDirectory() as folder, patch.object(video16, "reference", return_value=[clip]),
              patch.object(video16, "images", return_value=pixels),
              patch.object(video16, "urlopen", return_value=BytesIO(data)) as get):
            with self.assertRaises(FileNotFoundError):
                video16.prepare(folder, "test")
            path = video16.prepare(folder, "test", download=True)
            self.assertEqual(video16.prepare(folder, "test"), path)
            self.assertEqual(get.call_count, 1)
            original = path.read_bytes()
            rows = video16.external_rows(path)
            self.assertEqual(rows[1]["time_ms"]-rows[0]["time_ms"], 500)
            with self.assertRaises(ValueError):
                video16.development_rows(path)
            for altered in (rows[::-1], rows[1:], [rows[0], dict(rows[1], time_ms=0)],
                            [rows[0], dict(rows[1], fold="train")]):
                path.write_text("".join(json.dumps(row)+"\n" for row in altered))
                with self.assertRaises(ValueError):
                    video16.external_rows(path)
            path.write_bytes(original)
            pixels[0].save(rows[1]["path"])
            with self.assertRaises(ValueError):
                video16.external_rows(path)
            with self.assertRaises(ValueError):
                video16.prepare(folder, "test")
            (Path(folder)/"example.mov").write_bytes(b"changed")
            with self.assertRaisesRegex(ValueError, "Changed video"):
                video16.prepare(folder, "test")
            self.assertEqual(path.read_bytes(), original)


if __name__ == "__main__":
    unittest.main()
