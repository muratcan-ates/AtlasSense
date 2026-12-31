"""Replay v0.12 on simulated movement and compare against the same v0.11 sequences.

Use the unmodified JS frame gate. Count distinct annotated objects as well as
repeated frame-local detections. This is a still-image experiment without depth.
"""
import argparse
import json
from pathlib import Path
import subprocess

from PIL import Image

from obstacle_sequences import CROPS, INTERVAL_MS, ROOT, summarize
from adaptive_eval import POLICY, describe_crops, keep_landmark, propose, refine
from compact_eval import external_rows
from cone_eval import detector, project
from features import LABELS
from mobile_eval import HERE, TEST_SHA, held_out
from mobile_metrics import decode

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


def simulate(row, infer):
    with Image.open(row["path"]) as im:
        image = im.convert("RGB")
    w, h = image.size
    scale = min(1, 640/max(w, h))
    a, b = (max(1, int(n*scale+.5)) for n in (w, h))
    frames, regions = [], []
    for x, y, dx, dy in CROPS:
        bounds = (x*w, y*h, min(w, (x+dx)*w), min(h, (y+dy)*h))
        still = image.resize((a, b), Image.Resampling.BILINEAR, box=bounds)
        raw = infer(still, return_raw=True)
        items = decode(raw, POLICY["cuts"], 48, accept=keep_landmark)
        region = propose(raw)
        regions.append(region)
        if region:
            u, v, s = region
            area = (u*a, v*b, (u+s)*a, (v+s)*b)
            items = refine(items, project(infer(still, area), u, v, s))
        frames.append(items)
    return dict(width=a, height=b, frames=frames), regions


def run(args):
    dest = args.output.resolve()
    if dest.parent == HERE and dest.name != "adaptive-sequences.json":
        raise ValueError("Use a new path under ml/work")
    groups = held_out([args.objects, args.facades, args.turkiye, args.cones])
    groups["external"] = list(external_rows(args.external))
    if len({r["digest"] for group in groups.values() for r in group}) != sum(map(len, groups.values())):
        raise ValueError("Repeated image")
    infer, meta = detector()
    archive = json.loads((HERE/"temporal-obstacles.json").read_text())
    if (archive["test_sha256"] != TEST_SHA["LVIS v1"] or archive["interval_ms"] != INTERVAL_MS
            or archive["pan_zoom_crops_xywh"] != [list(c) for c in CROPS]):
        raise ValueError("v0.11 protocol differs")
    report = dict(
        scope="Five views of each held-out still. No real motion, speed budget, base detector, depth, AR or map.",
        input="Bilinear resize to at most 640 px on the long edge, then ONNX size.",
        gate="Shipped JS. Storefront repetition and optional weak small obstacle confirmation. No entrance gate.",
        metric="Per-frame IoU >= 0.5, reviewed labels. Seen counts each original annotation at most once per still.",
        tracks="Lost, gained and first_hit_delayed compare filtered with raw, not different models.",
        test_sha256=TEST_SHA, external_sha256=json.loads((HERE/"cone-test.json").read_text())["external_sha256"],
        interval_ms=INTERVAL_MS, pan_zoom_crops_xywh=CROPS, model=meta, policy=POLICY)
    for name, rows in groups.items():
        frames, areas = zip(*(simulate(row, infer) for row in rows))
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
    run(parser.parse_args())
