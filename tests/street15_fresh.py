"""Check both frozen profiles on the same additional Commons cone photos."""
from argparse import ArgumentParser
from hashlib import sha256
import os
from pathlib import Path

from PIL import Image
from playwright.sync_api import sync_playwright

from mobile_benchmark import DEMO, LOCAL, asset_routes, offline_page
from cone15 import MODULE, load_verifier
from cone_eval import compare_modes
from mobile_browser_eval import PREDICT
from street13_eval import detector, model, save
from street14_policy import parameters
from street15_metrics import paired
from street15_policy import POLICY, STRICT, compare
from traffic15 import REFERENCE_SHA, external_rows

LOAD = """async () => {
  const api = await import('./mobile-detector.mjs')
  window.nets = [await api.loadStreet14Detector(),await api.loadStreet15Detector(),
                 await api.loadStrict15Detector()]
  window.detector = {async detect(frame){
    const results = []
    for(const net of nets){
      const boxes = await net.detect(frame,{photo:true})
      const info = net.lastFocus
      if(!Array.isArray(boxes) || !Array.isArray(info?.areas) || info.scanned!==info.areas.length ||
         !(info.scanned===1 && info.reason==='scanned' || info.scanned===0 && info.reason==='none'))
        throw Error('Incomplete photo scan')
      results.push([boxes,info.areas])
    }
    return results
  }}
}"""


def python_frames(rows, weights):
    infer, verifier, policy = detector(*weights), load_verifier(), parameters()
    for row in rows:
        with Image.open(row["path"]) as source:
            frame = source.convert("RGB")
        _, base, standard, crop = compare(frame, infer, policy, verifier)
        _, check, strict, area = compare(frame, infer, policy, verifier, strict=True)
        if base != check or area != crop:
            raise ValueError("Different crops or baselines")
        yield base, standard, strict


def browser_frames(rows, weights, ort):
    files = asset_routes(ort, rows)
    for name in ("adaptive-focus.mjs", "cone-focus.mjs", "street13.mjs", "street13-weights.mjs",
                 "street14.mjs", "street14-filter.mjs", "street15.mjs", "cone15.mjs", "cone15-weights.mjs"):
        files[LOCAL+name] = DEMO/name
    with sync_playwright() as runner:
        browser = runner.chromium.launch(executable_path=os.getenv("CHROMIUM"),
                                         args=["--disable-gpu", "--disable-dev-shm-usage"])
        try:
            with offline_page(browser, files, weights) as page:
                page.evaluate(LOAD)
                for index in range(len(rows)):
                    (base, a), (standard, b), (strict, c) = page.evaluate(PREDICT, index)
                    if not a == b == c:
                        raise ValueError("Different browser crops")
                    yield base, standard, strict
                page.evaluate("async () => {for(const net of nets)await net.dispose()}")
        finally:
            browser.close()


def score(rows, frames):
    baseline, standard, strict = zip(*frames, strict=True)
    result = {}
    for name, after in (("street15", standard), ("strict15", strict)):
        counts = compare_modes(rows, baseline, after, names=("street14", name))["micro"]
        result["street14"] = counts["street14"]
        result[name] = counts[name]
        result[name+"_vs_street14"] = paired(rows, baseline, after)["traffic cone"]
    return result


def run(args):
    rows = external_rows(args.manifest)
    weights = model(DEMO/"street13-weights.mjs")
    report = dict(scope="Additional Commons stills, AI-assisted annotations, traffic cones only.",
                  reference_sha256=REFERENCE_SHA, model=weights[1], filter=parameters(),
                  verifier_sha256=sha256(MODULE.read_bytes()).hexdigest(), iou=.5,
                  cone_policy=POLICY, agreement=STRICT,
                  frames=len(rows), negatives=sum(not r["boxes"] for r in rows),
                  python=score(rows, python_frames(rows, weights)),
                  browser=score(rows, browser_frames(rows, weights, args.ort)))
    save(args.output, report)


if __name__ == "__main__":
    parser = ArgumentParser(description=__doc__)
    for key in ("manifest", "ort", "output"):
        parser.add_argument("--"+key, type=Path, required=True)
    run(parser.parse_args())
