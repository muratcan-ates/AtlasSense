"""Compare v0.12 and v0.13 on the same decoded stills in offline Chromium."""
from argparse import ArgumentParser
import os
from pathlib import Path
from statistics import median

from playwright.sync_api import Error, sync_playwright

from mobile_benchmark import DEMO, LOCAL, asset_routes, offline_page
from mobile_browser_eval import PREDICT
from street13_eval import BASE_POLICY, NAMES, POLICY, prepare, save, score

BATCH = 12
PAIR_DETECTOR = """  window.detector = {async detect(frame){
    const results = []
    for(const i of (reverse ? [1,0] : [0,1])){
      const start = performance.now()
      const found = await nets[i].detect(frame,{photo:true})
      const elapsed = performance.now()-start
      const info = nets[i].lastFocus
      if(!(elapsed>0) || !Array.isArray(found) || !Array.isArray(info?.areas) ||
         info.scanned!==info.areas.length || !(info.scanned===1 && info.reason==='scanned' ||
         info.scanned===0 && info.reason==='none'))throw Error('Incomplete photo scan')
      results[i] = [[found,info.areas[0]??null],elapsed]
    }
    reverse = !reverse
    return results
  }}
"""
LOAD = """async reverse => {
  const api = await import('./mobile-detector.mjs')
  const {adaptiveFocusPolicy} = await import('./adaptive-focus.mjs')
  const {adaptiveCuts} = await import('./mobile-head.mjs')
  const {street13Policy} = await import('./street13.mjs')
  window.nets = [await api.loadAdaptiveDetector(),await api.loadStreet13Detector()]
""" + PAIR_DETECTOR + """  return [{cuts:adaptiveCuts,...adaptiveFocusPolicy},street13Policy]
}"""


def measure(browser, files, weights, indices, reverse, *, loader=LOAD, policies=None):
    with offline_page(browser, files, weights) as page:
        expected = [BASE_POLICY, POLICY] if policies is None else policies
        if page.evaluate(loader, reverse) != expected:
            raise ValueError("JavaScript and Python policies differ")
        results = [page.evaluate(PREDICT, i) for i in indices]
        page.evaluate("async () => {for(const net of nets)await net.dispose()}")
    return results


def benchmark(files, weights, count, main_size, *, loader=LOAD, policies=None, names=NAMES):
    pairs, times = [], []
    retries = 0
    with sync_playwright() as runner:
        for start in range(0, count, BATCH):
            indices = range(start, min(start+BATCH, count))
            # Discard the complete batch after a renderer crash, including
            # its timings. Never omit a frame or retry an incomplete scan.
            for attempt in range(3):
                browser = runner.chromium.launch(executable_path=os.getenv("CHROMIUM"),
                                                 args=["--disable-gpu", "--disable-dev-shm-usage"])
                try:
                    version = browser.version
                    results = measure(browser, files, weights, indices, bool((start//BATCH) % 2),
                                      loader=loader, policies=policies)
                    break
                except Error as exc:
                    if attempt == 2 or "crashed" not in str(exc).lower():
                        raise
                    retries += 1
                finally:
                    browser.close()
            for i, ((old, a), (new, b)) in zip(indices, results, strict=True):
                pairs.append((old, new))
                if start < i < main_size:
                    times.append((a, b))
            print(len(pairs), "of", count, flush=True)
    summary = dict(chromium=version, ort="WASM CPU 1.23.2", batch=BATCH, retried_batches=retries,
                   scope="Desktop, 640px canvas, full photo scans. No live budget, AR or tracking.",
                   timing="Alternating order. First pair of every batch excluded. Main test only. No load or decode.",
                   pairs=len(times), faster_pairs=sum(b < a for a, b in times), median_ms={}, p90_ms={})
    for name, values in zip(names, zip(*times), strict=True):
        summary["median_ms"][name] = round(median(values), 2)
        summary["p90_ms"][name] = round(sorted(values)[(len(values)*9-1)//10], 2)
    return pairs, summary


def run(args):
    dest, archive, models, sets, report = prepare(args, "browser")
    rows = [r for group in sets.values() for r in group]
    files = asset_routes(args.ort, rows)
    for name in ("adaptive-focus.mjs", "cone-focus.mjs", "street13.mjs", "street13-weights.mjs"):
        files[LOCAL+name] = DEMO/name
    pairs, timings = benchmark(files, models[0], len(rows), len(sets["test"]))
    report.update(timings)
    start = 0
    for name, group in sets.items():
        end = start+len(group)
        report[name] = score(group, pairs[start:end], archive[name], intervals=name == "test")
        print(name, report[name]["micro"]["street13"], report[name]["crops"], flush=True)
        start = end
    save(dest, report)


if __name__ == "__main__":
    parser = ArgumentParser(description=__doc__)
    for key in ("objects", "facades", "turkiye", "cones", "external", "ort", "output"):
        parser.add_argument("--"+key, type=Path, required=True)
    run(parser.parse_args())
