"""Evaluate an extra two-crop policy on the frozen 384px model, no retraining.

--validation reproduces the validation sweep without opening the test sets.
Without it, use only the frozen thresholds, compare the base and focused modes.
"""
import argparse
import json
from pathlib import Path

import numpy as np
from PIL import Image

from compact_eval import external_rows
from distill_eval import compare, model
from features import LABELS, read_rows
from metrics import counts, iou, match, reviewed
from mobile_eval import HERE, TEST_SHA, check_validation, complete, held_out, input_side
from mobile_metrics import decode

CUTS = [.70, .72, .64, .66]
THRESHOLD = .74
WINDOW = (.30, .50)
WINDOWS = [(.35, .60), WINDOW, (.40, .50), (.20, .70)]
CONE = LABELS[0]


def project(detections, u, v, size):
    for d in detections:
        if d["label"] != CONE:
            continue
        x, y, w, h = d["box"]
        if min(w, h)*size >= .08:
            continue
        if ((u > 0 and x < .02) or (v > 0 and y < .02) or
                (u+size < 1 and x+w > .98) or (v+size < 1 and y+h > .98)):
            continue
        yield dict(d, box=[u+x*size, v+y*size, w*size, h*size])


def merge(base, extra, threshold=THRESHOLD, cuts=CUTS):
    selected = [p for p in base if p["score"] >= cuts[LABELS.index(p["label"])]]
    for p in sorted(extra, key=lambda d: -d["score"]):
        if len(selected) >= 20:
            break
        if p["score"] >= threshold and not any(
                d["label"] == CONE and iou(d["box"], p["box"]) > .35 for d in selected):
            selected.append(p)
    return selected


def compare_modes(rows, base, focused, intervals=False, names=('mobile', 'cones')):
    report = compare(rows, base, focused, intervals=intervals)
    for part in (report, report["micro"]):
        part[names[0]] = part.pop("v08")
        part[names[1]] = part.pop("v09")
    return report


def detector():
    import onnxruntime as ort
    blob, meta = model(HERE.parent/"demo/mobile-weights.mjs")
    frozen = json.loads((HERE/"compact-metrics.json").read_text())["v09"]
    if meta != frozen or meta["side"] != 384:
        raise ValueError("Unexpected mobile model")
    options = ort.SessionOptions()
    options.intra_op_num_threads = 2
    options.inter_op_num_threads = 1
    net = ort.InferenceSession(blob, options, providers=["CPUExecutionProvider"])
    side = input_side(net)
    if side != meta["side"]:
        raise ValueError("Incorrect input size")

    def infer(im, box=None, *, return_raw=False):
        image = im.resize((side, side), Image.Resampling.BILINEAR, box=box)
        raw, = net.run(["raw"], {"rgb": np.asarray(image, dtype=np.uint8)[None]})
        if raw.shape != (1, 48, 48, 4, 5) or not np.isfinite(raw).all():
            raise ValueError("Invalid mobile output")
        return raw[0] if return_raw else decode(raw[0], meta["thresholds"], 48)

    return infer, meta


def predictions(rows, infer, windows):
    base, extras = [], {window: [] for window in windows}
    for r in rows:
        with Image.open(r["path"]) as source:
            image = source.convert("RGB")
        base.append(infer(image))
        w, h = image.size
        for (v, s), values in extras.items():
            projected = []
            # Additional passes cannot affect unreviewed classes or base cuts.
            if CONE in reviewed(r):
                for u in (0, 1-s):
                    box = (u*w, v*h, (u+s)*w, (v+s)*h)
                    projected.extend(project(infer(image, box), u, v, s))
            values.append(projected)
    return base, extras


def run(args):
    net, meta = detector()
    info = dict(input="Pillow bilinear from source image. Full pass and both crops. No tracking.",
                labels=LABELS, model=meta, cuts=CUTS, threshold=THRESHOLD,
                crops=[[u, *WINDOW] for u in (0, 1-WINDOW[1])], iou=.5)
    paths = [args.objects, args.facades]
    if args.validation:
        rows = [r for r in read_rows(paths) if r["fold"] == "val"]
        info["validation_sha256"] = check_validation(rows)
        base, extras = predictions(rows, net, WINDOWS)
        sweep = []
        for (v, s), projected in extras.items():
            for q in range(70, 84, 2):
                pred = [merge(a, b, q/100) for a, b in zip(base, projected, strict=True)]
                m = complete(counts(match(rows, pred, CONE), 0))
                sweep.append(dict(y=v, size=s, cut=q/100, tp=m["tp"], fp=m["fp"], small_tp=m["small_tp"]))
        info["sweep"] = sweep
        info["base_sweep"] = {}
        for label in LABELS:
            metrics = match(rows, base, label)
            info["base_sweep"][label] = [
                {"cut": q/100, **{k: m[k] for k in ("tp", "fp")}}
                for q in range(62, 84, 2) if q/100 >= meta["thresholds"][LABELS.index(label)]
                for m in [complete(counts(metrics, q/100))]]
        focused = [merge(a, b) for a, b in zip(base, extras[WINDOW], strict=True)]
        info["validation"] = compare_modes(rows, base, focused)
    else:
        groups = held_out([*paths, args.turkiye, args.cones])
        external = list(external_rows(args.external))
        archive = json.loads((HERE/"compact-metrics.json").read_text())
        info.update(test_sha256=TEST_SHA, external_sha256=archive["external_sha256"])
        sets = {"test": groups["LVIS v1"] + groups["CMP Facade Database"],
                "turkiye": groups["Türkiye"], "rod": groups["ROD v4"], "external": external}
        references = [archive["test"], archive["additional_test"]["Türkiye"],
                      archive["additional_test"]["ROD v4"], archive["external_test"]]
        for (name, rows), reference in zip(sets.items(), references, strict=True):
            base, extras = predictions(rows, net, [WINDOW])
            focused = [merge(a, b) for a, b in zip(base, extras[WINDOW], strict=True)]
            report = compare_modes(rows, base, focused, intervals=name == "test")
            if report["mobile"] != reference["v09"]:
                raise ValueError("Base scores changed")
            info[name] = report
            print(name, report["micro"]["cones"], flush=True)
    dest = args.output.resolve()
    if dest.parent == HERE and dest.name != ("cone-validation.json" if args.validation else "cone-test.json"):
        raise ValueError("Use a new path under ml/work")
    dest.parent.mkdir(exist_ok=True, parents=True)
    dest.write_text(json.dumps(info, ensure_ascii=False, indent=2)+"\n", encoding="utf-8")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    for key in ("objects", "facades", "turkiye", "cones", "external", "output"):
        parser.add_argument("--"+key, type=Path, required=key in {"objects", "facades", "output"})
    parser.add_argument("--validation", action="store_true")
    args = parser.parse_args()
    if not args.validation and not all((args.turkiye, args.cones, args.external)):
        parser.error("The test requires --turkiye, --cones and --external")
    run(args)
