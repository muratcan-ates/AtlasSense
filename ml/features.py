"""Freeze the same DINOv2 patch encoder used in the browser. Store only local features."""
import argparse
from collections import Counter
from hashlib import sha256
import json
from pathlib import Path
from tempfile import NamedTemporaryFile

import numpy as np
from PIL import Image

REVISION = "c2bb04a51fab207c420665f1946016107bffc701"
ENCODER = "3afdc8bc63b50558d6e5770f5b799bb82455c2311183a2de43803f343a29d917"
LABELS = ["traffic cone", "trash can", "storefront", "entrance"]
MEAN = np.array([.485, .456, .406], dtype="f")
STD = np.array([.229, .224, .225], dtype="f")


def split(key):
    # Assign before any crops. A group may identify multiple views of one scene.
    n = int(sha256(("atlas-05:" + key).encode()).hexdigest()[:8], 16) % 100
    return "train" if n < 70 else "val" if n < 85 else "test"


def read_rows(paths):
    ids, contents = set(), set()
    for path in paths:
        for line in path.read_text(encoding="utf-8").splitlines():
            row = json.loads(line)
            key = f"{row['source']}/{row['id']}"
            digest = sha256(Path(row["path"]).read_bytes()).hexdigest()
            if key in ids or digest in contents:
                raise ValueError(f"Duplicate image or id: {key}")
            ids.add(key)
            contents.add(digest)
            for obj in row["boxes"]:
                x, y, w, h = obj["box"]
                if not (obj["label"] in LABELS and x >= 0 and y >= 0 and w > 0 and h > 0
                        and x + w <= 1.00001 and y + h <= 1.00001):
                    raise ValueError(f"Bad box in {key}: {obj}")
            fold = split(str(row.get("group", key)))
            if row["source"] == "synthetic" and fold != "test":
                fold = "train"
            # This independent check has never contributed examples to any training run.
            if row.get("external_test") is True:
                fold = "test"
            yield dict(row, fold=fold, digest=digest, key=key)


def crop_boxes(boxes, crop, flip):
    x0, y0, width, height = crop
    result = []
    for obj in boxes:
        x, y, w, h = obj["box"]
        a, b = max(0., (x-x0)/width), max(0., (y-y0)/height)
        c, d = min(1., (x+w-x0)/width), min(1., (y+h-y0)/height)
        if c <= a or d <= b or (c-a)*(d-b)*width*height < .55*w*h:
            continue
        result.append(dict(label=obj["label"], box=[1-c if flip else a, b, c-a, d-b]))
    return result


def views(row, repeats):
    yield "frame", (0., 0., 1., 1.), False
    if row["fold"] != "train" or row["source"] == "synthetic" or not row["boxes"]:
        return
    # Object-centred training crops increase the number of recognisable small targets.
    rng = np.random.default_rng(int(row["digest"][:16], 16))
    boxes = row["boxes"]
    for i in range(repeats):
        x, y, w, h = boxes[rng.integers(len(boxes))]["box"]
        size = np.clip(max(w, h) * rng.uniform(1.6, 3.8), .22, .92)
        width, height = np.minimum(1., size*rng.uniform(.82, 1.18, 2))
        x0 = np.clip(x + w/2 - width*rng.uniform(.26, .74), 0, 1-width)
        y0 = np.clip(y + h/2 - height*rng.uniform(.26, .74), 0, 1-height)
        yield f"crop-{i}", (x0, y0, width, height), i % 2 == 0


def pixels(image, crop, flip):
    iw, ih = image.size
    x, y, w, h = crop
    bounds = (x*iw, y*ih, min(iw, (x+w)*iw), min(ih, (y+h)*ih))
    tile = image.resize((224, 224), Image.Resampling.BILINEAR, box=bounds)
    if flip:
        tile = tile.transpose(Image.Transpose.FLIP_LEFT_RIGHT)
    rgb = np.asarray(tile, dtype="f")
    return ((rgb/255 - MEAN)/STD).transpose((2, 0, 1))[None].copy()


def save_features(dest, array):
    # Replace only complete arrays, even if another extraction is interrupted.
    with NamedTemporaryFile(dir=dest.parent, delete=False) as stream:
        np.save(stream, array)
    Path(stream.name).replace(dest)


def run(args):
    import onnxruntime as ort
    if sha256(args.encoder.read_bytes()).hexdigest() != ENCODER:
        raise ValueError("Expected the pinned Xenova/dinov2-small q8 encoder")
    opt = ort.SessionOptions()
    opt.intra_op_num_threads = args.threads
    opt.inter_op_num_threads = 1
    session = ort.InferenceSession(str(args.encoder), opt, providers=["CPUExecutionProvider"])
    rows = list(read_rows(args.manifests))
    print(Counter((row["source"], row["fold"]) for row in rows), flush=True)
    args.output.mkdir(parents=True, exist_ok=True)
    with NamedTemporaryFile(mode="w", dir=args.output, encoding="utf-8", delete=False) as out:
        for n, row in enumerate(rows):
            if n % 100 == 0:
                print(f"Extracting {n}/{len(rows)}", flush=True)
            with Image.open(row["path"]) as opened:
                im = opened.convert("RGB")
            for kind, crop, flip in views(row, args.crops):
                name = row["digest"] + "-" + kind + ".npy"
                dest = args.output / name
                if not dest.exists():
                    raw, = session.run(["last_hidden_state"], {"pixel_values": pixels(im, crop, flip)})
                    if raw.shape != (1, 257, 384) or not np.isfinite(raw).all():
                        raise ValueError("Incompatible or invalid DINOv2 output")
                    save_features(dest, raw[0, 1:].reshape(16, 16, 384).astype("<f2"))
                record = dict(reviewed=row.get("reviewed"), key=row["key"], source=row["source"], fold=row["fold"], features=name,
                              boxes=crop_boxes(row["boxes"], crop, flip), view=kind)
                print(json.dumps(record), file=out)
    Path(out.name).replace(args.output / "features.jsonl")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("manifests", type=Path, nargs="+")
    parser.add_argument("--encoder", type=Path, required=True)
    parser.add_argument("--output", type=Path, required=True)
    parser.add_argument("--threads", type=int, default=4)
    parser.add_argument("--crops", type=int, default=2)
    run(parser.parse_args())
