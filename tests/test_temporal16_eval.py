"""Deterministic checks for paired cone replay, without data downloads."""
from contextlib import redirect_stderr
from io import StringIO
from pathlib import Path
from tempfile import TemporaryDirectory
import unittest
from unittest.mock import patch

from PIL import Image

from temporal16_eval import (CONE, CROPS, assemble_video, associate, gate_inputs, parse_args, predictor,
                             replay, score, synthetic, verify_baseline, verify_context, video_score, video_sequences)


def cone(x=.2, width=.04, score=.92):
    return dict(label=CONE, score=score, box=[x, .25, width, .1])


def truth(index=1, x=.2):
    return dict(id=index, box=cone(x)["box"])


def frame(time, items, labels=None):
    return dict(time=time, items=items, truth=[truth()] if labels is None else labels)


def clip(*frames):
    return dict(width=256, height=144, frames=list(frames))


def outputs(gate15, gate16):
    return [dict(gate15=a, gate16=b) for a, b in zip(gate15, gate16, strict=True)]


class ReplayTests(unittest.TestCase):
    def test_greedy_matching_preserves_ties_and_splits_fp_size_by_prediction(self):
        # Two overlapping truth boxes tie, use the existing greedy matcher order.
        matched, fp = associate([truth(1), truth(5)], [cone(), cone(.7), cone(.8, .08)])
        self.assertEqual(matched, {5})
        self.assertEqual(len(fp), 2)
        s = clip(frame(0, [cone(), cone(), cone(.8, .08), dict(label="trash can", score=.8, box=cone()["box"])]))
        raw = score([s], [outputs([[]], [[]])])["raw"]
        self.assertEqual((raw["tp"], raw["fp"], raw["small_tp"], raw["small_fp"]), (1, 2, 1, 1))

    def test_distinct_tracks_per_clip_and_delayed_first_hits(self):
        a, b = cone(), cone(.4)
        labels = [truth(), truth(2,.4)]
        s = clip(frame(130, [a,b], labels), frame(420, [a,b], labels))
        first = outputs([[a,b],[a]], [[],[a]])
        second = outputs([[b],[]], [[a,b],[b]])
        result = score([s,s],[first,second])
        self.assertEqual(result["unique_targets"], 4)
        paired = result["gate16_vs_gate15"]
        self.assertEqual((paired["kept"],paired["lost"],paired["gained"]), (2,1,1))
        self.assertEqual(paired["lost_ids"], [(0,2)])
        self.assertEqual(paired["gained_ids"], [(1,1)])
        self.assertEqual((paired["later_first_hit"],paired["total_delay_ms"]), (1,290))
        self.assertEqual(paired["small_frame"], dict(kept=2,lost=2,gained=2))

    def test_interruptions_require_visible_target_and_false_alarm_runs_reset(self):
        a, fp = cone(), cone(.7)
        s = clip(frame(0,[a,fp]), frame(300,[fp]), frame(700,[a]),
                 frame(1100,[fp],[]), frame(1550,[a]), frame(2000,[fp]),
                 frame(2900,[fp,a]))
        result = score([s], [outputs([[]]*7, [[]]*7)])["raw"]
        self.assertEqual((result["interruptions"], result["interrupted_tracks"]), (1,1))
        self.assertEqual((result["frames_with_fp"], result["fp_runs"], result["longest_fp_run"]), (5,4,2))
        self.assertEqual(result["isolated_fp_frames"], 3)

    def test_deployed_js_resets_each_clip_and_receives_only_predictions(self):
        d = dict(cone(score=.64), coneEvidence=[3.4, .2])
        s = clip(frame(0,[d]), frame(500,[d]))
        data = gate_inputs([s])
        self.assertNotIn("truth", data[0]["frames"][0])
        self.assertEqual(data[0]["frames"][0]["items"][0]["coneEvidence"],[3.4,.2])
        result = score([s,s], replay([s,s]))
        self.assertEqual(result["gate15"]["tp"], 2)
        self.assertEqual(result["gate15_vs_raw"]["total_delay_ms"], 1000)
        self.assertEqual(result["gate15_vs_raw"]["lost"], 0)
        self.assertLessEqual(result["gate16"]["tp"],4)

    def test_real_video_order_scope_and_label_identity(self):
        def row(t):
            return dict(sequence="a", reviewed=[CONE], time_ms=t,
                        boxes=[dict(label=CONE, track_id=7, box=cone()["box"])])
        base = row(50)
        with TemporaryDirectory() as folder:
            path = Path(folder)/"frame.png"
            Image.new("RGB",(1280,720)).save(path)
            rows = [dict(r,path=path) for r in [base,row(400),dict(base,sequence="b")]]
            a, b = video_sequences(rows, lambda image: [cone()])
            self.assertEqual((a["width"], a["height"]), (640,360))
            self.assertEqual([f["time"] for f in a["frames"]], [50,400])
            self.assertEqual(b["frames"][0]["truth"], [truth(7)])
            result = video_score([a,b], [outputs([[],[]],[[],[]]),outputs([[]],[[]])])
            self.assertEqual([v["clip"] for v in result["clips"]], ["a","b"])
            self.assertEqual(sum(v["raw"]["seen"] for v in result["clips"]), result["raw"]["seen"])
        for bad in (row(0), row(50), dict(row(200), reviewed=[]), dict(row(200), boxes=base["boxes"]*2)):
            with self.assertRaises(ValueError):
                assemble_video([base,bad],[((160,90),[])]*2)
        with self.assertRaises(ValueError):
            assemble_video([base,row(90)],[((160,90),[]),((90,160),[])])

    def test_synthetic_uses_original_annotation_ids_after_crop(self):
        left = dict(label=CONE, box=[0,0,.01,.02])
        with TemporaryDirectory() as folder:
            path = Path(folder)/"frame.png"
            Image.new("RGB",(640,360)).save(path)
            row = dict(path=path, reviewed=[CONE], boxes=[left,cone()])
            s, = synthetic([row,dict(row,reviewed=[])], lambda image: [])
            self.assertEqual(len(s["frames"]),len(CROPS))
            self.assertEqual([t["id"] for t in s["frames"][-1]["truth"]], [1])

    def test_predictor_always_includes_patch_context(self):
        with (patch("temporal16_eval.detector",return_value="infer"),
              patch("temporal16_eval.load_verifier",return_value="verifier"),
              patch("temporal16_eval.compare",return_value=([],[],[cone()],None)) as compare):
            self.assertEqual(predictor(("a","b"),"rules",strict=True)("frame"), [cone()])
            compare.assert_called_once_with("frame","infer","rules","verifier",strict=True,context=True)

    def test_missing_context_is_detected_on_small_cones_only(self):
        large = cone(width=.08)
        valid = dict(cone(), coneEvidence=[3.2, -.5])
        self.assertEqual(verify_context([clip(frame(0, [large, valid]))]), 1)
        for invalid in (cone(), dict(valid, coneEvidence=[1]), dict(valid, coneEvidence=[2, float("nan")])):
            with self.assertRaises(ValueError):
                verify_context([clip(frame(0, [invalid]))])

    def test_archive_and_split_guards(self):
        s = clip(frame(0,[]))
        report = score([s],replay([s]))
        ref = dict(first=dict(tp=0,fp=0,fn=1),later=dict(tp=0,fp=0,fn=0),seen=0,scenes_with_fp=0)
        archive = dict(stills=1, unique_targets=1, raw=ref, filtered=ref,lost=0,gained=0,first_hit_delayed=0)
        verify_baseline(report, archive)
        with self.assertRaises(ValueError):
            verify_baseline(report, dict(archive,first_hit_delayed=1))
        with self.assertRaises(ValueError):
            score([s], [[]])
        for options in ("--validation --test", "--video foo --cache bar", "--test --traffic foo",
                        "--development-video foo --video bar", "--video foo --objects bar"):
            with self.assertRaises(SystemExit), redirect_stderr(StringIO()):
                parse_args([*options.split(),"--output","dest"])


if __name__ == "__main__":
    unittest.main()
