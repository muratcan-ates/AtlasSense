"""Export the selected head + frozen backbone, then calibrate the actual browser graph."""
import argparse
import base64
from hashlib import sha256
import io
import json
from pathlib import Path

import numpy as np
import onnx
from onnx import TensorProto, helper, numpy_helper
import onnxruntime as ort
import torch
from torch import nn

from features import LABELS, read_rows
from mobile_data import BACKBONE_SHA, MobileFeatures, SIZE, VALIDATION
from mobile_eval import check_validation, predict
from mobile_metrics import CLASS_LIMITS, FLOOR, calibrate, f1, select
from mobile_train import MobileHead


class Detector(nn.Module):
    def __init__(self, backbone, checkpoint):
        super().__init__()
        self.features = MobileFeatures(backbone)
        self.head = MobileHead()
        self.head.load_state_dict(torch.load(checkpoint, weights_only=True, map_location="cpu"))

    def forward(self, rgb):
        return self.head(*self.features(rgb))


def pack(model, side=SIZE):
    # Only storage is reduced. Cast once on load so CPU and WASM can use
    # standard FP32 operators without requiring half-precision hardware.
    buffer = io.BytesIO()
    example = torch.zeros(1, side, side, 3, dtype=torch.uint8)
    torch.onnx.export(model.eval(), (example,), buffer, input_names=["rgb"], output_names=["raw"],
                      opset_version=17, do_constant_folding=True, dynamo=False)
    graph = onnx.load_model_from_string(buffer.getvalue())
    cast = []
    for value in graph.graph.initializer:
        if value.data_type != TensorProto.FLOAT or len(value.dims) < 2:
            continue
        name = value.name
        small = numpy_helper.to_array(value).astype(np.float16)
        if not np.isfinite(small).all():
            raise ValueError("Weights out of range")
        value.CopyFrom(numpy_helper.from_array(small, name+"_f16"))
        cast.append(helper.make_node("Cast", [value.name], [name], to=TensorProto.FLOAT))
    original = list(graph.graph.node)
    del graph.graph.node[:]
    graph.graph.node.extend(cast + original)
    onnx.checker.check_model(graph)
    return graph.SerializeToString()


def export(args):
    torch.set_num_threads(2)
    info = json.loads((args.model/"selection.json").read_text(encoding="utf-8"))
    rows = [r for r in read_rows([args.objects, args.facades]) if r["fold"] == "val"]
    if len(rows) != info["validation_frames"] or {r["source"] for r in rows} != VALIDATION:
        raise ValueError("Expected the original validation set")
    validation_sha256 = check_validation(rows)
    model = Detector(args.backbone, args.model/"mobile.pt")
    weights = pack(model, args.side)
    options = ort.SessionOptions()
    options.intra_op_num_threads = 1
    session = ort.InferenceSession(weights, options, providers=["CPUExecutionProvider"])
    # Sanity check the exported channel order and downcasting on a fixed input.
    image = np.random.default_rng(800).integers(0, 256, (1, args.side, args.side, 3), dtype=np.uint8)
    with torch.inference_mode():
        diff = abs(session.run(["raw"], {"rgb": image})[0] - model(torch.from_numpy(image)).numpy())
    if not np.isfinite(diff).all() or diff.mean() > .03:
        raise ValueError("Export mismatch")
    found = [predict(session, r["path"], [FLOOR]*len(LABELS)) for r in rows]
    # The previous single-pass model had 14+22+72+17 false positives on these
    # 217 validation frames. Target 20% fewer, without disabling a class.
    budget = sum(CLASS_LIMITS.values())
    initial, before = select(rows, found)
    # Use F1 for final calibration. Additional precision weighting can favor
    # nearly empty classes even with an explicit per-class error limit.
    cuts, stats = calibrate(rows, found, budget, quality_fn=f1)
    report = dict(input_side=args.side, backbone_sha256=BACKBONE_SHA, onnx_sha256=sha256(weights).hexdigest(),
                  onnx_bytes=len(weights), mean_export_error=float(diff.mean()),
                  backbone_parameters=sum(p.numel() for p in model.features.parameters()),
                  trained_parameters=sum(p.numel() for p in model.head.parameters()),
                  selection=info, validation_sha256=validation_sha256, labels=LABELS, max_validation_fp=budget, per_class_fp=CLASS_LIMITS, calibration="macro F1",
                  unconstrained_thresholds=initial, unconstrained_validation=before,
                  thresholds=cuts, validation=stats)
    args.weights.parent.mkdir(exist_ok=True, parents=True)
    args.report.parent.mkdir(exist_ok=True, parents=True)
    encoded = base64.b64encode(weights).decode("ascii")
    version = "0.10" if "context_views" in info else ("0.9" if "teacher" in info else "0.8")
    if "street_views" in info:
        version = "0.13"
    args.weights.write_text(
        f"// AtlasSense Mobile {version}. Trained head CC BY-SA 4.0. See ml/README.md for credits.\n"
        f"export const mobileSide={args.side}\n"
        f"export const mobileCuts={json.dumps(cuts)}\n"
        f'export const mobileWeights="{encoded}"\n', encoding="utf-8")
    args.report.write_text(json.dumps(report, ensure_ascii=False, indent=2)+"\n", encoding="utf-8")
    print(len(weights), "bytes", cuts, [(s["tp"], s["fp"]) for s in stats.values()])


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    for name in ("objects", "facades", "backbone", "model", "weights", "report"):
        parser.add_argument("--"+name, type=Path, required=True)
    parser.add_argument("--side", type=int, choices=(256, 320, 384), default=SIZE)
    export(parser.parse_args())
