"""Array-only inference for the small patch verifier. No training runtime required."""
import base64
import json
from pathlib import Path

import numpy as np

from street15_candidates import patches

SHAPES = [(12, 27), (20, 108), (28, 180), (48, 252), (6, 48)]
PREFIX = "export const cone15Weights="
MODULE = Path(__file__).resolve().parents[1]/"demo/cone15-weights.mjs"


def unpack(params):
    layers = []
    for block, (out, width) in zip(params, SHAPES, strict=True):
        bias, scale = (np.asarray(block[k], dtype=np.float32) for k in ("bias", "scale"))
        if (bias.shape != (out,) or scale.shape != (out,) or not np.isfinite(bias).all()
                or not np.isfinite(scale).all() or scale.min() <= 0):
            raise ValueError("Invalid verifier parameters")
        values = np.frombuffer(base64.b64decode(block["weights"], validate=True), dtype=np.int8)
        layers.append((values.reshape(out, width)*scale[:, None], bias))
    return layers


def load_verifier(path=MODULE):
    source = path.read_text(encoding="utf8")
    if not source.startswith(PREFIX):
        raise ValueError("Invalid verifier artifact")
    return unpack(json.loads(source[len(PREFIX):]))


def predict(data, layers):
    x = (data-127.5)/64
    for i, (weights, bias) in enumerate(layers):
        if i < 3:
            windows = np.lib.stride_tricks.sliding_window_view(
                np.pad(x, ((0, 0), (1, 1), (1, 1), (0, 0))), (3, 3), axis=(1, 2))
            x = windows[:, ::2, ::2].transpose(0, 1, 2, 4, 5, 3)
            x = x.reshape(*x.shape[:3], -1)
        else:
            x = x.reshape(len(data), -1)
        x = x @ weights.T + bias
        if i < 4:
            np.maximum(x, 0, out=x)
    if not np.isfinite(x).all():
        raise ValueError("Non-finite verifier output")
    return x


def verify(rgb, boxes, layers):
    return predict(patches(rgb, boxes), layers) if boxes else np.empty((0, 6), dtype=np.float32)
