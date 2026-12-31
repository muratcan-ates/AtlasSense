"""Paired replay of identical v0.15 cone predictions through both JS temporal gates.

Use --validation on development stills, --test on held-out synthetic movement,
or --video on the separate annotated sequences. No training or threshold search.
"""
from argparse import ArgumentParser, Namespace
from collections import Counter
from hashlib import sha256
import json
import math
from pathlib import Path
import subprocess

from PIL import Image

from obstacle_sequences import CROPS, INTERVAL_MS, ROOT
from cone15 import MODULE, load_verifier
from distill_eval import hits, model
from features import crop_boxes
from metrics import iou, reviewed
from mobile_eval import HERE
from street13_eval import detector, save
from street14_policy import parameters
from street15_eval import prepare
from street15_policy import CONE, compare


def canvas_size(image):
    scale = min(1, 640/max(image.size))
    return tuple(max(1, int(n*scale+.5)) for n in image.size)


def synthetic(rows, predict, *, crops=CROPS):
    sequences = []
    for row in rows:
        if CONE not in reviewed(row):
            continue
        with Image.open(row["path"]) as source:
            image = source.convert("RGB")
        w, h = image.size
        width, height = canvas_size(image)
        labels = [b for b in row["boxes"] if b["label"] == CONE]
        frames = []
        for index, crop in enumerate(crops):
            x, y, dx, dy = crop
            bounds = (x*w, y*h, min(w, (x+dx)*w), min(h, (y+dy)*h))
            still = image.resize((width, height), Image.Resampling.BILINEAR, box=bounds)
            truth = [dict(id=i, box=obj["box"]) for i, label in enumerate(labels)
                     for obj in crop_boxes([label], crop, False)]
            frames.append(dict(time=index*INTERVAL_MS, truth=truth, items=predict(still)))
        sequences.append(dict(width=width, height=height, frames=frames))
    return sequences


def predictor(weights, rules, strict=False):
    infer, verifier = detector(*weights), load_verifier()

    def predict(image):
        return compare(image, infer, rules, verifier, strict=strict, context=True)[2]

    return predict


def video_sequences(rows, predict):
    """One gate per clip, absolute sample timestamps, original labels on each frame."""
    def decoded():
        for row in rows:
            with Image.open(row["path"]) as source:
                image = source.convert("RGB")
            size = canvas_size(image)
            yield size, predict(image.resize(size, Image.Resampling.BILINEAR))

    rows = list(rows)
    return assemble_video(rows, decoded())


def assemble_video(rows, predictions):
    sequences = {}
    for row, (size, items) in zip(rows, predictions, strict=True):
        if CONE not in reviewed(row):
            raise ValueError("All video frames need cone review, including negatives")
        seq = sequences.setdefault(row["sequence"], dict(clip=row["sequence"], width=size[0],
                                                         height=size[1], frames=[]))
        if size != (seq["width"], seq["height"]):
            raise ValueError("Changed video dimensions")
        time = row["time_ms"]
        frames = seq["frames"]
        if type(time) is not int or time < 0 or (frames and time <= frames[-1]["time"]):
            raise ValueError("Expected increasing integer timestamps per clip")
        truth = [dict(id=obj["track_id"], box=obj["box"]) for obj in row["boxes"] if obj["label"] == CONE]
        if len({t["id"] for t in truth}) != len(truth):
            raise ValueError("Duplicate cone ID in one frame")
        frames.append(dict(time=time, truth=truth, items=items))
    return list(sequences.values())


JS_GATE = """(StreetTemporal,sequences)=>sequences.map(({width,height,frames})=>{
  const legacy = new StreetTemporal({confirmObstacles:true})
  const current = new StreetTemporal({confirmObstacles:true,confirmCones:true})
  return frames.map(({time,items})=>{
    const frame={time,width,height}
    const before = JSON.stringify(items)
    function apply(gate){
      const kept=gate.update(items,frame).items
      const available=new Set(items)
      if(kept.some(d=>!available.delete(d)) || before!==JSON.stringify(items))
        throw Error('Invented, duplicated or modified detection during temporal confirmation')
      return kept
    }
    const gate15=apply(legacy),gate16=apply(current)
    const others=rows=>rows.filter(p=>p.label!=='traffic cone')
    if(JSON.stringify(others(gate15))!==JSON.stringify(others(gate16)))
      throw Error('Temporal policy changed another class')
    return {gate15,gate16}
  })
})"""

