"""Paired, synthetic input perturbations on eight reserved Türkiye / ROD frames.

Each condition starts from the same 256×256 input. These correlated repeats
cannot be pooled as independent field observations or used to tune thresholds.
"""
import argparse
from hashlib import sha256
from io import BytesIO
import json
from pathlib import Path

import numpy as np
from PIL import Image, ImageFilter

from features import LABELS, read_rows
from metrics import counts, match
from mobile_eval import artifact, predict, signature

HERE = Path(__file__).resolve().parent
# Pin *all* groups, labels and image bytes, including training neighbours.
MANIFEST_SHA = "341bc871c6c83f844a29013f31c48867f98a589dfa86b1cd60f4150015cd3354"
CONDITIONS = {
    "clean": "Bilinear 256×256 RGB",
    "blur": "Gaussian blur with radius 1.5 input pixels",
    "low_light": "RGB byte values scaled by 0.35, rounded to nearest",
    "noise": "Independent additive Gaussian RGB noise, sigma 12/255, clipped. "
             "PCG64 seeded from first 64 bits of each image SHA-256.",
}


def manifest_sha(rows):
    split = sorted((r["key"], r["group"], r["fold"]) for r in rows)
    return sha256(json.dumps([signature(rows), split], separators=(",", ":")).encode()).hexdigest()


def reserved(rows):
    if manifest_sha(rows) != MANIFEST_SHA:
        raise ValueError("Unexpected stress manifests or group assignments")
    return {source: [r for r in rows if r["source"] == source and r["fold"] == "val"]
            for source in ("Türkiye", "ROD v4")}


def variants(row):
    with Image.open(row["path"]) as im:
        rgb = im.convert("RGB").resize((256, 256), Image.Resampling.BILINEAR)
    yield "clean", rgb
    yield "blur", rgb.filter(ImageFilter.GaussianBlur(radius=1.5))
    pixels = np.asarray(rgb, dtype=np.float64)
    yield "low_light", Image.fromarray(np.rint(.35 * pixels).astype(np.uint8))
    rng = np.random.Generator(np.random.PCG64(int(row["digest"][:16], 16)))
    noisy = pixels + rng.normal(0., 12., pixels.shape)
    yield "noise", Image.fromarray(np.clip(np.rint(noisy), 0, 255).astype(np.uint8))


def reviewed_counts(rows, detections):
    result = {}
    for label in LABELS:
        m = counts(match(rows, detections, label), 0.)
        if m["images"]:
            result[label] = dict(images=m["images"], targets=m["targets"], tp=m["tp"],
                                 fp=m["predictions"]-m["tp"], fn=m["targets"]-m["tp"])
    return result


def evaluate(groups, detectors):
    results = {key: {} for key in CONDITIONS}
    for source, rows in groups.items():
        predictions = {k: {v: [] for v in detectors} for k in CONDITIONS}
        for row in rows:
            for kind, image in variants(row):
                # Reuse the production scorer with identical lossless pixels
                # for both models. No derivative images are written to disk.
                png = BytesIO()
                image.save(png, format="PNG")
                data = png.getvalue()
                for version, detect in detectors.items():
                    predictions[kind][version].append(detect(BytesIO(data)))
        for kind, by_model in predictions.items():
            pair = {v: reviewed_counts(rows, det) for v, det in by_model.items()}
            pair["delta"] = {label: {k: pair["v09"][label][k]-old[k] for k in ("tp", "fp", "fn")}
                             for label, old in pair["v08"].items()}
            results[kind][source] = pair
    return results


def run(args):
    import onnxruntime as ort

    groups = reserved(list(read_rows([args.turkiye, args.cones])))
    options = ort.SessionOptions()
    options.intra_op_num_threads = options.inter_op_num_threads = 1
    reference = json.loads((HERE/"mobile-metrics.json").read_text(encoding="utf-8"))
    detectors, models = {}, {}
    for version, path in (("v08", args.baseline), ("v09", args.weights)):
        weights, cuts = artifact(path)
        digest = sha256(weights).hexdigest()
        if version == "v08" and (digest != reference["onnx_sha256"] or cuts != reference["thresholds"]):
            raise ValueError("Expected the released v0.8 model and thresholds")
        models[version] = dict(onnx_sha256=digest, thresholds=cuts)
        session = ort.InferenceSession(weights, options, providers=["CPUExecutionProvider"])
        detectors[version] = lambda data, net=session, t=cuts: predict(net, data, t)
    if models["v08"] == models["v09"]:
        raise ValueError("Candidate duplicates baseline")
    report = dict(scope="Reserved validation frames. Correlated synthetic perturbations, no field tests. "
                        "Reviewed labels only, one pass, delta = v09 - v08.",
                  manifest_sha256=MANIFEST_SHA, labels=LABELS, models=models, iou=.5,
                  sources={k: dict(frames=len(rows), groups=len({r["group"] for r in rows}),
                                   sha256=signature(rows)) for k, rows in groups.items()},
                  transforms=CONDITIONS, conditions=evaluate(groups, detectors))
    args.output.parent.mkdir(parents=True, exist_ok=True)
    args.output.write_text(json.dumps(report, indent=2, ensure_ascii=False)+"\n", encoding="utf-8")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    for name in ("turkiye", "cones", "baseline", "output"):
        parser.add_argument("--"+name, type=Path, required=True)
    parser.add_argument("--weights", type=Path, default=HERE.parent/"demo"/"mobile-weights.mjs")
    run(parser.parse_args())
