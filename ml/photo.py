"""Select per-class still-photo views on validation frames. Never crop live AR frames."""
import argparse
from itertools import product
import json
from pathlib import Path

import numpy as np
from PIL import Image
import torch

from features import ENCODER, LABELS, pixels, read_rows, save_features
from hashlib import sha256
from metrics import decode, iou, report
from train import StreetHead

TILES = list(product([0., .43], repeat=2))
SIZE = .57


def merge(views):
    extended = []
    for crop, (u, v) in zip(views[1:], TILES, strict=True):
        for obj in crop:
            x, y, w, h = obj["box"]
            # Reject objects truncated by an artificial tile boundary.
            if ((x < .02 and u > 0) or (y < .02 and v > 0) or
                    (x+w > .98 and u == 0) or (y+h > .98 and v == 0)):
                continue
            extended.append(dict(obj, box=[u+x*SIZE, v+y*SIZE, w*SIZE, h*SIZE]))
    kept = []
    for obj in sorted(extended + views[0], key=lambda item: -item["score"]):
        if not any(p["label"] == obj["label"] and iou(p["box"], obj["box"]) > .35 for p in kept):
            kept.append(obj)
    return kept[:20]


def f1(m):
    return 2*m["tp"]/max(1, m["targets"]+m["predictions"])


@torch.no_grad()
def run(args):
    import onnxruntime as ort
    if sha256(args.encoder.read_bytes()).hexdigest() != ENCODER:
        raise ValueError("Wrong encoder")
    torch.set_num_threads(2)
    opt = ort.SessionOptions()
    opt.intra_op_num_threads = 3
    session = ort.InferenceSession(str(args.encoder), opt, providers=["CPUExecutionProvider"])
    net = StreetHead()
    net.load_state_dict(torch.load(args.model / "head.pt", map_location="cpu", weights_only=True))
    net.eval()
    args.cache.mkdir(parents=True, exist_ok=True)
    rows = [r for r in read_rows(args.manifests) if r["source"] != "synthetic"]
    full = json.loads((args.model/"metrics.json").read_text(encoding="utf-8"))
    config = {}
    for fold in ("val", "test"):
        current = [r for r in rows if r["fold"] == fold]
        estimates = []
        for row in current:
            with Image.open(row["path"]) as opened:
                image = opened.convert("RGB")
            def feature(crop):
                result, = session.run(["last_hidden_state"], {"pixel_values": pixels(image, crop, False)})
                return result[0, 1:].reshape(16, 16, 384)
            file = args.cache / (row["digest"] + ".npy")
            if not file.exists():
                save_features(file, np.stack([feature((u, v, SIZE, SIZE)) for u, v in TILES]).astype("<f2"))
            x = np.concatenate([feature((0., 0., 1., 1.))[None].astype("<f2"), np.load(file, allow_pickle=False)])
            estimates.append(merge([decode(o, .6) for o in net(torch.from_numpy(x)).numpy()]))
        if fold == "val":
            thresholds, val = report(current, estimates)
            use_tiles = [f1(val[k]) > f1(full["validation"][k]) for k in LABELS]
            config["zoom"] = use_tiles
            config["thresholds"] = [thresholds[i] if flag else full["thresholds"][i]
                                    for i, flag in enumerate(use_tiles)]
        field = "validation" if fold == "val" else "test"
        stats = report(current, estimates, config["thresholds"])[1]
        config[field] = {k: stats[k] if use_tiles[i] else full[field][k] for i, k in enumerate(LABELS)}
        print(field, config[field], flush=True)
    (args.model / "photo.json").write_text(json.dumps(config, indent=2)+"\n", encoding="utf-8")
    settings = {k: config[k] for k in ("zoom", "thresholds")}
    (args.model / "street-photo.mjs").write_text("export const photoSettings="+json.dumps(settings)+"\n",
                                                 encoding="utf-8")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("manifests", nargs="+", type=Path)
    parser.add_argument("--model", type=Path, required=True)
    parser.add_argument("--encoder", type=Path, required=True)
    parser.add_argument("--cache", type=Path, required=True)
    run(parser.parse_args())
