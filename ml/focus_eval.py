"""Measure the additional, same-frame cone crops with the published v0.6 head."""
import argparse
import base64
from hashlib import sha256
import json
from math import exp
from pathlib import Path

import numpy as np
from PIL import Image
import torch

from detail_data import rgb_view
from detail_metrics import decode, suppress
from detail_train import DetailHead, fused
from features import ENCODER, pixels, read_rows
from metrics import counts, match, reviewed
from photo import merge, TILES, SIZE

ROOT = Path(__file__).resolve().parents[1]
CONE = "traffic cone"
FULL = (0., 0., 1., 1.)


def browser_model():
    """Read f16 OHWI without evaluating JavaScript or needing training checkpoints."""
    text = (ROOT/"demo/detail-weights.mjs").read_text(encoding="utf-8")
    encoded = json.loads(text.split("export const detailWeights=")[1])
    values = np.frombuffer(base64.b64decode(encoded, validate=True), dtype="<f2").astype("f")
    if not np.isfinite(values).all():
        raise ValueError("Invalid parameters")
    model = fused(DetailHead())
    for parameter in model.state_dict().values():
        target = parameter.permute(0, 2, 3, 1) if parameter.ndim == 4 else parameter
        target.copy_(torch.from_numpy(values[:parameter.numel()]).view(target.shape))
        values = values[parameter.numel():]
    if len(values):
        raise ValueError("Unexpected weights")
    return model.eval()


