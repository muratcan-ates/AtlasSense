"""Audit whether a new operating point kept the *same* reviewed annotations.

Use on an aligned set of still images, after applying each model's thresholds.
No model selection, file access, coordinates, or image identifiers in the output.
"""
from distill_eval import hits
from features import LABELS
from metrics import reviewed


def _counts():
    return dict(kept=0, gained=0, lost=0, missed_both=0,
                small_kept=0, small_gained=0, small_lost=0, small_missed_both=0,
                base_fp=0, new_fp=0, fp_reduction=0,
                frames_with_fewer_fp=0, frames_with_more_fp=0)


def _false_positives(counts, before, after):
    counts["base_fp"] += before
    counts["new_fp"] += after
    counts["fp_reduction"] += before-after
    counts["frames_with_fewer_fp"] += int(before > after)
    counts["frames_with_more_fp"] += int(before < after)


def _match(truth, predictions, label):
    found = [p for p in predictions if p["label"] == label]
    if any(not 0 <= p["score"] <= 1 for p in found):
        raise ValueError("Expected finite post-threshold detection scores in [0, 1]")
    # Same score order, IoU >= .50 and tie-breaking as the published reports.
    matched = hits(truth, found)
    return matched, len(found)-len(matched)


def paired(rows, base, new):
    """Return one block per reviewed class plus pooled 'micro' counts.

    Positive fp_reduction means fewer false positives. Frame counts in micro
    compare total false positives across reviewed classes within each frame.
    Per-class lost_ids and gained_ids are [row index, original box index],
    both zero-based and local to this ordered input, never source filenames.
    """
    result, micro = {}, _counts()
    for i, (row, old, current) in enumerate(zip(rows, base, new, strict=True)):
        frame_base = frame_new = 0
        labels = reviewed(row)
        for label in LABELS:
            if label not in labels:
                continue
            if label not in result:
                result[label] = dict(_counts(), lost_ids=[], gained_ids=[])
            counters = result[label]
            indices = [j for j, obj in enumerate(row["boxes"]) if obj["label"] == label]
            truth = [row["boxes"][j]["box"] for j in indices]
            small = {j for j, box in enumerate(truth) if min(box[2:]) < .08}
            a, base_fp = _match(truth, old, label)
            b, new_fp = _match(truth, current, label)
            _false_positives(counters, base_fp, new_fp)
            frame_base += base_fp
            frame_new += new_fp
            changes = {"kept": a & b, "gained": b-a, "lost": a-b,
                       "missed_both": set(range(len(truth)))-(a | b)}
            for key, ids in changes.items():
                for total in (counters, micro):
                    total[key] += len(ids)
                    total["small_"+key] += len(ids & small)
                if key in ("lost", "gained"):
                    counters[key+"_ids"].extend([i, indices[j]] for j in sorted(ids))
        _false_positives(micro, frame_base, frame_new)
    return {**result, "micro": micro}
