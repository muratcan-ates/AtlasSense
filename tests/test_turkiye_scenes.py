"""Run python -m unittest discover -s tests -p test_turkiye_scenes.py."""
from pathlib import Path
from tempfile import TemporaryDirectory
import unittest

from PIL import Image

from ml.features import read_rows
from ml.turkiye_scenes import generate, SIZE


class TurkiyeSceneTests(unittest.TestCase):
    def test_training_manifest(self):
        with TemporaryDirectory() as tmp:
            folder = Path(tmp)
            generate(folder, count=12)
            rows = list(read_rows([folder / 'data.jsonl']))
            self.assertEqual(len(rows), 12)
            self.assertTrue(any(not row['boxes'] for row in rows))
            self.assertTrue(all(row['source'] == 'synthetic' for row in rows))
            cones = []
            labels = set()
            separate_display = False
            for row in rows:
                self.assertTrue(row['id'].startswith('tr06-'))
                path = Path(row['path'])
                self.assertEqual(path.parent, folder.resolve())
                with Image.open(path) as image:
                    self.assertEqual((image.mode, image.size), ('RGB', SIZE))
                    image.verify()
                sign = window = entrance = False
                for obj in row['boxes']:
                    name = obj['label']
                    labels.add(name)
                    x, y, w, h = obj['box']
                    self.assertTrue(0 <= x < x+w <= 1 and 0 <= y < y+h <= 1)
                    if name == 'traffic cone':
                        cones.append(w)
                    if name == 'storefront':
                        sign |= w > 2*h
                        window |= h > w
                    entrance |= name == 'entrance'
                separate_display |= sign and window and entrance
            self.assertEqual(labels, {'traffic cone', 'trash can', 'storefront', 'entrance'})
            self.assertTrue(separate_display)
            self.assertGreater(sum(.02 <= w <= .08 for w in cones), .65*len(cones))

    def test_seed(self):
        with TemporaryDirectory() as tmp:
            def first(seed):
                generate(tmp, count=1, seed=seed)
                row, = read_rows([Path(tmp) / 'data.jsonl'])
                return row['digest'], row['boxes']
            self.assertEqual(first(600), first(600))
            self.assertNotEqual(first(601), first(600))