REPLAY = """
import {readFileSync} from 'node:fs'
import {StreetTemporal} from './demo/street-temporal.mjs'
const run="""+JS_GATE+"""
console.log(JSON.stringify(run(StreetTemporal,JSON.parse(readFileSync(0,'utf8')))))
"""


def gate_inputs(sequences):
    # Never send truth annotations, filenames or pixels to either gate.
    return [dict(width=s["width"], height=s["height"],
                 frames=[dict(time=f["time"], items=f["items"]) for f in s["frames"]]) for s in sequences]


def replay(sequences):
    return json.loads(subprocess.check_output(
        ["node", "--input-type=module", "-e", REPLAY], cwd=ROOT,
        text=True, input=json.dumps(gate_inputs(sequences), allow_nan=False)))


def associate(truth, predictions):
    """Mirror distill_eval.hits greedy tie-breaking, also keep unmatched boxes."""
    boxes = [t["box"] for t in truth]
    available = dict(enumerate(boxes))
    cones = [d for d in predictions if d["label"] == CONE]
    matched, wrong = set(), []
    for d in sorted(cones, key=lambda p: -p["score"]):
        overlap, idx = max(((iou(d["box"], b), i) for i, b in available.items()), default=(0, -1))
        if overlap >= .5:
            matched.add(idx)
            del available[idx]
        else:
            wrong.append(d["box"])
    if matched != hits(boxes, cones):
        raise ValueError("Scoring differs from v0.15 photo matching")
    return {truth[i]["id"] for i in matched}, wrong


def measure(sequences, gates, mode):
    totals = Counter(tp=0, fp=0, fn=0, small_tp=0, small_fp=0, small_fn=0,
                     frames_with_fp=0, scenes_with_fp=0, fp_runs=0, longest_fp_run=0,
                     interruptions=0, isolated_fp_frames=0)
    first, found, small_found, interrupted = {}, set(), set(), set()
    for si, (sequence, outputs) in enumerate(zip(sequences, gates, strict=True)):
        run, any_fp, previous = 0, False, None
        active, missing = set(), set()
        for k, (frame, result) in enumerate(zip(sequence["frames"], outputs, strict=True)):
            time, truth = frame["time"], frame["truth"]
            visible = {t["id"] for t in truth}
            small = {t["id"] for t in truth if min(t["box"][2:]) < .08}
            matched, wrong = associate(truth, frame["items"] if mode == "raw" else result[mode])
            totals.update(tp=len(matched), fp=len(wrong), fn=len(visible-matched),
                          small_tp=len(small & matched), small_fn=len(small-matched),
                          small_fp=sum(min(box[2:]) < .08 for box in wrong), frames_with_fp=int(bool(wrong)))
            for target in matched:
                first.setdefault((si, target), time)
                found.add((si, k, target))
                if target in small:
                    small_found.add((si, k, target))
            if previous is not None and time-previous > 750:
                active.clear()
                missing.clear()
                totals["isolated_fp_frames"] += int(run == 1)
                run = 0
            previous = time
            # An interruption ends only upon a renewed hit while continuously annotated.
            active.intersection_update(visible)
            missing.intersection_update(visible)
            returns = missing & matched
            totals["interruptions"] += len(returns)
            interrupted.update((si, i) for i in returns)
            active.update(matched)
            missing = active-matched
            if wrong:
                totals["fp_runs"] += int(run == 0)
                run += 1
                totals["longest_fp_run"] = max(run, totals["longest_fp_run"])
                any_fp = True
            else:
                totals["isolated_fp_frames"] += int(run == 1)
                run = 0
        totals["isolated_fp_frames"] += int(run == 1)
        totals["scenes_with_fp"] += int(any_fp)
    totals.update(seen=len(first), interrupted_tracks=len(interrupted))
    return dict(counts=dict(totals), first=first, frame=found, small_frame=small_found)


def paired(original, current):
    a, b = original["first"], current["first"]
    common = a.keys() & b.keys()
    later = [b[i]-a[i] for i in common if b[i] > a[i]]
    # Use sequence index, never a path or a person identifier.
    result = dict(kept=len(common), lost=len(a.keys()-b.keys()), gained=len(b.keys()-a.keys()),
                  lost_ids=sorted(a.keys()-b.keys()), gained_ids=sorted(b.keys()-a.keys()),
                  later_first_hit=len(later), earlier_first_hit=sum(b[i] < a[i] for i in common),
                  total_delay_ms=sum(later), max_delay_ms=max(later, default=0),
                  fp_reduction=original["counts"]["fp"]-current["counts"]["fp"])
    for name in ("frame", "small_frame"):
        left, right = original[name], current[name]
        result[name] = dict(kept=len(left & right), lost=len(left-right), gained=len(right-left))
    return result


