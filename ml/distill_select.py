"""Compare two paired runs and choose a single fixed size on validation data alone."""
import argparse
import json
from pathlib import Path
from types import SimpleNamespace

from features import LABELS
from mobile_export import export
from mobile_metrics import CLASS_LIMITS, f1

SIDES = (256, 320, 384)


def summary(report):
    metrics = report["validation"]
    if set(metrics) != set(LABELS) or any(m["tp"] == 0 or m["fp"] > CLASS_LIMITS[k]
                                         for k, m in metrics.items()):
        raise ValueError("No valid four-class operating point")
    macro = sum(f1(m) for m in metrics.values())/len(metrics)
    return dict(macro_f1=macro, tp=sum(m["tp"] for m in metrics.values()),
                fp=sum(m["fp"] for m in metrics.values()), thresholds=report["thresholds"],
                per_class={name: {k: m[k] for k in ("tp", "fp", "small_tp")}
                           for name, m in metrics.items()})


def choose(student):
    # Prefer the smallest image within 0.5 percentage points of the best macro F1.
    best = max(s["macro_f1"] for s in student.values())
    return min(side for side, m in student.items() if m["macro_f1"] >= best - .005)


def check_pair(student, control):
    for key in ("seed", "initial_sha256", "teacher", "train_views", "validation_frames", "epochs"):
        if student[key] != control[key]:
            raise ValueError("Incompatible training runs: "+key)
    for run in (student, control):
        if [h["epoch"] for h in run["history"]] != list(range(1, run["epochs"]+1)):
            raise ValueError("Incomplete training run")
    if not (student["weight"] > 0 and control["weight"] == 0):
        raise ValueError("Expected a distillation run and a zero-weight control")


def select(args):
    paths = {"student": args.student, "control": args.control}
    info = {k: json.loads((folder/"selection.json").read_text(encoding="utf-8"))
            for k, folder in paths.items()}
    check_pair(info["student"], info["control"])
    results = {k: {} for k in paths}
    for role, model in paths.items():
        for side in SIDES:
            stem = args.work/f"{role}-{side}"
            candidate = SimpleNamespace(objects=args.objects, facades=args.facades,
                                        model=model, side=side, backbone=args.backbone,
                                        report=stem.with_suffix(".json"), weights=stem.with_suffix(".mjs"))
            export(candidate)
            stats = json.loads(candidate.report.read_text(encoding="utf-8"))
            results[role][side] = summary(stats)
            print(role, side, round(results[role][side]["macro_f1"], 5), flush=True)
    chosen = choose(results["student"])
    stem = args.work/f"student-{chosen}"
    report = json.loads(stem.with_suffix(".json").read_text(encoding="utf-8"))
    report.update(control=info["control"], resolutions=results,
                  rule="Smallest student input within 0.005 of maximum validation macro F1")
    args.weights.parent.mkdir(exist_ok=True, parents=True)
    args.report.parent.mkdir(exist_ok=True, parents=True)
    args.weights.write_bytes(stem.with_suffix(".mjs").read_bytes())
    args.report.write_text(json.dumps(report, ensure_ascii=False, indent=2)+"\n", encoding="utf-8")
    print("Selected", chosen, report["onnx_sha256"], flush=True)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    for name in ("objects", "facades", "backbone", "student", "control", "weights", "work", "report"):
        parser.add_argument("--"+name, type=Path, required=True)
    select(parser.parse_args())
