"""Train a four-class detection head on the frozen mobile feature pyramid."""
import argparse
from collections import Counter
from copy import deepcopy
import json
from pathlib import Path
import time

import numpy as np
import torch
from torch import nn
from torch.nn import functional as F

from features import LABELS
from metrics import reviewed
from mobile_data import VALIDATION
from mobile_metrics import calibrate, decode, objective, select


def conv(n, m, size=1, stride=1):
    return nn.Sequential(nn.Conv2d(n, m, size, stride=stride, padding=size//2 if size == 3 else 0,
                                   bias=False), nn.BatchNorm2d(m), nn.ReLU())


def input_layer(n, m, step=1):
    return nn.Sequential(nn.BatchNorm2d(n, affine=False), conv(n, m, step, step))


class MobileHead(nn.Module):
    def __init__(self):
        super().__init__()
        self.edges = input_layer(16, 12, 2)
        self.local = input_layer(24, 12)
        self.medium = input_layer(88, 32)
        self.deep = input_layer(96, 16)
        self.neighbours = conv(48, 32, 3)
        self.mix = conv(56, 32, 3)
        self.context = conv(32, 32, 3)
        self.predict = nn.Conv2d(64, 20, 1)
        with torch.no_grad():
            self.predict.bias[0::5].fill_(-2.6)

    def forward(self, a, b, c, d):
        def up(t):
            return F.interpolate(t, scale_factor=2, mode="nearest")
        context = self.neighbours(torch.cat((self.medium(c), up(self.deep(d))), dim=1))
        dense = torch.cat((self.edges(a), self.local(b), up(context)), dim=1)
        m = self.mix(F.dropout2d(dense, .09, self.training))
        out = self.predict(torch.cat((m, self.context(m)), dim=1))
        return out.permute(0, 2, 3, 1).reshape(-1, out.shape[2], out.shape[3], 4, 5)


def target(row):
    t = np.zeros((32, 32, 4, 6), dtype=np.float32)
    for c, name in enumerate(LABELS):
        t[..., c, 5] = 1 if name in reviewed(row) else .025
    for obj in sorted(row["boxes"], key=lambda o: -o["box"][2]*o["box"][3]):
        c = LABELS.index(obj["label"])
        x, y, w, h = np.array(obj["box"])*32
        u, v = x+w/2, y+h/2
        if min(w, h) < .24 or w*h < .14:
            if not t[int(v), int(u), c, 0]:
                t[int(v), int(u), c, 5] = 0.
            continue
        for j in range(max(0, int(v)-1), min(32, int(v)+2)):
            for i in range(max(0, int(u)-1), min(32, int(u)+2)):
                dx, dy = u-i-.5, v-j-.5
                if abs(dx) <= min(1.25, max(.5, w*.27)) and abs(dy) <= min(1.25, max(.5, h*.27)):
                    t[j, i, c] = [1., dx, dy, np.log(w/2), np.log(h/2), 1.]
    if row["source"] == "synthetic":
        t[..., 5] *= .25
    if row["source"] == "LVIS cone composite":
        t[..., 5] *= .6
    # Compensate for many storefront regions per frame and few bin examples.
    t[..., 5] *= np.array([1.6, 1.5, .85, 1.])
    return t


def loss(pred, t, refine=False):
    y, weight = t[..., 0], t[..., 5]
    z = pred[..., 0]
    cls = F.binary_cross_entropy_with_logits(z, y, reduction="none")
    cls = cls*(y-z.sigmoid()).square()*(1+9*y)*weight
    pos = y.bool()
    a, b = pred[pos][:, 1:], t[pos][:, 1:5]
    delta = torch.cat(((a[:, :2]-b[:, :2])*(-b[:, 2:]).exp().clamp(.55, 3.),
                       a[:, 2:]-b[:, 2:]), dim=1)
    reg = F.smooth_l1_loss(delta, torch.zeros_like(delta), beta=.15, reduction="none")
    regression = 4*reg.sum(1)
    if refine:
        # Score tight boxes above poorly localized neighbours. Stop gradients
        # from the quality target so lowering IoU never helps classification.
        ra, rb = a[:, 2:].clamp(-4, 3).exp(), b[:, 2:].exp()
        left = torch.maximum(a[:, :2]-ra, b[:, :2]-rb)
        right = torch.minimum(a[:, :2]+ra, b[:, :2]+rb)
        intersection = (right-left).clamp_min(0).prod(1)
        jaccard = intersection/(4*(ra.prod(1)+rb.prod(1))-intersection).clamp_min(1e-6)
        regression = regression+2*(1-jaccard)
        factor = .06+.94*((jaccard.detach()-.2)/.45).clamp(0, 1)
        cls[pos] = cls[pos]*factor
    return (cls.sum()+(weight[pos]*regression).sum())/weight[pos].sum().clamp_min(1.)


