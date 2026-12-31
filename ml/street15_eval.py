"""Compare the frozen v0.15 patch verifier against both parent policies."""
from argparse import ArgumentParser, Namespace
from hashlib import sha256
import json
from pathlib import Path
from PIL import Image

from adaptive_eval import describe_crops
from cone15 import MODULE, load_verifier
from cone_eval import CONE, compare_modes
from mobile_eval import HERE
from street13_eval import detector, save
from street14_eval import prepare as prior_setup
from street15_metrics import paired
from street15_policy import POLICY, STRICT, compare

NAMES = ("street14", "street15")


def prepare(args, mode):
    dest = args.output.resolve()
    profile = "strict15" if args.strict else "street15"
    if dest.parent == HERE and dest.name != f"{profile}-{mode}.json":
        raise ValueError("Use a fresh path under ml/work")
    if mode != "validation" and not args.extra:
        raise ValueError("All test groups including Türkiye v0.14 are required")
    previous = HERE/f"street14-{mode}.json"
    _, _, weights, sets, report = prior_setup(Namespace(**{**vars(args), "output": previous}), mode)
    archive = json.loads(previous.read_text(encoding="utf-8"))
    for key, value in report.items():
        if archive[key] != value:
            raise ValueError("Different base data or model: "+key)
    selection = json.loads((HERE/"street15-selection.json").read_text(encoding="utf-8"))
    if (sha256(MODULE.read_bytes()).hexdigest() != selection["sha256"]
            or MODULE.stat().st_size != selection["bytes"] or selection["policy"] != POLICY):
        raise ValueError("Verifier or calibration changed")
    report.update(cone_policy=POLICY, verifier_sha256=selection["sha256"], verifier_bytes=selection["bytes"])
    report["profile"] = profile
    if args.strict:
        report["agreement"] = STRICT
        report["selection_context"] = "Exploratory rerun of known images after standard-profile results. No new test split."
    return dest, archive, weights, sets, report


def score(rows, frames, reference, intervals=False, profile="street15"):
    """Validate existing outputs before measuring the new labels on the same photos."""
    if not rows or len(rows) != len(frames):
        raise ValueError("Incomplete frame set")
    older, baseline, current, crops = zip(*frames, strict=True)
    for a, b in zip(baseline, current, strict=True):
        if (len(b) > 20 or [p for p in a if p["label"] != CONE] != [p for p in b if p["label"] != CONE]):
            raise ValueError("Unexpected change outside the cone pass")
    result = compare_modes(rows, baseline, current, intervals=intervals, names=(NAMES[0], profile))
    initial = compare_modes(rows, older, current, names=("street13", profile))
    result.update(crops=describe_crops(crops), street13=initial["street13"])
    result["micro"]["street13"] = initial["micro"]["street13"]
    for key in ("frames", "crops", "street13", "street14"):
        if result[key] != reference[key]:
            raise ValueError(f"Failed to reproduce v0.14 archive: {key}")
    result["reproduced_base"] = True
    for name, source, stats in (("street13", older, initial), ("street14", baseline, result)):
        audit = paired(rows, source, current)
        for key, count in stats["micro"]["paired"].items():
            if audit["micro"][key] != count:
                raise ValueError("Different ground truth associations")
        if audit["micro"]["fp_reduction"] != stats["micro"][name]["fp"]-result["micro"][profile]["fp"]:
            raise ValueError("Different false alarm counts")
        result["vs_"+name] = audit
    return result


def run(args):
    dest, archive, weights, sets, report = prepare(args, "validation" if args.validation else "test")
    report["input"] = "Pillow bilinear. Shared v0.13 full frame and optional crop. No live budget or tracking."
    infer, verifier = detector(*weights), load_verifier()
    for name, rows in sets.items():
        frames = []
        for row in rows:
            with Image.open(row["path"]) as source:
                frames.append(compare(source.convert("RGB"), infer, report["filter"], verifier, strict=args.strict))
        result = score(rows, frames, archive[name], intervals=name == "test", profile=report["profile"])
        report[name] = result
        m = result["micro"][report["profile"]]
        print(name, m["tp"], m["fp"], result["vs_street14"]["micro"], flush=True)
    save(dest, report)


if __name__ == "__main__":
    parser = ArgumentParser(description=__doc__)
    for key in ("objects", "facades", "turkiye", "cones", "external", "extra", "output"):
        parser.add_argument("--"+key, type=Path, required=key not in {"cones", "external", "extra"})
    parser.add_argument("--strict", action="store_true", help="Require support from both patch orientations")
    parser.add_argument("--validation", action="store_true")
    args = parser.parse_args()
    if not args.validation and not (args.cones and args.external and args.extra):
        parser.error("Test requires --cones, --external and --extra")
    run(args)
