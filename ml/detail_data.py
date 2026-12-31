"""Pair frozen 16x16 DINOv2 features with their exact RGB views for the detail head."""
from pathlib import Path
import json
import numpy as np
from PIL import Image

from features import read_rows, views, crop_boxes, save_features
from metrics import reviewed

CLASSES = ("traffic cone", "storefront")
BASE = ("LVIS v1", "CMP Facade Database")
GRID = 32


def rgb_view(image, crop, flip):
    iw, ih = image.size
    x, y, w, h = crop
    bounds = (x*iw, y*ih, min(iw, (x+w)*iw), min(ih, (y+h)*ih))
    tile = image.resize((224, 224), Image.Resampling.BILINEAR, box=bounds)
    if flip:
        tile = tile.transpose(Image.Transpose.FLIP_LEFT_RIGHT)
    return np.asarray(tile, dtype=np.uint8)


def examples(pairs, folds, cache):
    """Look up the original pixels, verify cached view identity and reject leakage."""
    cache.mkdir(parents=True, exist_ok=True)
    ids, digests, view_ids = set(), set(), set()
    for manifest, folder in pairs:
        source_rows = {}
        for row in read_rows([manifest]):
            if row["digest"] in digests or row["key"] in ids:
                raise ValueError(f"Repeated frame: {row['key']}")
            digests.add(row["digest"])
            ids.add(row["key"])
            source_rows[row["key"]] = row
        for line in (folder/"features.jsonl").read_text(encoding="utf-8").splitlines():
            item = json.loads(line)
            row = source_rows[item["key"]]
            kind = item["view"]
            if (item["fold"] != row["fold"] or item["source"] != row["source"]
                    or item.get("reviewed") != row.get("reviewed")
                    or item["features"] != f"{row['digest']}-{kind}.npy"):
                raise ValueError("Feature/image mismatch")
            if row["fold"] not in folds:
                continue
            uid = (row["digest"], kind)
            if uid in view_ids:
                raise ValueError("Repeated crop")
            view_ids.add(uid)
            options = {name: (region, flip) for name, region, flip in views(row, 2)}
            region, flip = options[kind]
            if item["boxes"] != crop_boxes(row["boxes"], region, flip):
                raise ValueError(f"Stale annotation: {row['key']}")
            rgb = cache / item["features"]
            if not rgb.exists():
                with Image.open(row["path"]) as opened:
                    save_features(rgb, rgb_view(opened.convert("RGB"), region, flip))
            yield item, folder/item["features"], rgb


def target(row):
    # Independent class channels. A different dataset's unlabelled street
    # furniture must not become a confident negative for the other class.
    t = np.zeros((GRID, GRID, 2, 6), dtype=np.float32)
    for c, label in enumerate(CLASSES):
        t[:, :, c, 5] = 1 if label in reviewed(row) else .025
    for obj in sorted(row["boxes"], key=lambda o: -o["box"][2]*o["box"][3]):
        if obj["label"] not in CLASSES:
            continue
        c = CLASSES.index(obj["label"])
        x, y, w, h = np.asarray(obj["box"])*GRID
        u, v = x+w/2, y+h/2
        if min(w, h) < .24 or w*h < .14:
            if not t[int(v), int(u), c, 0]:
                t[int(v), int(u), c, 5] = 0
            continue
        for j in range(max(0, int(v)-1), min(GRID, int(v)+2)):
            for i in range(max(0, int(u)-1), min(GRID, int(u)+2)):
                dx, dy = u-i-.5, v-j-.5
                if abs(dx) > min(1.25, max(.5, w*.27)) or abs(dy) > min(1.25, max(.5, h*.27)):
                    continue
                t[j, i, c] = [1., dx, dy, np.log(w/2), np.log(h/2), 1.]
    if row["source"] == "synthetic":
        t[..., 5] *= .32
    return t


if __name__ == "__main__":
    import argparse
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--data", type=Path, nargs=2, action="append", required=True)
    parser.add_argument("--cache", type=Path, required=True)
    args = parser.parse_args()
    print("RGB views", sum(1 for _ in examples(args.data, {"train", "val"}, args.cache)))
