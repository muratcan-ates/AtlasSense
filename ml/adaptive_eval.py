"""Reproduce v0.12 from frozen model outputs, including unlabelled-region scan cost."""
from argparse import ArgumentParser
from collections import Counter
import json
from math import log
from pathlib import Path

from PIL import Image

from compact_eval import external_rows
from cone_eval import CONE, WINDOW, compare_modes, detector, merge, project
from features import LABELS, read_rows
from metrics import iou
from mobile_eval import HERE, TEST_SHA, check_validation, held_out, signature
from mobile_metrics import decode

POLICY = dict(cuts=[.70, .72, .62, .60], hint=.60, threshold=.72, budget=500)
TR_VALIDATION = "52513077612f1638bd6fe7ece080b2249b4ce9b6c603c7fdc726cb98061e3f18"


def describe_crops(crops):
    frequencies = Counter(None if crop is None else tuple(crop) for crop in crops)
    summary = {key: frequencies[(x, *WINDOW)] for key, x in zip(("left", "middle", "right"), (0, .25, .5))}
    if sum(summary.values()) + frequencies[None] != len(crops):
        raise ValueError("Unexpected crop")
    return dict(skipped=frequencies[None], **summary)


def propose(raw, *, grid=48, hint=POLICY["hint"]):
    """Score three overlapping half-width regions. Prefer the centre on a tie."""
    if grid not in (32, 40, 48) or raw.shape != (grid, grid, 4, 5):
        raise ValueError("Unexpected grid")
    gate = log(hint/(1-hint))
    stripes = [0.] * 4
    for y in range(round(.3*grid), round(.8*grid)):
        for x in range(grid):
            stripes[4*x//grid] += max(0., float(raw[y, x, 0, 0])-gate)
    mass = [a+b for a, b in zip(stripes, stripes[1:])]
    best = max((1, 0, 2), key=mass.__getitem__)
    return (best/4, *WINDOW) if mass[best] else None


def keep_landmark(p, votes, grid):
    w, h = p["box"][2:]
    if p["label"] == "entrance":
        return votes >= min(3, .25*grid*grid*w*h)
    if p["label"] == "storefront":
        return min(w, h) >= .08 or p["score"] >= .70
    return True


def refine(full, extra, policy=POLICY):
    """Only adjust a full-frame cone once, preserving its score and identity."""
    extra = sorted((p for p in extra if p["score"] >= policy["threshold"]), key=lambda p: -p["score"])
    selected = merge(full, extra, policy["threshold"], policy["cuts"])
    used = set()
    for i, p in enumerate(full):
        if p["label"] != CONE:
            continue
        for k, q in enumerate(extra):
            if k in used or iou(p["box"], q["box"]) <= .35:
                continue
            box = [(x+y)/2 for x, y in zip(p["box"], q["box"], strict=True)]
            if not any(j != i and d["label"] == CONE and iou(d["box"], box) > .35
                       for j, d in enumerate(selected)):
                selected[i] = dict(p, box=box)
                used.add(k)
            break
    return selected


def evaluate(rows, infer, meta, intervals):
    baseline, adaptive, crops = [], [], []
    for row in rows:
        with Image.open(row["path"]) as source:
            image = source.convert("RGB")
        raw = infer(image, return_raw=True)
        full = decode(raw, POLICY["cuts"], 48, accept=keep_landmark)
        selected = propose(raw)
        crops.append(selected)
        # Share identical inputs between modes. No ground truth enters the planner.
        results = {}
        w, h = image.size
        for u, v, s in [(0, *WINDOW), (.5, *WINDOW), (.25, *WINDOW)]:
            if u == .25 and (u, v, s) != selected:
                continue
            found = infer(image, (u*w, v*h, (u+s)*w, (v+s)*h))
            results[u, v, s] = list(project(found, u, v, s))
        baseline.append(merge(decode(raw, meta["thresholds"], 48),
                              results[(0, *WINDOW)] + results[(.5, *WINDOW)]))
        adaptive.append(refine(full, results[selected]) if selected else full)
    report = compare_modes(rows, baseline, adaptive, intervals=intervals, names=("cones", "adaptive"))
    report["crops"] = describe_crops(crops)
    return report


def run(args):
    dest = args.output.resolve()
    suffix = "validation" if args.validation else "test"
    if dest.parent == HERE and dest.name != f"adaptive-{suffix}.json":
        raise ValueError("Use a new path under ml/work")
    infer, meta = detector()
    info = dict(input="Pillow bilinear from source image. Complete photo mode, no live budget or tracking.",
                labels=LABELS, model=meta, policy=POLICY, iou=.5)
    paths = [args.objects, args.facades]
    reference = json.loads((HERE/f"cone-{suffix}.json").read_text())
    if args.validation:
        main = [r for r in read_rows(paths) if r["fold"] == "val"]
        turkey = [r for r in read_rows([args.turkiye]) if r["fold"] == "val"]
        info["validation_sha256"] = check_validation(main)
        if signature(turkey) != TR_VALIDATION:
            raise ValueError("Changed Turkish validation set")
        info["turkiye_validation_sha256"] = TR_VALIDATION
        sets = {"validation": main, "turkiye": turkey}
    else:
        groups = held_out([*paths, args.turkiye, args.cones])
        info.update(test_sha256=TEST_SHA, external_sha256=reference["external_sha256"])
        sets = {"test": groups["LVIS v1"] + groups["CMP Facade Database"],
                "turkiye": groups["Türkiye"], "rod": groups["ROD v4"],
                "external": list(external_rows(args.external))}
    if len({r["digest"] for group in sets.values() for r in group}) != sum(map(len, sets.values())):
        raise ValueError("Repeated data")
    for name, rows in sets.items():
        result = evaluate(rows, infer, meta, name == "test")
        if name in reference and result["cones"] != reference[name]["cones"]:
            raise ValueError("The v0.11 baseline changed")
        info[name] = result
        print(name, result["micro"]["adaptive"], result["crops"], flush=True)
    dest.parent.mkdir(exist_ok=True, parents=True)
    dest.write_text(json.dumps(info, ensure_ascii=False, indent=2)+"\n", encoding="utf-8")


if __name__ == "__main__":
    parser = ArgumentParser(description=__doc__)
    for key in ("objects", "facades", "turkiye", "cones", "external", "output"):
        parser.add_argument("--"+key, type=Path, required=key not in {"cones", "external"})
    parser.add_argument("--validation", action="store_true")
    args = parser.parse_args()
    if not args.validation and not all((args.cones, args.external)):
        parser.error("The test requires --cones and --external")
    run(args)
