"""Measure the two bundled models back to back on each decoded frame."""

import argparse
import json
import os
from pathlib import Path
import platform
from statistics import median

from playwright.sync_api import sync_playwright

from compact_browser import versions
from mobile_benchmark import DEMO, HERE, LOCAL, asset_routes, metadata, offline_page, sample, summarize

LOAD_BOTH = """async () => {
  const api = await import('./mobile-detector.mjs')
  window.nets = {
    v09: await api.loadMobileDetector(),
    v010: await api.loadCompactDetector()
  }
}"""
PAIR = """async ([index, keys]) => {
  const image = new Image()
  image.src = '/frame/' + index
  await image.decode()
  const canvas = document.createElement('canvas')
  canvas.width = image.naturalWidth
  canvas.height = image.naturalHeight
  canvas.getContext('2d').drawImage(image, 0, 0)
  const times = {}
  try {
    for (const key of keys) {
      const start = performance.now()
      const results = await window.nets[key].detect(canvas, {photo:false, focus:false})
      times[key] = performance.now() - start
      if (!Array.isArray(results) || !(times[key] > 0))
        throw Error('Expected full-frame detections')
    }
    return times
  } finally {
    canvas.width = canvas.height = 1
  }
}"""


def run(args):
    dest = args.output.resolve()
    if dest.parent == HERE and dest.name != "compact-paired-speed.json":
        raise ValueError("Use a new report path under ml/work")
    weights = DEMO/"compact-weights.mjs"
    models = versions(weights)
    rows = sample(args.objects)
    files = asset_routes(args.ort, rows)
    files[LOCAL+"compact-weights.mjs"] = weights
    repeats = 3
    durations = {k: [] for k in models}
    with sync_playwright() as runner:
        browser = runner.chromium.launch(executable_path=os.getenv("CHROMIUM"),
                                         args=["--disable-gpu", "--disable-dev-shm-usage"])
        try:
            version = browser.version
            with offline_page(browser, files, models["v09"]) as page:
                page.evaluate(LOAD_BOTH)
                warmups = page.evaluate(PAIR, [0, list(models)])
                for trial in range(repeats):
                    for i in range(1, len(rows)):
                        order = list(models) if (trial+i) % 2 else list(reversed(models))
                        result = page.evaluate(PAIR, [i, order])
                        for key in models:
                            durations[key].append(result[key])
                    print(f"Round {trial+1} completed", flush=True)
                page.evaluate("async () => {for (const net of Object.values(nets)) await net.dispose()}")
        finally:
            browser.close()
    summaries = {}
    for key in models:
        summary = summarize(0, warmups[key], durations[key])
        del summary["local_load_ms"]
        summaries[key] = summary
    delta = [after-before for before, after in zip(durations["v09"], durations["v010"])]
    report = dict(
        scope="Desktop headless Chromium, shared host. No physical phone.",
        chromium=version, host=f"{platform.system()} {platform.machine()}",
        ort="1.23.2", backend="WASM, 1 thread, shared worker proxy",
        protocol="One canvas per pair, v09 first on odd frames of rounds 1 and 3 and even frames of round 2.",
        timing="performance.now around detect(canvas). Excludes load, first warmup, decode, primary detector, depth and AR. Nearest-rank p90.",
        warmup_id=rows[0]["id"], test_ids=[r["id"] for r in rows[1:]],
        runs=repeats, samples_per_model=len(delta),
        median_v010_minus_v09_ms=round(median(delta), 2),
        v010_faster_pairs=sum(x < 0 for x in delta),
        **metadata(models), **summaries)
    dest.parent.mkdir(exist_ok=True, parents=True)
    dest.write_text(json.dumps(report, ensure_ascii=False, indent=2)+"\n", encoding="utf-8")
    print({key: summaries[key]["median_ms"] for key in models}, report["v010_faster_pairs"])


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    for name in ("objects", "ort", "output"):
        parser.add_argument("--"+name, type=Path, required=True)
    run(parser.parse_args())
