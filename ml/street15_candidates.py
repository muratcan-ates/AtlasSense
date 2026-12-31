"""Fixed cone proposal pool and input sampling shared by training and scoring."""
from math import exp, log

import numpy as np
from PIL import Image

from adaptive_eval import propose, refine
from cone_eval import CONE, project
from metrics import iou
from mobile_metrics import decode
from street13_policy import POLICY, landmarks
from street14_policy import accept, features, parameters

SIDE = 256
TILE = 24
FLOOR = .24
MAX_EXTRA = 16


def weak(raw):
    """Extra proposals are never detections on their own."""
    cone = raw[:, :, 0]
    for y, x in np.argwhere(cone[:, :, 0] >= log(FLOOR/(1-FLOOR))):
        z, dx, dy, lw, lh = map(float, cone[y, x])
        u, v = (int(x)+.5+dx)/32, (int(y)+.5+dy)/32
        a, b = (exp(max(-3., min(2.8, v)))/32 for v in (lw, lh))
        l, t = max(0., u-a), max(0., v-b)
        w, h = min(1., u+a)-l, min(1., v+b)-t
        if min(w, h) >= .007:
            yield dict(label=CONE, score=1/(1+exp(-z)), box=[l, t, w, h])


def extras(base, full, zoom, region):
    candidates = list(weak(full))
    if region is not None:
        candidates.extend(project(weak(zoom), *region))
    seen = [p["box"] for p in base if p["label"] == CONE]
    items = []
    for p in sorted(candidates, key=lambda d: -d["score"]):
        b = p["box"]
        if min(b[2:]) >= .08 or any(iou(b, a) > .35 for a in seen):
            continue
        items.append(p)
        seen.append(b)
        if len(items) == MAX_EXTRA:
            break
    return items


def scan(image, infer, rules):
    """Share the base frame, optional v0.13 crop and NMS with both prior releases."""
    full = infer(image, return_raw=True)
    base = decode(full, POLICY["cuts"], 32, accept=lambda *a: landmarks(*a, POLICY))
    region = propose(full, grid=32, hint=POLICY["hint"])
    zoom = None
    if region is not None:
        u, v, s = region
        w, h = image.size
        zoom = infer(image, (u*w, v*h, (u+s)*w, (v+s)*h), return_raw=True)
        base = refine(base, project(decode(zoom, POLICY["cuts"], 32), u, v, s), POLICY)
    kept = [accept(features(p, full[..., 0]), rules[p["label"]]) for p in base]
    rgb = np.asarray(image.resize((SIDE, SIDE), Image.Resampling.BILINEAR), dtype=np.uint8)
    return rgb, base, kept, extras(base, full, zoom, region), region


def patches(rgb, boxes):
    """Bilinear 2x context crop at pixel centres. Repeat the border out of frame."""
    x, y, w, h = np.asarray(boxes, dtype=np.float64).reshape(-1, 4).T
    axis = (np.arange(TILE) + .5)*2/TILE - .5

    def resample(start, size):
        t = np.clip((start[:, None]+size[:, None]*axis)*SIDE-.5, 0, SIDE-1)
        lo = t.astype(np.int32)
        return lo, np.minimum(lo+1, SIDE-1), t-lo

    left, right, a = resample(x, w)
    top, bottom, b = resample(y, h)
    def interp(row):
        return (rgb[row[:, :, None], left[:, None, :]]*(1-a[:, None, :, None]) +
                rgb[row[:, :, None], right[:, None, :]]*a[:, None, :, None])
    data = interp(top)*(1-b[:, :, None, None])+interp(bottom)*b[:, :, None, None]
    return data.astype(np.float32)
