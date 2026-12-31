"""Train and export the small cone verifier from pinned training images only."""
import argparse
import base64
from collections import Counter
from hashlib import sha256
import json
from math import log
from pathlib import Path
import platform

import numpy as np
import PIL
from PIL import Image
import torch
from torch import nn
from torch.nn import functional as F

from cone15 import PREFIX, unpack
from features import crop_boxes
from metrics import iou, reviewed
from mobile_eval import signature
from street13_eval import DEMO, detector, model, save
from street14_fit import training_rows, views
from street14_policy import PARAMETERS, parameters
from street15_candidates import CONE, FLOOR, MAX_EXTRA, SIDE, TILE, patches, scan

TRAIN_SHA = "e99b254a31f54aea9ab41048e9d14442fe0492cb2cf801cd2b96f63ab70b23d0"
ORDER_SHA = "30d7c53a44ca4fad7d5c270a6b212a5573b9224cb5f913f73962db403f6e9aaf"
EXTRA_SEED = 1520
BATCH = 128


def cone_rows(paths):
    rows = sorted((r for r in training_rows(paths) if CONE in reviewed(r)), key=lambda r: r["key"])
    if any(r["fold"] != "train" or r.get("external_test") for r in rows):
        raise ValueError("Only reviewed training images can enter the verifier")
    if len(rows) != 221 or signature(rows) != TRAIN_SHA:
        raise ValueError("Changed cone training images or annotations")
    # The standard signature ignores annotation order. The jitter generator
    # consumes random draws in box order, so also pin that order explicitly.
    order = [[r["key"], [o["box"] for o in r["boxes"] if o["label"] == CONE]] for r in rows]
    if sha256(json.dumps(order, separators=(",", ":")).encode()).hexdigest() != ORDER_SHA:
        raise ValueError("Restore the original cone annotation order")
    return rows


def extra_views(row, image, rng):
    w, h = image.size
    for k in range(3):
        s = rng.uniform(.5, .96)
        a, b = rng.uniform(0, 1-s, 2)
        gain = rng.uniform(.7, 1.24)
        labels = crop_boxes(row["boxes"], (a, b, s, s), k % 2)
        tile = image.resize(image.size, Image.Resampling.BILINEAR, box=(a*w, b*h, (a+s)*w, (b+s)*h))
        if k % 2:
            tile = tile.transpose(Image.Transpose.FLIP_LEFT_RIGHT)
        yield tile.point(lambda v: v*gain), labels


def examples(rows, infer, rules, extended):
    # Complete the first pass before appending the optional second pass.
    # Use all original cone candidates, even those rejected by the 0.14 filter.
    data = []
    for extra in range(1+int(extended)):
        rng = np.random.default_rng(EXTRA_SEED) if extra else None
        for row in rows:
            if row["fold"] != "train" or row.get("external_test") or CONE not in reviewed(row):
                raise ValueError("Expected a reviewed training row")
            with Image.open(row["path"]) as source:
                image = source.convert("RGB")
            variants = extra_views(row, image, rng) if extra else views(row, image, True)
            for frame, labels in variants:
                rgb, base, _, weak, _ = scan(frame, infer, rules)
                boxes = [p["box"] for p in base+weak if p["label"] == CONE]
                truth = [o["box"] for o in labels if o["label"] == CONE]
                data.append((rgb, boxes, truth))
    return data


def jitter(box, rng):
    x, y, w, h = box
    u, v = x+w/2, y+h/2
    offset = rng.uniform(-.34, .34, 2)
    sw, sh = np.exp(rng.uniform(-.48, .48, 2))
    a, b = w*sw, h*sh
    x, y = u+offset[0]*w-a/2, v+offset[1]*h-b/2
    return [max(0., x), max(0., y), min(1., x+a)-max(0., x), min(1., y+b)-max(0., y)]


def target(box, truth):
    """Two soft IoU targets followed by translation and log-size corrections."""
    x, y, w, h = box
    overlap, gt = max(((iou(box, b), b) for b in truth), default=(0, None))
    if overlap < .2:
        return [0.]*6
    a, b, c, d = gt
    return [min(1., (overlap-.2)/.18), min(1., max(0., (overlap-.42)/.16)),
            (a+c/2-x)/w-.5, (b+d/2-y)/h-.5, log(c/w), log(d/h)]


def tensors(data, seed):
    rng = np.random.default_rng(seed)
    inputs, targets = [], []
    for rgb, candidates, truth in data:
        boxes = list(candidates)
        for box in truth:
            if min(box[2:]) >= .009:
                boxes.extend(jitter(box, rng) for _ in range(3))
        if boxes:
            inputs.append(patches(rgb, boxes))
            targets.extend(target(box, truth) for box in boxes)
    x = torch.from_numpy(np.concatenate(inputs)).permute(0, 3, 1, 2)
    return (x-127.5)/64, torch.tensor(targets, dtype=torch.float32)


def block(cin, cout):
    return nn.Sequential(nn.Conv2d(cin, cout, 3, stride=2, padding=1, bias=False),
                         nn.BatchNorm2d(cout), nn.ReLU())


def net():
    return nn.Sequential(block(3, 12), block(12, 20), block(20, 28), nn.Flatten(),
                         nn.Linear(252, 48), nn.ReLU(), nn.Dropout(.15), nn.Linear(48, 6))


