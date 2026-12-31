"""Paired evaluation of the same v0.13 graph with and without the learned filter."""
import argparse
import json
from pathlib import Path

from PIL import Image

from adaptive_eval import describe_crops
from cone_eval import compare_modes
from features import LABELS
from mobile_eval import HERE, signature
from street13_eval import DEMO, detector, groups, model, save
from street14_policy import BASE, apply, parameters, scan

NAMES = ("street13", "street14")


def prepare(args, mode):
    dest = args.output.resolve()
    if dest.parent == HERE and dest.name != f"street14-{mode}.json":
        raise ValueError("Use a new path under ml/work")
    archive = json.loads((HERE/f"street13-{mode}.json").read_text(encoding="utf-8"))
    fit = json.loads((HERE/"street14-selection.json").read_text(encoding="utf-8"))
    weights = model(DEMO/"street13-weights.mjs")
    policy = parameters()
    if (weights[1] != archive["model"] or weights[1] != fit["model"] or policy != fit["filter"]
            or archive["policy"] != BASE or archive["iou"] != .5):
        raise ValueError("Model, filter, policy or metric changed")
    sets, hashes = groups(args, mode == "validation")
    if any(archive[k] != v for k, v in hashes.items()):
        raise ValueError("Evaluation data changed")
    if getattr(args, "extra", None):
        if mode == "validation":
            raise ValueError("New Turkish photos are for testing only")
        from turkiye14 import external_rows
        extra = list(external_rows(args.extra))
        if not extra or not all(r["fold"] == "test" and r.get("external_test") is True for r in extra):
            raise ValueError("Expected separate test photos")
        sets["turkiye14"] = extra
        if len({r["digest"] for group in sets.values() for r in group}) != sum(map(len, sets.values())):
            raise ValueError("Duplicate evaluation photo")
        hashes["turkiye14_sha256"] = signature(extra)
    report = dict(model=weights[1], policy=BASE, filter=policy, labels=LABELS, iou=.5, **hashes)
    return dest, archive, weights, sets, report


def score(rows, pairs, reference, intervals=False):
    old, new, crops = [], [], []
    for (before, crop), (after, other) in pairs:
        if crop != other:
            raise ValueError("Changed crop decision")
        # A filter may remove a prediction, never fabricate or rescore one.
        it = iter(before)
        if not all(any(box == prev for prev in it) for box in after):
            raise ValueError("Predictions changed beyond filtering")
        old.append(before)
        new.append(after)
        crops.append(crop)
    result = compare_modes(rows, old, new, intervals=intervals, names=NAMES)
    result["crops"] = describe_crops(crops)
    if reference is not None:
        for key in ("frames", "street13", "crops"):
            if result[key] != reference[key]:
                raise ValueError(f"Changed v0.13 {key}")
    result["reproduced_base"] = reference is not None
    return result


def run(args):
    dest, archive, weights, sets, report = prepare(args, "validation" if args.validation else "test")
    report["input"] = "Pillow bilinear. Same full frame and optional region. No live budget or tracking."
    infer = detector(*weights)
    for name, rows in sets.items():
        pairs = []
        for row in rows:
            with Image.open(row["path"]) as source:
                base, crop, values = scan(source.convert("RGB"), infer, weights[1])
            filtered = apply(base, values, report["filter"])
            pairs.append(((base, crop), (filtered, crop)))
        result = score(rows, pairs, archive.get(name), intervals=name == "test")
        report[name] = result
        print(name, [(mode, *(result["micro"][mode][k] for k in ("tp","fp","fn"))) for mode in NAMES], flush=True)
    save(dest, report)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    for key in ("objects", "facades", "turkiye", "cones", "external", "extra", "output"):
        parser.add_argument("--"+key, type=Path, required=key not in {"cones", "external", "extra"})
    parser.add_argument("--validation", action="store_true")
    args = parser.parse_args()
    if not args.validation and not (args.cones and args.external):
        parser.error("The test requires --cones and --external")
    run(args)
