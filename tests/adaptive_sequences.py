"""Replay v0.12, --street13 or --street14 on identical simulated motion from held-out stills.

Use the unmodified JS frame gate. Count distinct annotated objects as well as
repeated frame-local detections. This is a still-image experiment without depth.
"""
import argparse
import json
from pathlib import Path
import subprocess

from PIL import Image

from obstacle_sequences import CROPS, INTERVAL_MS, ROOT, summarize
from adaptive_eval import POLICY, describe_crops
from compact_eval import external_rows
from cone_eval import detector
from distill_eval import model
from features import LABELS
from mobile_eval import HERE, TEST_SHA, held_out, signature
from street13_eval import baseline, detector as street_detector
from street13_policy import POLICY as STREET_POLICY, predict
from street14_policy import detect, parameters

REPLAY = """
import {readFileSync} from 'node:fs'
import {StreetTemporal} from './demo/street-temporal.mjs'
const {step,sequences}=JSON.parse(readFileSync(0,'utf8'))
const results=sequences.map(({width,height,frames})=>{
  const gate=new StreetTemporal({confirmObstacles:true})
  return frames.map((items,i)=>gate.update(items,{time:i*step,width,height}).items)
})
console.log(JSON.stringify(results))
"""


def simulate(row, infer, street_meta=None, rules=None):
    with Image.open(row["path"]) as im:
        image = im.convert("RGB")
    w, h = image.size
    scale = min(1, 640/max(w, h))
    a, b = (max(1, int(n*scale+.5)) for n in (w, h))
    frames, regions = [], []
    for x, y, dx, dy in CROPS:
        bounds = (x*w, y*h, min(w, (x+dx)*w), min(h, (y+dy)*h))
        still = image.resize((a, b), Image.Resampling.BILINEAR, box=bounds)
        if street_meta is None:
            items, region = baseline(still, infer)
        elif rules is not None:
            items, region = detect(still, infer, street_meta, rules)
        else:
            items, region = predict(still, infer, street_meta)
        regions.append(region)
        frames.append(items)
    return dict(width=a, height=b, frames=frames), regions


def run(args):
    dest = args.output.resolve()
    filtered_mode = getattr(args, "street14", False)
    street = filtered_mode or getattr(args, "street13", False)
    stem = "street14" if filtered_mode else ("street13" if street else "adaptive")
    expected = stem+"-sequences.json"
    if dest.parent == HERE and dest.name != expected:
        raise ValueError("Use a new path under ml/work")
    groups = held_out([args.objects, args.facades, args.turkiye, args.cones])
    groups["external"] = list(external_rows(args.external))
    if len({r["digest"] for group in groups.values() for r in group}) != sum(map(len, groups.values())):
        raise ValueError("Repeated image")
    external_sha = signature(groups["external"])
    if external_sha != json.loads((HERE/"cone-test.json").read_text())["external_sha256"]:
        raise ValueError("External split changed")
    archive = json.loads((HERE/"temporal-obstacles.json").read_text())
    if (archive["test_sha256"] != TEST_SHA["LVIS v1"] or archive["interval_ms"] != INTERVAL_MS
            or archive["pan_zoom_crops_xywh"] != [list(c) for c in CROPS]):
        raise ValueError("v0.11 protocol differs")
    if street:
        previous = json.loads((HERE/"adaptive-sequences.json").read_text(encoding="utf-8"))
        if (previous["test_sha256"] != TEST_SHA or previous["external_sha256"] != external_sha
                or previous["pan_zoom_crops_xywh"] != archive["pan_zoom_crops_xywh"]
                or previous["interval_ms"] != INTERVAL_MS or previous["policy"] != POLICY):
            raise ValueError("v0.12 sequence protocol differs")
        blob, meta = model(ROOT/"demo/street13-weights.mjs")
        if meta["onnx_sha256"] == previous["model"]["onnx_sha256"]:
            raise ValueError("Expected a distinct trained graph")
        infer = street_detector(blob, meta)
    else:
        infer, meta = detector()
    report = dict(
        scope="Five views of each held-out still. No real motion, speed budget, base detector, depth, AR or map.",
        input="Bilinear resize to at most 640 px on the long edge, then ONNX size.",
        gate="Shipped JS. Storefront repetition and optional weak small obstacle confirmation. No entrance gate.",
        metric="Per-frame IoU >= 0.5, reviewed labels. Seen counts each original annotation at most once per still.",
        tracks="Lost, gained and first_hit_delayed compare filtered with raw, not different models.",
        test_sha256=TEST_SHA, external_sha256=external_sha,
        interval_ms=INTERVAL_MS, pan_zoom_crops_xywh=CROPS, model=meta, policy=STREET_POLICY if street else POLICY)
    rules = parameters() if filtered_mode else None
    if rules is not None:
        fit = json.loads((HERE/"street14-selection.json").read_text(encoding="utf-8"))
        if fit["model"] != meta or fit["filter"] != rules:
            raise ValueError("Changed filter or graph")
        report["filter"] = rules
    for name, rows in groups.items():
        frames, areas = zip(*(simulate(row, infer, meta if street else None, rules) for row in rows))
        stream = json.dumps(dict(step=INTERVAL_MS, sequences=frames))
        filtered = json.loads(subprocess.check_output(
            ["node", "--input-type=module", "-e", REPLAY], cwd=ROOT, text=True, input=stream))
        results = {label: summarize(rows, frames, filtered, label, CROPS) for label in LABELS}
        scores = {label: data for label, data in results.items() if data["stills"]}
        report[name] = dict(stills=len(rows), crops=describe_crops([area for seq in areas for area in seq]),
                            pan_zoom=scores)
        print(name, {k: (r["raw"]["seen"], r["filtered"]["seen"]) for k, r in scores.items()}, flush=True)
    dest.parent.mkdir(parents=True, exist_ok=True)
    dest.write_text(json.dumps(report, ensure_ascii=False, indent=2)+"\n", encoding="utf-8")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    for key in ("objects", "facades", "turkiye", "cones", "external", "output"):
        parser.add_argument("--"+key, type=Path, required=True)
    modes = parser.add_mutually_exclusive_group()
    modes.add_argument("--street14", action="store_true", help="Filter v0.13 predictions before the temporal gate")
    modes.add_argument("--street13", action="store_true", help="Use the v0.13 graph and photo policy")
    run(parser.parse_args())
