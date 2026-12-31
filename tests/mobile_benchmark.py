"""Offline Chromium comparison of the full-frame AtlasSense detectors.

Use --baseline v08.mjs for v0.8 vs v0.9. To recreate the older v0.7 vs v0.8
experiment, pass --weights v08.mjs without --baseline. Recover that module via
git show f0b16ad:demo/mobile-weights.mjs > v08.mjs.

Prepare the LVIS manifest as in ml/v0.5.md and install Playwright + Chromium.
Run from the repo root, with local copies of the following asset directories:
  --transformers  @huggingface/transformers@3.7.6/dist (v0.7 only)
  --dino          Xenova/dinov2-small at features.REVISION (v0.7 only)
  --ort           onnxruntime-web@1.23.2/dist

The required filenames are listed in asset_routes(). CHROMIUM may point to a
local executable. No download, phone, camera stream or external server is used.
"""
import argparse
from base64 import b64encode
from contextlib import ExitStack, contextmanager
from hashlib import sha256
import json
import math
import mimetypes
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
from distill_eval import model, verified_models
from mobile_eval import HERE, TEST_SHA, signature

DETAIL = ("street-detector.mjs", "loadStreetDetector")
MOBILE = ("mobile-detector.mjs", "loadMobileDetector")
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


def asset_routes(ort, frames, legacy=None):
    files = {LOCAL + f"frame/{i}": Path(row["path"]) for i, row in enumerate(frames)}
    for name in ("mobile-detector.mjs", "mobile-head.mjs", "street-head.mjs"):
        files[LOCAL + name] = DEMO / name
    for name in ("ort.wasm.min.mjs", "ort-wasm-simd-threaded.mjs", "ort-wasm-simd-threaded.wasm"):
        files[CDN + "onnxruntime-web@1.23.2/dist/" + name] = ort / name
    if legacy:
        if not legacy.transformers or not legacy.dino:
            raise ValueError("The v0.7 model requires --transformers and --dino")
        for pattern in ("*.mjs", "*.js"):
            files.update({LOCAL + p.name: p for p in DEMO.glob(pattern) if p.name != "mobile-weights.mjs"})
        for name in ("transformers.min.js", "ort-wasm-simd-threaded.jsep.mjs",
                     "ort-wasm-simd-threaded.jsep.wasm"):
            files[CDN + "@huggingface/transformers@3.7.6/dist/" + name] = legacy.transformers / name
        for name in ("config.json", "onnx/model_quantized.onnx"):
            files[f"https://huggingface.co/Xenova/dinov2-small/resolve/{REVISION}/{name}"] = legacy.dino / name
        if sha256((legacy.dino / "onnx/model_quantized.onnx").read_bytes()).hexdigest() != ENCODER:
            raise ValueError("Expected the pinned q8 DINOv2 model")
    for path in files.values():
        if not path.is_file():
            raise FileNotFoundError(path)
    return files


@contextmanager
def offline_page(browser, files, mobile):
    # Bind one immutable artifact to this browser context. Never import JS
    # from the supplied module or fall back to another version on disk.
    errors = []
    if mobile:
        weights, meta = mobile
        side = meta.get("side", 256)
        if type(side) is not int or side not in (256, 320, 384):
            raise ValueError("Unsupported mobile input size")
    headers = {"Access-Control-Allow-Origin": "*", "Cache-Control": "no-store"}

    def serve(route):
        url = route.request.url
        if route.request.method == "GET":
            if url == LOCAL:
                return route.fulfill(content_type="text/html", body="<!doctype html><title>Benchmark</title>")
            if mobile and url == LOCAL + "mobile-weights.mjs":
                source = (f"export const mobileSide={side};\n"
                          f"export const mobileCuts={json.dumps(meta['thresholds'])};\n"
                          f"export const mobileWeights='{b64encode(weights).decode('ascii')}';")
                return route.fulfill(body=source, content_type="text/javascript", headers=headers)
            if url in files:
                path = files[url]
                mime = {".mjs": "text/javascript", ".wasm": "application/wasm"}.get(path.suffix)
                return route.fulfill(path=path, content_type=mime or mimetypes.guess_type(path)[0], headers=headers)
        errors.append("Blocked unexpected request to " + url[:200])
        return route.abort()

    context = browser.new_context(service_workers="block", offline=True)
    try:
        context.route("**/*", serve)
        page = context.new_page()
        page.on("pageerror", lambda error: errors.append(str(error)))
        page.goto(LOCAL)
        yield page
    finally:
        context.close()
        if errors:
            raise RuntimeError(errors)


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


