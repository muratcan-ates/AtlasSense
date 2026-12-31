"""Paired Mobil 0.12 and 0.13 evaluation on pinned stills with complete photo scans.

Use --validation for development. Test mode never tunes thresholds or weights.
The Chromium benchmark reuses the same data, graph and scoring checks.
"""
from argparse import ArgumentParser
import json
from pathlib import Path

import numpy as np
from PIL import Image

from adaptive_eval import POLICY as BASE_POLICY, TR_VALIDATION, describe_crops, keep_landmark, propose, refine
from compact_eval import external_rows
from cone_eval import compare_modes, project
from distill_eval import model
from features import LABELS, read_rows
from mobile_eval import HERE, TEST_SHA, check_validation, held_out, input_side, signature
from mobile_metrics import decode
from street13_policy import POLICY, predict

NAMES = ("adaptive", "street13")
DEMO = HERE.parent / "demo"


def groups(args, validation):
    paths = [args.objects, args.facades]
    if validation:
        main = [r for r in read_rows(paths) if r["fold"] == "val"]
        turkey = [r for r in read_rows([args.turkiye]) if r["fold"] == "val"]
        if signature(turkey) != TR_VALIDATION:
            raise ValueError("Changed Turkish validation set")
        signatures = dict(validation_sha256=check_validation(main), turkiye_validation_sha256=TR_VALIDATION)
        sets = {"validation": main, "turkiye": turkey}
    else:
        frozen = held_out([*paths, args.turkiye, args.cones])
        extra = external_rows(args.external)
        signatures = dict(test_sha256=TEST_SHA, external_sha256=signature(extra))
        sets = {"test": frozen["LVIS v1"] + frozen["CMP Facade Database"],
                "turkiye": frozen["Türkiye"], "rod": frozen["ROD v4"], "external": extra}
    if len({r["digest"] for group in sets.values() for r in group}) != sum(map(len, sets.values())):
        raise ValueError("Repeated image across groups")
    return sets, signatures


def prepare(args, mode):
    dest = args.output.resolve()
    if dest.parent == HERE and dest.name != f"street13-{mode}.json":
        raise ValueError("Use a new path under ml/work")
    archive = json.loads((HERE/f"adaptive-{mode}.json").read_text(encoding="utf-8"))
    before, after = (model(DEMO/f"{stem}-weights.mjs") for stem in ("mobile", "street13"))
    if before[1] != archive["model"] or archive["policy"] != BASE_POLICY or archive["iou"] != .5:
        raise ValueError("Changed v0.12 graph, policy or metric")
    if before[1]["onnx_sha256"] == after[1]["onnx_sha256"]:
        raise ValueError("Expected a distinct trained graph")
    sets, signatures = groups(args, mode == "validation")
    if any(archive[k] != digest for k, digest in signatures.items()):
        raise ValueError("Changed evaluation split")
    report = dict(model=after[1], policy=POLICY, baseline_model=before[1], baseline_policy=BASE_POLICY,
                  labels=LABELS, iou=.5, **signatures)
    return dest, archive, (before, after), sets, report


def score(rows, pairs, reference, intervals=False):
    # Each frame is represented by a pair of (detections, optional crop).
    old, new = zip(*pairs, strict=True)
    base, base_crops = zip(*old, strict=True)
    current, crops = zip(*new, strict=True)
    result = compare_modes(rows, base, current, intervals=intervals, names=NAMES)
    result.update(baseline_crops=describe_crops(base_crops), crops=describe_crops(crops))
    if (result["frames"] != reference["frames"] or result["adaptive"] != reference["adaptive"]
            or result["baseline_crops"] != reference["crops"]):
        raise ValueError("v0.12 detections or crop decisions differ from the archive")
    result["reproduced_base"] = True
    return result


def save(dest, report):
    content = json.dumps(report, ensure_ascii=False, indent=2, allow_nan=False)
    dest.parent.mkdir(parents=True, exist_ok=True)
    dest.write_text(content+"\n", encoding="utf-8")


def detector(blob, meta):
    import onnxruntime as ort
    options = ort.SessionOptions()
    options.intra_op_num_threads = 2
    options.inter_op_num_threads = 1
    net = ort.InferenceSession(blob, options, providers=["CPUExecutionProvider"])
    side = input_side(net)
    if side != meta["side"]:
        raise ValueError("Unexpected model input size")
    grid = side//8

    def infer(image, box=None, *, return_raw=False):
        resized = image.resize((side, side), Image.Resampling.BILINEAR, box=box)
        raw, = net.run(["raw"], {"rgb": np.asarray(resized, dtype=np.uint8)[None]})
        if raw.shape != (1, grid, grid, 4, 5) or not np.isfinite(raw).all():
            raise ValueError("Invalid model output")
        return raw[0] if return_raw else decode(raw[0], meta["thresholds"], grid)

    return infer


def baseline(image, infer):
    raw = infer(image, return_raw=True)
    full = decode(raw, BASE_POLICY["cuts"], 48, accept=keep_landmark)
    region = propose(raw)
    if region is None:
        return full, None
    w, h = image.size
    u, v, s = region
    found = infer(image, (u*w, v*h, (u+s)*w, (v+s)*h))
    return refine(full, project(found, u, v, s)), region


def run(args):
    mode = "validation" if args.validation else "test"
    dest, archive, models, sets, report = prepare(args, mode)
    report["input"] = "Pillow bilinear from source image. Full photo mode. No live budget or tracking."
    old, new = (detector(*m) for m in models)
    for name, rows in sets.items():
        pairs = []
        for row in rows:
            with Image.open(row["path"]) as source:
                image = source.convert("RGB")
            pairs.append((baseline(image, old), predict(image, new, models[1][1])))
        report[name] = score(rows, pairs, archive[name], intervals=name == "test")
        print(name, report[name]["micro"]["street13"], report[name]["crops"], flush=True)
    save(dest, report)


if __name__ == "__main__":
    parser = ArgumentParser(description=__doc__)
    for key in ("objects", "facades", "turkiye", "cones", "external", "output"):
        parser.add_argument("--"+key, type=Path, required=key not in {"cones", "external"})
    parser.add_argument("--validation", action="store_true")
    args = parser.parse_args()
    if not args.validation and not (args.cones and args.external):
        parser.error("The test requires --cones and --external")
    run(args)
