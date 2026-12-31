"""Score one manually paired local still and AtlasSense-etiketler.json.

The export deliberately contains no image identifier. Choose the original
photo yourself. Only counts for explicitly reviewed classes go to stdout.
No network, dataset updates, image copies on disk or model training.
"""

import argparse
from decimal import Decimal
from io import BytesIO
import json
from pathlib import Path
import warnings

from PIL import Image, ImageOps

from distill_eval import model
from mobile_eval import HERE, LABELS, input_side, predict


def unique_fields(pairs):
    fields = dict(pairs)
    if len(fields) != len(pairs):
        raise ValueError("Repeated JSON key")
    return fields


def coordinate(number):
    # Match the exporter’s millionth-of-frame integer lattice. Check edges
    # before converting to floats, including boxes touching the last pixel.
    if type(number) not in (Decimal, int) or not 0 <= number <= 1:
        raise ValueError("Invalid coordinate")
    if Decimal(number).as_tuple().exponent < -6:
        raise ValueError("Unexpected coordinate precision")
    return int(number * 1_000_000)


def annotations(path):
    if not path.is_file():
        raise ValueError("Expected a local annotation file")
    with path.open("rb") as stream:
        data = stream.read(65537)
    if len(data) > 65536:
        raise ValueError("Annotation file too large")
    doc = json.loads(data.decode("utf-8"), object_pairs_hook=unique_fields, parse_float=Decimal)
    if (not isinstance(doc, dict) or set(doc) != {"version", "reviewed", "boxes"} or
            type(doc["version"]) is not int or doc["version"] != 1):
        raise ValueError("Expected AtlasSense annotations v1")
    labels, entries = doc["reviewed"], doc["boxes"]
    if (not isinstance(labels, list) or not labels or any(k not in LABELS for k in labels)
            or len(set(labels)) != len(labels) or not isinstance(entries, list) or len(entries) > 100):
        raise ValueError("Invalid reviewed classes or box count")
    seen, boxes = set(), []
    for obj in entries:
        if (not isinstance(obj, dict) or set(obj) != {"label", "box"} or obj["label"] not in labels
                or not isinstance(obj["box"], list) or len(obj["box"]) != 4):
            raise ValueError("Invalid annotation")
        x, y, w, h = map(coordinate, obj["box"])
        key = obj["label"], x, y, w, h
        if not w or not h or x+w > 1_000_000 or y+h > 1_000_000 or key in seen:
            raise ValueError("Out-of-bounds or duplicate box")
        seen.add(key)
        boxes.append(dict(label=obj["label"], box=[n/1_000_000 for n in (x, y, w, h)]))
    return dict(reviewed=labels, boxes=boxes)


def photo(path):
    if not path.is_file() or path.stat().st_size > 20_000_000:
        raise ValueError("Expected a local photo up to 20 MB")
    with warnings.catch_warnings():
        warnings.simplefilter("error", Image.DecompressionBombWarning)
        with Image.open(path, formats=("JPEG", "PNG", "WEBP")) as opened:
            if getattr(opened, "n_frames", 1) != 1:
                raise ValueError("Expected a still photo")
            image = ImageOps.exif_transpose(opened)
        # Match capture.mjs: full image, long side capped at 768, JS rounding.
        scale = min(1, 768/max(image.size))
        size = tuple(max(1, int(n*scale+.5)) for n in image.size)
        alpha = "A" in image.getbands() or "transparency" in image.info
        fitted = image.convert("RGBA" if alpha else "RGB").resize(size, Image.Resampling.BILINEAR)
        if alpha:
            # Invisible pixels have no visible RGB in canvas readback.
            fitted = fitted.convert("RGBa").convert("RGBA").convert("RGB")
        fitted.info.clear()
        return fitted


def detect(frame, weights):
    import onnxruntime as ort

    blob, info = model(weights)
    options = ort.SessionOptions()
    options.intra_op_num_threads = 1
    session = ort.InferenceSession(blob, options, providers=["CPUExecutionProvider"])
    if input_side(session) != info["side"]:
        raise ValueError("Unexpected ONNX input")
    frame.seek(0)
    return predict(session, frame, info["thresholds"])


def evaluate(photo_path, annotations_path):
    from compact_eval import compact_compare

    row = annotations(annotations_path)
    with photo(photo_path) as image, BytesIO() as frame:
        image.save(frame, format="PNG")
        old = detect(frame, HERE.parent/"demo"/"mobile-weights.mjs")
        new = detect(frame, HERE.parent/"demo"/"compact-weights.mjs")
    result = compact_compare([row], [old], [new])
    return {v: {label: {k: result[v][label][k] for k in ("tp", "fp", "fn")}
                for label in row["reviewed"]} for v in ("v09", "v010")}


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--photo", type=Path, required=True)
    parser.add_argument("--annotations", type=Path, required=True)
    args = parser.parse_args()
    try:
        print(json.dumps(evaluate(args.photo, args.annotations), indent=2, allow_nan=False))
    except Exception:
        # Image and inference exceptions may contain local paths or metadata.
        parser.error("Fotoğraf, etiket dosyası veya yerel modeller okunamadı.")
