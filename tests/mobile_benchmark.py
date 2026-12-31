"""Offline Chromium benchmark of the two optional AtlasSense detectors.

Prepare the LVIS manifest as in ml/v0.5.md and install Playwright + Chromium.
Run from the repo root, with local copies of the following asset directories:
  --transformers  @huggingface/transformers@3.7.6/dist
  --dino          Xenova/dinov2-small at features.REVISION
  --ort           onnxruntime-web@1.23.2/dist

The required filenames are listed in asset_routes(). CHROMIUM may point to a
local executable. No download, phone, camera stream or external server is used.
"""
import argparse
from hashlib import sha256
import json
import math
import os
from pathlib import Path
import platform
from statistics import median
import sys

from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[1]
DEMO = ROOT / "demo"
sys.path.insert(0, str(ROOT / "ml"))
from features import ENCODER, REVISION, read_rows
from mobile_eval import TEST_SHA, artifact, signature

MODELS = {
    "v07": ("street-detector.mjs", "loadStreetDetector"),
    "v08": ("mobile-detector.mjs", "loadMobileDetector"),
}
LOCAL = "http://localhost/"
CDN = "https://cdn.jsdelivr.net/npm/"
LOAD = """async ([file, factory]) => {
  const start = performance.now()
  const mod = await import('./' + file)
  window.detector = await mod[factory](() => {})
  return performance.now() - start
}"""
DETECT = """async index => {
  const image = new Image()
  image.src = '/frame/' + index
  await image.decode()
  const canvas = document.createElement('canvas')
  canvas.width = image.naturalWidth
  canvas.height = image.naturalHeight
  canvas.getContext('2d').drawImage(image, 0, 0)
  try {
    const start = performance.now()
    const results = await window.detector.detect(canvas, {photo:false, focus:false})
    const elapsed = performance.now() - start
    if (!Array.isArray(results) || !(elapsed > 0) || window.detector.lastFocus?.scanned)
      throw Error('Expected full-frame detections with no extra crops')
    return elapsed
  } finally {
    canvas.width = canvas.height = 1
  }
}"""


def sample(manifest):
    rows = [r for r in read_rows([manifest]) if r["source"] == "LVIS v1"]
    rows.sort(key=lambda r: r["id"])
    if signature([r for r in rows if r["fold"] == "test"]) != TEST_SHA["LVIS v1"]:
        raise ValueError("Expected the same LVIS test set as ml/mobile_eval.py")
    warmup = next(r for r in rows if r["fold"] == "train")
    test = [r for r in rows if r["fold"] == "test" and any(
        b["label"] == "traffic cone" and min(b["box"][2:]) < .08 for b in r["boxes"]
    )][:10]
    if len(test) != 10:
        raise ValueError("Expected ten held-out frames containing small cones")
    return [warmup, *test]


def asset_routes(args, frames):
    files = {LOCAL + f"frame/{i}": Path(row["path"]) for i, row in enumerate(frames)}
    for pattern in ("*.mjs", "*.js"):
        files.update({LOCAL + p.name: p for p in DEMO.glob(pattern)})
    for name in ("transformers.min.js", "ort-wasm-simd-threaded.jsep.mjs",
                 "ort-wasm-simd-threaded.jsep.wasm"):
        files[CDN + "@huggingface/transformers@3.7.6/dist/" + name] = args.transformers / name
    for name in ("ort.wasm.min.mjs", "ort-wasm-simd-threaded.mjs", "ort-wasm-simd-threaded.wasm"):
        files[CDN + "onnxruntime-web@1.23.2/dist/" + name] = args.ort / name
    for name in ("config.json", "onnx/model_quantized.onnx"):
        files[f"https://huggingface.co/Xenova/dinov2-small/resolve/{REVISION}/{name}"] = args.dino / name
    for path in files.values():
        if not path.is_file():
            raise FileNotFoundError(path)
    if sha256((args.dino / "onnx/model_quantized.onnx").read_bytes()).hexdigest() != ENCODER:
        raise ValueError("Expected the pinned q8 DINOv2 model")
    return files


