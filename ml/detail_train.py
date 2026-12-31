"""AtlasSense v0.6 — train the RGB and patch feature head without touching test images."""
import argparse
import base64
from collections import Counter
from copy import deepcopy
import json
from pathlib import Path
import time

import numpy as np
import torch
from torch import nn
from torch.nn import functional as F

from detail_data import BASE, CLASSES, GRID, examples, target
from detail_metrics import decode, evaluate, f1


def block(n, m, size=1, stride=1):
    return nn.Sequential(nn.Conv2d(n, m, size, stride=stride, padding=1 if size == 3 else 0,
                                   bias=False), nn.BatchNorm2d(m), nn.ReLU())


class DetailHead(nn.Module):
    def __init__(self):
        super().__init__()
        self.semantic = block(384, 24)
        self.texture = block(3, 24, 7, 7)
        self.mix = block(48, 32, 3)
        self.context = block(32, 32, 3)
        self.predict = nn.Conv2d(64, 10, 1)
        self.register_buffer("mean", torch.zeros(384))
        self.register_buffer("scale", torch.ones(384))
        with torch.no_grad():
            self.predict.bias[0::5].fill_(-2.6)

    def forward(self, features, rgb):
        x = ((features.float()-self.mean)*self.scale).clamp(-5., 5.)
        x = F.dropout(x, .10, self.training)
        low = self.semantic(x.permute(0, 3, 1, 2))
        up = F.interpolate(low, scale_factor=2, mode="nearest")
        image = rgb.float()/64.-2.
        if self.training:
            image = image*(1+.08*torch.randn((len(image),1,1,1))) + .08*torch.randn((len(image),1,1,3))
        fine = self.texture(image.permute(0, 3, 1, 2))
        mixed = self.mix(torch.cat((up, fine), dim=1))
        context = self.context(mixed)
        scores = self.predict(torch.cat((mixed, context), dim=1))
        return scores.permute(0, 2, 3, 1).reshape(-1, GRID, GRID, 2, 5)


def loss(pred, t):
    labels, weights = t[..., 0], t[..., 5]
    logits = pred[..., 0]
    focus = F.binary_cross_entropy_with_logits(logits, labels, reduction="none")
    focus = focus*(labels-logits.sigmoid()).square()*(1+9*labels)*weights
    # Regress positive cells only. Scale centre errors by object size, so
    # a one-pixel displacement on a small cone is not treated as negligible.
    pos = labels.bool()
    a, b = pred[pos][:, 1:], t[pos][:, 1:5]
    diff = (a[:, :2]-b[:, :2]) * (-b[:, 2:]).exp().clamp(.6, 3.)
    reg = F.smooth_l1_loss(torch.cat((diff, a[:, 2:]-b[:, 2:]), 1),
                           torch.zeros_like(a), beta=.18, reduction="none")
    total = (focus.sum()+4*(weights[pos]*reg.sum(1)).sum()) / weights[pos].sum().clamp_min(1.)
    return total


def gather(pairs, cache):
    samples = list(examples(pairs, {"train", "val"}, cache))
    samples = [(r, f, x) for r, f, x in samples if r["fold"] == "train" or r["source"] in BASE]
    rows = [r for r, _, _ in samples]
    n = len(rows)
    features = torch.empty(n, 16, 16, 384, dtype=torch.float16)
    rgb = torch.empty(n, 224, 224, 3, dtype=torch.uint8)
    truth = torch.empty(n, GRID, GRID, 2, 6)
    for i, (r, f, x) in enumerate(samples):
        features[i] = torch.from_numpy(np.load(f, allow_pickle=False))
        rgb[i] = torch.from_numpy(np.load(x, allow_pickle=False))
        truth[i] = torch.from_numpy(target(r))
    return rows, features, rgb, truth


@torch.no_grad()
def fused(net):
    model = deepcopy(net).eval()
    for name in ("semantic", "texture", "mix", "context"):
        block = getattr(model, name)
        block[0] = torch.nn.utils.fuse_conv_bn_eval(block[0], block[1])
        block[1] = nn.Identity()
    return model.half().float()


