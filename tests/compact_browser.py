"""Compare the v0.9 and compact mobile graphs in offline Chromium.

Supply --objects, --ort and --output with --speed. For accuracy also supply
--facades, --turkiye and --cones, optionally --external, and omit --speed.
Both runs use the same mobile detector code with the selected model bytes,
input size and thresholds injected by offline_page in isolated contexts.
"""

import argparse
import json
import os
from pathlib import Path
import platform

from playwright.sync_api import sync_playwright

from mobile_benchmark import (DEMO, DETECT, LOAD, MOBILE, asset_routes, summarize,
                              metadata, offline_page, sample)
from mobile_browser_eval import predict
from distill_eval import model
from mobile_eval import HERE, LABELS, TEST_SHA, held_out, signature


def versions(weights):
    before = model(DEMO/"mobile-weights.mjs")
    after = model(weights)
    frozen = json.loads((HERE/"distill-validation.json").read_text(encoding="utf-8"))
    expected = dict(side=frozen["input_side"], onnx_sha256=frozen["onnx_sha256"],
                    onnx_bytes=frozen["onnx_bytes"], thresholds=frozen["thresholds"])
    if before[1] != expected or frozen["labels"] != LABELS:
        raise ValueError("Expected the frozen v0.9 mobile model and thresholds")
    if after[1]["side"] != 256 or after[1]["onnx_sha256"] == before[1]["onnx_sha256"]:
        raise ValueError("Expected a distinct compact 256px model")
    return {"v09": before, "v010": after}


def speed(browser, args, models):
    rows = sample(args.objects)
    repeats = 3
    # Hold at most one WASM session. Alternate which graph runs first in a
    # round and warm every new context before measuring the same ten frames.
    files = asset_routes(args.ort, rows)
    durations = {k: [] for k in models}
    loads = {k: [] for k in models}
    warmups = {k: [] for k in models}
    for trial in range(repeats):
        for version in (reversed(models) if trial % 2 else models):
            with offline_page(browser, files, models[version]) as page:
                loads[version].append(page.evaluate(LOAD, MOBILE))
                warmups[version].append(page.evaluate(DETECT, 0))
                for i in range(1, len(rows)):
                    durations[version].append(page.evaluate(DETECT, i))
                page.evaluate("() => window.detector.dispose()")
                print(f"Round {trial+1}: {version}", flush=True)
    result = {}
    for key in models:
        summary = summarize(loads[key][0], warmups[key][0], durations[key])
        del summary["local_load_ms"], summary["warmup_ms"]
        result[key] = dict(summary, loads_ms=[round(t, 2) for t in loads[key]],
                           warmups_ms=[round(t, 2) for t in warmups[key]])
    return dict(
        timing="performance.now around one detect(canvas). No crops, primary detector, depth or AR.",
        protocol="One context at a time, alternating order per round. Excludes model load, warmup and image decode. Nearest-rank p90.",
        selection="First ten LVIS test images by ID with a cone smaller than 8% on either axis.",
        warmup_id=rows[0]["id"], test_ids=[r["id"] for r in rows[1:]],
        runs=repeats, samples_per_model=repeats*(len(rows)-1), **result,
        median_speedup=round(result["v09"]["median_ms"]/result["v010"]["median_ms"], 4))


def accuracy(browser, args, models):
    from compact_eval import compact_compare

    groups = held_out([args.objects, args.facades, args.turkiye, args.cones])
    sets = {"test": groups["LVIS v1"] + groups["CMP Facade Database"],
            "Türkiye": groups["Türkiye"], "ROD v4": groups["ROD v4"]}
    if args.external:
        from compact_eval import external_rows
        sets["external"] = list(external_rows(args.external))
        if not sets["external"]:
            raise ValueError("Empty external sample")
    rows = [r for group in sets.values() for r in group]
    if len({r["digest"] for r in rows}) != len(rows):
        raise ValueError("Duplicate image in the browser comparison")
    files = asset_routes(args.ort, rows)
    predictions = {}
    for version, spec in models.items():
        # Close the context regularly to release full-resolution image buffers
        # on low-memory hosts. Each frame still receives one independent pass.
        predictions[version] = []
        cuts = spec[1]["thresholds"]
        for start in range(0, len(rows), 24):
            end = min(start+24, len(rows))
            with offline_page(browser, files, spec) as page:
                page.evaluate(LOAD, MOBILE)
                predictions[version].extend(predict(page, i, cuts) for i in range(start, end))
                page.evaluate("() => window.detector.dispose()")
            print(f"{version}: {end}/{len(rows)}", flush=True)

    paired = {}
    start = 0
    for key, group in sets.items():
        end = start + len(group)
        paired[key] = compact_compare(group, predictions["v09"][start:end],
                                     predictions["v010"][start:end])
        start = end

    # Report browser resampling drift instead of substituting archived counts.
    archive = json.loads((HERE/"distill-browser.json").read_text(encoding="utf-8"))
    archived = {"test": archive["test"], **archive["additional_test"]}
    same = all(paired[k]["v09"] == ref["v09"] for k, ref in archived.items())
    report = dict(
        input="Still to canvas, longest side capped at 640px, then model resize.",
        inference="Single WASM pass. No zoom, tracking, map filters, depth or primary detector.",
        labels=LABELS, test_sha256=TEST_SHA, iou=.5,
        small="min(normalized width, normalized height) < 0.08",
        test=paired["test"], additional_test={k: paired[k] for k in ("Türkiye", "ROD v4")},
        reproduced_v09_archive=same)
    if args.external:
        report.update(external_test=paired["external"], external_sha256=signature(sets["external"]))
    return report


def run(args):
    dest = args.output.resolve()
    if dest.parent == HERE and dest.name != ("compact-speed.json" if args.speed else "compact-browser.json"):
        raise ValueError("Use a new path under ml/work to preserve other reports")
    models = versions(args.weights)
    with sync_playwright() as runner:
        browser = runner.chromium.launch(executable_path=os.getenv("CHROMIUM"),
                                        args=["--disable-gpu", "--disable-dev-shm-usage"])
        try:
            result = (speed if args.speed else accuracy)(browser, args, models)
            version = browser.version
        finally:
            browser.close()
    report = dict(
        scope="Desktop headless Chromium. Separate contexts. No physical phone. Deltas = v0.10 minus v0.9.",
        chromium=version, host=f"{platform.system()} {platform.machine()}",
        ort="1.23.2", backend="WASM, 1 thread per model, worker proxy",
        **metadata(models), **result)
    dest.parent.mkdir(exist_ok=True, parents=True)
    dest.write_text(json.dumps(report, ensure_ascii=False, indent=2)+"\n", encoding="utf-8")
    print(json.dumps(result if args.speed else result["test"]["micro"], indent=2))


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    for name in ("objects", "ort", "output"):
        parser.add_argument("--"+name, type=Path, required=True)
    for name in ("facades", "turkiye", "cones", "external"):
        parser.add_argument("--"+name, type=Path)
    parser.add_argument("--weights", type=Path, default=DEMO/"compact-weights.mjs")
    parser.add_argument("--speed", action="store_true")
    args = parser.parse_args()
    if args.speed and args.external:
        parser.error("--external is only for accuracy")
    if not args.speed and not all((args.facades, args.turkiye, args.cones)):
        parser.error("Accuracy requires --facades, --turkiye and --cones")
    run(args)
