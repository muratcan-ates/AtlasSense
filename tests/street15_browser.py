"""Compare v0.14 and v0.15 on the same decoded stills in offline Chromium.

Re-run v0.13 after each timed pair to measure retained annotations. The
extra Türkiye manifest is required but adds no timing samples.
"""
from argparse import ArgumentParser
from pathlib import Path

from mobile_benchmark import DEMO, LOCAL, asset_routes
from street13_browser import PAIR_DETECTOR, benchmark
from street15_eval import NAMES, prepare, save, score

# Reuse the alternating pair and its timing boundaries. The benchmark helper
# disposes every entry in nets, including the untimed historical reference.
LOAD = """async reverse => {
  const api = await import('./mobile-detector.mjs')
  const {street13Policy} = await import('./street13.mjs')
  const {street14Filter} = await import('./street14-filter.mjs')
  const {street15Policy} = await import('./street15.mjs')
  window.nets = [await api.loadStreet14Detector(),await api.loadStreet15Detector(),
                 await api.loadStreet13Detector()]
""" + PAIR_DETECTOR + """  const timed = window.detector
  window.detector = {async detect(frame){
    const [[previous,elapsed],current] = await timed.detect(frame)
    const found = await nets[2].detect(frame,{photo:true})
    const info = nets[2].lastFocus
    if(!Array.isArray(found) || !Array.isArray(info?.areas) ||
       info.scanned!==info.areas.length || !(info.scanned===1 && info.reason==='scanned' ||
       info.scanned===0 && info.reason==='none'))throw Error('Incomplete v0.13 reference scan')
    const reference = [found,info.areas[0]??null]
    return [[[reference,previous],elapsed],current]
  }}
  return [street13Policy,street14Filter,street15Policy]
}"""


def unpack(pair):
    """Keep the original detection order, and require identical crop choices."""
    ((base, first), (previous, second)), (current, third) = pair
    if not first == second == third:
        raise ValueError("Different v0.13, v0.14 and v0.15 browser crops")
    return base, previous, current, first


def run(args):
    dest, archive, weights, sets, report = prepare(args, "browser")
    rows = [r for group in sets.values() for r in group]
    files = asset_routes(args.ort, rows)
    for name in ("adaptive-focus.mjs", "cone-focus.mjs", "street13.mjs", "street13-weights.mjs",
                 "street14.mjs", "street14-filter.mjs", "street15.mjs", "cone15.mjs", "cone15-weights.mjs"):
        files[LOCAL+name] = DEMO/name
    policies = [report["policy"], report["filter"], report["cone_policy"]]
    loader = LOAD
    if args.strict:
        loader = LOAD.replace("api.loadStreet15Detector()", "api.loadStrict15Detector()").replace(
            "{street15Policy}", "{street15Policy,strict15Policy}").replace(
            "street14Filter,street15Policy]", "street14Filter,street15Policy,strict15Policy]")
        policies.append(report["agreement"])
    pairs, timings = benchmark(files, weights, len(rows), len(sets["test"]), loader=loader,
                               policies=policies, names=(NAMES[0], report["profile"]))
    report.update(timings)
    report["timing"] += " v0.13 ran after each pair, outside the timed intervals."
    start = 0
    for name, group in sets.items():
        end = start+len(group)
        frames = [unpack(pair) for pair in pairs[start:end]]
        report[name] = score(group, frames, archive[name], intervals=name == "test", profile=report["profile"])
        print(name, report[name]["micro"][report["profile"]], report[name]["crops"], flush=True)
        start = end
    save(dest, report)


if __name__ == "__main__":
    parser = ArgumentParser(description=__doc__)
    for key in ("objects", "facades", "turkiye", "cones", "external", "extra", "ort", "output"):
        parser.add_argument("--"+key, type=Path, required=True)
    parser.add_argument("--strict", action="store_true")
    run(parser.parse_args())
