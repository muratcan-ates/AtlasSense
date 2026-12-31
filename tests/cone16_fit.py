"""Fit a small causal filter, using training videos and simulated camera motion.

Run from the repo root. Validation uses the same 49 annotated stills twice.
No argument accepts a held-out test group or a user-supplied prediction cache.
"""
from argparse import ArgumentParser
from hashlib import sha256
from itertools import product
import json
from pathlib import Path
import subprocess

from temporal16_eval import ROOT, predictor, save, synthetic, video_detector, video_sequences
from cone15_train import cone_rows, TRAIN_SHA
from metrics import iou
from street14_fit import fit
from video16 import development_rows

STRESS = [(.12, .08, .8, .8), (.135, .07, .8, .8), (.15, .06, .8, .8),
          (.165, .05, .8, .8), (.18, .04, .8, .8)]
SEARCH = dict(high=[.76, .78, .8], primary=[-4, -3, -2.5, -2, -1.5, -1],
              repeat=[-10, -4, -3, -2, -1, 0], secondary=[15, 4, 3, 2.5, 2])
FIELDS = ["score", "secondary", "log_area", "log_pixel_aspect", "shape_deviation", "edge",
          "bottom", "support", "direct", "gap", "object_logit", "alignment_logit"]
EXTRACT = """
import {readFileSync} from 'node:fs'
import {coneSignals,protectedCone} from './demo/cone-track.mjs'
import {StreetTemporal,coneRows} from './demo/street-temporal.mjs'
const all=JSON.parse(readFileSync(0,'utf8'))
const result=all.map(s=>{
  let past=[],older=[]
  const gate=new StreetTemporal({confirmObstacles:true})
  return s.frames.map(({items,truth,time},t)=>{
    if(t && time-s.frames[t-1].time!==500)throw Error('Expected half-second sampling')
    const actual=gate.update(items,{width:s.width,height:s.height,time}).items
    const rows=coneRows(items)
    const {votes,unused}=coneSignals(items,rows,past,older,s.width/s.height)
    older=unused
    past=rows.map(row=>row.box)
    return {truth,items:votes.map(({index,features,support,measured})=>({index,features,support,measured,
      protect:protectedCone(items[index]),old:actual.includes(items[index]),...items[index]})).sort((a,b)=>a.index-b.index)}
  })
})
console.log(JSON.stringify(result))
"""


def extract(data):
    return json.loads(subprocess.check_output(
        ["node", "--input-type=module", "-e", EXTRACT], cwd=ROOT, text=True, input=json.dumps(data)))


def associate(frame, accept):
    remaining = {t["id"]: t["box"] for t in frame["truth"]}
    for p in sorted(frame["items"], key=lambda x: -x["score"]):
        if not accept(p):
            continue
        v, j = max(((iou(p["box"], b), i) for i, b in remaining.items()), default=(0, -1))
        if v >= .5:
            del remaining[j]
        else:
            j = None
        yield p, j


def examples(data):
    return [(p["features"], int(j is not None)) for scene in data for f in scene
            for p, j in associate(f, lambda _: True) if p["measured"]]


def measure(data, accept):
    first, tp, fp = {}, 0, 0
    for si, seq in enumerate(data):
        for ti, frame in enumerate(seq):
            for _, j in associate(frame, accept):
                if j is None:
                    fp += 1
                else:
                    tp += 1
                    first.setdefault((si, j), ti)
    return first, tp, fp


def decision(p, high, primary, repeat, secondary):
    if p["protect"] or p["score"] >= high:
        return True
    if not p["measured"]:
        return p["score"] >= .72 or p["support"] >= .3
    threshold = primary if p["score"] >= .72 else secondary
    if p["support"] >= .3:
        threshold = min(threshold, repeat)
    elif p["support"] > 0:
        threshold = min(threshold, 0)
    return p["margin"] >= threshold


