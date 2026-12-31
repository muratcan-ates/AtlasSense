"""Re-run the original five-view replay on cone-reviewed scenes only.

Models see the same decoded frames. Compare *original* annotation identities
across releases before and after optional JS obstacle confirmation.
"""
from argparse import ArgumentParser
import json
from pathlib import Path
import subprocess

from PIL import Image

from adaptive_sequences import REPLAY
from obstacle_sequences import CROPS, INTERVAL_MS, ROOT, summarize
from adaptive_eval import describe_crops
from metrics import reviewed
from mobile_eval import HERE, TEST_SHA
from street13_eval import detector, save
from street15_eval import prepare
from street15_policy import CONE, compare, load_verifier


def replay(rows, infer, rules, verifier, profile):
    older, newer, areas = [], [], []
    for row in rows:
        with Image.open(row["path"]) as source:
            image = source.convert("RGB")
        w, h = image.size
        scale = min(1, 640/max(w, h))
        size = tuple(max(1, int(n*scale+.5)) for n in (w, h))
        a, b = [], []
        for x, y, dx, dy in CROPS:
            bounds = (x*w, y*h, min(w, (x+dx)*w), min(h, (y+dy)*h))
            still = image.resize(size, Image.Resampling.BILINEAR, box=bounds)
            _, base, new, area = compare(still, infer, rules, verifier, strict=profile == "strict15")
            a.append(base)
            b.append(new)
            areas.append(area)
        older.append(dict(width=size[0], height=size[1], frames=a))
        newer.append(dict(width=size[0], height=size[1], frames=b))
    stream = json.dumps(dict(step=INTERVAL_MS, sequences=older+newer))
    gated = json.loads(subprocess.check_output(
        ["node", "--input-type=module", "-e", REPLAY], cwd=ROOT, text=True, input=stream))
    left, right = gated[:len(rows)], gated[len(rows):]

    def across(before, after):
        paired = summarize(rows, [{"frames": f} for f in before], after, CONE, CROPS)
        return dict(kept=paired["raw"]["seen"]-paired["lost"], lost=paired["lost"],
                    gained=paired["gained"], later_first_hit=paired["first_hit_delayed"])

    return dict(crops=describe_crops(areas),
                street14=summarize(rows, older, left, CONE, CROPS),
                **{profile: summarize(rows, newer, right, CONE, CROPS)},
                paired_raw=across([s["frames"] for s in older], [s["frames"] for s in newer]),
                paired_filtered=across(left, right))


def run(args):
    dest = args.output.resolve()
    name = "strict15" if args.strict else "street15"
    if dest.parent == HERE and dest.name != name+"-sequences.json":
        raise ValueError("Use a fresh path under ml/work")
    args.output = HERE/(name+"-test.json")
    _, _, weights, sets, report = prepare(args, "test")
    saved = json.loads((HERE/"street14-sequences.json").read_text(encoding="utf-8"))
    if (saved["test_sha256"] != TEST_SHA or saved["interval_ms"] != INTERVAL_MS
            or saved["pan_zoom_crops_xywh"] != [list(c) for c in CROPS]):
        raise ValueError("Different motion protocol")
    report.update(interval_ms=INTERVAL_MS, pan_zoom_crops_xywh=CROPS,
                  scope="Five synthetic pan/zoom frames per cone-reviewed still. No real video, depth or AR.",
                  gate="StreetTemporal with optional weak small obstacle confirmation.",
                  paired_unit="Original labels matched at least once, v0.14 to v0.15. Per class IoU >= 0.5.")
    infer, verifier = detector(*weights), load_verifier()
    for key, name in (("test", "LVIS v1"), ("rod", "ROD v4")):
        rows = [r for r in sets[key] if CONE in reviewed(r)]
        result = replay(rows, infer, report["filter"], verifier, report["profile"])
        if result["street14"] != saved[name]["pan_zoom"][CONE]:
            raise ValueError("Previous replay was not reproduced")
        report[key] = result
        print(name, result["paired_raw"], result["paired_filtered"], flush=True)
    save(dest, report)


if __name__ == "__main__":
    parser = ArgumentParser(description=__doc__)
    for key in ("objects", "facades", "turkiye", "cones", "external", "extra", "output"):
        parser.add_argument("--"+key, type=Path, required=True)
    parser.add_argument("--strict", action="store_true")
    run(parser.parse_args())