def versions(args):
    if args.baseline is None:
        # The current demo may have moved on to v0.9. Refuse to relabel it.
        data, meta = model(args.weights)
        original = json.loads((HERE/"mobile-metrics.json").read_text(encoding="utf-8"))
        original["side"] = 256
        if any(meta[key] != original[key] for key in meta):
            raise ValueError("Use --baseline v08.mjs for v0.9 or --weights v08.mjs for a legacy run")
        return {"v07": None, "v08": (data, meta)}
    if args.output.resolve() in (HERE/"mobile-speed.json", HERE/"mobile-browser.json"):
        raise ValueError("Choose a new report path to preserve the archived v0.8 results")
    left, before, right, after = verified_models(args.baseline, args.weights)
    return {"v08": (left, before), "v09": (right, after)}


def metadata(models):
    return {version+"_"+key: value for version, spec in models.items() if spec
            for key, value in spec[1].items()}


def benchmark(browser, files, n, models, repeats):
    pages, loads, warmups = {}, {}, {}
    times = {key: [] for key in models}
    with ExitStack() as stack:
        for key, spec in models.items():
            page = pages[key] = stack.enter_context(offline_page(browser, files, spec))
            loads[key] = page.evaluate(LOAD, MOBILE if spec else DETAIL)
            warmups[key] = page.evaluate(DETECT, 0)
        for run in range(repeats):
            for i in range(1, n+1):
                # Each model goes first on five frames per run. Flip the
                # order on the next run, so each frame sees both orders.
                for key in (models if (i+run) % 2 else reversed(models)):
                    pages[key].bring_to_front()
                    times[key].append(pages[key].evaluate(DETECT, i))
        for page in pages.values():
            page.evaluate("() => window.detector.dispose()")
    return {key: summarize(loads[key], warmups[key], times[key]) for key in models}


def run(args):
    models = versions(args)
    before, after = models
    repeats = 3 if args.baseline else 1
    frames = sample(args.objects)
    files = asset_routes(args.ort, frames, legacy=None if args.baseline else args)
    with sync_playwright() as runner:
        browser = runner.chromium.launch(executable_path=os.getenv("CHROMIUM"))
        try:
            measured = benchmark(browser, files, len(frames)-1, models, repeats)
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
        **({"v07_encoder_sha256": ENCODER} if not args.baseline else {}),
        **metadata(models),
        "selection": "First ten LVIS test images by ID with a cone smaller than 8% on either axis.",
        "warmup_id": frames[0]["id"],
        "test_ids": [row["id"] for row in frames[1:]],
        "runs": repeats,
        "samples_per_model": repeats * (len(frames)-1),
        **measured,
        "median_speedup": round(measured[before]["median_ms"]/measured[after]["median_ms"], 4),
    }
    args.output.parent.mkdir(parents=True, exist_ok=True)
    args.output.write_text(json.dumps(result, indent=2)+"\n", encoding="utf-8")
    print(json.dumps(result, indent=2))


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    for key in ("objects", "ort", "output"):
        parser.add_argument("--"+key, type=Path, required=True)
    for key in ("baseline", "transformers", "dino"):
        parser.add_argument("--"+key, type=Path)
    parser.add_argument("--weights", type=Path, default=DEMO/"mobile-weights.mjs")
    run(parser.parse_args())
