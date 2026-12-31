"""Evaluate the shipped v0.8 ONNX artifact once on frozen, full-frame test sets.

v0.7 live retained v0.5 bins/entrances and v0.6 cones/storefronts. These
are the recorded single-pass results before tracking, zoom or map filters.
There is deliberately no threshold search or training dependency here.
"""
import argparse
import base64
from hashlib import sha256
import json
from pathlib import Path
import re

import numpy as np
from PIL import Image

from features import LABELS, read_rows
from metrics import counts, match, reviewed
from mobile_metrics import FLOOR, decode

HERE = Path(__file__).resolve().parent
# Pin the exact images, reviewed classes and ground truth. These signatures
# omit local filenames and are independent of manifest and annotation order.
VALIDATION_SHA = "3c253efe0b531232d331a455a563c815f1d0acbeaeb6629e7b910227c064984b"
TEST_SHA = {
    "LVIS v1": "59949ded8d662fb22ca36fec2f5a17fc9a306b7446ec8ca371c4f91e90bb2d8b",
    "CMP Facade Database": "af1fea261b079a21776867fffe41ee087d9524590556be929acb4b243767c27f",
    "Türkiye": "20ff319f6ab3217d6b3be069051407519e2d3c0e77a7a552c232162d87b7f4fb",
    "ROD v4": "7b38cee4b6bf4ceae42f4d33b8f99b5e86af394706bef63f14b41c2b35a8dfd1",
}


def signature(rows):
    data = [dict(key=r["key"], digest=r["digest"],
                 b=sorted((o["label"], o["box"]) for o in r["boxes"]),
                 review=sorted(reviewed(r))) for r in sorted(rows, key=lambda r: r["key"])]
    return sha256(json.dumps(data, sort_keys=True, separators=(",", ":")).encode()).hexdigest()


def check_validation(rows):
    if any(r["fold"] != "val" for r in rows) or signature(rows) != VALIDATION_SHA:
        raise ValueError("Validation data changed. Check images, annotations and split.")
    return VALIDATION_SHA


def held_out(paths):
    groups = {source: [] for source in TEST_SHA}
    for row in read_rows(paths):
        if row["fold"] == "test":
            source = row["source"]
            if source not in groups:
                raise ValueError(f"Unexpected test source: {source}")
            groups[source].append(row)
    for source, rows in groups.items():
        if signature(rows) != TEST_SHA[source]:
            raise ValueError(f"Test set changed for {source}. Check images, annotations and split.")
    return groups


def artifact(path):
    # Read the two JSON literals without running arbitrary JavaScript.
    source = path.read_text(encoding="utf-8")

    def literal(name):
        values = re.findall(rf"^export const {name} *= *(.+)$", source, re.MULTILINE)
        if len(values) != 1:
            raise ValueError(f"Expected one {name} export")
        return json.loads(values[0].rstrip().removesuffix(";"))

    cuts = literal("mobileCuts")
    if (not isinstance(cuts, list) or len(cuts) != len(LABELS)
            or any(type(c) not in (int, float) or not FLOOR <= c <= 1 for c in cuts)):
        raise ValueError("Invalid mobileCuts")
    return base64.b64decode(literal("mobileWeights"), validate=True), cuts


def input_side(session):
    shape = session.get_inputs()[0].shape
    if len(shape) != 4 or shape[1] not in (256, 320, 384) or list(shape) != [1, shape[1], shape[1], 3]:
        raise ValueError("Invalid mobile ONNX input")
    return shape[1]


def predict(session, path, cuts):
    side = input_side(session)
    grid = side//8
    with Image.open(path) as im:
        image = im.convert("RGB").resize((side, side), Image.Resampling.BILINEAR)
    raw, = session.run(["raw"], {"rgb": np.asarray(image, dtype=np.uint8)[None]})
    if raw.shape != (1, grid, grid, 4, 5) or not np.isfinite(raw).all():
        raise ValueError("Invalid mobile ONNX output")
    return decode(raw[0], cuts, grid)


