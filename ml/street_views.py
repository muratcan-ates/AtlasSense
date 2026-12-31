"""Deterministic training-only street views from annotated source photos."""
import numpy as np
from PIL import Image

from compact_train import place
from features import crop_boxes, split
from mobile_data import SIZE

FULL = (0., 0., 1., 1.)


def _zoom(box, rng, minimum):
    """Keep the chosen target whole, including targets at the image edge."""
    x, y, w, h = box
    side = min(1., max(max(w, h)*rng.uniform(1.4, 2.4), minimum))
    u = np.clip(x-(side-w)*rng.uniform(.15, .85), 0., 1.-side)
    v = np.clip(y-(side-h)*rng.uniform(.15, .85), 0., 1.-side)
    return float(u), float(v), side, side


def _schedule(row, rng):
    boxes = row["boxes"]
    if row["source"] == "Türkiye":
        # Never mirror Turkish text. Two exposure variants, three wide
        # contexts and three closer views, alternating doors and signs.
        for scale in (1., 1., .68, .79, .90):
            yield FULL, scale
        for label, minimum in (("entrance", .60), ("storefront", .48), ("entrance", .78)):
            candidates = [o for o in boxes if o["label"] == label] or boxes
            if candidates:
                yield _zoom(candidates[rng.integers(len(candidates))]["box"], rng, minimum), 1.
            else:
                yield FULL, rng.uniform(.72, 1.)
        return
    cones = [o["box"] for o in boxes if o["label"] == "traffic cone"]
    if cones:
        cone = min(cones, key=lambda b: min(b[2:]))
        if min(cone[2:]) < .04:
            # Very small cones resemble the selective half-frame scan.
            yield _zoom(cone, rng, .50), 1.
            return
    yield FULL, rng.uniform(.74, .98)


def _lighting(pixels, rng):
    # Soft sloping shadow, exposure and mild white-balance variation.
    h, w = pixels.shape[:2]
    y, x = np.ogrid[:h, :w]
    edge = x/w + rng.uniform(-.65, .65)*(y/h-.5) - rng.uniform(.15, .85)
    ramp = np.clip(.5 + edge*rng.uniform(3., 8.), 0., 1.)
    gain = rng.uniform(.85, 1.22)*(1.-rng.uniform(.08, .32)*ramp)
    tint = rng.uniform(.94, 1.06, size=3)
    return np.clip(pixels*gain[..., None]*tint, 0, 255).astype(np.uint8)


def training_views(row, rng):
    """Yield eight Türkiye views or one CMP/LVIS view per checked training row.

    Supply rows verified by compact_train.training_frames and one seeded
    numpy Generator. Each output retains the source group and review scope.
    """
    if row.get("fold") != "train" or row.get("external_test"):
        raise ValueError("Street views require a training frame")
    group = row.get("group", row.get("key"))
    if group is not None and split(str(group)) != "train":
        raise ValueError("Unexpected source split")
    if row["source"] not in ("Türkiye", "CMP Facade Database", "LVIS v1"):
        raise ValueError("Unsupported source")
    with Image.open(row["path"]) as im:
        image = im.convert("RGB")
    iw, ih = image.size
    for region, scale in _schedule(row, rng):
        x, y, w, h = region
        bounds = x*iw, y*ih, min(iw, (x+w)*iw), min(ih, (y+h)*ih)
        side = round(SIZE*scale)
        tile = image.resize((side, side), Image.Resampling.BILINEAR, box=bounds)
        rgb = _lighting(np.asarray(tile), rng)
        # Same 55% visibility rule as the original mobile training cache.
        boxes = crop_boxes(row["boxes"], region, False)
        if side < SIZE:
            left, top = map(int, rng.integers(SIZE-side+1, size=2))
            canvas = np.empty((SIZE, SIZE, 3), dtype=np.uint8)
            canvas[:] = rgb.mean(axis=(0, 1))
            canvas[top:top+side, left:left+side] = rgb
            rgb = canvas
            boxes = place(boxes, (left, top, side, side), False)
        yield rgb, dict(row, boxes=boxes)
