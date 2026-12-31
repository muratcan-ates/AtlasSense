"""Check the release evidence against the shipped policy, without media downloads."""
from hashlib import sha256
import json
from math import prod
from pathlib import Path
import sys
import unittest

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT/"ml"))
from video16 import REFERENCE_SHA, expected, reference


def read(name):
    return json.loads((ROOT/"ml"/(name+".json")).read_text(encoding="utf8"))


class TemporalReports(unittest.TestCase):
    def test_frozen_module_and_training(self):
        selection = read("cone16-selection")
        module = (ROOT/"demo/cone16-rule.mjs").read_bytes()
        self.assertEqual(selection["sha256"], sha256(module).hexdigest())
        self.assertEqual(selection["bytes"], len(module))
        self.assertEqual(json.loads(module.decode().removeprefix("export const coneRule=")), selection["policy"])
        self.assertEqual(len(selection["features"]), len(selection["policy"]["weights"]))
        self.assertTrue(0 < selection["eligible"] <= prod(map(len, selection["search"].values())))
        sources = [clip for clip in reference() if clip["fold"] == "train"]
        hashes = [row["rgb"] for clip in sources for row in expected(clip)]
        self.assertEqual(len(hashes), selection["video_frames"])
        self.assertEqual(selection["video_train_rgb_sha256"], sha256("".join(hashes).encode("ascii")).hexdigest())
        self.assertEqual(selection["train_sha256"], read("cone15-training")["train_sha256"])
        val = read("cone16-validation")
        self.assertEqual(val["data_sha256"], selection["validation_sha256"])
        for name in ("gate15", "gate16"):
            for key in ("seen", "tp", "fp"):
                self.assertEqual(selection[name][0][key], val["validation"][name][key])

    def check_group(self, group):
        for a, b in (("raw","gate15"), ("raw","gate16"), ("gate15","gate16")):
            before, after, delta = group[a], group[b], group[b+"_vs_"+a]
            self.assertEqual(before["seen"], delta["kept"]+delta["lost"])
            self.assertEqual(after["seen"], delta["kept"]+delta["gained"])
            self.assertEqual(before["fp"]-after["fp"], delta["fp_reduction"])
            self.assertEqual(before["tp"]+before["fn"], after["tp"]+after["fn"])
            for block, key in (("frame","tp"), ("small_frame","small_tp")):
                pair = delta[block]
                self.assertEqual(before[key], pair["kept"]+pair["lost"])
                self.assertEqual(after[key], pair["kept"]+pair["gained"])
            for event in ("lost", "gained"):
                self.assertEqual(delta[event], len(delta[event+"_ids"]))
        self.assertLessEqual(group["gate16"]["seen"], group["unique_targets"])

    def test_synthetic_replay_and_matching(self):
        for profile in ("cone16", "strict16"):
            data = read(profile+"-test")
            self.assertEqual(data["rule_sha256"], read("cone16-selection")["sha256"])
            for key in ("test", "rod", "commons_positive", "commons_negative"):
                self.check_group(data[key])
            self.assertTrue(data["test"]["reproduced_v015"])
            self.assertEqual(data["commons_negative"]["unique_targets"], 0)

    def test_real_videos_use_same_order_labels_and_denominators(self):
        rows = [row for clip in reference() if clip["fold"]=="test" for row in expected(clip)]
        boxes = [b for r in rows for b in r["boxes"]]
        tracks = {(r["sequence"], b["track_id"]) for r in rows for b in r["boxes"]}
        browser = read("cone16-browser")
        for engine, profile in (("cone16-video","video"), ("strict16-video","video"),
                                ("cone16-browser","street15"), ("cone16-browser","strict15")):
            doc = read(engine)
            group = doc[profile]
            self.assertEqual(doc["rule_sha256"], read("cone16-selection")["sha256"])
            self.assertEqual(doc["video16_sha256"], REFERENCE_SHA)
            self.assertEqual(doc["timestamps_ms"], browser["timestamps_ms"])
            self.assertEqual(doc["split"], "video")
            self.assertEqual(len(rows), group["frames"])
            self.assertEqual(len(tracks), group["unique_targets"])
            self.assertEqual([s["clip"] for s in group["clips"]],
                             list(dict.fromkeys(r["sequence"] for r in rows)))
            self.check_group(group)
            for mode in ("raw","gate15","gate16"):
                count = group[mode]
                self.assertEqual(len(boxes), count["tp"]+count["fn"])
                self.assertEqual(sum(min(b["box"][2:]) < .08 for b in boxes),
                                 count["small_tp"]+count["small_fn"])
                for key in ("seen", "tp", "fp", "small_tp"):
                    self.assertEqual(count[key], sum(clip[mode][key] for clip in group["clips"]))


if __name__ == "__main__":
    unittest.main()