def export(model, thresholds, output):
    params = [model.mean, model.scale]
    for op in (model.semantic[0], model.texture[0], model.mix[0], model.context[0], model.predict):
        params.extend((op.weight.permute(0, 2, 3, 1), op.bias))
    packed = b"".join(p.detach().numpy().astype("<f2").tobytes() for p in params)
    text = "// AtlasSense detail head 0.6, CC BY-SA 4.0. See ml/README.md for credits.\n"
    text += "export const liveCuts=" + json.dumps(thresholds) + "\n"
    text += "export const detailWeights=" + json.dumps(base64.b64encode(packed).decode()) + "\n"
    (output/"detail-weights.mjs").write_text(text, encoding="utf-8")
    torch.save(model.state_dict(), output/"detail.pt")


def restore(path):
    model = fused(DetailHead())
    model.load_state_dict(torch.load(path, weights_only=True, map_location="cpu"))
    return model


@torch.no_grad()
def validation(model, rows, features, rgb, indices):
    preds = []
    for ids in indices.split(32):
        raw = model(features[ids], rgb[ids]).numpy()
        preds.extend(decode(x, refine=False) for x in raw)
    return evaluate([rows[i] for i in indices.tolist()], preds)


def train(args):
    torch.set_num_threads(args.threads)
    torch.manual_seed(600)
    args.output.mkdir(exist_ok=True, parents=True)
    rows, features, rgb, truth = gather(args.data, args.cache)
    train_ids = torch.tensor([i for i,r in enumerate(rows) if r["fold"] == "train"])
    val = torch.tensor([i for i,r in enumerate(rows) if r["fold"] == "val"])
    if not len(train_ids) or not len(val):
        raise ValueError("Training and a separate validation set are required")
    sources = Counter(rows[i]["source"] for i in train_ids.tolist() if rows[i]["view"] == "frame")
    print("Train:", sources, len(train_ids), "views, validation:", len(val), flush=True)
    model = DetailHead().to(memory_format=torch.channels_last)
    std, mean = torch.std_mean(features[train_ids[::10],::2,::2].float(), dim=(0,1,2))
    model.mean.copy_(mean)
    model.scale.copy_(1/std.clamp_min(.10))
    opt = torch.optim.AdamW(model.parameters(), lr=.003, weight_decay=.03)
    schedule = torch.optim.lr_scheduler.CosineAnnealingLR(opt, args.epochs, eta_min=.0002)
    best = -1
    for epoch in range(1, args.epochs+1):
        begin = time.perf_counter()
        losses = []
        model.train()
        for ids in train_ids[torch.randperm(len(train_ids))].split(24):
            opt.zero_grad(set_to_none=True)
            step = loss(model(features[ids], rgb[ids]), truth[ids])
            step.backward()
            nn.utils.clip_grad_norm_(model.parameters(), 10.)
            opt.step()
            losses.append(step.item())
        schedule.step()
        trial = fused(model)
        cuts, stats = validation(trial, rows, features, rgb, val)
        score = sum(f1(m) * m["precision"]**.35 for m in stats.values()) / len(CLASSES)
        print(epoch, f"{time.perf_counter()-begin:.1f}s loss={np.mean(losses):.3f} score={score:.4f}",
              [f"{m['tp']}/{m['predictions']}/{m['targets']}" for m in stats.values()], cuts, flush=True)
        if score > best:
            best = score
            export(trial, cuts, args.output)
            record = dict(epoch=epoch, train_frames=sources, train_views=len(train_ids),
                          validation_frames=len(val), thresholds=cuts, validation=stats)
            (args.output/"selection.json").write_text(json.dumps(record, indent=2, ensure_ascii=False)+"\n",
                                                      encoding="utf-8")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--data", nargs=2, action="append", type=Path, required=True)
    parser.add_argument("--output", type=Path, required=True)
    parser.add_argument("--cache", type=Path, required=True)
    parser.add_argument("--threads", type=int, default=5)
    parser.add_argument("--epochs", type=int, default=14)
    train(parser.parse_args())
