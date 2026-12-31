"""Cone verification on the full 256 px frame. No application code needs Torch."""
from math import exp, log
import numpy as np

from cone15 import load_verifier, predict
from metrics import iou
from street15_candidates import CONE, FLOOR, MAX_EXTRA, patches, scan

POLICY = dict(floor=FLOOR, limit=MAX_EXTRA, veto=-2.5, restore=2., add=2., adjust=.25, refine=.5)


# An opt-in conservative profile for new candidates only. These are logit
# thresholds for the two training targets, not calibrated probabilities.
STRICT = dict(object_min=log(19.), alignment_min=0.)


def evidence(rgb, boxes, verifier, *, strict=False):
    if not boxes:
        return []
    # Mirror the local patch and undo the reflection on its x displacement.
    tiles = patches(rgb, boxes)
    n = len(tiles)
    out = predict(np.concatenate((tiles, tiles[:, :, ::-1])), verifier)
    out[n:, 2] *= -1
    mean = (out[:n]+out[n:])*.5
    if strict:
        mean = np.column_stack((mean, np.minimum(out[:n, :2], out[n:, :2])))
    return mean.tolist()


def shifted(box, offset, amount):
    if not amount:
        return box
    x, y, w, h = box
    dx, dy, dw, dh = [amount*max(-.45, min(.45, val)) for val in offset]
    u, v = x+w*(.5+dx), y+h*(.5+dy)
    a, b = w*exp(dw)/2, h*exp(dh)/2
    l, t = max(0., u-a), max(0., v-b)
    return [l, t, min(1., u+a)-l, min(1., v+b)-t]


def margin(score, output):
    return log(score/max(1.e-12, 1-score)) + .5*(output[0]+output[1])


def select(base, kept, extra, outputs, policy=POLICY, *, strict=False, context=False):
    """Consider only small cone boxes. Existing detections always get priority."""
    results, additions = [], []
    candidates = iter(outputs)
    for i, item in enumerate(base+extra):
        old = i < len(base)
        retain = old and kept[i]
        if item["label"] != CONE or min(item["box"][2:]) >= .08:
            if retain:
                results.append(item)
            continue
        out = next(candidates)
        value = margin(item["score"], out)
        if retain:
            if value < policy["veto"]:
                continue
            adjusted = shifted(item["box"], out[2:6], policy["refine"])
            if policy["refine"] and not any(p["label"] == CONE and iou(adjusted, p["box"]) > .35
                    for p in results+base[i+1:]):
                item = dict(item, box=adjusted)
            results.append(dict(item, coneEvidence=list(out[:2])) if context else item)
        elif value >= (policy["restore"] if old else policy["add"]):
            if strict and (out[6] < STRICT["object_min"] or out[7] < STRICT["alignment_min"]):
                continue
            box = shifted(item["box"], out[2:6], policy["adjust"])
            if min(box[2:]) >= .007:
                # Reserve [0.60, 0.65] for secondary detections. Never rank one
                # ahead of an original v0.14 cone (minimum score 0.66).
                proposal = dict(label=CONE, box=box, score=.6+.05/(1+exp(-value)))
                if context:
                    proposal["coneEvidence"] = list(out[:2])
                additions.append(proposal)
    if next(candidates, None) is not None:
        raise ValueError("Unexpected verifier output")
    for p in sorted(additions, key=lambda a: -a["score"]):
        if len(results) >= 20:
            break
        if not any(q["label"] == CONE and iou(p["box"], q["box"]) > .35 for q in results):
            results.append(p)
    return results


def compare(image, infer, rules, verifier, *, strict=False, context=False):
    rgb, base, kept, extra, region = scan(image, infer, rules)
    boxes = [p["box"] for p in base+extra if p["label"] == CONE and min(p["box"][2:]) < .08]
    outputs = evidence(rgb, boxes, verifier, strict=strict)
    return base, [p for p, k in zip(base, kept, strict=True) if k], select(base, kept, extra, outputs, strict=strict, context=context), region