def score(sequences, gates):
    if not sequences or any(not seq["frames"] for seq in sequences):
        raise ValueError("Empty replay")
    stats = {key: measure(sequences, gates, key) for key in ("raw", "gate15", "gate16")}
    unique = sum(len({t["id"] for f in seq["frames"] for t in f["truth"]}) for seq in sequences)
    return dict(sequences=len(sequences), frames=sum(len(s["frames"]) for s in sequences),
                unique_targets=unique, **{k: v["counts"] for k, v in stats.items()},
                gate15_vs_raw=paired(stats["raw"], stats["gate15"]),
                gate16_vs_raw=paired(stats["raw"], stats["gate16"]),
                gate16_vs_gate15=paired(stats["gate15"], stats["gate16"]))


def verify_context(sequences):
    """Fail if the optional detector evidence channel was silently disabled."""
    count = 0
    for seq in sequences:
        for frame in seq["frames"]:
            for d in frame["items"]:
                if d["label"] != CONE or min(d["box"][2:]) >= .08:
                    continue
                evidence = d.get("coneEvidence")
                if not isinstance(evidence, list) or len(evidence) != 2 or not all(map(math.isfinite, evidence)):
                    raise ValueError("Missing patch logits for a small cone")
                count += 1
    return count


def video_score(sequences, gates):
    result = score(sequences, gates)
    result["clips"] = []
    for seq, filtered in zip(sequences, gates, strict=True):
        group = score([seq], [filtered])
        summary = dict(clip=seq["clip"], frames=group["frames"], unique_targets=group["unique_targets"])
        for name in ("raw", "gate15", "gate16"):
            summary[name] = {k: group[name][k] for k in ("seen", "tp", "fp", "fn", "small_tp", "small_fp")}
        result["clips"].append(summary)
    return result


def rule_digest():
    return sha256((ROOT/"demo/cone16-rule.mjs").read_bytes()).hexdigest()


def verify_baseline(result, saved):
    """Reject drift in predictions or in the v0.15 optional gate."""
    checks = [result["unique_targets"] == saved["unique_targets"],
              result["sequences"] == saved["stills"]]
    for name, key in (("raw", "raw"), ("gate15", "filtered")):
        checks.extend(result[name][k] == saved[key][k] for k in ("seen", "scenes_with_fp"))
        checks.extend(result[name][k] == saved[key]["first"][k]+saved[key]["later"][k] for k in ("tp", "fp", "fn"))
    base = result["gate15_vs_raw"]
    checks.extend(base[k] == saved[k] for k in ("lost", "gained"))
    checks.append(base["later_first_hit"] == saved["first_hit_delayed"])
    if not all(checks):
        raise ValueError("Failed to reproduce the archived v0.15 replay")


def still_groups(args, profile):
    mode = "validation" if args.validation else "test"
    opts = Namespace(**{**vars(args), "output": HERE/f"{profile}-{mode}.json"})
    _, _, weights, sets, report = prepare(opts, mode)
    predict = predictor(weights, report["filter"], strict=args.strict)
    names = ("validation",) if args.validation else ("test", "rod")
    groups = {key: synthetic(sets[key], predict) for key in names}
    meta = dict(split=mode, source="Synthetic motion on cone-reviewed stills.",
                interval_ms=INTERVAL_MS, pan_zoom_crops_xywh=CROPS, data_sha256=report[mode+"_sha256"])
    if args.traffic:
        from traffic15 import REFERENCE_SHA, external_rows
        rows = external_rows(args.traffic)
        groups["commons_positive"] = synthetic([r for r in rows if r["boxes"]], predict)
        groups["commons_negative"] = synthetic([r for r in rows if not r["boxes"]], predict)
        meta["traffic15_sha256"] = REFERENCE_SHA
    return groups, meta


