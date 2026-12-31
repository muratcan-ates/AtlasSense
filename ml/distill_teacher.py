"""Training-only targets from the two frozen DINOv2 heads shipped in v0.7."""
import argparse
from hashlib import sha256
import json
from pathlib import Path

import numpy as np
import torch
from torch.nn import functional as F

from detail_data import examples
from detail_train import DetailHead, fused
from features import ENCODER, LABELS
from mobile_synthetic import HEADS, unpack
from train import StreetHead


def join_views(rows, items):
    # Both pipelines split before making crops. Match exact crops, not array
    # positions or mere source image IDs. Validation must not enter the cache.
    remaining = {}
    for i, row in enumerate(rows):
        if row["fold"] != "train":
            if row["fold"] != "val" or row["view"] != "frame":
                raise ValueError("Unexpected mobile split")
            continue
        uid = row["digest"], row["view"]
        if uid in remaining:
            raise ValueError("Duplicate mobile view")
        remaining[uid] = i
    paired = []
    for teacher, features, rgb in items:
        uid = (teacher["features"].split("-")[0], teacher["view"])
        i = remaining.pop(uid, None)
        if i is None or teacher["fold"] != "train" or any(
            rows[i].get(k) != teacher.get(k) for k in ("key", "source", "boxes", "reviewed")
        ):
            raise ValueError("Stale, repeated or misaligned teacher view")
        paired.append((i, features, rgb))
    if remaining or not paired:
        raise ValueError("Incomplete teacher coverage")
    return sorted(paired)


def align(coarse, fine):
    # The old coarse head reports 16x16 cell-centred logits. The detail
    # teacher and student use 32x32. Keep channels in the actual browser order.
    large = F.interpolate(coarse[..., 0].permute(0, 3, 1, 2), size=(32, 32),
                          mode="bilinear", align_corners=False)
    return torch.stack((fine[..., 0, 0], large[:, 1], fine[..., 1, 0], large[:, 3]), dim=-1)


@torch.inference_mode()
def extract(args):
    torch.set_num_threads(args.threads)
    index = args.cache/"index.json"
    rows = json.loads(index.read_text(encoding="utf-8"))
    paired = join_views(rows, examples(args.data, {"train"}, args.rgb))
    coarse, _ = unpack("street", StreetHead(), "packed", "thresholds")
    fine, _ = unpack("detail", fused(DetailHead()), "detailWeights", "liveCuts")
    logits = np.empty((len(paired), 32, 32, 4), dtype="<f2")
    for start in range(0, len(paired), 32):
        batch = paired[start:start+32]
        def tensor(j):
            return torch.from_numpy(np.stack([np.load(pair[j], allow_pickle=False) for pair in batch]))
        features, rgb = tensor(1), tensor(2)
        raw = align(coarse(features), fine(features, rgb))
        if not torch.isfinite(raw).all() or raw.abs().max() > 65504:
            raise ValueError("Non-finite teacher output")
        logits[start:start+len(batch)] = raw.numpy()
    meta = dict(views=len(paired), index_sha256=sha256(index.read_bytes()).hexdigest(),
                encoder_sha256=ENCODER, head_sha256=HEADS, labels=LABELS)
    args.output.parent.mkdir(parents=True, exist_ok=True)
    np.savez(args.output, logits=logits, indices=[x[0] for x in paired], meta=json.dumps(meta))
    print(meta)


def load_targets(path, folder, train):
    with np.load(path, allow_pickle=False) as data:
        meta = json.loads(str(data["meta"]))
        raw = data["logits"]
        if (meta["index_sha256"] != sha256((folder/"index.json").read_bytes()).hexdigest()
                or meta["head_sha256"] != HEADS or meta["encoder_sha256"] != ENCODER
                or meta["labels"] != LABELS or meta["views"] != len(train)
                or not np.array_equal(data["indices"], train.numpy())
                or raw.shape != (len(train), 32, 32, 4) or raw.dtype != np.float16
                or not np.isfinite(raw).all()):
            raise ValueError("Incompatible teacher cache")
    return torch.from_numpy(raw).float(), meta


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--data", type=Path, nargs=2, action="append", required=True)
    for name in ("cache", "rgb", "output"):
        parser.add_argument("--"+name, type=Path, required=True)
    parser.add_argument("--threads", type=int, default=3)
    extract(parser.parse_args())
