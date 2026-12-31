"""Compare full vs two crops, or two crops vs selective (--adaptive), on Chromium frames."""
import argparse
import json
import os
from pathlib import Path
from statistics import median

from playwright.sync_api import Error, sync_playwright

from mobile_benchmark import DEMO, LOCAL, asset_routes, offline_page
from mobile_browser_eval import PREDICT
from compact_eval import external_rows
from cone_eval import CUTS, THRESHOLD, WINDOW, compare_modes
from adaptive_eval import POLICY, describe_crops
from distill_eval import model
from mobile_eval import HERE, TEST_SHA, held_out

LOAD = """async adaptive => {
  const api = await import('./mobile-detector.mjs')
  const {mobileConePolicy} = await import('./mobile-cones.mjs')
  window.nets = adaptive ? [await api.loadConeDetector(),await api.loadAdaptiveDetector()] :
    [await api.loadMobileDetector(),await api.loadConeDetector()]
  window.detector = {async detect(frame){
    const result = []
    for(const i of (window.reverse ? [1,0] : [0,1])){
      const start = performance.now()
      const found = await nets[i].detect(frame,{photo:true})
      const duration = performance.now()-start
      const info=nets[i].lastFocus
      if(i===(adaptive?0:1) && info?.scanned!==2)throw Error('Incomplete scan')
      if(adaptive && i===1 && !(info?.scanned===1 && info.reason==='scanned' ||
          info?.scanned===0 && info.reason==='none'))throw Error('Incomplete selective scan')
      result[i] = [found,duration,info?.areas[0]??null]
    }
    window.reverse=!window.reverse
    return result
  }}
  if(!adaptive)return mobileConePolicy
  const {adaptiveFocusPolicy}=await import('./adaptive-focus.mjs')
  const {adaptiveCuts}=await import('./mobile-head.mjs')
  return {cuts:adaptiveCuts,...adaptiveFocusPolicy}
}"""


def run(args):
    adaptive = args.adaptive
    names = ("cones", "adaptive") if adaptive else ("mobile", "cones")
    dest = args.output.resolve()
    if dest.parent == HERE and dest.name != ("adaptive-browser.json" if adaptive else "cone-browser.json"):
        raise ValueError("Use a new path under ml/work")
    reference = json.loads((HERE/"compact-browser.json").read_text())
    weights = model(DEMO/"mobile-weights.mjs")
    if weights[1]["onnx_sha256"] != reference["v09_onnx_sha256"]:
        raise ValueError("Unexpected mobile graph")
    groups = held_out([args.objects, args.facades, args.turkiye, args.cones])
    sets = {"test": groups["LVIS v1"]+groups["CMP Facade Database"],
            "turkiye": groups["Türkiye"], "rod": groups["ROD v4"],
            "external": list(external_rows(args.external))}
    rows = [r for group in sets.values() for r in group]
    if len({r["digest"] for r in rows}) != len(rows):
        raise ValueError("Repeated data")
    files = asset_routes(args.ort, rows)
    for name in ("mobile-cones.mjs", "cone-focus.mjs"):
        files[LOCAL+name] = DEMO/name
    if adaptive:
        files[LOCAL+"adaptive-focus.mjs"] = DEMO/"adaptive-focus.mjs"
    base, focused, times, crops = [], [], [], []
    batch = 12 if adaptive else 24
    retries = 0

    def measure(browser, indices):
        with offline_page(browser, files, weights) as page:
            policy = page.evaluate(LOAD, adaptive)
            if adaptive and policy != POLICY:
                raise ValueError("Selective policies differ")
            if not adaptive and (policy["cuts"] != CUTS or policy["threshold"] != THRESHOLD or
                                 policy["crops"] != [[u, *WINDOW] for u in (0, 1-WINDOW[1])]):
                raise ValueError("JS and Python policies differ")
            results = [page.evaluate(PREDICT, i) for i in indices]
            page.evaluate("async () => {for(const net of nets)await net.dispose()}")
            return policy, results

    with sync_playwright() as runner:
        for start in range(0, len(rows), batch):
            indices = range(start, min(start+batch, len(rows)))
            for attempt in range(3):
                browser = runner.chromium.launch(executable_path=os.getenv("CHROMIUM"),
                                                args=["--disable-gpu", "--disable-dev-shm-usage"])
                try:
                    version = browser.version
                    policy, results = measure(browser, indices)
                    break
                except Error as error:
                    # A renderer crash invalidates the whole pair sequence.
                    # Never commit partial measurements or skip hard images.
                    if attempt == 2 or "crashed" not in str(error).lower():
                        raise
                    retries += 1
                finally:
                    browser.close()
            for i, ((old, a, _), (new, b, crop)) in zip(indices, results, strict=True):
                crops.append(crop)
                base.append(old)
                focused.append(new)
                if i > start and i < len(sets["test"]):
                    times.append([a, b])
            print(len(base), "of", len(rows), flush=True)
    report = dict(chromium=version, ort="WASM CPU 1.23.2", model=weights[1], policy=policy,
                  test_sha256=TEST_SHA, external_sha256=reference["external_sha256"],
                  scope=("Desktop, 640px canvas, full + two crops vs full + at most one. No live budget, AR or tracking."
                         if adaptive else "Desktop, 640px canvas, both crops forced. No live budget, AR or tracking."),
                  timing="Alternating order. Main test only. First pair per context excluded. No load or decode.",
                  iou=.5, batch=batch, retried_batches=retries, pairs=len(times), median_ms=dict(zip(names,
                                  [round(median(col), 2) for col in zip(*times)])))
    if adaptive:
        report["p90_ms"] = dict(zip(names, [round(sorted(col)[(len(col)*9-1)//10], 2) for col in zip(*times)]))
        report["faster_pairs"] = sum(b < a for a, b in times)
    start = 0
    refs = [reference["test"], reference["additional_test"]["Türkiye"],
            reference["additional_test"]["ROD v4"], reference["external_test"]]
    if adaptive:
        archive = json.loads((HERE/"cone-browser.json").read_text())
        refs = [archive[name] for name in sets]
    for (name, group), ref in zip(sets.items(), refs, strict=True):
        end = start+len(group)
        report[name] = compare_modes(group, base[start:end], focused[start:end], names=names, intervals=adaptive and name=="test")
        if adaptive:
            report[name]["crops"] = describe_crops(crops[start:end])
        report[name]["reproduced_base"] = report[name][names[0]] == ref["cones" if adaptive else "v09"]
        start = end
    dest.parent.mkdir(exist_ok=True, parents=True)
    dest.write_text(json.dumps(report, ensure_ascii=False, indent=2)+"\n", encoding="utf-8")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    for key in ("objects", "facades", "turkiye", "cones", "external", "ort", "output"):
        parser.add_argument("--"+key, type=Path, required=True)
    parser.add_argument("--adaptive", action="store_true")
    run(parser.parse_args())
