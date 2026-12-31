"""Paired, single-pass v0.8 vs v0.9 evaluation. No training or threshold search.

Recover the baseline with git show f0b16ad:demo/mobile-weights.mjs > ml/work/v08.mjs.
Both ONNX graphs run locally on the exact test images used for the v0.8 report.
"""
import argparse
from collections import Counter
from hashlib import sha256
import json
import re
from pathlib import Path

import numpy as np

from metrics import counts, iou, match, reviewed
from mobile_eval import HERE, LABELS, TEST_SHA, artifact, complete, delta, held_out, input_side, micro, predict

REPEATS = 5000
SEED = 900


def hits(truth, detections):
    """Keep annotation IDs across greedy removals. Ties match metrics.match."""
    available = dict(enumerate(truth))
    matched = set()
    for d in sorted(detections, key=lambda p: -p["score"]):
        overlap, idx = max(((iou(d["box"], b), i) for i, b in available.items()), default=(0, -1))
        if overlap >= .5:
            matched.add(idx)
            del available[idx]
    return matched


def paired_counts(rows, old, new, label, frames):
    totals = Counter()
    for i, (row, before, after) in enumerate(zip(rows, old, new, strict=True)):
        if label not in reviewed(row):
            continue
        truth = [o["box"] for o in row["boxes"] if o["label"] == label]
        small = {j for j, b in enumerate(truth) if min(b[2:]) < .08}
        a, b = [[p for p in preds if p["label"] == label] for preds in (before, after)]
        left, right = hits(truth, a), hits(truth, b)
        for name, ids in (("kept", left & right), ("gained", right-left), ("lost", left-right),
                          ("missed_both", set(range(len(truth)))-(left | right))):
            totals[name] += len(ids)
            totals["small_"+name] += len(ids & small)
        frames[i] += [len(truth), len(small), len(a), len(left), len(left & small),
                      len(b), len(right), len(right & small)]
    return dict(totals)


def bootstrap(rows, frames):
    """Resample whole paired images within each source, keeping all classes together."""
    rng = np.random.default_rng(SEED)
    samples = np.zeros((REPEATS, frames.shape[1]), dtype=np.int64)
    for source in sorted({r["source"] for r in rows}):
        ids = sorted((i for i, r in enumerate(rows) if r["source"] == source),
                     key=lambda i: rows[i]["key"])
        n = len(ids)
        # One multinomial draw per replicate represents the image multiplicities.
        samples += rng.multinomial(n, np.full(n, 1/n), size=REPEATS) @ frames[ids]
    targets, small, old_n, old_tp, old_s, new_n, new_tp, new_s = samples.T
    tp = new_tp-old_tp

    def ratio(num, den):
        return np.divide(num, den, out=np.full(REPEATS, np.nan), where=den > 0)

    values = dict(tp=tp, fp=new_n-old_n-tp, fn=-tp, small_tp=new_s-old_s,
                  recall=ratio(tp, targets), small_recall=ratio(new_s-old_s, small),
                  precision=ratio(new_tp, new_n)-ratio(old_tp, old_n))
    return {k: np.nanquantile(v, [.025, .975]).round(4).tolist() if np.isfinite(v).any() else None
            for k, v in values.items()}


def compare(rows, old, new, *, intervals=False):
    """Return per-label, pooled and paired annotation counts for all reviewed labels."""
    frames = np.zeros((len(rows), 8), dtype=np.int64)
    before, after, changes = {}, {}, {}
    for name in LABELS:
        a, b = (complete(counts(match(rows, preds, name), 0)) for preds in (old, new))
        if not a["images"]:
            continue
        pair = paired_counts(rows, old, new, name, frames)
        for prefix in ("", "small_"):
            if (pair[prefix+"kept"] + pair[prefix+"lost"] != a[prefix+"tp"] or
                    pair[prefix+"kept"] + pair[prefix+"gained"] != b[prefix+"tp"]):
                raise ValueError(f"Paired matches disagree with reference counts for {name}")
        before[name], after[name], changes[name] = a, b, pair
    overall = {key: sum(c[key] for c in changes.values()) for key in next(iter(changes.values()), {})}
    a, b = micro(before), micro(after)
    summary = dict(v08=a, v09=b, delta=delta(b, a), paired=overall)
    if intervals:
        summary["ci95"] = bootstrap(rows, frames)
    return dict(frames=len(rows), v08=before, v09=after, paired=changes, micro=summary,
                delta={k: delta(after[k], before[k]) for k in before})


