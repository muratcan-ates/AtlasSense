"""Replay three mobile modes and the ordinary-camera obstacle gate on LVIS.

From the repo root, after preparing the LVIS manifest and ONNX dependencies:
python tests/obstacle_sequences.py --objects ml/data/objects/data.jsonl \
    --output ml/work/temporal-obstacles.json
Only aggregate counts are written. The test stills are not video footage.
"""
import argparse
from collections import Counter
import json
from pathlib import Path
import subprocess
import sys

import numpy as np
import onnxruntime as ort
from PIL import Image

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT/"ml"))
from cone_eval import CUTS, THRESHOLD, WINDOW, merge, project
from distill_eval import hits, model
from features import crop_boxes, read_rows
from metrics import reviewed
from mobile_eval import TEST_SHA, input_side, signature
from mobile_metrics import decode
from sequence_eval import CROPS, INTERVAL_MS

CLASSES = ("traffic cone", "trash can")
NODE = """
import {readFileSync} from 'node:fs'
import {StreetTemporal} from './demo/street-temporal.mjs'
const {step,sequences}=JSON.parse(readFileSync(0,'utf8'))
const filtered=sequences.map(({width,height,frames})=>{
  const gate=new StreetTemporal({confirmObstacles:true}),baseline=new StreetTemporal()
  return frames.map((items,i)=>{
    const frame={time:i*step,width,height}
    const prior=baseline.update(items,frame).items
    if(items.length!==prior.length||prior.some((d,j)=>d!==items[j]))throw Error('Unexpected baseline')
    return gate.update(items,frame).items
  })
})
console.log(JSON.stringify(filtered))
"""


def simulate(row, session, thresholds, cones):
    with Image.open(row["path"]) as im:
        image = im.convert("RGB")
    w, h = image.size
    scale = min(1, 640/max(w, h))
    size = tuple(max(1, int(n*scale+.5)) for n in (w, h))
    side = input_side(session)
    grid = side//8
    def detect(still, area=None):
        scaled = still.resize((side, side), Image.Resampling.BILINEAR, box=area)
        raw, = session.run(["raw"], {"rgb": np.asarray(scaled, dtype=np.uint8)[None]})
        if raw.shape != (1, grid, grid, 4, 5) or not np.isfinite(raw).all():
            raise ValueError("Invalid ONNX output")
        return decode(raw[0], thresholds, grid)

    frames, focused = [], []
    for x, y, dx, dy in CROPS:
        bounds = (x*w, y*h, min(w, (x+dx)*w), min(h, (y+dy)*h))
        still = image.resize(size, Image.Resampling.BILINEAR, box=bounds)
        full = detect(still)
        frames.append([d for d in full if d["label"] in CLASSES])
        if cones:
            extra = []
            if "traffic cone" in reviewed(row):
                v, s = WINDOW
                for u in (0, 1-s):
                    area = (u*size[0], v*size[1], (u+s)*size[0], (v+s)*size[1])
                    extra.extend(project(detect(still, area), u, v, s))
            focused.append([d for d in merge(full, extra) if d["label"] in CLASSES])
    return (dict(width=size[0], height=size[1], frames=frames),
            dict(width=size[0], height=size[1], frames=focused))


