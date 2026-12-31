"""Run the released mobile detector on the frozen test set in offline Chromium.

Use the four manifests from ml/mobile_eval.py and the local onnxruntime-web
1.23.2 dist directory from tests/mobile_benchmark.py. CHROMIUM can point to
a local executable. This measures single-frame accuracy, not device latency.
"""
import argparse
from hashlib import sha256
from itertools import chain
import json
import math
import mimetypes
import os
from pathlib import Path

from playwright.sync_api import sync_playwright

from mobile_benchmark import CDN, DEMO, LOAD, LOCAL, MODELS
from mobile_eval import LABELS, TEST_SHA, artifact, evaluate, held_out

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


def score(browser, ort, groups, cuts):
    frames = chain.from_iterable(groups.values())
    indices = {r["path"]: i for i, r in enumerate(frames)}
    files = {LOCAL + f"frame/{i}": Path(path) for path, i in indices.items()}
    for name in ("mobile-detector.mjs", "mobile-head.mjs", "mobile-weights.mjs", "street-head.mjs"):
        files[LOCAL + name] = DEMO / name
    for name in ("ort.wasm.min.mjs", "ort-wasm-simd-threaded.mjs", "ort-wasm-simd-threaded.wasm"):
        files[CDN + "onnxruntime-web@1.23.2/dist/" + name] = ort / name
    for path in files.values():
        if not path.is_file():
            raise FileNotFoundError(path)
    errors = []

    def serve(route):
        url = route.request.url
        if route.request.method == "GET" and url == LOCAL:
            return route.fulfill(content_type="text/html", body="<!doctype html><title>Evaluation</title>")
        if route.request.method != "GET" or url not in files:
            errors.append("Blocked unexpected request to " + url)
            return route.abort()
        path = files[url]
        mime = {".mjs": "text/javascript", ".wasm": "application/wasm"}.get(path.suffix)
        return route.fulfill(path=path, content_type=mime or mimetypes.guess_type(path)[0],
                             headers={"Access-Control-Allow-Origin": "*", "Cache-Control": "no-store"})

    def predict(path):
        detections = page.evaluate(PREDICT, indices.pop(path))
        if not isinstance(detections, list):
            raise ValueError("Expected an array of mobile detections")
        for found in detections:
            x, y, w, h = found["box"]
            if (not all(map(math.isfinite, (x, y, w, h))) or min(x, y) < 0 or min(w, h) <= 0 or
                    max(x+w, y+h) > 1.00001 or not cuts[LABELS.index(found["label"])] <= found["score"] <= 1):
                raise ValueError("Invalid mobile detection")
        return detections

    context = browser.new_context(service_workers="block", offline=True)
    try:
        context.route("**/*", serve)
        page = context.new_page()
        page.on("pageerror", lambda error: errors.append(str(error)))
        page.goto(LOCAL)
        page.evaluate(LOAD, MODELS["v08"])
        result = evaluate(groups, predict)
        page.evaluate("() => window.detector.dispose()")
    finally:
        context.close()
        if errors:
            raise RuntimeError(errors)
    if indices:
        raise ValueError("Some test frames were not evaluated")
    # evaluate() uses the archived v0.7 reports to check label coverage.
    # Only v0.8 ran in this browser. Never present those archives as JS results.
    for section in (result["test"], *result["additional_test"].values()):
        del section["v07"], section["delta"]
        section["micro"] = {"v08": section["micro"]["v08"]}
    return result


def run(args):
    weights, cuts = artifact(DEMO / "mobile-weights.mjs")
    groups = held_out([args.objects, args.facades, args.turkiye, args.cones])
    with sync_playwright() as runner:
        browser = runner.chromium.launch(executable_path=os.getenv("CHROMIUM"))
        try:
            result = score(browser, args.ort, groups, cuts)
            version = browser.version
        finally:
            browser.close()
    report = dict(
        scope="Desktop headless Chromium, v0.8 only. No physical phone or v0.7 browser run.",
        input="Original still to canvas, longest side capped at 640 px preserving aspect, then model resize.",
        inference="Single WASM pass per frame. No zoom, tracking, map filters, depth or primary detector.",
        chromium=version, ort="1.23.2", onnx_sha256=sha256(weights).hexdigest(),
        onnx_bytes=len(weights), labels=LABELS, thresholds=cuts, test_sha256=TEST_SHA,
        iou=.5, small="min(normalized width, normalized height) < 0.08", **result)
    args.output.parent.mkdir(parents=True, exist_ok=True)
    args.output.write_text(json.dumps(report, indent=2, ensure_ascii=False)+"\n", encoding="utf-8")
    print(json.dumps(report["test"]["micro"], indent=2))


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    for name in ("objects", "facades", "turkiye", "cones", "ort", "output"):
        parser.add_argument("--"+name, type=Path, required=True)
    run(parser.parse_args())