def complete(m):
    tp, total, predicted = m["tp"], m["targets"], m["predictions"]
    small, hits = total - m["larger_targets"], tp - m["larger_tp"]
    return dict(m, fp=predicted-tp, fn=total-tp, precision=round(tp/max(1, predicted), 4),
                recall=round(tp/max(1, total), 4), small_targets=small, small_tp=hits,
                small_fn=small-hits, small_recall=round(hits/small, 4) if small else None)


def micro(classes):
    # Sum counts first. Some classes share frames, so never sum image counts.
    fields = ("targets", "predictions", "tp", "larger_targets", "larger_tp")
    return complete({field: sum(m[field] for m in classes.values()) for field in fields})


def delta(new, old):
    fields = ("tp", "fp", "fn", "precision", "recall", "small_tp", "small_fn", "small_recall")
    return {k: round(new[k] - old[k], 4) if old[k] is not None else None for k in fields}


def compare(rows, predictions, baseline):
    old = {label: complete(m) for label, m in baseline.items()}
    new, extra = {}, {}
    for label in LABELS:
        m = complete(counts(match(rows, predictions, label), 0))
        if label in old:
            if any(m[k] != old[label][k] for k in ("images", "targets", "larger_targets")):
                raise ValueError(f"Changed evaluation coverage for {label}")
            new[label] = m
        elif m["images"]:
            # e.g. Turkish entrances were reviewed but had no v0.7 report.
            extra[label] = m
    before, after = micro(old), micro(new)
    result = dict(frames=len(rows), v07=old, v08=new,
                  delta={k: delta(new[k], old[k]) for k in old},
                  micro=dict(v07=before, v08=after, delta=delta(after, before)))
    if extra:
        result["mobile_only"] = extra
    return result


def evaluate(groups, detector):
    base = json.loads((HERE/"metrics.json").read_text(encoding="utf-8"))
    detail = json.loads((HERE/"detail-metrics.json").read_text(encoding="utf-8"))

    def score(rows, reference, baseline):
        if len(rows) != reference["frames"]:
            raise ValueError("Changed evaluation frame count")
        return compare(rows, [detector(r["path"]) for r in rows], baseline)

    live = {**base["test"], **detail["test"]["live"]}
    main = score(groups["LVIS v1"] + groups["CMP Facade Database"], detail["test"], live)
    extra = {k: score(groups[k], ref, ref["v06"]) for k, ref in detail["additional_test"].items()}
    return dict(test=main, additional_test=extra)


def run(args):
    import onnxruntime as ort

    weights, cuts = artifact(args.weights)
    groups = held_out([args.objects, args.facades, args.turkiye, args.cones])
    options = ort.SessionOptions()
    options.intra_op_num_threads = 2
    options.inter_op_num_threads = 1
    session = ort.InferenceSession(weights, options, providers=["CPUExecutionProvider"])
    report = dict(onnx_sha256=sha256(weights).hexdigest(), onnx_bytes=len(weights),
                  labels=LABELS, thresholds=cuts, test_sha256=TEST_SHA, iou=.5,
                  small="min(normalized width, normalized height) < 0.08",
                  scope="One full frame. No zoom, tracking or map filtering. Deltas = v08 - v07.")
    report.update(evaluate(groups, lambda path: predict(session, path, cuts)))
    args.output.parent.mkdir(exist_ok=True, parents=True)
    args.output.write_text(json.dumps(report, indent=2, ensure_ascii=False)+"\n", encoding="utf-8")
    print(json.dumps(report["test"]["micro"], indent=2))


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    for name in ("objects", "facades", "turkiye", "cones"):
        parser.add_argument("--"+name, type=Path, required=True, help="Prepared data.jsonl manifest")
    parser.add_argument("--weights", type=Path, default=HERE/"work"/"v08.mjs")
    parser.add_argument("--output", type=Path, default=HERE/"work"/"mobile-metrics.json")
    run(parser.parse_args())
