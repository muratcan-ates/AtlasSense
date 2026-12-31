"""Frame-based box evaluation, independent of training and of the XR tracker."""
from math import exp, log

import numpy as np

from features import LABELS


def reviewed(row):
    if row.get("reviewed") is not None:
        return row["reviewed"]
    return LABELS[2:] if row["source"] == "CMP Facade Database" else LABELS


def iou(a, b):
    x, y, w, h = a
    u, v, s, t = b
    area = max(0, min(x+w, u+s)-max(x, u)) * max(0, min(y+h, v+t)-max(y, v))
    return area / (w*h + s*t - area)


def decode(raw, minimum=.25):
    # Must match demo/street-head.mjs. Class-specific suppression lets a visible
    # doorway fall inside a shop window without deleting either prediction.
    result = []
    candidates = np.argwhere(raw[..., 0] >= log(minimum / (1-minimum)))
    for y, x, c in sorted(candidates, key=lambda i: -raw[tuple(i)][0]):
        z, dx, dy, lw, lh = map(float, raw[y, x, c])
        u, v = (x+.5+dx)/16, (y+.5+dy)/16
        w, h = [2*exp(max(-3, min(2.1, n)))/16 for n in (lw, lh)]
        a, b = max(0, u-w/2), max(0, v-h/2)
        box = [float(a), float(b), float(min(1, u+w/2)-a), float(min(1, v+h/2)-b)]
        if min(box[2:]) < .02:
            continue
        if any(p["label"] == LABELS[c] and iou(p["box"], box) > .35 for p in result):
            continue
        result.append(dict(label=LABELS[c], box=box, score=1/(1+exp(-z))))
        if len(result) == 20:
            break
    return result


def match(rows, predictions, label):
    # One prediction can cover at most one annotation and vice versa.
    events, total, images, large = [], 0, 0, 0
    for row, found in zip(rows, predictions, strict=True):
        if label not in reviewed(row):
            continue
        images += 1
        truth = [o["box"] for o in row["boxes"] if o["label"] == label]
        total += len(truth)
        large += sum(min(b[2:]) >= .08 for b in truth)
        for candidate in sorted(found, key=lambda item: -item["score"]):
            if candidate["label"] != label:
                continue
            overlap, index = max(((iou(candidate["box"], b), i) for i, b in enumerate(truth)), default=(0, -1))
            hit = truth.pop(index) if overlap >= .5 else None
            events.append((candidate["score"], int(hit is not None), int(bool(hit) and min(hit[2:]) >= .08)))
    return dict(images=images, targets=total, large=large, events=sorted(events, key=lambda e: -e[0]))


def counts(stats, threshold):
    chosen = [entry for entry in stats["events"] if entry[0] >= threshold]
    tp = sum(e[1] for e in chosen)
    return dict(images=stats["images"], targets=stats["targets"], predictions=len(chosen), tp=tp,
                precision=round(tp/max(1, len(chosen)), 4), recall=round(tp/max(1, stats["targets"]), 4),
                larger_targets=stats["large"], larger_tp=sum(e[2] for e in chosen))


def tune(stats):
    # Bias toward precision, using only validation frames. The shared map
    # already rejects scores below .60. Scores are not probabilities of safety.
    def score(t):
        m = counts(stats, t)
        p, r = m["precision"], m["recall"]
        return (1.25*p*r / max(.25*p+r, 1e-9), -t)
    return max([n/100 for n in range(60, 96, 2)], key=score)


def report(rows, predictions, thresholds=None):
    stats = [match(rows, predictions, label) for label in LABELS]
    if thresholds is None:
        thresholds = [tune(s) for s in stats]
    return thresholds, {label: counts(s, t) for label, s, t in zip(LABELS, stats, thresholds, strict=True)}
