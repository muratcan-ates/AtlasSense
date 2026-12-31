"""Repeat the v0.15 verifier and policy selection using only reviewed validation cones.

Supply the standard and extended modules from ml/cone15_train.py. Chromium
resizes the canvas group locally. All three groups use the same CPU detector.
"""
import argparse
from base64 import b64decode
from hashlib import sha256
from io import BytesIO
from itertools import product
import json
import os
from pathlib import Path

import numpy as np
from PIL import Image
from playwright.sync_api import sync_playwright

from mobile_benchmark import DEMO, HERE, asset_routes, offline_page
from mobile_browser_eval import PREDICT
from cone15 import load_verifier
from distill_eval import hits
from features import crop_boxes
from metrics import reviewed
from mobile_eval import signature
from street13_eval import detector, groups, model, save
from street14_policy import parameters
from street15_candidates import CONE, FLOOR, MAX_EXTRA, scan
from street15_policy import evidence, select

VAL_SHA = "08c0ea36077f75b20c07a1dc4be60b7524af9d06ca8f7c0b6c45476d7eb9e459"
SEARCH = dict(veto=[-2.5, -3.5, -5], restore=[.5, 1, 1.5, 2], add=[1.5, 2, 2.5, 3],
              adjust=[0, .25, .5, .75, 1], refine=[0, .25, .5])

# Training metadata for the two frozen runs. No fitting happens in this script.
RUNS = {"20": dict(seed=1515, epochs=20, patches=13493, views=663),
        "125": dict(seed=1516, epochs=25, patches=25112, views=1326)}

RESIZE = """()=>{window.detector={detect:frame=>{
  const canvas=document.createElement('canvas')
  canvas.width=canvas.height=256
  const ctx=canvas.getContext('2d',{willReadFrequently:true})
  ctx.imageSmoothingQuality='high'
  const {width:w,height:h}=frame
  return [[0,0,1],[0,.3,.5],[.25,.3,.5],[.5,.3,.5]].map(([u,v,s])=>{
    ctx.drawImage(frame,u*w,v*h,s*w,s*h,0,0,256,256)
    return canvas.toDataURL()
  })
}}}"""


def validation_rows(args):
    sets, _ = groups(args, validation=True)
    rows = [r for group in sets.values() for r in group if CONE in reviewed(r)]
    if (len(rows) != 49 or signature(rows) != VAL_SHA
            or any(r["fold"] != "val" or r.get("external_test") for r in rows)):
        raise ValueError("Expected the pinned 49 validation photos reviewed for cones")
    # Perturbations draw random numbers in image order.
    return sorted(rows, key=lambda row: row["key"])


def proposals(image, labels, infer, rules):
    rgb, items, mask, extra, _ = scan(image, infer, rules)
    base = [p for p in items if p["label"] == CONE]
    kept = [bool(k) for p, k in zip(items, mask, strict=True) if p["label"] == CONE]
    truth = [obj["box"] for obj in labels if obj["label"] == CONE]
    h13 = hits(truth, base)
    h14 = hits(truth, [p for p, k in zip(base, kept, strict=True) if k])
    return rgb, base, kept, extra, truth, h13, h14


def native_groups(rows, infer, rules):
    rng = np.random.default_rng(1520)
    native, perturbed = [], []
    for row in rows:
        with Image.open(row["path"]) as source:
            image = source.convert("RGB")
        native.append(proposals(image, row["boxes"], infer, rules))
        w, h = image.size
        for k in range(4):
            s = rng.uniform(.74, 1.)
            a, b = rng.uniform(0, 1-s, 2)
            gain = rng.uniform(.7, 1.24)
            labels = crop_boxes(row["boxes"], (a, b, s, s), k % 2)
            tile = image.resize(image.size, Image.Resampling.BILINEAR, box=(a*w, b*h, (a+s)*w, (b+s)*h))
            if k % 2:
                tile = tile.transpose(Image.Transpose.FLIP_LEFT_RIGHT)
            perturbed.append(proposals(tile.point(lambda v: v*gain), labels, infer, rules))
    return native, perturbed


def canvas_group(rows, infer, rules, ort):
    def decode(url):
        with Image.open(BytesIO(b64decode(url.split(",", 1)[1], validate=True))) as src:
            return src.convert("RGB")

    frames = []
    files = asset_routes(ort, rows)
    with sync_playwright() as runner:
        browser = runner.chromium.launch(executable_path=os.getenv("CHROMIUM"),
                                         args=["--disable-gpu", "--disable-dev-shm-usage"])
        try:
            with offline_page(browser, files, None) as page:
                page.evaluate(RESIZE)
                for i, row in enumerate(rows):
                    images = page.evaluate(PREDICT, i)

                    def read(image, box=None, *, return_raw):
                        if box is not None:
                            image = decode(images[1+round(box[0]/64)])
                        return infer(image, return_raw=return_raw)

                    frames.append(proposals(decode(images[0]), row["boxes"], read, rules))
        finally:
            browser.close()
    return frames


