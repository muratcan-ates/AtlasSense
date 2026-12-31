"""Evaluate two frozen street detectors on a private, reviewed field set.

No filenames, coordinates, individual results or group identifiers are
included in the output. See field-set.md for the preparation procedure.
"""
import argparse
from collections import Counter
import json
from pathlib import Path

from distill_eval import hits
from field_set import field_rows
from review_eval import photo
from street13_eval import DEMO, LABELS, NAMES, baseline, detector, model, predict


def compare(rows, old, new):
    totals = {name: {} for name in NAMES}
    paired = {}
    groups = set()
    coverage = Counter()
    for row in rows:
        if row.get("fold") != "test" or row.get("external_test") is not True:
            raise ValueError("Expected explicitly held-out images")
        groups.add(row["group"])
        coverage.update(row["reviewed"])
        with photo(Path(row["path"])) as image:
            # Retain only one pair of predictions in memory. Keep identity
            # within a frame, so equal counts on different objects stay visible.
            pair = [detect(image)[0] for detect in (old, new)]
            for label in row["reviewed"]:
                truth = [p["box"] for p in row["boxes"] if p["label"] == label]
                small = {i for i, b in enumerate(truth) if min(b[2:]) < .08}
                matched = []
                for name, found in zip(NAMES, pair, strict=True):
                    items = [p for p in found if p["label"] == label]
                    ids = hits(truth, items)
                    matched.append(ids)
                    totals[name].setdefault(label, Counter()).update(
                        tp=len(ids), fp=len(items)-len(ids), fn=len(truth)-len(ids))
                a, b = matched
                outcomes = dict(both=a & b, adaptive_only=a-b, street13_only=b-a,
                                missed_both=set(range(len(truth)))-(a | b))
                stats = paired.setdefault(label, dict(all=Counter(), small=Counter()))
                for key, ids in outcomes.items():
                    stats["all"][key] += len(ids)
                    stats["small"][key] += len(ids & small)
    if not groups:
        raise ValueError("No reviewed field data")
    return dict(frames=len(rows), groups=len(groups), reviewed_frames={k: coverage[k] for k in LABELS},
                iou=.5, paired=paired, **totals)


def evaluate(path):
    rows = field_rows(path)
    old = detector(*model(DEMO/"mobile-weights.mjs"))
    blob, meta = model(DEMO/"street13-weights.mjs")
    new = detector(blob, meta)
    return compare(rows, lambda frame: baseline(frame, old), lambda frame: predict(frame, new, meta))


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("manifest", type=Path)
    args = parser.parse_args()
    try:
        print(json.dumps(evaluate(args.manifest), indent=2, allow_nan=False))
    except Exception:
        parser.error("Saha değerlendirmesi tamamlanamadı. Dosya çiftlerini ve yerel model kurulumunu kontrol edin.")
