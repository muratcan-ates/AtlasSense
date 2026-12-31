"""Train an inexpensive candidate filter on pinned training stills. Select on validation only."""
import argparse
from collections import Counter
from math import ceil
from pathlib import Path
import json

import numpy as np
from PIL import Image

from features import LABELS, crop_boxes, read_rows
from metrics import iou, reviewed
from mobile_eval import signature
from street13_eval import DEMO, detector, groups, model, save
from street14_policy import FEATURES, PREFIX, accept, scan

TRAIN_SHA = "573e02a0d4d7889b8914d042975e9970af3ed458f01c35e2f84db5be5ef9d3bb"


def training_rows(paths):
    rows = [r for r in read_rows(paths) if r["fold"] == "train"]
    if len(rows) != 952 or signature(rows) != TRAIN_SHA:
        raise ValueError("Wrong training images or annotations")
    return rows


def views(row, image, augment):
    yield image, row["boxes"]
    if augment and row["fold"] == "train":
        # A zoom and an exposure change yield harder unmatched candidates
        # without mirroring signage. All three views stay in the same fold.
        for x, y, side, gain in ((.03, .05, .88, .78), (.18, .14, .76, 1.15)):
            w, h = image.size
            tile = image.resize(image.size, Image.Resampling.BILINEAR,
                                box=(x*w, y*h, (x+side)*w, (y+side)*h))
            yield tile.point(lambda v: gain*v), crop_boxes(row["boxes"], (x, y, side, side), False)


def examples(rows, infer, meta, fold, *, augment=False):
    samples = {name: [] for name in LABELS}
    for row in rows:
        if row["fold"] != fold or fold not in ("train", "val") or row.get("external_test"):
            raise ValueError("Unexpected fold")
        with Image.open(row["path"]) as source:
            image = source.convert("RGB")
        for view, labels in views(row, image, augment):
            items, _, values = scan(view, infer, meta)
            for name in reviewed(row):
                if name not in samples:
                    continue
                truth = [b["box"] for b in labels if b["label"] == name]
                for item, v in sorted(zip(items, values, strict=True), key=lambda pair: -pair[0]["score"]):
                    if item["label"] != name:
                        continue
                    best, j = max(((iou(item["box"], b), j) for j, b in enumerate(truth)), default=(0, -1))
                    hit = truth.pop(j) if best >= .5 else None
                    samples[name].append((v, int(hit is not None), int(bool(hit) and min(hit[2:]) < .08)))
    return samples


def fit(samples, width):
    # Ridge logistic regression. Fold standardization into a short vector
    # so inference needs a dot product, with no sigmoid or model runtime.
    if width == 1:
        return [1.]+[0.]*(len(FEATURES)-1), 0.
    X = np.asarray([s[0][:width] for s in samples], dtype=np.float64)
    y = np.asarray([s[1] for s in samples], dtype=np.float64)
    if not (0 < y.sum() < len(y)):
        raise ValueError("Both matched and unmatched training candidates required")
    center = X.mean(axis=0)
    scale = np.maximum(X.std(axis=0), .001)
    Z = np.column_stack((np.ones(len(y)), (X-center)/scale))
    beta = np.zeros(width+1)
    penalty = np.diag([0.]+[12.]*width)
    for _ in range(20):
        p = 1/(1+np.exp(-np.clip(Z@beta, -40, 40)))
        grad = Z.T@(p-y)+penalty@beta
        H = Z.T@((p*(1-p))[:, None]*Z)+penalty
        step = np.linalg.solve(H, grad)
        beta -= step
        if np.max(np.abs(step)) < 1.e-10:
            break
    w = beta[1:]/scale
    return [round(float(v), 8) for v in w]+[0.]*(len(FEATURES)-width), round(float(beta[0]-center@w), 8)


def stats(samples, rule=None):
    kept = [(hit, small) for x, hit, small in samples if rule is None or accept(x, rule)]
    tp = sum(h for h, _ in kept)
    return dict(tp=tp, fp=len(kept)-tp, small_tp=sum(s for _, s in kept))


def choose(train, augmented, main, turkey):
    initial, local = stats(main), stats(turkey)
    # At least 80% of existing hits per class and among small targets.
    # The three Turkish validation hits constitute one separate guard.
    winner, best = None, None
    audit = {}
    for name, width, source in (("score", 1, train), ("geometry", 5, train),
                                ("evidence", len(FEATURES), train), ("geometry_aug", 5, augmented),
                                ("evidence_aug", len(FEATURES), augmented)):
        weights, bias = fit(source, width)
        options = [0.] if width == 1 else [-100.]
        options += [q/100 for q in range(64, 96)] if width == 1 else [q/10 for q in range(-30, 41)]
        highest = None
        for cut in options:
            rule = dict(weights=weights, bias=bias, cut=cut)
            m, tr = stats(main, rule), stats(turkey, rule)
            if (m["tp"] < ceil(.80*initial["tp"]) or m["small_tp"] < ceil(.80*initial["small_tp"])
                    or tr["tp"] < ceil(.66*local["tp"])):
                continue
            # Value four points per retained hit and charge three per false alarm.
            # Ties favor more hits, then Turkish results and simpler rules.
            rank = (4*m["tp"]-3*m["fp"], m["tp"], tr["tp"]-tr["fp"], -width, -cut)
            if highest is None or rank > highest:
                audit[name] = dict(cut=cut, validation=m, turkiye=tr)
                highest = rank
            if best is None or rank > best:
                best, winner = rank, (name, rule)
    return winner[1], dict(selected=winner[0], before=initial, turkiye_before=local, candidates=audit,
                           train=stats(train), train_aug=stats(augmented))


def train_filter(args):
    sets, hashes = groups(args, True)
    rows = training_rows([args.objects, args.facades, args.turkiye])
    if len({r["digest"] for r in rows+sets["validation"]+sets["turkiye"]}) != len(rows)+222:
        raise ValueError("Repeated image")
    blob, meta = model(DEMO/"street13-weights.mjs")
    infer = detector(blob, meta)
    training = examples(rows, infer, meta, "train")
    augmented = examples(rows, infer, meta, "train", augment=True)
    val, local = (examples(sets[name], infer, meta, "val") for name in ("validation", "turkiye"))
    policy, history = {}, {}
    for label in LABELS:
        policy[label], history[label] = choose(training[label], augmented[label], val[label], local[label])
        print(label, history[label]["selected"], policy[label]["cut"], flush=True)
    args.module.parent.mkdir(parents=True, exist_ok=True)
    args.module.write_text(PREFIX+json.dumps(policy, allow_nan=False, indent=2)+"\n", encoding="utf-8")
    report = dict(model=meta, features=FEATURES, train_sha256=TRAIN_SHA, images=Counter(r["source"] for r in rows),
                  filter=policy, selection=history, train_views=[len(rows), len(rows)*3],
                  criterion="Maximize 4 TP - 3 FP with at least 80% of the original hits per class "
                            "and per small subgroup, at least 66% on Turkish validation.", **hashes)
    save(args.output, report)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    for key in ("objects", "facades", "turkiye", "module", "output"):
        parser.add_argument("--"+key, type=Path, required=True)
    train_filter(parser.parse_args())
