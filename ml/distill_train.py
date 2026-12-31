"""Paired v0.8 fine-tuning with or without response distillation from v0.7."""
import argparse
from copy import deepcopy
from hashlib import sha256
import json
from pathlib import Path
import time

import numpy as np
import torch
from torch.nn import functional as F

from distill_teacher import load_targets
from mobile_eval import check_validation
from mobile_metrics import CLASS_LIMITS, calibrate, decode, f1
from mobile_train import MobileHead, Samples, loss


def soft_loss(student, teacher, temperature=1.35):
    """Focus on possible objects and disagreements, not the ocean of empty cells."""
    s, t = student / temperature, teacher.detach() / temperature
    probability = t.sigmoid()
    # Bernoulli KL in logit space. Weighting has no gradient and retains a
    # small background term. Hard annotations remain the source of box targets.
    kl = F.softplus(s) - F.softplus(t) - probability*(s-t)
    with torch.no_grad():
        mass = .001 + torch.maximum(teacher.detach(), student.detach()).sigmoid().pow(3)
    return temperature**2 * (mass*kl).sum()/mass.sum()


@torch.inference_mode()
def evaluate(head, data):
    found = []
    for ids in data.val.split(32):
        raw = head(*data.batch(ids)).numpy()
        found.extend(decode(out, [.60]*4) for out in raw)
    rows = [data.rows[i] for i in data.val.tolist()]
    cuts, metrics = calibrate(rows, found, sum(CLASS_LIMITS.values()), quality_fn=f1)
    quality = float(np.mean([f1(m) for m in metrics.values()]))
    return dict(thresholds=cuts, validation=metrics, macro_f1=quality)


def train(args):
    torch.set_num_threads(args.threads)
    torch.manual_seed(args.seed)
    if args.weight < 0 or args.epochs < 1:
        raise ValueError("Invalid training settings")
    data = Samples(args.cache)
    check_validation([data.rows[i] for i in data.val.tolist()])
    teacher, meta = load_targets(args.teacher, args.cache, data.train)
    head = MobileHead().to(memory_format=torch.channels_last)
    head.load_state_dict(torch.load(args.initial, weights_only=True, map_location="cpu"))
    ema = deepcopy(head).eval().requires_grad_(False)
    opt = torch.optim.AdamW(head.parameters(), lr=.00145, weight_decay=.025)
    schedule = torch.optim.lr_scheduler.CosineAnnealingLR(opt, args.epochs, eta_min=.00018)
    args.output.mkdir(exist_ok=True, parents=True)
    records = []
    best = -1.
    for epoch in range(1, args.epochs+1):
        begin = time.perf_counter()
        values = []
        for local in torch.randperm(len(data.train)).split(32):
            ids = data.train[local]
            opt.zero_grad(set_to_none=True)
            pred = head(*data.batch(ids))
            supervised = loss(pred, data.truth[ids].float(), refine=True)
            soft = soft_loss(pred[..., 0], teacher[local]) if args.weight else pred.new_zeros(())
            value = supervised + args.weight*soft
            value.backward()
            torch.nn.utils.clip_grad_norm_(head.parameters(), 10., error_if_nonfinite=True)
            opt.step()
            with torch.no_grad():
                for a, b in zip(ema.state_dict().values(), head.state_dict().values(), strict=True):
                    if a.is_floating_point():
                        a.lerp_(b, .025)
            values.append((supervised.item(), soft.item()))
        schedule.step()
        trial = deepcopy(ema).half().float()
        report = evaluate(trial, data)
        quality = report["macro_f1"]
        scores = [[s["tp"], s["fp"]] for s in report["validation"].values()]
        hard, soft = np.mean(values, axis=0).tolist()
        records.append(dict(epoch=epoch, supervised=round(hard, 6), distillation=round(soft, 6),
                            macro_f1=quality, tp_fp=scores))
        print(epoch, round(time.perf_counter()-begin, 2), round(hard, 4), round(soft, 4),
              round(quality, 5), scores, report["thresholds"], flush=True)
        if quality > best:
            best = quality
            torch.save(trial.state_dict(), args.output/"mobile.pt")
            selection = dict(report, epoch=epoch, epochs=args.epochs, teacher=meta,
                             initial_sha256=sha256(args.initial.read_bytes()).hexdigest(),
                             train_views=len(data.train), validation_frames=len(data.val),
                             seed=args.seed, weight=args.weight)
        (args.output/"selection.json").write_text(json.dumps(dict(selection, history=records),
                                                             indent=2)+"\n", encoding="utf-8")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    for name in ("teacher", "initial", "cache", "output"):
        parser.add_argument("--"+name, type=Path, required=True)
    parser.add_argument("--threads", type=int, default=3)
    parser.add_argument("--epochs", type=int, default=8)
    parser.add_argument("--weight", type=float, default=16.)
    parser.add_argument("--seed", type=int, default=900)
    train(parser.parse_args())
