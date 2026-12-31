"""Decode and validate the high resolution head with the original IoU matching rule."""
from math import exp, log
import numpy as np

from detail_data import CLASSES, GRID
from metrics import counts, iou, match


def suppress(candidates, threshold=.33):
    keep = []
    for obj in sorted(candidates, key=lambda o: -o["score"]):
        if not any(obj["label"] == p["label"] and iou(obj["box"], p["box"]) > threshold for p in keep):
            keep.append(obj)
        if len(keep) == 20:
            break
    return keep


def refine_shops(candidates, keep):
    # Adjacent positive cells can vote for slightly different boundaries of
    # one window. Average coordinates, keep the winning score, then recheck
    # overlap. Never shift a cone because another cone is close to it.
    refined = []
    for obj in keep:
        if obj["label"] != "storefront":
            refined.append(obj)
            continue
        group = [p for p in candidates if p["label"] == obj["label"] and iou(p["box"], obj["box"]) >= .33]
        weights = [p["score"]**3 for p in group]
        box = [sum(w*p["box"][j] for w, p in zip(weights, group))/sum(weights) for j in range(4)]
        refined.append(dict(obj, box=box))
    return suppress(refined)


def decode(raw, floor=.60, refine=True):
    result = []
    for y, x, c in np.argwhere(raw[..., 0] >= log(floor/(1-floor))):
        z, dx, dy, lw, lh = map(float, raw[y, x, c])
        if not np.isfinite([z, dx, dy, lw, lh]).all():
            continue
        u, v = float((x+.5+dx)/GRID), float((y+.5+dy)/GRID)
        w, h = [exp(min(2.8, max(-3., n)))/GRID for n in (lw, lh)]
        a, b = max(0., u-w), max(0., v-h)
        box = [a, b, min(1., u+w)-a, min(1., v+h)-b]
        if min(box[2:]) >= .007:
            result.append(dict(label=CLASSES[c], box=box, score=1/(1+exp(-z))))
    keep = suppress(result)
    return refine_shops(result, keep) if refine else keep


def f1(metrics):
    return 2*metrics["tp"]/max(1, metrics["predictions"]+metrics["targets"])


def evaluate(rows, predictions, thresholds=None):
    stats, cuts = {}, []
    for i, label in enumerate(CLASSES):
        events = match(rows, predictions, label)
        def rank(t):
            m = counts(events, t)
            # Balance localisation precision and recall. A flood of poor
            # detections shouldn't win purely by recovering extra annotations.
            return (f1(m) * (m["precision"]**.35), m["precision"], -t)
        cut = thresholds[i] if thresholds else max([j/100 for j in range(60, 96, 2)], key=rank)
        m = counts(events, cut)
        m.update(fp=m["predictions"]-m["tp"], small_targets=m["targets"]-m["larger_targets"],
                 small_tp=m["tp"]-m["larger_tp"])
        stats[label] = m
        cuts.append(cut)
    return cuts, stats