def video_detector(profile):
    from street15_policy import POLICY, STRICT
    weights = model(ROOT/"demo/street13-weights.mjs")
    rules = parameters()
    reference = json.loads((HERE/f"{profile}-validation.json").read_text(encoding="utf-8"))
    if (reference["model"] != weights[1] or rules != reference["filter"] or POLICY != reference["cone_policy"]
            or (profile == "strict15" and STRICT != reference["agreement"])
            or sha256(MODULE.read_bytes()).hexdigest() != reference["verifier_sha256"]):
        raise ValueError("Detector or policy differs from archived v0.15")
    return weights, rules


def video_groups(args, profile):
    from video16 import REFERENCE_SHA, development_rows, external_rows
    weights, rules = video_detector(profile)
    mode = "video" if args.video else "development"
    rows = list(external_rows(args.video) if args.video else development_rows(args.development_video))
    sequences = video_sequences(rows, predictor(weights, rules, strict=args.strict))
    times = [[f["time"] for f in seq["frames"]] for seq in sequences]
    return {mode: sequences}, dict(split=mode, source="Annotated video samples.", timestamps_ms=times,
                                   video16_sha256=REFERENCE_SHA)


def run(args):
    profile = "strict15" if args.strict else "street15"
    groups, meta = (video_groups if args.video or args.development_video else still_groups)(args, profile)
    report = dict(profile=profile, rule_sha256=rule_digest(), **meta,
                  scope="Cone labels only. Pillow and ONNX Runtime, 640 px max side. No depth, AR or latency.",
                  input="Same detections before (raw) and after JS gates (gate15 and gate16).",
                  matching="One-to-one IoU >= 0.5. Small TP and FN use truth size, small FP predicted min(w,h) < .08.",
                  pairing="Seen = unique [sequence index, annotation ID] matched. Delay on common IDs only.",
                  continuity="Interruption = hit, miss(es), hit while annotated. FP run = consecutive "
                             "frames with any false positive. Both reset on clip boundaries or gaps >750 ms.")
    if args.cache:
        save(args.cache, next(iter(groups.values())))
    if args.test:
        archive = json.loads((HERE/f"{profile}-sequences.json").read_text(encoding="utf-8"))
        if archive["interval_ms"] != INTERVAL_MS or archive["pan_zoom_crops_xywh"] != list(map(list, CROPS)):
            raise ValueError("Motion protocol changed")
    for key, sequences in groups.items():
        evaluate = video_score if key in ("video", "development") else score
        checked = verify_context(sequences)
        result = evaluate(sequences, replay(sequences))
        result["small_proposals_with_context"] = checked
        if key in ("test", "rod"):
            verify_baseline(result, archive[key][profile])
            result["reproduced_v015"] = True
        report[key] = result
        print(key, "seen / tp / fp", [(name, *(result[name][k] for k in ("seen", "tp", "fp")))
                                      for name in ("raw", "gate15", "gate16")], flush=True)
    if rule_digest() != report["rule_sha256"]:
        raise ValueError("Cone rule changed during measurement")
    save(args.output, report)


def parse_args(argv=None):
    parser = ArgumentParser(description=__doc__)
    scope = parser.add_mutually_exclusive_group(required=True)
    scope.add_argument("--validation", action="store_true")
    scope.add_argument("--test", action="store_true")
    scope.add_argument("--video", type=Path, metavar="TEST_JSONL")
    scope.add_argument("--development-video", type=Path, metavar="TRAIN_JSONL")
    for key in ("objects", "facades", "turkiye", "cones", "external", "extra", "traffic"):
        parser.add_argument("--"+key, type=Path)
    parser.add_argument("--strict", action="store_true", help="Use strict v0.15 instead of the standard profile")
    parser.add_argument("--output", type=Path, required=True)
    parser.add_argument("--cache", type=Path, help="Export validation or development predictions locally")
    args = parser.parse_args(argv)
    main = (args.objects, args.facades, args.turkiye)
    extra = (args.cones, args.external, args.extra)
    if (args.validation or args.test) and not all(main):
        parser.error("Still mode needs --objects --facades --turkiye")
    if (args.video or args.development_video) and any(main):
        parser.error("Provide a video manifest alone")
    if args.test and not all(extra):
        parser.error("Test needs --cones --external --extra")
    if not args.test and (any(extra) or args.traffic):
        parser.error("External test photos require --test")
    if args.cache and (args.cache.resolve() == args.output.resolve() or args.video or args.test):
        parser.error("Cache must have its own path and only supports development groups")
    return args


if __name__ == "__main__":
    run(parse_args())
