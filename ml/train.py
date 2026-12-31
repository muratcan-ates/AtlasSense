"""Train the four-class AtlasSense detector on fixed q8 DINOv2 patch features."""
import argparse
import base64
from collections import Counter
from copy import deepcopy
import json
from math import log
from pathlib import Path
import time

import numpy as np
import torch
from torch import nn
from torch.nn import functional as F

from features import LABELS, REVISION
from metrics import decode, report, reviewed


class StreetHead(nn.Module):
    def __init__(self):
        super().__init__()
        self.project = nn.Conv2d(384, 48, 1)
        self.context = nn.Conv2d(48, 48, 3, padding=1)
        self.predict = nn.Conv2d(96, 20, 1)
        self.register_buffer("mean", torch.zeros(384))
        self.register_buffer("scale", torch.ones(384))
        with torch.no_grad():
            self.predict.bias[0::5].fill_(-2.)

    def forward(self, features):
        x = ((features.float() - self.mean)*self.scale).clamp(-5, 5)
        x = F.dropout(x, .08, self.training)
        patch = F.relu(self.project(x.permute(0, 3, 1, 2)))
        neighbourhood = F.relu(self.context(patch))
        raw = self.predict(torch.cat((patch, neighbourhood), 1))
        return raw.permute(0, 2, 3, 1).reshape(-1, 16, 16, 4, 5)


def target(row):
    # For each patch and class predict a centre offset and log size in patch units.
    # Separate channels permit nested entrance and storefront annotations.
    result = np.zeros((16, 16, 4, 6), dtype="f")
    for c, label in enumerate(LABELS):
        # Other classes may be visible but unlabelled in a partial dataset.
        result[:, :, c, 5] = 1 if label in reviewed(row) else .08
    for obj in sorted(row["boxes"], key=lambda o: -o["box"][2]*o["box"][3]):
        x, y, w, h = [n*16 for n in obj["box"]]
        c = LABELS.index(obj["label"])
        u, v = x+w/2, y+h/2
        if min(w, h) < .38 or w*h < .48:
            if not result[int(v), int(u), c, 0]:
                result[int(v), int(u), c, 5] = 0
            continue
        for j in range(max(0, int(v)-1), min(16, int(v)+2)):
            for i in range(max(0, int(u)-1), min(16, int(u)+2)):
                dx, dy = u-i-.5, v-j-.5
                if abs(dx) > min(1.1, max(.5, w*.25)) or abs(dy) > min(1.1, max(.5, h*.25)):
                    continue
                result[j, i, c] = [1., dx, dy, log(w/2), log(h/2), 1.]
    if row["source"] == "synthetic":
        result[..., 5] *= .4
    return result


def loss(raw, truth):
    obj, weight = truth[..., 0], truth[..., 5]
    pos = weight * obj
    logits = raw[..., 0]
    focal = F.binary_cross_entropy_with_logits(logits, obj, reduction="none")
    focal = focal * (logits.sigmoid()-obj).square() * (1 + 5*obj)
    reg = F.smooth_l1_loss(raw[..., 1:], truth[..., 1:5], beta=.25, reduction="none")
    return ((focal*weight).sum() + 3*(reg.sum(-1)*pos).sum()) / pos.sum().clamp_min(1)


def dataset(paths):
    rows, files, ids = [], [], set()
    for folder in paths:
        for line in (folder / "features.jsonl").read_text(encoding="utf-8").splitlines():
            row = json.loads(line)
            if row["view"] == "frame":
                digest = row["features"].split("-")[0]
                if digest in ids:
                    raise ValueError("Duplicate image across datasets")
                ids.add(digest)
            rows.append(row)
            files.append(folder / row["features"])
    features = torch.empty(len(rows), 16, 16, 384, dtype=torch.float16)
    targets = torch.empty(len(rows), 16, 16, 4, 6)
    for i, (row, path) in enumerate(zip(rows, files)):
        features[i] = torch.from_numpy(np.load(path, allow_pickle=False))
        targets[i] = torch.from_numpy(target(row))
    return rows, features, targets


@torch.no_grad()
def evaluate(net, rows, features, indices, thresholds=None):
    net.eval()
    predictions = []
    for batch in indices.split(32):
        raw = net(features[batch]).numpy()
        predictions.extend(decode(output, minimum=.6) for output in raw)
    return report([rows[i] for i in indices.tolist()], predictions, thresholds)