class Samples:
    def __init__(self, folder):
        self.rows = json.loads((folder/"index.json").read_text(encoding="utf-8"))
        ids, owners = set(), {}
        for r in self.rows:
            key = r["key"], r["view"]
            if key in ids or owners.setdefault(r["digest"], r["key"]) != r["key"]:
                raise ValueError("Duplicate view or image")
            ids.add(key)
            if r["fold"] != "train" and not (r["fold"] == "val" and r["source"] in VALIDATION
                                             and r["view"] == "frame"):
                raise ValueError("Unexpected split, source or validation crop")
        self.train = torch.tensor([i for i, r in enumerate(self.rows) if r["fold"] == "train"])
        self.val = torch.tensor([i for i, r in enumerate(self.rows) if r["fold"] == "val"])
        if not len(self.train) or not len(self.val):
            raise ValueError("Training and validation data required")
        self.taps = [np.load(folder/f"tap{j}.npy", mmap_mode="r", allow_pickle=False) for j in range(4)]
        for tap, shape in zip(self.taps, ((16,64,64), (24,32,32), (88,16,16), (96,8,8)), strict=True):
            if tap.shape != (len(self.rows), *shape) or tap.dtype != np.float16:
                raise ValueError("Invalid cached features")
        self.truth = torch.zeros(len(self.rows), 32, 32, 4, 6, dtype=torch.float16)
        for i in self.train.tolist():
            self.truth[i] = torch.from_numpy(target(self.rows[i]))

    def batch(self, indices):
        return [torch.from_numpy(tap[indices.numpy()]).to(dtype=torch.float, memory_format=torch.channels_last)
                for tap in self.taps]


@torch.inference_mode()
def score(model, data, refine=False):
    model.eval()
    found = []
    for ids in data.val.split(32):
        raw = model(*data.batch(ids)).numpy()
        found.extend(decode(out, [.60]*4) for out in raw)
    rows = [data.rows[i] for i in data.val.tolist()]
    return calibrate(rows, found, 100) if refine else select(rows, found)


def train(args):
    torch.set_num_threads(args.threads)
    torch.manual_seed(800)
    args.output.mkdir(exist_ok=True, parents=True)
    data = Samples(args.cache)
    print(len(data.train), "train,", len(data.val), "validation", flush=True)
    head = MobileHead().to(memory_format=torch.channels_last)
    if args.refine:
        head.load_state_dict(torch.load(args.refine/"mobile.pt", weights_only=True, map_location="cpu"))
        averaged = deepcopy(head).eval().requires_grad_(False)
    opt = torch.optim.AdamW(head.parameters(), lr=.0014 if args.refine else .0035, weight_decay=.025)
    schedule = torch.optim.lr_scheduler.CosineAnnealingLR(opt, args.epochs, eta_min=.0002)
    best = -1
    for epoch in range(1, args.epochs+1):
        head.train()
        begin = time.perf_counter()
        values = []
        for ids in data.train[torch.randperm(len(data.train))].split(32):
            opt.zero_grad(set_to_none=True)
            value = loss(head(*data.batch(ids)), data.truth[ids].float(), bool(args.refine))
            value.backward()
            nn.utils.clip_grad_norm_(head.parameters(), 10.)
            opt.step()
            if args.refine:
                with torch.no_grad():
                    for a, b in zip(averaged.state_dict().values(), head.state_dict().values(), strict=True):
                        if a.is_floating_point():
                            a.lerp_(b, .025)
            values.append(value.item())
        schedule.step()
        trial = deepcopy(averaged if args.refine else head).eval().half().float()
        cuts, stats = score(trial, data, bool(args.refine))
        quality = np.mean([objective(m) for m in stats.values()])
        summary = [f"{m['tp']}+{m['fp']}" for m in stats.values()]
        print(epoch, f"{time.perf_counter()-begin:.1f}s loss={np.mean(values):.3f} score={quality:.4f}",
              summary, cuts, flush=True)
        if quality > best:
            best = quality
            torch.save(trial.state_dict(), args.output/"mobile.pt")
            sources = Counter(data.rows[i]["source"] for i in data.train.tolist() if data.rows[i]["view"] == "frame")
            info = dict(epoch=epoch, epochs=args.epochs, frames=sources, train_views=len(data.train),
                        validation_frames=len(data.val), thresholds=cuts, validation=stats)
            if args.refine:
                first = json.loads((args.refine/"selection.json").read_text(encoding="utf-8"))
                info.update(first_epoch=first["epoch"], first_epochs=first["epochs"])
            (args.output/"selection.json").write_text(json.dumps(info, ensure_ascii=False, indent=2)+"\n",
                                                      encoding="utf-8")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--cache", type=Path, required=True)
    parser.add_argument("--output", type=Path, required=True)
    parser.add_argument("--refine", type=Path, help="Start from the selected initial checkpoint")
    parser.add_argument("--threads", type=int, default=4)
    parser.add_argument("--epochs", type=int, default=16)
    train(parser.parse_args())
