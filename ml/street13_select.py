"""Calibrate complete street scans on the pinned validation folds, never on test images."""
import argparse
from collections import defaultdict
import json
from pathlib import Path
import re
from types import SimpleNamespace

from PIL import Image

from adaptive_eval import propose, refine
from cone_eval import project
from distill_eval import model
from features import LABELS
from metrics import counts, match
from mobile_eval import complete
from mobile_metrics import decode, f1
from street13_eval import detector, groups
from street13_policy import landmarks

# Fixed before evaluation. The Turkish validation split contains just five
# images. Score it separately and give it a bounded role in selection.
BUDGET = (16, 10, 40, 10)
SIDES = (256, 320, 384)
HINTS = (.50, .60)
FLOOR = [.60]*4


def measure(rows, predictions, label, cut=0):
    return complete(counts(match(rows, predictions, label), cut))


def rank(index, main, turkey):
    if not main["tp"] or main["fp"] > BUDGET[index]:
        return -1
    if index == 0:
        small = 2*main["small_tp"]/max(1, main["small_targets"]+main["predictions"])
        return .5*(f1(main)+small)
    if index == 1:
        return f1(main)
    return .9*f1(main)+.1*f1(turkey)


def collect(rows, infer, grid):
    full, proposals = [], defaultdict(list)
    for r in rows:
        if r["fold"] != "val":
            raise ValueError("Only validation views may be used for calibration")
        with Image.open(r["path"]) as original:
            image = original.convert("RGB")
        raw = infer(image, return_raw=True)
        full.append(raw)
        w, h = image.size
        seen = {None: []}
        for hint in HINTS:
            region = propose(raw, grid=grid, hint=hint)
            if region not in seen:
                u, v, s = region
                crop = infer(image, (w*u, h*v, w*(u+s), h*(v+s)), return_raw=True)
                seen[region] = list(project(decode(crop, FLOOR, grid), u, v, s))
            proposals[hint].append((region, seen[region]))
    return full, proposals


def options(rows, turkey, full, proposals, grid):
    frames = [decode(raw, FLOOR, grid) for raw in full]
    cones = [[p for p in frame if p["label"] == LABELS[0]] for frame in frames[:len(rows)]]
    for hint, extras in proposals.items():
        scanned = sum(crop is not None for crop, _ in extras)
        for q in range(64, 77, 2):
            cut = q/100
            base = [[p for p in frame if p["score"] >= cut] for frame in cones]
            for threshold in (.68, .72, .76):
                if threshold < cut:
                    continue
                config = dict(cuts=[cut, .6, .6, .6], threshold=threshold)
                pred = [refine(a, b, config) for a, (_, b) in zip(base, extras[:len(rows)], strict=True)]
                stats = measure(rows, pred, LABELS[0])
                yield 0, dict(hint=hint, threshold=threshold, scanned=scanned), cut, stats, None
    for index, filters in [(1, [{}]), (2, [dict(shop_min=n) for n in (0, .06, .08)]),
                           (3, [dict(votes=n) for n in (1, 2, 3)])]:
        label = LABELS[index]
        for setting in filters:
            config = dict(shop_min=0, votes=1) | setting
            pred = frames if index == 1 else [
                decode(raw, FLOOR, grid, accept=lambda *args: landmarks(*args, config)) for raw in full]
            main = match(rows, pred[:len(rows)], label)
            extra = match(turkey, pred[len(rows):], label)
            for q in range(60, 81, 2):
                cut = q/100
                yield index, setting, cut, complete(counts(main, cut)), complete(counts(extra, cut))


def calibrate(side, data, meta, sets):
    main, turkey = sets["validation"], sets["turkiye"]
    grid = side//8
    full, proposals = collect(main+turkey, detector(data, meta), grid)
    best = {}
    for i, config, cut, m, tr in options(main, turkey, full, proposals, grid):
        key = (rank(i, m, tr), -m["fp"], -config.get("scanned", 0), cut)
        if key[0] >= 0 and (i not in best or key > best[i][0]):
            best[i] = key, config, cut
    if len(best) != 4:
        raise ValueError("No operating point within validation budgets")
    config = dict(side=side, cuts=[best[i][2] for i in range(4)], budget=500)
    for _, params, _ in best.values():
        config.update(params)
    scanned = config.pop("scanned")
    # Re-evaluate the exact combined cuts and shared 20-box cap.
    results = []
    for raw, (_, extra) in zip(full, proposals[config["hint"]], strict=True):
        frame = decode(raw, config["cuts"], grid, accept=lambda *args: landmarks(*args, config))
        results.append(refine(frame, extra, config))
    summary = {label: measure(main, results[:len(main)], label) for label in LABELS}
    local = {label: measure(turkey, results[len(main):], label) for label in LABELS[2:]}
    quality = [rank(i, summary[l], local.get(l)) for i, l in enumerate(LABELS)]
    if min(quality) < 0:
        raise ValueError("Combined thresholds exceed validation budget")
    score = sum(w*q for w, q in zip((.3, .1, .3, .3), quality, strict=True))
    return dict(policy=config, objective=score, scanned=scanned, validation=summary, turkiye=local)


def select(args):
    from mobile_export import export
    sets, signatures = groups(args, True)
    run = json.loads((args.model/"selection.json").read_text(encoding="utf-8"))
    if "street_views" not in run or len(run["history"]) != run["epochs"]:
        raise ValueError("Expected a completed street training run")
    candidates = {}
    for side in SIDES:
        stem = args.work/f"street-{side}"
        settings = SimpleNamespace(side=side, objects=args.objects, facades=args.facades, backbone=args.backbone,
                                   model=args.model, weights=stem.with_suffix(".mjs"), report=stem.with_suffix(".json"))
        export(settings)
        data, meta = model(settings.weights)
        result = calibrate(side, data, meta, sets)
        candidates[side] = result
        print(side, result["policy"], result["objective"], flush=True)
    best = max(c["objective"] for c in candidates.values())
    chosen = min(k for k, c in candidates.items() if c["objective"] >= best-.005)
    policy = candidates[chosen]["policy"]
    stem = args.work/f"street-{chosen}"
    source = stem.with_suffix(".mjs").read_text(encoding="utf-8")
    source, n = re.subn(r"^export const mobileCuts=.*$", "export const mobileCuts="+json.dumps(policy["cuts"]),
                        source, flags=re.MULTILINE)
    if n != 1:
        raise ValueError("Expected one threshold declaration")
    args.weights.parent.mkdir(exist_ok=True, parents=True)
    args.weights.write_text(source, encoding="utf-8")
    metrics = json.loads(stem.with_suffix(".json").read_text(encoding="utf-8"))
    report = {k: metrics[k] for k in ("mean_export_error", "backbone_sha256", "backbone_parameters",
                                      "trained_parameters", "selection")}
    report.update(model=model(args.weights)[1], policy=policy, candidates=candidates, limits=BUDGET,
                  rule="Smallest side within 0.005 of best street validation objective", **signatures)
    args.report.parent.mkdir(exist_ok=True, parents=True)
    args.report.write_text(json.dumps(report, ensure_ascii=False, indent=2, allow_nan=False)+"\n", encoding="utf-8")
    print("Selected", policy, flush=True)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    for name in ("objects", "facades", "turkiye", "model", "backbone", "weights", "report", "work"):
        parser.add_argument("--"+name, type=Path, required=True)
    select(parser.parse_args())
