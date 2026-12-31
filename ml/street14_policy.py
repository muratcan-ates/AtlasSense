"""Small per-class filters on the unchanged v0.13 detections. See demo/street14.mjs."""
from math import exp, floor, log
import json
from pathlib import Path

from features import LABELS
from street13_policy import POLICY as BASE, predict

FEATURES = ("score", "log_area", "aspect", "abs_aspect", "border", "peak", "runner_up", "density", "contrast")
PARAMETERS = Path(__file__).resolve().parents[1]/"demo/street14-filter.mjs"
PREFIX = "export const street14Filter="


def parameters(path=PARAMETERS):
    text = path.read_text(encoding="utf-8")
    if not text.startswith(PREFIX):
        raise ValueError("Expected a generated filter module")
    return json.loads(text[len(PREFIX):])


def features(item, logits):
    """Summarize the local evidence for one detection using only the full frame."""
    x, y, w, h = item["box"]
    c = LABELS.index(item["label"])
    grid = BASE["side"]//8
    # Use at least 3x3 cells, clipped at edges. Use one surrounding cell
    # to measure contrast. A secondary crop never supplies its own evidence.
    def bounds(start, length):
        mid = (start + .5*length)*grid
        r = max(1., .5*length*grid)
        return max(0, floor(mid-r)), min(grid-1, floor(mid+r))

    left, right = bounds(x, w)
    top, bottom = bounds(y, h)
    first = second = inside = outside = 0.
    n = m = 0
    for b in range(max(0, top-1), min(grid, bottom+2)):
        for a in range(max(0, left-1), min(grid, right+2)):
            p = 1/(1+exp(-max(-40., min(40., float(logits[b, a, c])))))
            if left <= a <= right and top <= b <= bottom:
                if p > first:
                    first, second = p, first
                elif p > second:
                    second = p
                inside += p
                n += 1
            else:
                outside += p
                m += 1
    aspect = log(w/h)
    density = inside/n
    return [item["score"], log(w*h), aspect, abs(aspect), int(min(x, y, 1-x-w, 1-y-h) < .01),
            first, second, density, density-outside/max(m, 1)]


def scan(image, infer, meta):
    # The unchanged detector discards the full-frame logits immediately.
    # Keep only that plane while the optional cone region is processed.
    logits = None

    def remember(*args, **kwargs):
        nonlocal logits
        output = infer(*args, **kwargs)
        if kwargs.get("return_raw"):
            logits = output[..., 0].copy()
        return output

    boxes, region = predict(image, remember, meta)
    return boxes, region, [features(item, logits) for item in boxes]


def accept(values, rule):
    margin = rule["bias"]
    for a, b in zip(values, rule["weights"], strict=True):
        margin += a*b
    return margin >= rule["cut"]


def apply(boxes, signals, policy):
    return [p for p, v in zip(boxes, signals, strict=True) if accept(v, policy[p["label"]])]


def detect(image, infer, meta, policy):
    boxes, region, signals = scan(image, infer, meta)
    return apply(boxes, signals, policy), region