def model(path):
    payload, cuts = artifact(path)
    sizes = re.findall(r"^export const mobileSide *= *(.+)$", path.read_text(encoding="utf-8"), re.MULTILINE)
    if len(sizes) > 1:
        raise ValueError("Expected one mobileSide")
    side = json.loads(sizes[0].strip().removesuffix(";")) if sizes else 256
    if type(side) is not int or side not in (256, 320, 384):
        raise ValueError("Unsupported mobileSide")
    return payload, dict(side=side, onnx_sha256=sha256(payload).hexdigest(), onnx_bytes=len(payload),
                         thresholds=cuts)


def reference_report():
    return json.loads((HERE/"mobile-metrics.json").read_text(encoding="utf-8"))


def verified_models(baseline_path, student_path):
    baseline, before = model(baseline_path)
    student, after = model(student_path)
    ref = {**reference_report(), "side": 256}
    if (any(before[k] != ref[k] for k in before) or ref["test_sha256"] != TEST_SHA
            or ref["labels"] != LABELS):
        raise ValueError("Expected the original v0.8 model, thresholds and test signatures")
    if before["onnx_sha256"] == after["onnx_sha256"]:
        raise ValueError("Expected a new student graph")
    return baseline, before, student, after


def run(args):
    import onnxruntime as ort

    baseline, before, student, after = verified_models(args.baseline, args.weights)
    ref = reference_report()
    groups = held_out([args.objects, args.facades, args.turkiye, args.cones])
    options = ort.SessionOptions()
    options.intra_op_num_threads = 2
    options.inter_op_num_threads = 1
    sessions = [(ort.InferenceSession(blob, options, providers=["CPUExecutionProvider"]), meta["thresholds"])
                for blob, meta in ((baseline, before), (student, after))]

    if any(input_side(session) != meta["side"] for (session, _), meta in zip(
            sessions, (before, after), strict=True)):
        raise ValueError("Declared mobileSide differs from ONNX input")

    def evaluate(rows, reference, intervals=False):
        old, new = ([predict(session, r["path"], cuts) for r in rows] for session, cuts in sessions)
        result = compare(rows, old, new, intervals=intervals)
        # v0.8 scored Turkish entrances separately because v0.7 omitted them.
        expected = {**reference["v08"], **reference.get("mobile_only", {})}
        if result["frames"] != reference["frames"] or result["v08"] != expected:
            raise ValueError("Could not reproduce the archived v0.8 results")
        return result

    report = dict(v08=before, v09=after, labels=LABELS, iou=.5, small=ref["small"], test_sha256=TEST_SHA,
                  scope="Single full frames. No zoom, tracking or map filters. Deltas are v0.9 minus v0.8.",
                  bootstrap=dict(seed=SEED, repeats=REPEATS,
                                 method="95% percentile intervals on micro deltas. Paired images sampled "
                                        "within sources. Undefined ratios omitted. Descriptive on reused data."),
                  test=evaluate(groups["LVIS v1"]+groups["CMP Facade Database"], ref["test"], True),
                  additional_test={k: evaluate(groups[k], r) for k, r in ref["additional_test"].items()})
    if args.streets or args.synthetic:
        if not (args.streets and args.synthetic):
            raise ValueError("Provide both synthetic manifests")
        from mobile_synthetic import test_sets
        synthetic = test_sets(args.streets, args.synthetic)
        archived = json.loads((HERE/"mobile-synthetic.json").read_text(encoding="utf-8"))
        report["synthetic_test"] = {name: evaluate(rows, archived[name]) for name, rows in synthetic.items()}
    args.output.parent.mkdir(exist_ok=True, parents=True)
    args.output.write_text(json.dumps(report, indent=2, ensure_ascii=False, allow_nan=False)+"\n",
                           encoding="utf-8")
    print(json.dumps(report["test"]["micro"], indent=2))


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    for name in ("objects", "facades", "turkiye", "cones", "baseline"):
        parser.add_argument("--"+name, type=Path, required=True)
    parser.add_argument("--streets", type=Path)
    parser.add_argument("--synthetic", type=Path)
    parser.add_argument("--weights", type=Path, default=HERE.parent/"demo"/"mobile-weights.mjs")
    parser.add_argument("--output", type=Path, default=HERE/"work"/"distill-metrics.json")
    run(parser.parse_args())
