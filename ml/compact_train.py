"""Fine-tune the 256 px head on training-only context views. Keep v0.9 intact."""
import argparse
from collections import Counter
from copy import deepcopy
from hashlib import sha256
import json
from pathlib import Path
from tempfile import TemporaryDirectory
import time

import numpy as np
from PIL import Image
import torch

from distill_train import evaluate
from features import read_rows, split
from mobile_data import MobileFeatures, SIZE
from mobile_eval import check_validation
from mobile_train import MobileHead, Samples, loss, target


def training_frames(paths, cache):
    """Only use images already present as training frames in the original cache."""
    indexed = {r["digest"]: r for r in cache if r["view"] == "frame" and r["fold"] == "train"}
    for row in read_rows(paths):
        if row["fold"] != "train":
            continue
        prior = indexed.get(row["digest"])
        if (not prior or prior["key"] != row["key"] or prior["source"] != row["source"]
                or prior.get("reviewed") != row.get("reviewed") or
                split(row.get("group", row["key"])) != "train"):
            raise ValueError("Training image, group or review list changed")
        if len(row["boxes"]) != len(prior["boxes"]) or any(
                a["label"] != b["label"] or not np.allclose(a["box"], b["box"], atol=1e-8, rtol=0)
                for a, b in zip(row["boxes"], prior["boxes"], strict=True)):
            raise ValueError("Training annotations changed")
        yield row


def place(boxes, bounds, flip):
    """Reproject a whole image without truncating objects at a crop boundary."""
    x0, y0, w0, h0 = bounds
    out = []
    for obj in boxes:
        x, y, w, h = obj["box"]
        if flip:
            x = max(0, 1-x-w)
        out.append(dict(label=obj["label"], box=[(x0+x*w0)/SIZE, (y0+y*h0)/SIZE, w*w0/SIZE, h*h0/SIZE]))
    return out


def context_views(row, rng):
    if row["fold"] != "train":
        raise ValueError("A context view requires a training image")
    # The original crops zoom in on objects. Add wider views and preserve all
    # labels. Changes of scale and light are independent of detector outputs.
    with Image.open(row["path"]) as opened:
        img = opened.convert("RGB")
    for i in range(5 if row["source"] == "Türkiye" else 1):
        flip = i % 2 == 0
        low = .78 if row["source"] == "LVIS v1" else .64
        w, h = (int(round(SIZE*t)) for t in rng.uniform(low, 1, size=2))
        x, y = int(rng.integers(SIZE-w+1)), int(rng.integers(SIZE-h+1))
        view = img.resize((w, h), Image.Resampling.BILINEAR)
        if flip:
            view = view.transpose(Image.Transpose.FLIP_LEFT_RIGHT)
        gain = rng.uniform(.72, 1.22)
        offset = rng.uniform(-12., 12., size=3)
        pixels = np.clip(np.asarray(view, dtype=np.float32)*gain+offset, 0, 255).astype("uint8")
        # Constant per-image padding avoids duplicating unlabelled objects.
        rgb = np.empty((SIZE, SIZE, 3), dtype="uint8")
        rgb[:] = pixels.mean(axis=(0, 1))
        rgb[y:y+h, x:x+w] = pixels
        yield rgb, dict(row, boxes=place(row["boxes"], (x, y, w, h), flip))


@torch.inference_mode()
def augment(args, data, scratch):
    net = MobileFeatures(args.backbone).eval().to(memory_format=torch.channels_last)
    rng = np.random.default_rng(args.seed)
    rows = list(training_frames([args.turkiye, args.facades, args.objects], data.rows))
    counter = Counter(r["source"] for r in rows)
    if set(counter) != {"Türkiye", "CMP Facade Database", "LVIS v1"}:
        raise ValueError("Missing a source")
    # Back the additional features with disk, not a second in-memory feature pyramid.
    views = context_views
    street = getattr(args, "street", False)
    if street:
        from street_views import training_views
        views = training_views
        if counter != {"Türkiye": 62, "CMP Facade Database": 396, "LVIS v1": 494}:
            raise ValueError("v0.13 needs all 952 original training photos")
    n = len(rows) + (7 if street else 4)*counter["Türkiye"]
    annotations = {name: Counter() for name in counter}
    taps = [np.lib.format.open_memmap(scratch/f"tap{i}.npy", "w+", dtype="<f2",
                                     shape=(n, *tap.shape[1:])) for i, tap in enumerate(data.taps)]
    truth = np.lib.format.open_memmap(scratch/"truth.npy", "w+", dtype="<f2",
                                      shape=(n, *data.truth.shape[1:]))
    images = []
    index = 0

    def flush():
        if images:
            for storage, tensor in zip(taps, net(torch.from_numpy(np.stack(images))), strict=True):
                storage[index-len(images):index] = tensor.half().numpy()
            images.clear()

    for r in rows:
        for rgb, view in views(r, rng):
            images.append(rgb)
            annotations[r["source"]].update(o["label"] for o in view["boxes"])
            label = target(view)
            if r["source"] == "Türkiye":
                label[..., 5] *= 1.6 if street else 1.35
            truth[index] = label
            index += 1
            if len(images) == 32:
                flush()
    flush()
    if index != n:
        raise ValueError("Context view count mismatch")
    return taps, truth, counter, annotations