def baseline(frames):
    tp = sum(len(h14) for *_, h14 in frames)
    return [tp, sum(sum(item[2]) for item in frames)-tp]


def prepare(frames, verifier):
    result = []
    for rgb, base, kept, extra, truth, h13, h14 in frames:
        boxes = [p["box"] for p in base+extra if min(p["box"][2:]) < .08]
        result.append((base, kept, extra, evidence(rgb, boxes, verifier), truth, h13, h14))
    return result


def summary(frames, policy, fp_limit):
    tp = fp = lost13 = small = 0
    for base, kept, extra, outputs, truth, h13, h14 in frames:
        found = select(base, kept, extra, outputs, policy)
        matched = hits(truth, found)
        fp += len(found)-len(matched)
        # Neither a lost annotation nor an accumulated FP can disappear later.
        if h14-matched or fp >= fp_limit:
            return None
        tp += len(matched)
        lost13 += len(h13-matched)
        small += sum(min(truth[i][2:]) < .08 for i in matched)
    return [tp, fp, lost13, 0, int(small)]


def search(sets, limits, module):
    verifier = load_verifier(module)
    prepared = [prepare(frames, verifier) for frames in sets]
    eligible = []
    for values in product(*SEARCH.values()):
        policy = dict(zip(SEARCH, values, strict=True))
        results = []
        for group, (_, limit) in zip(prepared, limits, strict=True):
            score = summary(group, policy, limit)
            if score is None:
                break
            results.append(score)
        else:
            native, stress, _ = results
            rank = 3*(native[0]-1.5*native[1])+(stress[0]-1.5*stress[1])
            # Lexicographically larger grid values win ties, as in the sweep.
            eligible.append([rank, list(map(float, values)), *results])
    return dict(eligible=len(eligible), best=max(eligible, default=None))


def run(args):
    dest = args.output.resolve()
    paths = {"20": args.standard, "125": args.extended}
    if (HERE/"work" not in dest.parents or dest.suffix != ".json"
            or dest in {p.resolve() for p in paths.values()}):
        raise ValueError("Use a distinct JSON output under ml/work")
    if args.standard.read_bytes() == args.extended.read_bytes():
        raise ValueError("Two distinct trained modules are required")
    rows = validation_rows(args)
    blob, meta = model(DEMO/"street13-weights.mjs")
    rules = parameters()
    frozen = json.loads((HERE/"street14-selection.json").read_text(encoding="utf-8"))
    if meta != frozen["model"] or rules != frozen["filter"]:
        raise ValueError("Changed detector or baseline filter")
    infer = detector(blob, meta)
    sets = [*native_groups(rows, infer, rules), canvas_group(rows, infer, rules, args.ort)]
    if list(map(len, sets)) != [49, 196, 49]:
        raise ValueError("Incomplete validation groups")
    limits = [baseline(group) for group in sets]
    runs = {}
    for name, path in paths.items():
        runs[name] = dict(**RUNS[name], **search(sets, limits, path))
        print(name, runs[name], flush=True)
    candidates = [name for name, data in runs.items() if data["eligible"]]
    if not candidates:
        raise ValueError("No policy preserves every v0.14 match while reducing FP in all three groups")
    winner = max(candidates, key=lambda name: runs[name]["best"])
    module = paths[winner].read_bytes()
    values = runs[winner]["best"][1]
    policy = dict(floor=FLOOR, limit=MAX_EXTRA)
    for key, value in zip(SEARCH, values, strict=True):
        policy[key] = SEARCH[key][SEARCH[key].index(value)]
    report = dict(
        sha256=sha256(module).hexdigest(), bytes=len(module), policy=policy,
        review="Only 49 validation photos reviewed for cones. Same sources in three views, no test images.",
        val_sha256=VAL_SHA, search=SEARCH,
        selection="No v0.14 hit lost and strictly fewer false positives in every validation group. "
                  "Maximize 3*(TP - 1.5*FP) on originals plus (TP - 1.5*FP) on 196 perturbations.",
        best_format=["objective", "policy in grid order", "native", "perturbed", "canvas resize with CPU inference"],
        metrics=["tp", "fp", "lost_vs_13", "lost_vs_14", "small_tp"], baseline14_tp_fp=limits, runs=runs)
    save(dest, report)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    for key in ("standard", "extended", "objects", "facades", "turkiye", "ort", "output"):
        parser.add_argument("--"+key, type=Path, required=True)
    run(parser.parse_args())
