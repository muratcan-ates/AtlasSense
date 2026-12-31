"""Offline checks for the separate Türkiye v0.14 collection."""
from collections import Counter
from hashlib import sha256
from io import BytesIO
import json
from pathlib import Path
import sys
from tempfile import TemporaryDirectory
import unittest
from unittest.mock import patch

import numpy as np
from PIL import Image

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT/"ml"))
import turkiye14 as tr
from street_views import training_views


class Turkiye14Tests(unittest.TestCase):
    def test_review_scope_credits_and_counts(self):
        rows = tr.reference()
        self.assertEqual(len(rows), 13)
        self.assertEqual(Counter(box["label"] for r in rows for box in r["boxes"]),
                         {"storefront": 42, "entrance": 13})
        self.assertEqual(sum(not any(b["label"] == "storefront" for b in r["boxes"]) for r in rows), 4)
        self.assertEqual(sum(not any(b["label"] == "entrance" for b in r["boxes"]) for r in rows), 2)
        for r in rows:
            self.assertTrue(r["external_test"])
            self.assertEqual(r["reviewed"], ["storefront", "entrance"])
            self.assertTrue(r["author"].strip() and r["title"].strip())
            self.assertTrue(r["url"].startswith("https://commons.wikimedia.org/wiki/File:"))
            self.assertTrue(r["author_url"].startswith("https://"))
            self.assertTrue(r["license_url"].startswith("https://creativecommons.org/"))
            self.assertIn(r["license"], {"CC0", "CC BY 3.0", "CC BY 4.0", "CC BY-SA 3.0", "CC BY-SA 4.0"})
            for box in r["boxes"]:
                self.assertIn(box["label"], r["reviewed"])
                x, y, w, h = box["box"]
                self.assertTrue(0 <= x < x+w <= 1.000001 and 0 <= y < y+h <= 1.000001)
            with self.assertRaises(ValueError):
                next(training_views(dict(r, fold="train", source="Türkiye"), np.random.default_rng(14)))

    def test_reject_overlap_with_any_earlier_group_id_digest_or_name(self):
        rows = tr.reference()
        for key in ("group", "id", "sha256", "title"):
            duplicate = rows[0] | {key: rows[1][key]}
            with self.assertRaises(ValueError):
                tr._check_separation([duplicate], rows[1:])
            with self.assertRaises(ValueError):
                tr._check_separation([duplicate, rows[1]], [])

    def test_prepare_download_only_once_and_verify_before_publication(self):
        buffer = BytesIO()
        Image.new("RGB", (32, 24), "grey").save(buffer, format="JPEG")
        payload = buffer.getvalue()
        row = tr.reference()[0] | {"sha256": sha256(payload).hexdigest()}
        with (TemporaryDirectory() as folder, patch.object(tr, "reference", return_value=[row]),
              patch.object(tr, "urlopen", return_value=BytesIO(payload)) as get):
            with self.assertRaises(FileNotFoundError):
                tr.prepare(folder)
            path = tr.prepare(folder, download=True)
            original = path.read_bytes()
            self.assertEqual(tr.prepare(folder), path)
            stored, = tr.external_rows(path)
            self.assertEqual(stored["fold"], "test")
            self.assertEqual(stored["digest"], row["sha256"])
            Path(stored["path"]).write_bytes(b"modified")
            with self.assertRaises(ValueError):
                tr.prepare(folder, download=True)
            with self.assertRaises(ValueError):
                tr.external_rows(path)
            self.assertEqual(path.read_bytes(), original)
            self.assertEqual(get.call_count, 1)

    def test_partial_or_edited_manifest_rejected(self):
        payload = b"fixture"
        row = tr.reference()[0] | {"sha256": sha256(payload).hexdigest()}
        with (TemporaryDirectory() as folder, patch.object(tr, "reference", return_value=[row]),
              patch.object(tr, "urlopen", return_value=BytesIO(payload))):
            path = tr.prepare(folder, download=True)
            original = json.loads(path.read_text())
            path.write_text("")
            with self.assertRaises(ValueError):
                tr.external_rows(path)
            for change in (dict(external_test=False), dict(boxes=[]), dict(source="LVIS v1"),
                           dict(group="other"), dict(author="other"), dict(reviewed=["storefront"])):
                path.write_text(json.dumps(original | change))
                with self.assertRaises(ValueError):
                    tr.external_rows(path)


if __name__ == "__main__":
    unittest.main()