def train(args):
    if not 1 <= args.epochs <= args.schedule_epochs:
        raise ValueError("Training must fit within the learning-rate schedule")
    torch.set_num_threads(args.threads)
    torch.manual_seed(args.seed)
    data = Samples(args.cache)
    check_validation([data.rows[i] for i in data.val.tolist()])
    initial = args.initial.read_bytes()
    head = MobileHead().to(memory_format=torch.channels_last)
    head.load_state_dict(torch.load(args.initial, weights_only=True, map_location="cpu"))
    ema = deepcopy(head).eval().requires_grad_(False)
    lr = .00085 if getattr(args, "street", False) else .00115
    opt = torch.optim.AdamW(head.parameters(), lr=lr, weight_decay=.025)
    schedule = torch.optim.lr_scheduler.CosineAnnealingLR(opt, args.schedule_epochs, eta_min=.00014)
    args.output.mkdir(exist_ok=True, parents=True)
    with TemporaryDirectory(dir=args.output) as tmp:
        extra, truth, sources, annotations = augment(args, data, Path(tmp))
        fit(args, data, head, ema, opt, schedule, extra, truth, sources, sha256(initial).hexdigest(), annotations)


def fit(args, data, head, ema, opt, schedule, extra, truth, sources, initial_sha, annotations):

    total = len(data.train)+len(truth)
    print(sources, len(truth), total, flush=True)
    records = []
    best = -1.
    for epoch in range(1, args.epochs+1):
        start = time.perf_counter()
        losses = []
        for batch in torch.randperm(total).split(32):
            ids = data.train[batch[batch < len(data.train)]]
            added = (batch[batch >= len(data.train)]-len(data.train)).numpy()
            taps = [torch.from_numpy(np.concatenate((a[ids.numpy()], b[added]))).to(
                dtype=torch.float, memory_format=torch.channels_last)
                    for a, b in zip(data.taps, extra, strict=True)]
            labels = torch.cat((data.truth[ids], torch.from_numpy(truth[added]))).float()
            opt.zero_grad(set_to_none=True)
            value = loss(head(*taps), labels, refine=True)
            value.backward()
            torch.nn.utils.clip_grad_norm_(head.parameters(), 10., error_if_nonfinite=True)
            opt.step()
            with torch.no_grad():
                for a, b in zip(ema.state_dict().values(), head.state_dict().values(), strict=True):
                    if a.is_floating_point():
                        a.lerp_(b, .025)
            losses.append(value.item())
        schedule.step()
        trial = deepcopy(ema).half().float()
        report = evaluate(trial, data)
        quality = report["macro_f1"]
        scores = [[s["tp"], s["fp"]] for s in report["validation"].values()]
        records.append(dict(epoch=epoch, loss=round(float(np.mean(losses)), 6), macro_f1=quality, tp_fp=scores))
        print(epoch, round(time.perf_counter()-start, 2), round(quality, 5), scores, report["thresholds"], flush=True)
        if quality > best:
            best = quality
            torch.save(trial.state_dict(), args.output/"mobile.pt")
            selection = dict(report, epoch=epoch, epochs=args.epochs, schedule_epochs=args.schedule_epochs,
                             context_sources=sources,
                             initial_sha256=initial_sha, context_views=len(truth),
                             train_views=total, validation_frames=len(data.val), seed=args.seed)
        if getattr(args, "street", False):
            selection.update(street_views=annotations, turkiye_views=8*sources["Türkiye"],
                             initial_lr=.00085, turkiye_weight=1.6, threads=args.threads)
        (args.output/"selection.json").write_text(json.dumps(dict(selection, history=records),
                                                             indent=2, ensure_ascii=False)+"\n", encoding="utf-8")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    for name in ("initial", "objects", "facades", "turkiye", "backbone", "cache", "output"):
        parser.add_argument("--"+name, type=Path, required=True)
    parser.add_argument("--threads", type=int, default=4)
    parser.add_argument("--epochs", type=int, default=2)
    parser.add_argument("--schedule-epochs", type=int, default=8)
    parser.add_argument("--seed", type=int, default=1010)
    parser.add_argument("--street", action="store_true", help="Use the v0.13 street training recipe")
    train(parser.parse_args())
