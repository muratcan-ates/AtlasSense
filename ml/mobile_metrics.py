"""Common four-class mobile decoder. Same order and geometry as demo/mobile-head.mjs."""
from math import exp, log
from numbers import Real
import numpy as np

from features import LABELS
from metrics import counts, iou, match

FLOOR = .60


def decode(raw, cuts, grid=32, *, accept=None):
    if grid not in (32, 40, 48) or raw.shape != (grid, grid, 4, 5) or len(cuts) != 4 or not all(
            isinstance(x, Real) and not isinstance(x, bool) and FLOOR <= x <= 1 for x in cuts):
        raise ValueError("Invalid mobile output or thresholds")
    candidates = []
    for y, x, c in np.argwhere(raw[..., 0] >= log(FLOOR/(1-FLOOR))):
        z, dx, dy, lw, lh = map(float, raw[y, x, c])
        if z < log(FLOOR/(1-FLOOR)) or not np.isfinite([z, dx, dy, lw, lh]).all():
            continue
        u, v = (int(x)+.5+dx)/grid, (int(y)+.5+dy)/grid
        rw, rh = (exp(min(2.8, max(-3., n)))/grid for n in (lw, lh))
        a, b = max(0., u-rw), max(0., v-rh)
        box = [a, b, min(1., u+rw)-a, min(1., v+rh)-b]
        if min(box[2:]) >= .007:
            candidates.append(dict(label=LABELS[c], box=box, score=1/(1+exp(-z))))

    # Vote on boundaries before applying per-class cutoffs. A weak adjacent
    # cell may help localise a bigger box but never generates a hit by itself.
    keep = []
    for p in sorted(candidates, key=lambda d: -d["score"]):
        if any(q["label"] == p["label"] and iou(q["box"], p["box"]) > .35 for q in keep):
            continue
        keep.append(p)
        if len(keep) == 20:
            break
    result = []
    for p in keep:
        if p["score"] < cuts[LABELS.index(p["label"])]:
            continue
        if p["label"] != "traffic cone":
            neighbours = [q for q in candidates if q["label"] == p["label"] and iou(q["box"], p["box"]) >= .35]
            denom = sum(q["score"]**3 for q in neighbours)
            p = dict(p, box=[sum(q["box"][j]*q["score"]**3 for q in neighbours)/denom for j in range(4)])
            if accept is not None and not accept(p, len(neighbours), grid):
                continue
        if not any(q["label"] == p["label"] and iou(q["box"], p["box"]) > .35 for q in result):
            result.append(p)
    return result


def f1(m):
    return 2*m["tp"]/max(1, m["targets"]+m["predictions"])


def objective(m):
    return f1(m)*m["precision"]**.5


def curves(rows, predictions):
    result = {}
    for label in LABELS:
        events = match(rows, predictions, label)
        result[label] = {}
        for j in range(60, 96, 2):
            m = counts(events, j/100)
            m.update(fp=m["predictions"]-m["tp"], small_tp=m["tp"]-m["larger_tp"],
                     small_targets=m["targets"]-m["larger_targets"])
            result[label][j/100] = m
    return result


def select(rows, predictions):
    thresholds, stats = [], {}
    for label, scores in curves(rows, predictions).items():
        threshold = max(scores, key=lambda t: (objective(scores[t]), scores[t]["precision"], -t))
        thresholds.append(threshold)
        stats[label] = scores[threshold]
    return thresholds, stats


# No class can take more than 80% of its own v0.7 validation errors.
CLASS_LIMITS = dict(zip(LABELS, (11, 17, 57, 13), strict=True))


def calibrate(rows, predictions, max_fp, limits=CLASS_LIMITS, quality_fn=objective):
    """Maximize macro quality within a validation FP budget, keeping every class active."""
    if not rows or any(r["fold"] != "val" for r in rows):
        raise ValueError("Calibration requires validation frames only")
    # Each state stores the best partial solution for exactly this many FP.
    states = {0: (0., 0, ())}
    tables = curves(rows, predictions)
    for label, scores in tables.items():
        new = {}
        for threshold, m in scores.items():
            if m["tp"] == 0 or m["fp"] > limits[label]:
                continue
            for previous, (quality, hits, cuts) in states.items():
                used = previous + m["fp"]
                if used > max_fp:
                    continue
                option = quality+quality_fn(m), hits+m["tp"], (*cuts, -threshold)
                if used not in new or option > new[used]:
                    new[used] = option
        states = new
    if not states:
        raise ValueError("No valid thresholds within budget for all four classes")
    best = max(states, key=lambda k: (states[k][0], states[k][1], -k))
    cuts = [-t for t in states[best][2]]
    return cuts, {k: tables[k][t] for k, t in zip(LABELS, cuts, strict=True)}
