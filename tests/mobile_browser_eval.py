"""Run mobile detectors on the frozen test set in offline Chromium.

Use --baseline v08.mjs for a paired comparison with the v0.9 student.
For the archived v0.8 experiment pass --weights v08.mjs without --baseline.

Use the four manifests from ml/mobile_eval.py and the local onnxruntime-web
1.23.2 dist directory from tests/mobile_benchmark.py. CHROMIUM can point to
a local executable. This measures single-frame accuracy, not device latency.
"""
import argparse
from itertools import chain
import json
import math
import os
from pathlib import Path

from playwright.sync_api import sync_playwright

from mobile_benchmark import DEMO, LOAD, MOBILE, asset_routes, metadata, offline_page, versions
from distill_eval import compare
from mobile_eval import HERE, LABELS, TEST_SHA, evaluate, held_out

# A decoded, full-resolution still stands in for a video frame. Mirror the
# scale and rounding in demo/recognition-ui.mjs before the detector's resize.
PREDICT = """async index => {
  const image = new Image()
  image.src = '/frame/' + index
  await image.decode()
  const full = document.createElement('canvas')
  const frame = document.createElement('canvas')
  try {
    full.width = image.naturalWidth
    full.height = image.naturalHeight
    full.getContext('2d', {willReadFrequently:true}).drawImage(image, 0, 0)
    const scale = Math.min(1, 640 / Math.max(full.width, full.height))
    frame.width = Math.max(1, Math.round(full.width * scale))
    frame.height = Math.max(1, Math.round(full.height * scale))
    frame.getContext('2d', {willReadFrequently:true})
      .drawImage(full, 0, 0, frame.width, frame.height)
    return await window.detector.detect(frame)
  } finally {
    full.width = full.height = frame.width = frame.height = 1
  }
}"""


def predict(page, index, cuts):
    detections = page.evaluate(PREDICT, index)
    if not isinstance(detections, list):
        raise ValueError("Expected an array of mobile detections")
    for found in detections:
        x, y, w, h = found["box"]
        if (not all(map(math.isfinite, (x, y, w, h))) or min(x, y) < 0 or min(w, h) <= 0 or
                max(x+w, y+h) > 1.00001 or not cuts[LABELS.index(found["label"])] <= found["score"] <= 1):
            raise ValueError("Invalid mobile detection")
    return detections


def score(browser, ort, groups, models):
    frames = list(chain.from_iterable(groups.values()))
    files = asset_routes(ort, frames)
    outputs = {}
    for version, spec in models.items():
        if spec is None:
            continue  # The legacy browser evaluation measured only v0.8.
        with offline_page(browser, files, spec) as page:
            page.evaluate(LOAD, MOBILE)
            cuts = spec[1]["thresholds"]
            outputs[version] = {r["key"]: predict(page, i, cuts) for i, r in enumerate(frames)}
            page.evaluate("() => window.detector.dispose()")

    if "v09" not in outputs:
        # Reproduce the legacy per-class coverage without reporting the
        # archived v0.7 Python baseline as if it ran in this browser.
        by_path = {r["path"]: outputs["v08"][r["key"]] for r in frames}
        result = evaluate(groups, by_path.pop)
        for section in (result["test"], *result["additional_test"].values()):
            del section["v07"], section["delta"]
            section["micro"] = {"v08": section["micro"]["v08"]}
        return result

    def paired(rows):
        predictions = [[outputs[v][r["key"]] for r in rows] for v in ("v08", "v09")]
        return compare(rows, *predictions)

    main = paired(groups["LVIS v1"] + groups["CMP Facade Database"])
    extra = {source: paired(groups[source]) for source in ("Türkiye", "ROD v4")}
    # Pixel resampling can differ across browser versions. Always score
    # against the freshly measured baseline and disclose any archive drift.
    archive = json.loads((HERE/"mobile-browser.json").read_text(encoding="utf-8"))
    sections = [(main, archive["test"]), *((v, archive["additional_test"][k]) for k, v in extra.items())]
    same = all(current["v08"] == {**ref["v08"], **ref.get("mobile_only", {})} for current, ref in sections)
    return dict(test=main, additional_test=extra, reproduced_v08_archive=same)


def run(args):
    models = versions(args)
    groups = held_out([args.objects, args.facades, args.turkiye, args.cones])
    with sync_playwright() as runner:
        browser = runner.chromium.launch(executable_path=os.getenv("CHROMIUM"))
        try:
            result = score(browser, args.ort, groups, models)
            version = browser.version
        finally:
            browser.close()
    scope = ("v0.8 and v0.9 in separate contexts. Deltas = v0.9 minus v0.8."
             if args.baseline else "v0.8 only. No v0.7 browser run.")
    report = dict(
        scope="Desktop headless Chromium. No physical phone. " + scope,
        input="Original still to canvas, longest side capped at 640 px preserving aspect, then model resize.",
        inference="Single WASM pass per frame. No zoom, tracking, map filters, depth or primary detector.",
        chromium=version, ort="1.23.2", labels=LABELS, test_sha256=TEST_SHA, iou=.5,
        small="min(normalized width, normalized height) < 0.08",
        **(metadata(models) if args.baseline else models["v08"][1]), **result)
    args.output.parent.mkdir(parents=True, exist_ok=True)
    args.output.write_text(json.dumps(report, indent=2, ensure_ascii=False)+"\n", encoding="utf-8")
    print(json.dumps(report["test"]["micro"], indent=2))


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    for name in ("objects", "facades", "turkiye", "cones", "ort", "output"):
        parser.add_argument("--"+name, type=Path, required=True)
    parser.add_argument("--baseline", type=Path)
    parser.add_argument("--weights", type=Path, default=DEMO/"mobile-weights.mjs")
    run(parser.parse_args())
