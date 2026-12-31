"""Offline Chromium/WASM replay of frozen v0.15 profiles on sampled video frames.

Supply --video TEST_JSONL or --development-video TRAIN_JSONL, --ort DIST and --output REPORT.
This measures temporal accuracy on pre-extracted frames, not phone latency or video decoding.
"""
from argparse import ArgumentParser
import os
from pathlib import Path

from playwright.sync_api import Error, sync_playwright

from mobile_benchmark import DEMO, LOCAL, asset_routes, offline_page
from mobile_browser_eval import PREDICT
from street13_eval import save
from temporal16_eval import (JS_GATE, assemble_video, gate_inputs, replay, rule_digest, verify_context,
                             video_detector, video_score)

LOAD = """async () => {
  const api = await import('./mobile-detector.mjs')
  window.nets = [await api.loadStreet15Detector(),await api.loadStrict15Detector()]
  window.detector = {async detect(frame){
    const results = []
    for(const net of nets){
      const boxes = await net.detect(frame,{photo:true,coneContext:true})
      const info = net.lastFocus
      if(!Array.isArray(boxes) || !Array.isArray(info?.areas) || info.scanned!==info.areas.length ||
         !(info.scanned===1 && info.reason==='scanned' || info.scanned===0 && info.reason==='none'))
        throw Error('Incomplete scan')
      results.push({boxes,areas:info.areas})
    }
    if(JSON.stringify(results[0].areas)!==JSON.stringify(results[1].areas))
      throw Error('Different crops on the same input frame')
    return [[frame.width,frame.height],results.map(r=>r.boxes)]
  }}
}"""
GATE = """async sequences=>{
  const {StreetTemporal}=await import('./street-temporal.mjs')
  const run="""+JS_GATE+"""
  return run(StreetTemporal,sequences)
}"""


def benchmark(rows, ort):
    rows = list(rows)
    files = asset_routes(ort, rows)
    for name in ("adaptive-focus.mjs", "cone-focus.mjs", "street13.mjs", "street13-weights.mjs",
                 "street14.mjs", "street14-filter.mjs", "street15.mjs", "cone15.mjs", "cone15-weights.mjs",
                 "street-temporal.mjs", "cone-track.mjs", "cone16-rule.mjs"):
        files[LOCAL+name] = DEMO/name
    weights, _ = video_detector("street15")
    video_detector("strict15")
    report = dict(rule_sha256=rule_digest(),
                  scope="Offline Chromium/WASM, full photo scans on sampled frames, both gates in Chromium. "
                        "No frame budget, live camera, video decoding, depth, AR or latency measurement.",
                  input="Same decoded canvas, longest side at most 640 px. Common adaptive crop.",
                  scoring="One-to-one cone IoU >= .5. Metrics as temporal16_eval. JS checked against Node.")
    # Bound the lifetime of each pair of WASM sessions. The temporal pass
    # below receives the entire reassembled sequence, not independent chunks.
    batch, retried, outputs = 12, 0, []
    with sync_playwright() as runner:
        def browser_session():
            return runner.chromium.launch(executable_path=os.getenv("CHROMIUM"),
                                          args=["--disable-gpu", "--disable-dev-shm-usage"])

        for start in range(0, len(rows), batch):
            end = min(start+batch, len(rows))
            for attempt in range(3):
                browser = browser_session()
                try:
                    report["chromium"] = browser.version
                    with offline_page(browser, files, weights) as page:
                        page.evaluate(LOAD)
                        chunk = [page.evaluate(PREDICT, i) for i in range(start, end)]
                        page.evaluate("async () => {for(const net of nets)await net.dispose()}")
                    outputs.extend(chunk)
                    break
                except Error as exc:
                    if attempt == 2 or "crashed" not in str(exc).lower():
                        raise
                    retried += 1
                finally:
                    browser.close()
            print(len(outputs), "of", len(rows), flush=True)
        report.update(batch_size=batch, retried_batches=retried)
        browser = browser_session()
        try:
            with offline_page(browser, files, weights) as page:
                for n, profile in enumerate(("street15", "strict15")):
                    seq = assemble_video(rows, ((tuple(size), boxes[n]) for size, boxes in outputs))
                    checked = verify_context(seq)
                    gates = page.evaluate(GATE, gate_inputs(seq))
                    if gates != replay(seq):
                        raise ValueError("Browser and Node temporal outputs differ")
                    report[profile] = video_score(seq, gates)
                    report[profile]["small_proposals_with_context"] = checked
                report["timestamps_ms"] = [[f["time"] for f in s["frames"]] for s in seq]
        finally:
            browser.close()
    if rule_digest() != report["rule_sha256"]:
        raise ValueError("Cone rule changed during measurement")
    return report


def run(args):
    from video16 import REFERENCE_SHA, development_rows, external_rows
    rows = external_rows(args.video) if args.video else development_rows(args.development_video)
    report = benchmark(rows, args.ort)
    report["video16_sha256"] = REFERENCE_SHA
    report["split"] = "video" if args.video else "development"
    for profile in ("street15", "strict15"):
        print(profile, "seen / tp / fp", [(name, *(report[profile][name][k] for k in ("seen", "tp", "fp")))
                                          for name in ("raw", "gate15", "gate16")])
    save(args.output, report)


if __name__ == "__main__":
    parser = ArgumentParser(description=__doc__)
    split = parser.add_mutually_exclusive_group(required=True)
    split.add_argument("--video", type=Path)
    split.add_argument("--development-video", type=Path)
    parser.add_argument("--ort", type=Path, required=True)
    parser.add_argument("--output", type=Path, required=True)
    run(parser.parse_args())
