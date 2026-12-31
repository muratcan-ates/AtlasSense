"""Choose still-photo settings on validation only. Use --test for the final report."""
import argparse
import json
from pathlib import Path

import numpy as np
from PIL import Image
import torch

from detail_data import BASE, CLASSES, examples, rgb_view
from detail_metrics import decode, evaluate, f1
from detail_train import restore
from features import LABELS, read_rows
from metrics import decode as decode_base
from photo import TILES, SIZE, merge
from train import StreetHead


def per_class(full, tiled, zoom):
    return {label: (tiled if zoom[i] else full)[label] for i, label in enumerate(CLASSES)}


def settings(zoom, cuts):
    # The web merger keeps the original four-class order. Bins and entrances
    # are evaluated independently using the 0.5 head and its own settings.
    config = {"zoom": [False]*4, "thresholds": [1.]*4}
    for i, label in enumerate(CLASSES):
        k = LABELS.index(label)
        config["zoom"][k] = zoom[i]
        config["thresholds"][k] = cuts[i]
    return config


def load_view(row, feature, rgb, paths, tiles):
    x = np.load(feature, allow_pickle=False)
    pixels = np.load(rgb, allow_pickle=False)
    with Image.open(paths[row["key"]]) as opened:
        image = opened.convert("RGB")
    crops = [rgb_view(image, (u, v, SIZE, SIZE), False) for u, v in TILES]
    patch_file = tiles / (row["features"].removesuffix("-frame.npy") + ".npy")
    patches = np.load(patch_file, allow_pickle=False)
    if patches.shape != (4, 16, 16, 384):
        raise ValueError("Missing a photo crop")
    return torch.from_numpy(np.concatenate((x[None], patches))), torch.from_numpy(np.stack([pixels]+crops))


def benchmark(model, args, fold, live_cuts, config):
    paths = {r["key"]: r["path"] for r in read_rows([p for p, _ in args.data])}
    current, live, tiled, unrefined = [], [], [], []
    for row, feature, rgb in examples(args.data, {fold}, args.cache):
        if row["source"] not in BASE or row["view"] != "frame":
            raise ValueError("Compare only the original full-frame benchmark")
        raw = model(*load_view(row, feature, rgb, paths, args.tiles)).numpy()
        if fold == "val":
            unrefined.append(decode(raw[0], refine=False))
        views = [decode(output) for output in raw]
        live.append(views[0])
        tiled.append(merge(views))
        current.append(row)
    if not current:
        raise ValueError("Empty benchmark")
    full = evaluate(current, live, live_cuts)[1]
    if fold == "val":
        selected = json.loads((args.model/"selection.json").read_text(encoding="utf-8"))
        if (selected["validation"] != evaluate(current, unrefined, live_cuts)[1]
                or selected["validation_frames"] != len(current)):
            raise ValueError("Validation data or exported model does not match selection")
        tuned, zoomed = evaluate(current, tiled)
        zoom = [f1(zoomed[k]) > f1(full[k]) for k in CLASSES]
        cuts = [tuned[i] if flag else live_cuts[i] for i, flag in enumerate(zoom)]
        config.update(zoom=zoom, thresholds=cuts)
    else:
        zoomed = evaluate(current, tiled, config["thresholds"])[1]
    return dict(frames=len(current), live=full, photo=per_class(full, zoomed, config["zoom"]))


def additional(model, args, cuts):
    # No model selection here. Keep the small, new street samples separate.
    previous = StreetHead()
    previous.load_state_dict(torch.load(args.baseline / "head.pt", map_location="cpu", weights_only=True))
    previous.eval()
    original = json.loads((args.baseline / "metrics.json").read_text(encoding="utf-8"))
    old_cuts = [original["thresholds"][LABELS.index(k)] for k in CLASSES]
    result = {}
    for pair in args.extra:
        rows, new, old = [], [], []
        for r, f, x in examples([pair], {"test"}, args.cache):
            features = torch.from_numpy(np.load(f, allow_pickle=False)[None])
            rgb = torch.from_numpy(np.load(x, allow_pickle=False)[None])
            rows.append(r)
            new.append(decode(model(features, rgb)[0].numpy()))
            old.append(decode_base(previous(features)[0].numpy(), .6))
        if not rows:
            raise ValueError("No held-out images")
        def measured(predictions, thresholds):
            return {k: m for k, m in evaluate(rows, predictions, thresholds)[1].items() if m["images"]}
        result[rows[0]["source"]] = dict(frames=len(rows), v05=measured(old, old_cuts),
                                         v06=measured(new, cuts))
    return result


@torch.no_grad()
def run(args):
    torch.set_num_threads(2)
    model = restore(args.model/"detail.pt")
    selected = json.loads((args.model/"selection.json").read_text(encoding="utf-8"))
    config = {}
    report = dict(training=selected, photo_settings=config)
    cuts = selected["thresholds"]
    report["validation"] = benchmark(model, args, "val", cuts, config)
    web = settings(config["zoom"], config["thresholds"])
    (args.model/"detail-photo.mjs").write_text("export const detailPhoto="+json.dumps(web)+"\n",
                                              encoding="utf-8")
    if args.test:
        report["test"] = benchmark(model, args, "test", cuts, config)
        if args.extra:
            if not args.baseline:
                raise ValueError("--extra requires --baseline for the 0.5 comparison")
            report["additional_test"] = additional(model, args, cuts)
    print(json.dumps(report, ensure_ascii=False))
    (args.model/"detail-metrics.json").write_text(json.dumps(report, ensure_ascii=False, indent=2)+"\n",
                                                 encoding="utf-8")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--data", nargs=2, type=Path, action="append", required=True)
    parser.add_argument("--model", type=Path, required=True)
    parser.add_argument("--cache", type=Path, required=True)
    parser.add_argument("--tiles", type=Path, required=True, help="Four-view features from ml/photo.py")
    parser.add_argument("--test", action="store_true")
    parser.add_argument("--extra", nargs=2, type=Path, action="append", default=[])
    parser.add_argument("--baseline", type=Path)
    run(parser.parse_args())
