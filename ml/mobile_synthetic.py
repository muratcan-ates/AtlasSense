"""Secondary synthetic-only check of both shipped full-frame detectors.

Neither generator participates in threshold selection. Keep each test set
separate from the real-image benchmark and from the other generator.
"""
import argparse
import base64
from hashlib import sha256
import json
from pathlib import Path

import numpy as np
import onnxruntime as ort
from PIL import Image
import torch

from detail_data import CLASSES, rgb_view
from detail_metrics import decode as decode_detail
from detail_train import DetailHead, fused
from features import ENCODER, LABELS, pixels, read_rows
from metrics import counts, decode as decode_base, match
from mobile_eval import artifact, compare, predict, signature
from train import StreetHead

DEMO = Path(__file__).resolve().parents[1]/"demo"
FRAME = (0., 0., 1., 1.)
SETS = {
    "streets": (65, "18d80a88b1f8451450ab9240e4ae28bdf9843be224881194f7cf436f0bd0d95c"),
    "synthetic": (116, "4d735ca0ccf3ba579f4ddb4cf9bc57a37c7cd4fd61e61c3b68f6f91cf8965730"),
}
HEADS = {
    "street": "b531dab6494924df8fad25f31151eb1da17daaacf1845dc2854f10b9d6dc5bdf",
    "detail": "7e1b9d19867c8d4c7064af5e6eec064171b686e1a8ffa13bf1fc6e6c90e7dbd7",
}


def test_sets(streets, synthetic):
    # Both old generators used the source string "synthetic".
    groups = {}
    seen = set()
    for key, path in (("streets", streets), ("synthetic", synthetic)):
        rows = []
        for row in read_rows([path]):
            if row["source"] != "synthetic" or row["digest"] in seen:
                raise ValueError(f"Unexpected or repeated frame in {key}")
            seen.add(row["digest"])
            if row["fold"] == "test":
                rows.append(row)
        if (len(rows), signature(rows)) != SETS[key]:
            raise ValueError(f"Test images or annotations changed for {key}")
        groups[key] = rows
    return groups


def unpack(name, model, weights, thresholds):
    # Use the versioned browser exports, without needing training checkpoints.
    source = (DEMO/f"{name}-weights.mjs").read_text(encoding="utf-8")
    if sha256(source.encode()).hexdigest() != HEADS[name]:
        raise ValueError(f"Expected the frozen v0.7 {name} export")
    values = dict(line.removeprefix("export const ").split("=", 1)
                  for line in source.splitlines() if line.startswith("export const "))
    raw = base64.b64decode(json.loads(values[weights]), validate=True)
    flat = torch.from_numpy(np.frombuffer(raw, "<f2").astype("f"))
    # Both head exports store normalization buffers, then OHWI kernels and biases.
    for tensor in model.state_dict().values():
        dest = tensor.permute(0, 2, 3, 1) if tensor.ndim == 4 else tensor
        dest.copy_(flat[:dest.numel()].reshape(dest.shape))
        flat = flat[dest.numel():]
    if len(flat):
        raise ValueError("Trailing head parameters")
    return model.eval(), json.loads(values[thresholds])


def session(model):
    options = ort.SessionOptions()
    options.intra_op_num_threads = 2
    options.inter_op_num_threads = 1
    return ort.InferenceSession(model, options, providers=["CPUExecutionProvider"])


def legacy(encoder):
    if sha256(encoder.read_bytes()).hexdigest() != ENCODER:
        raise ValueError("Expected the pinned DINOv2-small q8 encoder")
    net = session(str(encoder))
    base, old_cuts = unpack("street", StreetHead(), "packed", "thresholds")
    detail, new_cuts = unpack("detail", fused(DetailHead()), "detailWeights", "liveCuts")
    cuts = dict(zip(LABELS, old_cuts, strict=True))
    cuts.update(zip(CLASSES, new_cuts, strict=True))

    @torch.inference_mode()
    def detect(path):
        with Image.open(path) as opened:
            image = opened.convert("RGB")
        output, = net.run(["last_hidden_state"], {"pixel_values": pixels(image, FRAME, False)})
        if output.shape != (1, 257, 384) or not np.isfinite(output).all():
            raise ValueError("Invalid DINOv2 features")
        patches = torch.from_numpy(output[:, 1:].reshape(1, 16, 16, 384))
        rgb = torch.from_numpy(rgb_view(image, FRAME, False).copy()[None])
        coarse = decode_base(base(patches)[0].numpy(), .60)
        fine = decode_detail(detail(patches, rgb)[0].numpy())
        return [d for d in coarse if d["label"] not in CLASSES] + fine

    return detect, cuts


def baseline(rows, detect, cuts):
    detections = [detect(row["path"]) for row in rows]
    return {label: counts(match(rows, detections, label), cuts[label]) for label in LABELS}


def run(args):
    torch.set_num_threads(1)
    groups = test_sets(args.streets, args.synthetic)
    detect, cuts = legacy(args.encoder)
    weights, mobile_cuts = artifact(args.weights)
    ref = json.loads((Path(__file__).parent/"mobile-metrics.json").read_text(encoding="utf-8"))
    if sha256(weights).hexdigest() != ref["onnx_sha256"] or mobile_cuts != ref["thresholds"]:
        raise ValueError("Use the original v0.8 graph here, or distill_eval.py for v0.9")
    mobile = session(weights)
    report = dict(scope="Synthetic test only. Full frames, no zoom, tracking or map filtering.",
                  iou=.5, small="min(normalized width, normalized height) < 0.08",
                  v07=dict(encoder_sha256=ENCODER, head_sha256=HEADS, thresholds=cuts),
                  v08=dict(onnx_sha256=sha256(weights).hexdigest(),
                           thresholds=dict(zip(LABELS, mobile_cuts, strict=True))))
    for key, rows in groups.items():
        old = baseline(rows, detect, cuts)
        current = [predict(mobile, r["path"], mobile_cuts) for r in rows]
        result = compare(rows, current, old)
        result["test_sha256"] = signature(rows)
        report[key] = result
        print(key, result["micro"], flush=True)
    args.output.parent.mkdir(exist_ok=True, parents=True)
    args.output.write_text(json.dumps(report, indent=2, ensure_ascii=False)+"\n", encoding="utf-8")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    for name in ("streets", "synthetic", "encoder", "output"):
        parser.add_argument("--"+name, type=Path, required=True)
    parser.add_argument("--weights", type=Path, default=DEMO.parent/"ml"/"work"/"v08.mjs")
    run(parser.parse_args())
