"""Storefront consistency on simulated crops of held-out stills, not video.

Python runs the pinned DINOv2 encoder. Node executes the shipped detail head,
live cutoffs and two-frame filter. Only aggregate counts are written to disk.
"""
import argparse
from hashlib import sha256
import json
from pathlib import Path
import subprocess
import sys

import numpy as np
from PIL import Image

from detail_data import rgb_view
from features import ENCODER, MEAN, STD, crop_boxes, read_rows
from metrics import counts, match, reviewed

ROOT = Path(__file__).resolve().parents[1]
LABEL = "storefront"
# Normalised left, top, width, height. The first frame is always uncropped.
CROPS = [(0., 0., 1., 1.), (.01, .005, .98, .98), (.02, .01, .965, .965),
         (.03, .015, .95, .95), (.04, .02, .94, .94)]
INTERVAL_MS = 500
NODE = """
import {readFileSync} from 'node:fs'
import {predictDetail,decodeDetail,unpackDetail} from './demo/detail-head.mjs'
import {detailWeights,liveCuts} from './demo/detail-weights.mjs'
import {StreetTemporal} from './demo/street-temporal.mjs'

const [width,height,step]=process.argv.slice(1).map(Number)
const data=readFileSync(0), n=256*384, stride=n*4+224*224*3
if(!data.length || data.length%stride)throw Error('Incomplete feature stream')
const model=unpackDetail(detailWeights), moving=[]
for(let pos=0;pos<data.length;pos+=stride){
  const features=new Float32Array(data.buffer,data.byteOffset+pos,n)
  const rgb=data.subarray(pos+n*4,pos+stride)
  moving.push(decodeDetail(predictDetail(model,features,rgb),liveCuts)
    .filter(d=>d.label==='storefront'))
}
function run(frames){
  const filter=new StreetTemporal()
  return frames.map((raw,i)=>{
    const {items}=filter.update(raw,{time:i*step,width,height})
    return {raw,filtered:items}
  })
}
console.log(JSON.stringify({stationary:run(moving.map(()=>moving[0])),pan_zoom:run(moving)}))
"""


def selected(rows):
    """Include storefront negatives. Do not search for high-scoring views."""
    pool = sorted([r for r in rows if r["fold"] == "test" and LABEL in reviewed(r)],
                  key=lambda r: r["key"])
    result = {}
    for source, size in (("Türkiye", 11), ("CMP Facade Database", 20)):
        subset = [r for r in pool if r["source"] == source][:size]
        if len(subset) != size:
            raise ValueError(f"Expected {size} test stills from {source}")
        result[source] = subset
    return result


def simulate(session, row):
    with Image.open(row["path"]) as opened:
        image = opened.convert("RGB")
    # A single photo's five views travel over a pipe, never through image files.
    payload = bytearray()
    for crop in CROPS:
        rgb = rgb_view(image, crop, False)
        x = ((rgb.astype("f")/255 - MEAN)/STD).transpose(2, 0, 1)[None].copy()
        state, = session.run(["last_hidden_state"], {"pixel_values": x})
        if state.shape != (1, 257, 384) or not np.isfinite(state).all():
            raise ValueError("Invalid encoder result")
        payload.extend(state[0, 1:].astype("<f4").tobytes())
        payload.extend(rgb.tobytes())
    args = ["node", "--input-type=module", "-e", NODE, *map(str, image.size), str(INTERVAL_MS)]
    results = json.loads(subprocess.check_output(args, cwd=ROOT, input=payload))
    sequence = {}
    for mode, crops in (("stationary", [CROPS[0]]*len(CROPS)), ("pan_zoom", CROPS)):
        sequence[mode] = [
            (dict(reviewed=[LABEL], boxes=crop_boxes(row["boxes"], crop, False)), detection)
            for crop, detection in zip(crops, results[mode], strict=True)
        ]
    return sequence


def compare(sequences):
    """Count frame-local matches. A repeated false alarm counts again each frame."""
    table = {}
    for mode in ("stationary", "pan_zoom"):
        table[mode] = {}
        for name, skip in (("all_frames", 0), ("after_first", 1)):
            pairs = [f for seq in sequences for f in seq[mode][skip:]]
            truth = [r for r, _ in pairs]
            output = {"frames": len(pairs)}
            for variant in ("raw", "filtered"):
                predictions = [p[variant] for _, p in pairs]
                result = counts(match(truth, predictions, LABEL), 0)
                output["targets"] = result["targets"]
                output[variant] = dict(tp=result["tp"], fp=result["predictions"]-result["tp"],
                                       precision=result["precision"], recall=result["recall"])
            table[mode][name] = output
    return table


def run(args):
    import onnxruntime as ort
    if sys.byteorder != "little" or sha256(args.encoder.read_bytes()).hexdigest() != ENCODER:
        raise ValueError("Expected a little-endian host and the pinned q8 DINOv2 encoder")
    options = ort.SessionOptions()
    options.intra_op_num_threads = 2
    options.inter_op_num_threads = 1
    session = ort.InferenceSession(str(args.encoder), options, providers=["CPUExecutionProvider"])
    sources = selected(read_rows([args.turkiye, args.facades]))
    report = dict(
        simulation="Repeated stills and synthetic crops. No recorded video or phone measurements.",
        metric="Per-frame storefront boxes, one-to-one IoU >= 0.50. Repeated boxes count per frame.",
        selection="First reviewed test stills by source/id, including negatives.",
        stationary="Repeat the original frame five times with a fresh filter for each still.",
        pan_zoom_crops_xywh=CROPS, interval_ms=INTERVAL_MS,
        sources={},
    )
    combined = []
    for source, rows in sources.items():
        series = [simulate(session, row) for row in rows]
        combined.extend(series)
        report["sources"][source] = dict(stills=len(rows), metrics=compare(series))
    report["combined"] = dict(stills=len(combined), metrics=compare(combined))
    args.output.parent.mkdir(parents=True, exist_ok=True)
    args.output.write_text(json.dumps(report, ensure_ascii=False, indent=2)+"\n", encoding="utf-8")
    print(json.dumps(report["combined"], indent=2))


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    for key in ("encoder", "turkiye", "facades", "output"):
        parser.add_argument("--"+key, type=Path, required=True)
    run(parser.parse_args())
