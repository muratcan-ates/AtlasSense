"""Do not conflate missing reviews with negative examples, or export identifiers."""
import json
from pathlib import Path
import sys
import tempfile
import unittest
from unittest.mock import Mock, patch

from PIL import Image

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT/"ml"))
from field_eval import compare, evaluate
from field_set import field_rows, prepare


class FieldEvalTests(unittest.TestCase):
    def test_scope_groups_and_private_counts(self):
        with tempfile.TemporaryDirectory() as temp:
            folder = Path(temp)
            sign = dict(label="storefront", box=[.1, .2, .3, .2])
            cone = dict(label="traffic cone", box=[.4, .3, .2, .3])
            pairs = []
            for i, (review, boxes) in enumerate([(["storefront"], [sign]),
                                                  (["traffic cone"], []), (["entrance"], [])]):
                Image.new("RGB", (32, 24), (i, 3, 4)).save(folder/f"photo{i}.png")
                (folder/f"label{i}.json").write_text(json.dumps(dict(version=1, reviewed=review, boxes=boxes)))
                pairs.append(json.dumps(dict(path=f"photo{i}.png", annotations=f"label{i}.json",
                                             group=f"near-home-{i//2}")))
            manifest = folder/"pairs.jsonl"
            manifest.write_text("\n".join(pairs))
            rows = field_rows(prepare(manifest, folder/"field"))
            def old(image):
                return [dict(sign, score=.9), dict(cone, score=.9)], None
            data = compare(rows, old, lambda image: ([], None))
            self.assertEqual((data["frames"], data["groups"]), (3, 2))
            self.assertNotIn("trash can", data["adaptive"])
            self.assertEqual(data["adaptive"]["storefront"], {"tp": 1, "fp": 0, "fn": 0})
            self.assertEqual(data["adaptive"]["traffic cone"]["fp"], 1)
            self.assertEqual(data["street13"]["storefront"]["fn"], 1)
            for secret in (temp, "photo0.png", "near-home", "g000001", "digest", "box"):
                self.assertNotIn(secret, json.dumps(data))

    def test_paired_small_cones_use_original_target_identity(self):
        with tempfile.TemporaryDirectory() as temp:
            path = Path(temp)/"cones.png"
            Image.new("RGB", (200, 100)).save(path)
            label = "traffic cone"
            # Exactly 8 percent belongs to the large group.
            targets = [dict(label=label, box=[x, .25, w, .2])
                       for x, w in ((0., .08), (.2, .04), (.4, .04), (.6, .03))]
            row = dict(path=path, group="street", fold="test", external_test=True,
                       reviewed=[label], boxes=targets)
            def detect(*ids):
                return lambda image: ([dict(targets[i], score=.95) for i in ids], None)
            data = compare([row], detect(0, 1, 1), detect(0, 2))
            self.assertEqual(data["paired"][label]["all"],
                             dict(both=1, adaptive_only=1, street13_only=1, missed_both=1))
            self.assertEqual(data["paired"][label]["small"],
                             dict(both=0, adaptive_only=1, street13_only=1, missed_both=1))
            self.assertEqual(data["adaptive"][label], dict(tp=2, fp=1, fn=2))
            self.assertEqual(data["street13"][label], dict(tp=2, fp=0, fn=2))

    def test_street14_shares_one_scan_per_photo_and_counts_retained_labels(self):
        with tempfile.TemporaryDirectory() as temp:
            folder = Path(temp)
            label = "traffic cone"
            boxes = [dict(label=label, box=[x, .3, .04, .2]) for x in (.1, .3, .5)]
            pairs = []
            for i, truth in enumerate((boxes, [])):
                Image.new("RGB", (64, 48), (i, 0, 0)).save(folder/f"private{i}.png")
                labels = dict(version=1, reviewed=[label], boxes=truth)
                (folder/f"label{i}.json").write_text(json.dumps(labels))
                pairs.append(dict(path=f"private{i}.png", annotations=f"label{i}.json", group="private"))
            manifest = folder/"pairs.jsonl"
            manifest.write_text("\n".join(map(json.dumps, pairs)))
            path = prepare(manifest, folder/"field")
            a, b = [dict(x, score=.9) for x in boxes[:2]]
            fp = dict(label=label, box=[.7, .2, .04, .2], score=.8)
            # First photo has two hits and one false marker. The second is a
            # reviewed negative. Filtering removes one hit and both false markers.
            outputs = [([a, b, fp], (.25, .3, .5), [[1], [-1], [-1]]), ([fp], None, [[-1]])]
            rules = {label: dict(bias=0, weights=[1], cut=0)}
            with (patch.dict(sys.modules, {"street15_policy": None}),
                  patch("field_eval.model", return_value=(b"data", {})) as load,
                  patch("field_eval.detector") as detector,
                  patch("street14_policy.parameters", return_value=rules) as parameters,
                  patch("street14_policy.scan", side_effect=outputs) as scan):
                data = evaluate(path, street14=True)
            load.assert_called_once_with(ROOT/"demo"/"street13-weights.mjs")
            detector.assert_called_once_with(b"data", {})
            parameters.assert_called_once_with()
            self.assertEqual(scan.call_count, 2)
            self.assertNotIn("adaptive", data)
            self.assertEqual(data["street13"][label], dict(tp=2, fp=2, fn=1))
            self.assertEqual(data["street14"][label], dict(tp=1, fp=0, fn=2))
            for key in ("all", "small"):
                self.assertEqual(data["paired"][label][key],
                                 dict(both=1, street13_only=1, street14_only=0, missed_both=1))
            self.assertEqual(data["reviewed_frames"][label], 2)
            for secret in (temp, "private", "g000001", "box", "adaptive_only"):
                self.assertNotIn(secret, json.dumps(data))

    def test_street15_reuses_verifier_and_reports_only_14_and_15(self):
        with tempfile.TemporaryDirectory() as temp:
            label = "traffic cone"
            boxes = [dict(label=label, box=[x, .2, .05, .16]) for x in (.1, .3, .5)]
            rows = []
            for i, truth in enumerate((boxes, [])):
                path = Path(temp)/f"private-{i}.png"
                Image.new("RGB", (64, 48), (i, 0, 0)).save(path)
                rows.append(dict(path=path, group="sensitive", fold="test", external_test=True,
                                 reviewed=[label], boxes=truth))
            a, b, c = [dict(box, score=.9) for box in boxes]
            other = dict(c, label="entrance")
            verifier, rules = object(), object()
            api = Mock()
            api.load_verifier.return_value = verifier
            # The first image swaps a detection. The reviewed negative loses
            # two false alarms. Neither base output nor unreviewed doors count.
            api.compare.side_effect = [
                ([a, b, c], [a, b], [a, c, other], (.25, .3, .5)),
                ([], [a, b], [other], None),
            ]
            with (patch.dict(sys.modules, {"street15_policy": api}),
                  patch("field_eval.field_rows", return_value=rows),
                  patch("field_eval.model", return_value=(b"data", {})) as load,
                  patch("field_eval.detector") as detector,
                  patch("street14_policy.parameters", return_value=rules) as parameters):
                data = evaluate(Path(temp)/"data.jsonl", street15=True)
            load.assert_called_once_with(ROOT/"demo"/"street13-weights.mjs")
            detector.assert_called_once_with(b"data", {})
            parameters.assert_called_once_with()
            api.load_verifier.assert_called_once_with()
            self.assertEqual(api.compare.call_count, 2)
            for call in api.compare.call_args_list:
                self.assertEqual(call.args[1:], (detector.return_value, rules, verifier))
                self.assertFalse(call.kwargs.get("strict", False))
            self.assertEqual(data["street14"], {label: dict(tp=2, fp=2, fn=1)})
            self.assertEqual(data["street15"], {label: dict(tp=2, fp=0, fn=1)})
            for key in ("all", "small"):
                self.assertEqual(data["paired"][label][key],
                                 dict(both=1, street14_only=1, street15_only=1, missed_both=0))
            for secret in (temp, "private", "sensitive", "street13", "adaptive", "box", "_ids"):
                self.assertNotIn(secret, json.dumps(data))

    def test_strict15_selects_strict_policy_and_uses_distinct_report_keys(self):
        with tempfile.TemporaryDirectory() as temp:
            path = Path(temp)/"cones.png"
            Image.new("RGB", (64, 48)).save(path)
            label = "traffic cone"
            boxes = [dict(label=label, box=[x, .2, .05, .16]) for x in (.1, .3)]
            row = dict(path=path, group="private", fold="test", external_test=True,
                       reviewed=[label], boxes=boxes)
            a, b = [dict(box, score=.9) for box in boxes]
            api = Mock()
            api.compare.return_value = ([], [a, a], [a, b], None)
            with (patch.dict(sys.modules, {"street15_policy": api}),
                  patch("field_eval.field_rows", return_value=[row]),
                  patch("field_eval.model", return_value=(b"data", {})),
                  patch("field_eval.detector"), patch("street14_policy.parameters")):
                data = evaluate(Path(temp)/"data.jsonl", strict15=True)
            api.load_verifier.assert_called_once_with()
            api.compare.assert_called_once()
            self.assertIs(api.compare.call_args.kwargs["strict"], True)
            self.assertEqual(data["street14"][label], dict(tp=1, fp=1, fn=1))
            self.assertEqual(data["strict15"][label], dict(tp=2, fp=0, fn=0))
            self.assertEqual(data["paired"][label]["small"],
                             dict(both=1, street14_only=0, strict15_only=1, missed_both=0))
            self.assertNotIn("street15", json.dumps(data))

    def test_pair_selection_is_exclusive_before_opening_files(self):
        for left, right in (("street14", "street15"), ("street14", "strict15"), ("street15", "strict15")):
            with self.assertRaisesRegex(ValueError, "comparison pair"):
                evaluate(None, **{left: True, right: True})

    def test_empty_or_training_set_rejected(self):
        for rows in ([], [{"fold": "train", "external_test": True}], [{"fold": "test"}]):
            with self.assertRaises(ValueError):
                compare(rows, None, None)


if __name__ == "__main__":
    unittest.main()