def summarize(load, warmup, times):
    return {
        "local_load_ms": round(load, 2),
        "warmup_ms": round(warmup, 2),
        "frames_ms": [round(v, 2) for v in times],
        "median_ms": round(median(times), 2),
        "p90_ms": round(sorted(times)[math.ceil(.9*len(times))-1], 2),
        "at_most_700_ms": sum(v <= 700 for v in times),
        "at_most_1200_ms": sum(v <= 1200 for v in times),
    }


def benchmark(browser, files, n):
    errors = []

    def serve(route):
        url = route.request.url
        if route.request.method == "GET" and url == LOCAL:
            return route.fulfill(content_type="text/html", body="<!doctype html><title>Benchmark</title>")
        if route.request.method != "GET" or url not in files:
            errors.append("Blocked unexpected request to " + url)
            return route.abort()
        path = files[url]
        mime = {".mjs": "text/javascript", ".js": "text/javascript",
                ".wasm": "application/wasm", ".json": "application/json",
                ".jpg": "image/jpeg"}.get(path.suffix, "application/octet-stream")
        return route.fulfill(path=path, content_type=mime, headers={
            "Access-Control-Allow-Origin": "*", "Cache-Control": "no-store"})

    pages, loads, warmups = {}, {}, {}
    times = {key: [] for key in MODELS}
    try:
        for key, spec in MODELS.items():
            context = browser.new_context(service_workers="block", offline=True)
            context.route("**/*", serve)
            page = pages[key] = context.new_page()
            page.on("pageerror", lambda error: errors.append(str(error)))
            page.goto(LOCAL)
            loads[key] = page.evaluate(LOAD, spec)
            warmups[key] = page.evaluate(DETECT, 0)
        for i in range(1, n+1):
            # Alternate first mover. Keep the sessions isolated and run one detector at a time.
            for key in (list(MODELS) if i % 2 else list(reversed(MODELS))):
                pages[key].bring_to_front()
                times[key].append(pages[key].evaluate(DETECT, i))
        for page in pages.values():
            page.evaluate("() => window.detector.dispose()")
    finally:
        for page in pages.values():
            page.context.close()
        if errors:
            raise RuntimeError(errors)
    return {key: summarize(loads[key], warmups[key], times[key]) for key in MODELS}


def run(args):
    weights, cuts = artifact(DEMO / "mobile-weights.mjs")
    frames = sample(args.objects)
    files = asset_routes(args, frames)
    with sync_playwright() as runner:
        browser = runner.chromium.launch(executable_path=os.getenv("CHROMIUM"))
        try:
            measured = benchmark(browser, files, len(frames)-1)
            version = browser.version
        finally:
            browser.close()
    result = {
        "scope": "Desktop headless Chromium, two isolated contexts with local assets. No physical phone.",
        "timing": "performance.now around one detect(canvas) per frame. No crop, primary detector, depth or AR.",
        "protocol": "Alternating order. Module/session load, warmup and image decode excluded. Nearest-rank p90.",
        "chromium": version,
        "host": f"{platform.system()} {platform.machine()}",
        "backend": "WASM, 1 thread per model, Worker proxy",
        "v07_encoder_sha256": ENCODER,
        "v08_onnx_sha256": sha256(weights).hexdigest(),
        "v08_thresholds": cuts,
        "selection": "First ten LVIS test images by ID with a cone smaller than 8% on either axis.",
        "warmup_id": frames[0]["id"],
        "test_ids": [row["id"] for row in frames[1:]],
        **measured,
        "median_speedup": round(measured["v07"]["median_ms"]/measured["v08"]["median_ms"], 2),
    }
    args.output.parent.mkdir(parents=True, exist_ok=True)
    args.output.write_text(json.dumps(result, indent=2)+"\n", encoding="utf-8")
    print(json.dumps(result, indent=2))


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    for key in ("objects", "transformers", "dino", "ort", "output"):
        parser.add_argument("--"+key, type=Path, required=True)
    run(parser.parse_args())
