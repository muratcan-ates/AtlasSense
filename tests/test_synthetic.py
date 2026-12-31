"""Run from the repository root with python -m unittest discover -s tests -p test_synthetic.py."""
import json
from pathlib import Path
from tempfile import TemporaryDirectory
import unittest

from PIL import Image

from ml.synthetic import generate


class SyntheticDataTests(unittest.TestCase):
    def test_manifest_and_seed(self):
        with TemporaryDirectory() as tmp:
            folder = Path(tmp)
            generate(folder, count=16, seed=500)
            rows = [json.loads(line) for line in (folder/'data.jsonl').read_text().splitlines()]
            self.assertEqual(len(rows), 16)
            self.assertEqual(len({row['id'] for row in rows}), len(rows))
            names = set()
            together = False
            for row in rows:
                path = Path(row['path'])
                self.assertEqual(path.parent, folder.resolve())
                self.assertEqual(row['source'], 'synthetic')
                with Image.open(path) as image:
                    self.assertEqual((image.mode, image.size), ('RGB', (384, 288)))
                    image.verify()
                labels = {obj['label'] for obj in row['boxes']}
                names.update(labels)
                together |= {'storefront', 'entrance'} <= labels
                for obj in row['boxes']:
                    x, y, w, h = obj['box']
                    self.assertTrue(0 <= x < x+w <= 1 and 0 <= y < y+h <= 1)
            self.assertEqual(names, {'traffic cone', 'trash can', 'storefront', 'entrance'})
            self.assertTrue(any(not row['boxes'] for row in rows))
            self.assertTrue(together)
            first = Path(rows[0]['path']).read_bytes()
            generate(folder, count=1, seed=500)
            self.assertEqual(json.loads((folder/'data.jsonl').read_text()), rows[0])
            self.assertEqual(Path(rows[0]['path']).read_bytes(), first)
            generate(folder, count=1, seed=501)
            other = json.loads((folder/'data.jsonl').read_text())
            self.assertNotEqual(Path(other['path']).read_bytes(), first)
