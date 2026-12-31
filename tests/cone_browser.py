"""Offline baseline vs the enabled two-crop detector on 640px Chromium frames."""
import argparse
import json
import os
from pathlib import Path
from statistics import median

from playwright.sync_api import sync_playwright

from mobile_benchmark import DEMO, LOCAL, asset_routes, offline_page
from mobile_browser_eval import PREDICT
from compact_eval import external_rows
from cone_eval import CUTS, THRESHOLD, WINDOW, compare_modes
from distill_eval import model
from mobile_eval import HERE, TEST_SHA, held_out

LOAD = """async () => {
  const api = await import('./mobile-detector.mjs')
  const {mobileConePolicy} = await import('./mobile-cones.mjs')
  window.nets = [await api.loadMobileDetector(),await api.loadConeDetector()]
  window.detector = {async detect(frame){
    const result = []
    for(const i of (window.reverse ? [1,0] : [0,1])){
      const start = performance.now()
      const found = await nets[i].detect(frame,{photo:true})
      const duration = performance.now()-start
      if(i===1 && nets[i].lastFocus?.scanned!==2)throw Error('Incomplete scan')
      result[i] = [found,duration]
    }
    window.reverse=!window.reverse
    return result
  }}
  return mobileConePolicy
}"""


def run(args):
    dest = args.output.resolve()
    if dest.parent == HERE and dest.name != "cone-browser.json":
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
    base, focused, times = [], [], []
    with sync_playwright() as runner:
        browser = runner.chromium.launch(executable_path=os.getenv("CHROMIUM"),
                                         args=["--disable-gpu","--disable-dev-shm-usage"])
        try:
            version = browser.version
            for start in range(0, len(rows), 24):
                with offline_page(browser, files, weights) as page:
                    policy = page.evaluate(LOAD)
                    if (policy["cuts"] != CUTS or policy["threshold"] != THRESHOLD or
                            policy["crops"] != [[u, *WINDOW] for u in (0, 1-WINDOW[1])]):
                        raise ValueError("JS and Python policies differ")
                    for i in range(start, min(start+24, len(rows))):
                        (old, a), (new, b) = page.evaluate(PREDICT, i)
                        base.append(old)
                        focused.append(new)
                        if i > start and i < len(sets["test"]):
                            times.append([a, b])
                    page.evaluate("async () => {for(const net of nets)await net.dispose()}")
                print(len(base), "of", len(rows), flush=True)
        finally:
            browser.close()
    report = dict(chromium=version, ort="WASM CPU 1.23.2", model=weights[1], policy=policy,
                  test_sha256=TEST_SHA, external_sha256=reference["external_sha256"],
                  scope="Desktop, 640px canvas, both crops forced. No live budget, AR or tracking.",
                  timing="Alternating order. Main test only. First pair per context excluded. No load or decode.",
                  iou=.5, pairs=len(times), median_ms=dict(zip(("mobile", "cones"),
                                  [round(median(col), 2) for col in zip(*times)])))
    start = 0
    refs = [reference["test"], reference["additional_test"]["Türkiye"],
            reference["additional_test"]["ROD v4"], reference["external_test"]]
    for (name, group), ref in zip(sets.items(), refs, strict=True):
        end = start+len(group)
        report[name] = compare_modes(group, base[start:end], focused[start:end])
        report[name]["reproduced_base"] = report[name]["mobile"] == ref["v09"]
        start = end
    dest.parent.mkdir(exist_ok=True, parents=True)
    dest.write_text(json.dumps(report, ensure_ascii=False, indent=2)+"\n", encoding="utf-8")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    for key in ("objects", "facades", "turkiye", "cones", "external", "ort", "output"):
        parser.add_argument("--"+key, type=Path, required=True)
    run(parser.parse_args())