def export(net, thresholds, folder):
    # Little-endian f16 parameters, convolution order OHWI. No backbone or photos.
    parts = [net.mean, net.scale]
    for layer in [net.project, net.context, net.predict]:
        parts.extend([layer.weight.permute(0, 2, 3, 1), layer.bias])
    packed = b"".join(t.detach().numpy().astype("<f2").tobytes() for t in parts)
    header = "// Trained AtlasSense 0.5 head. CC BY-SA 4.0, see ml/README.md for credits.\n"
    header += "export const revision=" + json.dumps(REVISION) + "\n"
    header += "export const thresholds=" + json.dumps(thresholds) + "\n"
    header += "export const packed=" + json.dumps(base64.b64encode(packed).decode()) + "\n"
    (folder/"street-weights.mjs").write_text(header, encoding="utf-8")


def run(args):
    torch.manual_seed(500)
    torch.set_num_threads(args.threads)
    rows, features, targets = dataset(args.folders)
    groups = {fold: torch.tensor([i for i, row in enumerate(rows) if row["fold"] == fold and
              (fold == "train" or row["source"] != "synthetic")], dtype=torch.long)
              for fold in ("train", "val", "test")}
    synthetic = torch.tensor([i for i, row in enumerate(rows)
                              if row["fold"] == "test" and row["source"] == "synthetic"], dtype=torch.long)
    counts = Counter((r["source"], r["fold"]) for r in rows if r["view"] == "frame")
    print("Images:", counts, "Train with crops:", len(groups["train"]), flush=True)
    if any(len(g) == 0 for g in groups.values()):
        raise ValueError("Expected nonempty train/val/test sets with real images")
    args.output.mkdir(parents=True, exist_ok=True)
    net = StreetHead().to(memory_format=torch.channels_last)
    stats = features[groups["train"][::8], ::2, ::2].float()
    std, mean = torch.std_mean(stats, dim=(0, 1, 2))
    net.mean.copy_(mean)
    net.scale.copy_(1/std.clamp_min(.1))
    del stats
    opt = torch.optim.AdamW(net.parameters(), lr=.003, weight_decay=.02)
    schedule = torch.optim.lr_scheduler.CosineAnnealingLR(opt, args.epochs, eta_min=.0003)
    best = -1
    for epoch in range(1, args.epochs+1):
        start = time.perf_counter()
        net.train()
        train = groups["train"]
        losses = []
        for batch in train[torch.randperm(len(train))].split(32):
            opt.zero_grad(set_to_none=True)
            value = loss(net(features[batch]), targets[batch])
            value.backward()
            nn.utils.clip_grad_norm_(net.parameters(), 10.)
            opt.step()
            losses.append(value.item())
        schedule.step()
        # Round before validation so selected parameters match the shipped head.
        trial = deepcopy(net).half().float()
        thresholds, metrics = evaluate(trial, rows, features, groups["val"])
        f1 = np.mean([2*m["tp"]/max(1, m["targets"]+m["predictions"]) for m in metrics.values()])
        print(f"{epoch:2} {time.perf_counter()-start:.1f}s loss={np.mean(losses):.3f} val macro F1={f1:.3f}",
              [f"{m['tp']}/{m['predictions']}/{m['targets']}" for m in metrics.values()], thresholds, flush=True)
        if f1 > best:
            best, chosen, selected, cutoffs, val = f1, trial, epoch, thresholds, metrics
            export(chosen, cutoffs, args.output)
            torch.save(chosen.state_dict(), args.output/"head.pt")
    summary = dict(epoch=selected, train_views=len(groups["train"]), thresholds=cutoffs,
                   images={src: {k: counts[src, k] for k in groups} for src in sorted({r["source"] for r in rows})},
                   validation=val)
    if args.test:
        summary["test"] = evaluate(chosen, rows, features, groups["test"], cutoffs)[1]
        if len(synthetic):
            summary["synthetic_test"] = evaluate(chosen, rows, features, synthetic, cutoffs)[1]
    print(json.dumps(summary, indent=2))
    (args.output/"metrics.json").write_text(json.dumps(summary, indent=2)+"\n", encoding="utf-8")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("folders", type=Path, nargs="+")
    parser.add_argument("--output", type=Path, required=True)
    parser.add_argument("--epochs", type=int, default=18)
    parser.add_argument("--threads", type=int, default=4)
    parser.add_argument("--test", action="store_true", help="Report held-out metrics after model selection")
    run(parser.parse_args())
