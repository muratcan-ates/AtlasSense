"""Self-contained checks of the training pipeline, without datasets or downloads."""
import json
from pathlib import Path
import sys
import unittest
from unittest.mock import patch

import numpy as np
import torch

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT/"ml"))

from distill_teacher import align, join_views
from distill_train import soft_loss
from distill_select import check_pair, choose
from mobile_eval import check_validation, signature
from mobile_metrics import decode


class DistillationTests(unittest.TestCase):
    def test_validation_rejects_changed_labels_or_fold_even_at_same_size(self):
        row = dict(key="a", source="LVIS v1", digest="a"*64, reviewed=["traffic cone"],
                   fold="val", boxes=[dict(label="traffic cone", box=[.1, .1, .2, .2])])
        digest = signature([row])
        with patch("mobile_eval.VALIDATION_SHA", digest):
            self.assertEqual(check_validation([row]), digest)
            for update in (dict(boxes=[]), dict(fold="train"), dict(digest="b"*64),
                           dict(reviewed=["traffic cone", "trash can"])):
                with self.assertRaises(ValueError):
                    check_validation([dict(row, **update)])

    def test_join_uses_digest_crop_and_labels_not_order(self):
        def row(i):
            return dict(key=str(i), view="frame", fold="train", digest=str(i)*64,
                        source="LVIS v1", reviewed=["trash can"], boxes=[])
        def sample(r):
            return dict(r, features=r["digest"]+"-"+r["view"]+".npy"), r["key"], "rgb"
        first, second = row(1), row(2)
        rows = [first, dict(row(3), fold="val"), second]
        pairs = join_views(rows, [sample(second), sample(first)])
        self.assertEqual(pairs, [(0, "1", "rgb"), (2, "2", "rgb")])
        for bad in (dict(first, fold="test"), dict(first, key="2"),
                    dict(first, boxes=[{}]), dict(first, reviewed=[]), dict(first, view="crop-0")):
            with self.assertRaises(ValueError):
                join_views(rows, [sample(bad), sample(second)])
        with self.assertRaises(ValueError):
            join_views(rows, [sample(first), sample(first)])
        with self.assertRaises(ValueError):
            join_views(rows, [sample(first)])
        with self.assertRaises(ValueError):
            join_views(rows, [sample(first), sample(second), sample(rows[1])])

    def test_teacher_order_and_cell_centres(self):
        coarse = torch.zeros(1, 16, 16, 4, 5)
        fine = torch.zeros(1, 32, 32, 2, 5)
        fine[..., 0, 0] = 7
        fine[..., 1, 0] = -4
        coarse[..., 1, 0] = torch.arange(16)
        coarse[..., 3, 0] = 2
        values = align(coarse, fine)
        self.assertEqual(tuple(values.shape), (1, 32, 32, 4))
        self.assertEqual(values[0, 0, 1].tolist(), [7., .25, -4., 2.])
        self.assertEqual(values[0, -1, -1].tolist(), [7., 15., -4., 2.])

    def test_disagreements_train_the_student_only(self):
        teacher = torch.tensor([5., -4., 1.], requires_grad=True)
        student = torch.tensor([-1., 2., 1.], requires_grad=True)
        self.assertAlmostEqual(soft_loss(teacher, teacher).item(), 0., places=6)
        value = soft_loss(student, teacher)
        self.assertTrue(torch.isfinite(value))
        self.assertGreater(value.item(), 0.)
        value.backward()
        self.assertIsNone(teacher.grad)
        self.assertLess(student.grad[0], 0)
        self.assertGreater(student.grad[1], 0)
        self.assertAlmostEqual(student.grad[2].item(), 0., places=6)

    def test_near_ties_favor_smaller_images_and_check_control(self):
        self.assertEqual(choose({256: {"macro_f1": .191}, 320: {"macro_f1": .20},
                                 384: {"macro_f1": .204}}), 320)
        data = dict(teacher={}, train_views=2, validation_frames=3, seed=900,
                    epochs=1, history=[dict(epoch=1)], initial_sha256="same")
        a, b = dict(data, weight=16), dict(data, weight=0)
        check_pair(a, b)
        for invalid in (dict(b, seed=901), dict(b, weight=1), dict(b, history=[])):
            with self.assertRaises(ValueError):
                check_pair(a, invalid)

    def test_larger_grids_match_js_and_reject_incorrect_stride(self):
        import subprocess
        for n in (40, 48):
            raw = np.zeros((n, n, 4, 5), np.float32)
            raw[n-1, 5, 1, 0] = 1.
            raw[2, 10, 0] = [2., .5, .1, -.3, .25]
            expected = decode(raw, [.6]*4, n)
            self.assertEqual(len(expected), 2)
            js = """
              import {readFileSync} from 'node:fs'
              import {decodeMobile} from './demo/mobile-head.mjs'
              const buf=readFileSync(0)
              const raw=new Float32Array(buf.buffer,buf.byteOffset,buf.byteLength/4)
              console.log(JSON.stringify(decodeMobile(raw,[.6,.6,.6,.6],Number(process.argv[1]))))
            """
            actual = json.loads(subprocess.check_output(
                ["node", "--input-type=module", "-e", js, str(n)], cwd=ROOT, input=raw.tobytes()))
            self.assertEqual([d["label"] for d in actual], [d["label"] for d in expected])
            np.testing.assert_allclose([d["box"] for d in actual], [d["box"] for d in expected], atol=1e-12)
            with self.assertRaises(ValueError):
                decode(raw, [.6]*4)


if __name__ == "__main__":
    unittest.main()
