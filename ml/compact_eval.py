"""Frozen full-frame comparison of Mobil 0.9 vs Mobil 0.10."""
import argparse
from hashlib import sha256
import json
from pathlib import Path

from distill_eval import compare, model
from features import LABELS, read_rows
from mobile_eval import HERE, TEST_SHA, held_out, input_side, predict, signature

EXTERNAL_SHA = "cfcdd80bf72486e31ec124f146754018f9a7d0435da6d092b9bed68770b5cf35"


def compact_compare(rows, old, new, *, intervals=False):
    stats = compare(rows, old, new, intervals=intervals)
    for section in (stats, stats["micro"]):
        section["v010"] = section.pop("v09")
        section["v09"] = section.pop("v08")
    return stats


def records(path):
    return [json.loads(line) for line in path.read_text(encoding="utf-8").splitlines()]


def external_rows(path):
    """Validate immutable IDs, scene separation, annotations and actual image bytes."""
    source = HERE/"turkiye-external.jsonl"
    if sha256(source.read_bytes()).hexdigest() != EXTERNAL_SHA:
        raise ValueError("External reference changed")
    reference = records(source)
    previous = records(HERE/"turkiye.jsonl")
    for key in ("group", "id", "sha256"):
        values = [r[key] for r in reference]
        if len(set(values)) != len(values) or set(values).intersection(r[key] for r in previous):
            raise ValueError("Repeated scene, image or ID in independent check")
    expected = {r["id"]: r for r in reference}
    rows = list(read_rows([path]))
    if not rows or len(rows) != len(expected):
        raise ValueError("Incomplete external set")
    for r in rows:
        orig = expected.get(r["id"])
        if (not orig or r["source"] != "Türkiye" or r["fold"] != "test" or
                r["digest"] != orig["sha256"] or any(r.get(k) != v for k, v in orig.items())):
            raise ValueError("Unexpected external scene or labels")
    return rows


def run(args):
    import onnxruntime as ort

    ref = json.loads((HERE/"distill-metrics.json").read_text(encoding="utf-8"))
    before, after = model(HERE.parent/"demo"/"mobile-weights.mjs"), model(args.weights)
    if ref["v09"] != before[1] or ref["test_sha256"] != TEST_SHA or ref["labels"] != LABELS:
        raise ValueError("Baseline or test set changed")
    if after[1]["side"] != 256 or after[1]["onnx_sha256"] == before[1]["onnx_sha256"]:
        raise ValueError("Expected a distinct 256px graph")
    options = ort.SessionOptions()
    options.intra_op_num_threads = 2
    options.inter_op_num_threads = 1
    sessions = [(ort.InferenceSession(data, options, providers=["CPUExecutionProvider"]), spec)
                for data, spec in (before, after)]
    if any(input_side(session) != spec["side"] for session, spec in sessions):
        raise ValueError("Declared side differs from actual ONNX input")

    def evaluate(rows, reference=None, intervals=False):
        found = [[predict(session, r["path"], spec["thresholds"]) for r in rows]
                 for session, spec in sessions]
        result = compact_compare(rows, *found, intervals=intervals)
        if reference and (reference["frames"] != len(rows) or result["v09"] != reference["v09"]):
            raise ValueError("v0.9 results differ from the archive")
        return result

    groups = held_out([args.objects, args.facades, args.turkiye, args.cones])
    extra = external_rows(args.external)
    if {r["digest"] for r in extra}.intersection(r["digest"] for group in groups.values() for r in group):
        raise ValueError("Duplicate image across tests")
    report = dict(
        scope="Single full frame on CPU. No camera, depth, zoom or tracking. Deltas = v0.10 minus v0.9.",
        v09=before[1], v010=after[1], iou=.5, labels=LABELS, small=ref["small"],
        test_sha256=TEST_SHA, external_sha256=signature(extra), bootstrap=ref["bootstrap"],
        test=evaluate(groups["LVIS v1"] + groups["CMP Facade Database"], ref["test"], True),
        additional_test={k: evaluate(groups[k], v) for k, v in ref["additional_test"].items()},
        external_test=evaluate(extra))
    if args.streets or args.synthetic:
        if not (args.streets and args.synthetic):
            raise ValueError("Both synthetic manifests are required")
        from mobile_synthetic import test_sets
        report["synthetic_test"] = {k: evaluate(rows, ref["synthetic_test"][k])
                                    for k, rows in test_sets(args.streets, args.synthetic).items()}
    args.output.parent.mkdir(parents=True, exist_ok=True)
    args.output.write_text(json.dumps(report, ensure_ascii=False, indent=2)+"\n", encoding="utf-8")
    print(json.dumps(report["test"]["micro"], indent=2))


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    for name in ("objects", "facades", "turkiye", "cones", "external", "output"):
        parser.add_argument("--"+name, type=Path, required=True)
    parser.add_argument("--weights", type=Path, default=HERE.parent/"demo"/"compact-weights.mjs")
    parser.add_argument("--streets", type=Path)
    parser.add_argument("--synthetic", type=Path)
    run(parser.parse_args())