def summarize(rows, sequences, filtered, label, crops):
    def empty():
        return Counter(tp=0, fp=0, fn=0)
    results = {key: dict(first=empty(), later=empty(), seen=0, scenes_with_fp=0)
               for key in ("raw", "filtered")}
    stills = targets = lost = delayed = gained = 0
    for row, sequence, after in zip(rows, sequences, filtered, strict=True):
        if label not in reviewed(row):
            continue
        stills += 1
        truth = [b for b in row["boxes"] if b["label"] == label]
        targets += len(truth)
        # Keep original annotation indices even if a crop removes a box.
        first = {"raw": {}, "filtered": {}}
        wrong = set()
        for t, (crop, raw, kept) in enumerate(zip(crops, sequence["frames"], after, strict=True)):
            ids, boxes = [], []
            for idx, b in enumerate(truth):
                visible = crop_boxes([b], crop, False)
                if visible:
                    ids.append(idx)
                    boxes.append(visible[0]["box"])
            for variant, predictions in (("raw", raw), ("filtered", kept)):
                candidates = [d for d in predictions if d["label"] == label]
                matched = hits(boxes, candidates)
                counts = results[variant]["later" if t else "first"]
                counts.update(tp=len(matched), fp=len(candidates)-len(matched), fn=len(ids)-len(matched))
                if len(candidates) > len(matched):
                    wrong.add(variant)
                for index in matched:
                    first[variant].setdefault(ids[index], t)
        for key in results:
            results[key]["seen"] += len(first[key])
            results[key]["scenes_with_fp"] += int(key in wrong)
        a, b = first["raw"], first["filtered"]
        lost += len(a.keys()-b.keys())
        gained += len(b.keys()-a.keys())
        delayed += sum(b[i] > a[i] for i in a.keys() & b.keys())
    return dict(stills=stills, unique_targets=targets, lost=lost, gained=gained,
                first_hit_delayed=delayed, **results)


def compare(rows, series, moving):
    crops = CROPS if moving else [CROPS[0]]*len(CROPS)
    sequences = series if moving else [dict(s, frames=[s["frames"][0]]*len(CROPS)) for s in series]
    stream = json.dumps(dict(step=INTERVAL_MS, sequences=sequences))
    filtered = json.loads(subprocess.check_output(
        ["node", "--input-type=module", "-e", NODE], cwd=ROOT, text=True, input=stream))
    return {label: summarize(rows, sequences, filtered, label, crops) for label in CLASSES}


def infer(rows, name):
    data, spec = model(ROOT/"demo"/(name+"-weights.mjs"))
    options = ort.SessionOptions()
    options.intra_op_num_threads = options.inter_op_num_threads = 1
    session = ort.InferenceSession(data, options, providers=["CPUExecutionProvider"])
    if input_side(session) != spec["side"]:
        raise ValueError("Wrong model input shape")
    base, focused = zip(*(simulate(row, session, spec["thresholds"], name == "mobile") for row in rows))
    yield name, spec, base
    if name == "mobile":
        yield "cones", dict(spec, cuts=CUTS, crop_threshold=THRESHOLD, window_y_size=WINDOW), focused


def run(args):
    rows = [r for r in read_rows([args.objects]) if r["source"] == "LVIS v1" and r["fold"] == "test"]
    digest = signature(rows)
    if digest != TEST_SHA["LVIS v1"]:
        raise ValueError("Expected the pinned LVIS test scenes and labels")
    report = dict(
        scope="LVIS test stills, synthetic motion. No video, depth, base model, camera or AR.",
        modes="Mobile 0.9, compact 0.10, cones 0.11. Both extra crops in cone-reviewed scenes, no speed budget.",
        input="Bilinear resize to at most 640 px on the long edge, then ONNX size.",
        gate="Opt-in setting. Score < 0.72 selected on separate LVIS validation sequences before testing.",
        comparison="Same ONNX detections before and after the deployed JS gate. Only reviewed classes.",
        metric="Per-frame one-to-one IoU >= 0.5. First = frame 1, later = frames 2–5 together.",
        tracks="Seen = unique original annotations matched at least once. Lost, gained and delayed compare these IDs.",
        visibility="Crop boxes if at least 55% of the original annotation is visible. Repeat frame 1 for stationary.",
        stills=len(rows), test_sha256=digest, interval_ms=INTERVAL_MS, pan_zoom_crops_xywh=CROPS)
    for name in ("mobile", "compact"):
        for mode, spec, series in infer(rows, name):
            report[mode] = dict(model=spec, stationary=compare(rows, series, False),
                                pan_zoom=compare(rows, series, True))
            print(mode, report[mode]["pan_zoom"], flush=True)
    args.output.parent.mkdir(exist_ok=True, parents=True)
    args.output.write_text(json.dumps(report, ensure_ascii=False, indent=2)+"\n", encoding="utf-8")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--objects", required=True, type=Path)
    parser.add_argument("--output", required=True, type=Path)
    run(parser.parse_args())
