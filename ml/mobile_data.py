"""Freeze MobileNetV3-Small up to block 9. Cache local features for training and validation only."""
import argparse
from collections import Counter
from hashlib import sha256
import json
from pathlib import Path

import numpy as np
from PIL import Image
import torch
from torch import nn

from features import crop_boxes, read_rows, views

BACKBONE_SHA = "047dcff4addef86ea5bc2eff13c9614dc11f47ab1160d0a71a25e7db994f4e1f"
VALIDATION = {"LVIS v1", "CMP Facade Database"}
SIZE = 256


class MobileFeatures(nn.Module):
    def __init__(self, path):
        super().__init__()
        from torchvision.models import mobilenet_v3_small
        if sha256(path.read_bytes()).hexdigest() != BACKBONE_SHA:
            raise ValueError("Expected torchvision mobilenet_v3_small-047dcff4.pth")
        model = mobilenet_v3_small(weights=None)
        model.load_state_dict(torch.load(path, map_location="cpu", weights_only=True))
        self.blocks = model.features[:10].eval().requires_grad_(False)
        self.register_buffer("mean", torch.tensor([.485, .456, .406]).view(1, 3, 1, 1))
        self.register_buffer("std", torch.tensor([.229, .224, .225]).view(1, 3, 1, 1))

    def forward(self, rgb):
        x = (rgb.permute(0, 3, 1, 2).float()/255.-self.mean)/self.std
        taps = []
        for i, layer in enumerate(self.blocks):
            x = layer(x)
            if i in (1, 3, 6, 8, 9):
                taps.append(x)
        return taps[0], taps[1], torch.cat((taps[2], taps[3]), dim=1), taps[4]


def training_views(manifests):
    """Split first. Preserve source groups, negatives and the v0.6 crop schedule."""
    for row in read_rows(manifests):
        if row["fold"] != "train" and not (row["fold"] == "val" and row["source"] in VALIDATION):
            continue
        count = {"ROD v4": 1, "LVIS cone composite": 0}.get(row["source"], 2)
        for name, region, flip in views(row, count):
            yield row, name, region, flip


def image_view(path, region, flip):
    with Image.open(path) as opened:
        im = opened.convert("RGB")
    x, y, w, h = region
    iw, ih = im.size
    box = (x*iw, y*ih, min(iw, (x+w)*iw), min(ih, (y+h)*ih))
    view = im.resize((SIZE, SIZE), Image.Resampling.BILINEAR, box=box)
    if flip:
        view = view.transpose(Image.Transpose.FLIP_LEFT_RIGHT)
    return np.asarray(view, dtype=np.uint8)


@torch.inference_mode()
def extract(args):
    torch.set_num_threads(args.threads)
    net = MobileFeatures(args.backbone).eval().to(memory_format=torch.channels_last)
    samples = list(training_views(args.manifests))
    print(Counter((r["fold"], r["source"]) for r, *_ in samples), flush=True)
    args.output.mkdir(exist_ok=True, parents=True)
    index = args.output/"index.json"
    if index.exists():
        raise ValueError("Use a new cache directory to avoid mixing datasets.")
    records = []
    arrays = []
    for i in range(0, len(samples), 32):
        batch = []
        for r, name, crop, flip in samples[i:i+32]:
            batch.append(image_view(r["path"], crop, flip))
            records.append(dict(key=r["key"], source=r["source"], digest=r["digest"],
                                fold=r["fold"], view=name, reviewed=r.get("reviewed"),
                                boxes=crop_boxes(r["boxes"], crop, flip)))
        outputs = net(torch.from_numpy(np.stack(batch)))
        for j, out in enumerate(outputs):
            if i == 0:
                path = args.output / f"tap{j}.npy"
                arrays.append(np.lib.format.open_memmap(path, "w+", dtype="<f2",
                                                        shape=(len(samples), *out.shape[1:])))
            if not torch.isfinite(out).all() or out.abs().max() > 65504:
                raise ValueError("Invalid features")
            arrays[j][i:i+len(batch)] = out.numpy()
        if i % 512 == 0:
            print(i, "/", len(samples), flush=True)
    for a in arrays:
        a.flush()
    index.write_text(json.dumps(records, ensure_ascii=False), encoding="utf-8")
    print("Cached", len(samples), "views", flush=True)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("manifests", type=Path, nargs="+")
    parser.add_argument("--backbone", type=Path, required=True)
    parser.add_argument("--output", type=Path, required=True)
    parser.add_argument("--threads", type=int, default=4)
    extract(parser.parse_args())