def calibrate(training, real, groups):
    synthetic_examples, video_examples = examples(extract(training)), examples(extract(real))
    samples = synthetic_examples + video_examples
    if not video_examples or not any(y for _, y in video_examples):
        raise ValueError("Expected labeled video observations")
    w, bias = fit(samples, len(FIELDS))
    groups = [extract(g) for g in groups]
    for data in groups:
        for scene in data:
            for frame in scene:
                for p in frame["items"]:
                    p["margin"] = bias + sum(x*y for x, y in zip(p["features"], w, strict=True))
    baseline = [measure(data, lambda p: p["old"]) for data in groups]
    eligible = []
    for cuts in product(*SEARCH.values()):
        result = []
        for data, (old, ot, of) in zip(groups, baseline, strict=True):
            first, tp, fp = measure(data, lambda p: decision(p, *cuts))
            if old.keys()-first.keys() or tp < ot or fp > of:
                break
            delayed = sum(first[i] > t for i, t in old.items())
            result.append(dict(seen=len(first), tp=tp, fp=fp, lost=0, delayed=delayed))
        else:
            value = sum(4*r["seen"] + r["tp"] - 2*r["fp"] - r["delayed"] for r in result)
            eligible.append((value, cuts, result))
    if not eligible:
        raise ValueError("No acceptable validation operating point")
    value, cuts, metrics = max(eligible)
    policy = dict(weights=w, bias=bias, **dict(zip(SEARCH, cuts, strict=True)))
    serialized = json.dumps(policy, separators=(",", ":"), allow_nan=False)
    module = ("export const coneRule="+serialized+"\n").encode("ascii")
    report = dict(policy=policy, features=FIELDS, sha256=sha256(module).hexdigest(),
                  bytes=len(module), train_sha256=TRAIN_SHA, train_sequences=len(training),
                  video_sequences=len(real), video_frames=sum(len(s["frames"]) for s in real),
                  video_examples=len(video_examples), video_hits=sum(y for _, y in video_examples),
                  examples=len(samples), hits=sum(y for _, y in samples),
                  loss="Ridge logistic regression, standardization, L2 12. See street14_fit.fit.",
                  sampling="500 ms. Matched cone detections, greedy IoU >= 0.50 per frame. Patch logits required.",
                  validation="49 validation photos, then the same scenes with dimming and lateral shift.",
                  stress_crops=STRESS, stress_gain=.8, search=SEARCH, eligible=len(eligible),
                  goal="Preserve every gate15 track, TP >= gate15, FP <= gate15 in each replay. "
                       "Maximize sum(4*seen + TP - 2*FP - delayed). Ties prefer lexicographically higher cuts.",
                  objective=value, gate15=[dict(seen=len(f), tp=t, fp=p) for f, t, p in baseline], gate16=metrics)
    return module, report


def run(args):
    if args.module.resolve() == args.output.resolve():
        raise ValueError("Choose separate paths for coefficients and report")
    weights, rules = video_detector("street15")
    predict = predictor(weights, rules)
    rows = cone_rows([args.objects, args.facades, args.turkiye])
    video = development_rows(args.development_video)
    training, real = synthetic(rows, predict), video_sequences(video, predict)
    from street13_eval import groups
    sets, signatures = groups(args, True)
    val = sets["validation"]
    normal = synthetic(val, predict)
    stress = synthetic(val, lambda image: predict(image.point(lambda v: .8*v)), crops=STRESS)
    if len(normal) != 49 or len(stress) != 49:
        raise ValueError("Incorrect validation split")
    module, report = calibrate(training, real, [normal, stress])
    report["validation_sha256"] = signatures["validation_sha256"]
    report["video_train_rgb_sha256"] = sha256("".join(row["rgb"] for row in video).encode("ascii")).hexdigest()
    args.module.parent.mkdir(parents=True, exist_ok=True)
    args.module.write_bytes(module)
    save(args.output, report)


if __name__ == "__main__":
    parser = ArgumentParser(description=__doc__)
    for name in ("objects", "facades", "turkiye", "development-video", "module", "output"):
        parser.add_argument("--"+name, type=Path, required=True)
    run(parser.parse_args())