def regions(raw, size, limit, minimum):
    """Rank low-confidence cone cells, then avoid redundant nearby centres."""
    strength = raw[..., 0, 0].reshape(-1)
    picked = []
    for i in np.argsort(-strength, kind="stable").tolist():
        z = float(strength[i])
        if not np.isfinite(z):
            continue
        score = 1/(1+exp(-max(-100., z)))
        if score < minimum:
            break
        x = max(0., min(1-size, (i % 32+.5)/32-size/2))
        y = max(0., min(1-size, (i // 32+.5)/32-size/2))
        if any(max(abs(x-u), abs(y-v)) < .6*size for (u, v, _, _), _ in picked):
            continue
        picked.append(((x, y, size, size), score))
        if len(picked) == limit:
            break
    return picked


def project(items, crop):
    u, v, s, _ = crop
    for p in items:
        if p["label"] != CONE:
            continue
        x, y, w, h = p["box"]
        if ((u > 0 and x < .02) or (v > 0 and y < .02) or
                (u+s < 1 and x+w > .98) or (v+s < 1 and y+h > .98)):
            continue
        box = [u+x*s, v+y*s, w*s, h*s]
        if min(box[2:]) < .08:
            yield dict(p, box=box)


def combine(baseline, views, limit, minimum, threshold):
    extra = [p for signal, items in views[:limit] if signal >= minimum
             for p in items if p["score"] >= threshold]
    return suppress(baseline+extra, .35) if extra else baseline


class Inference:
    def __init__(self, encoder, threads):
        import onnxruntime as ort
        if sha256(encoder.read_bytes()).hexdigest() != ENCODER:
            raise ValueError("Expected the pinned q8 DINOv2 model")
        opt = ort.SessionOptions()
        opt.intra_op_num_threads = threads
        opt.inter_op_num_threads = 1
        self.encoder = ort.InferenceSession(str(encoder), opt, providers=["CPUExecutionProvider"])
        torch.set_num_threads(1)
        self.head = browser_model()

    @torch.no_grad()
    def __call__(self, image, crop):
        features, = self.encoder.run(["last_hidden_state"], {"pixel_values": pixels(image, crop, False)})
        patch = features[0, 1:].reshape(1, 16, 16, 384).astype("<f2")
        rgb = rgb_view(image, crop, False).copy()[None]
        return self.head(torch.from_numpy(patch), torch.from_numpy(rgb))[0].numpy()


def infer(row, model, sizes, limit=4, minimum=.20):
    with Image.open(row["path"]) as original:
        image = original.convert("RGB")
    raw = model(image, FULL)
    full = decode(raw)
    tiles = [decode(model(image, (u, v, SIZE, SIZE))) for u, v in TILES]
    live = [d for d in full if d["label"] == CONE and d["score"] >= .72]
    photo = [d for d in merge([full]+tiles) if d["label"] == CONE and d["score"] >= .74]
    crops = {}
    for size in sizes:
        results = []
        for crop, signal in regions(raw, size, limit, minimum):
            results.append((signal, list(project(decode(model(image, crop)), crop))))
        crops[str(size)] = results
    return dict(key=row["key"], live=live, photo=photo, crops=crops)


def metrics(rows, predictions):
    m = counts(match(rows, predictions, CONE), .60)
    m.update(fp=m["predictions"]-m["tp"], small_targets=m["targets"]-m["larger_targets"],
             small_tp=m["tp"]-m["larger_tp"])
    return m


# Fixed after the validation sweep. The small signal only schedules a crop.
# It is never treated as a detection in the absence of another inference.
POLICY = {
    "size": .20,
    "threshold": .74,
    "live": {"limit": 1, "minimum": .36},
    "photo": {"limit": 4, "minimum": .46},
}


def assess(rows, data, mode, size, limit, minimum, threshold):
    views = [r["crops"][str(size)][:limit] for r in data]
    extra = [sum(signal >= minimum for signal, _ in v) for v in views]
    predictions = [combine(r[mode], v, limit, minimum, threshold)
                   for r, v in zip(data, views, strict=True)]
    return dict(metrics(rows, predictions), additional_passes=sum(extra),
                frames_with_crop=sum(n > 0 for n in extra))


def sweep(rows, data):
    # Validation only. Fixed costs are 1 encoder pass live or 5 for a still.
    result = []
    for mode, limits in (("live", [1]), ("photo", [2, 4, 5])):
        for size in (.12, .16, .20, .24, .28, .36):
            for limit in limits:
                for minimum in (.24, .36, .46, .56):
                    for threshold in (.62, .66, .68, .70, .72, .74, .76, .78, .80, .82, .84):
                        m = assess(rows, data, mode, size, limit, minimum, threshold)
                        f1 = 2*m["tp"]/max(m["targets"]+m["predictions"], 1)
                        result.append(dict(mode=mode, size=size, limit=limit, minimum=minimum,
                                           threshold=threshold, score=f1*m["precision"]**.35, **m))
    return sorted(result, key=lambda r: -r["score"])


def compare(rows, data):
    if not rows or [r["key"] for r in rows] != [r["key"] for r in data]:
        raise ValueError("Missing or reordered benchmark images")
    report = {}
    for mode in ("live", "photo"):
        base = metrics(rows, [r[mode] for r in data])
        improved = assess(rows, data, mode, POLICY["size"], threshold=POLICY["threshold"], **POLICY[mode])
        report[mode] = {"v06": base, "focus": improved}
    return report


def run(args):
    model = Inference(args.encoder, args.threads)
    rows = list(read_rows([args.objects]))
    result = {"policy": POLICY, "live_scope": "Eligible frames only, without browser latency gating.",
              "metric": "Reviewed LVIS cone frames only. One-to-one IoU >= 0.50. Small = min(w,h) < 0.08."}
    baseline = json.loads((ROOT/"ml/detail-metrics.json").read_text(encoding="utf-8"))
    for fold in (["val", "test"] if args.test else ["val"]):
        field = "validation" if fold == "val" else "test"
        selected = [r for r in rows if r["source"] == "LVIS v1" and r["fold"] == fold and CONE in reviewed(r)]
        print(field, len(selected), "reviewed frames", flush=True)
        if args.sweep and fold == "val":
            data = [infer(row, model, [.12, .16, .20, .24, .28, .36], 5) for row in selected]
            args.sweep.write_text(json.dumps(sweep(selected, data), indent=2)+"\n", encoding="utf-8")
        else:
            data = [infer(row, model, [POLICY["size"]], POLICY["photo"]["limit"],
                          min(POLICY[m]["minimum"] for m in ("live", "photo"))) for row in selected]
        result[field] = compare(selected, data)
        for mode in ("live", "photo"):
            if result[field][mode]["v06"] != baseline[field][mode][CONE]:
                raise ValueError("Baseline mismatch. Check dataset split, encoder and weights.")
            print(mode, result[field][mode]["focus"], flush=True)
    args.output.write_text(json.dumps(result, indent=2)+"\n", encoding="utf-8")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--encoder", type=Path, required=True)
    parser.add_argument("--objects", type=Path, required=True, help="Prepared LVIS data.jsonl")
    parser.add_argument("--threads", type=int, default=4)
    parser.add_argument("--output", type=Path, required=True)
    parser.add_argument("--sweep", type=Path, help="Write validation-only search results here")
    parser.add_argument("--test", action="store_true", help="Include held-out images after selection")
    run(parser.parse_args())