def train(data, seed, epochs):
    torch.set_num_threads(2)
    torch.use_deterministic_algorithms(True)
    torch.manual_seed(seed)
    inputs, targets = tensors(data, seed)
    network = net().to(memory_format=torch.channels_last)
    opt = torch.optim.AdamW(network.parameters(), lr=.002, weight_decay=.012)
    batches = (len(inputs)+BATCH-1)//BATCH
    schedule = torch.optim.lr_scheduler.OneCycleLR(opt, .0035, epochs=epochs,
                                                   steps_per_epoch=batches, pct_start=.14)
    print("views", len(data), "patches", len(inputs), flush=True)
    for epoch in range(epochs):
        network.train()
        for ix in torch.randperm(len(inputs)).split(BATCH):
            x, y = inputs[ix], targets[ix]
            flip = torch.rand(len(ix)) < .5
            x[flip] = x[flip].flip(3)
            y[flip, 2] *= -1
            gain = .75+torch.rand(len(ix), 1, 1, 1)*.5
            bias = torch.randn(len(ix), 3, 1, 1)*.095+torch.randn(len(ix), 1, 1, 1)*.18
            out = network((x*gain+bias).clamp(-2., 2.).contiguous(memory_format=torch.channels_last))
            cls = F.binary_cross_entropy_with_logits(out[:, :2], y[:, :2])
            loc = F.smooth_l1_loss(out[:, 2:], y[:, 2:], reduction="none", beta=.1)
            reg = (loc*y[:, 0:1]).mean()
            loss = cls+reg*9
            opt.zero_grad()
            loss.backward()
            opt.step()
            schedule.step()
        print("epoch", epoch+1, "of", epochs, flush=True)
    return network.eval(), len(inputs)


def encode(model):
    """Fuse batch norms and export per-output-channel signed int8 weights."""
    layers = []
    for i in range(5):
        if i < 3:
            conv, bn, _ = model[i]
            layer = torch.nn.utils.fuse_conv_bn_eval(conv, bn)
            w = layer.weight.detach().permute(0, 2, 3, 1).reshape(layer.out_channels, -1)
        else:
            layer = model[4 if i == 3 else 7]
            w = layer.weight.detach()
            if i == 3:
                # Browser inference flattens HWC instead of the training CHW.
                w = w.reshape(48, 28, 3, 3).permute(0, 2, 3, 1).reshape(48, -1)
        scale = w.abs().amax(dim=1).clamp_min(1.e-8)/127
        q = (w/scale[:, None]).round().to(torch.int8).numpy()
        layers.append(dict(weights=base64.b64encode(q.tobytes()).decode(),
                           bias=layer.bias.detach().tolist(), scale=scale.tolist()))
    return layers


def train_verifier(args):
    import onnxruntime as ort

    if args.module.resolve() == args.output.resolve():
        raise ValueError("Choose separate paths for weights and training metadata")
    rows = cone_rows([args.objects, args.facades, args.turkiye])
    blob, meta = model(DEMO/"street13-weights.mjs")
    rules = parameters()
    frozen = json.loads(Path(__file__).with_name("street14-selection.json").read_text(encoding="utf-8"))
    if meta != frozen["model"] or rules != frozen["filter"]:
        raise ValueError("Changed proposal graph or baseline filter")
    data = examples(rows, detector(blob, meta), rules, args.extended)
    seed, epochs = (1516, 25) if args.extended else (1515, 20)
    network, count = train(data, seed, epochs)
    layers = encode(network)
    unpack(layers)
    module = (PREFIX+json.dumps(layers, separators=(",", ":"), allow_nan=False)+"\n").encode()
    report = dict(
        model=meta, filter_sha256=sha256(PARAMETERS.read_bytes()).hexdigest(),
        train_sha256=TRAIN_SHA, train_order_sha256=ORDER_SHA, images=Counter(r["source"] for r in rows),
        extended=args.extended, extra_seed=EXTRA_SEED if args.extended else None,
        train_views=len(data), proposals=sum(len(boxes) for _, boxes, _ in data),
        annotations=sum(len(truth) for _, _, truth in data), patches=count,
        views="Original and two fixed crops per image. Extended adds three random crops per image "
              "in a second pass, scale 0.50-0.96, gain 0.70-1.24, second crop mirrored.",
        sampling=dict(side=SIDE, tile=TILE, context=2, weak_floor=FLOOR, max_extra=MAX_EXTRA,
                      jitters_per_box=3, min_jitter_side=.009, center_jitter=.34, log_size_jitter=.48),
        network="Three stride-2 Conv-BN-ReLU blocks (12,20,28), dense 48, ReLU, dropout 0.15, dense 6.",
        loss="BCE with two soft IoU targets plus 9 times objectness-weighted smooth L1 (beta 0.1).",
        seed=seed, epochs=epochs, batch_size=BATCH, device="CPU", threads=torch.get_num_threads(),
        optimizer=dict(name="AdamW", lr=.002, weight_decay=.012, one_cycle_max_lr=.0035, pct_start=.14),
        quantization="Batch norms fused. Int8 symmetric per output channel, float biases and scales.",
        module_sha256=sha256(module).hexdigest(), module_bytes=len(module),
        versions=dict(python=platform.python_version(), torch=str(torch.__version__), numpy=np.__version__,
                      pillow=PIL.__version__, onnxruntime=ort.__version__))
    args.module.parent.mkdir(parents=True, exist_ok=True)
    args.module.write_bytes(module)
    save(args.output, report)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    for key in ("objects", "facades", "turkiye", "module", "output"):
        parser.add_argument("--"+key, type=Path, required=True)
    parser.add_argument("--extended", action="store_true", help="Use the second crop pass and 25 epochs")
    train_verifier(parser.parse_args())
