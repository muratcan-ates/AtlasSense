"""Compare v0.13 and v0.14 on the same decoded stills in offline Chromium.

An optional --extra manifest adds a separate Turkish set after the original
groups. It contributes no timing samples or changes to the main test.
"""
from argparse import ArgumentParser
from pathlib import Path

from mobile_benchmark import DEMO, LOCAL, asset_routes
from street13_browser import PAIR_DETECTOR, benchmark
from street14_eval import BASE, NAMES, prepare, save, score

LOAD = """async reverse => {
  const api = await import('./mobile-detector.mjs')
  const {street13Policy} = await import('./street13.mjs')
  const {street14Filter} = await import('./street14-filter.mjs')
  window.nets = [await api.loadStreet13Detector(),await api.loadStreet14Detector()]
""" + PAIR_DETECTOR + """  return [street13Policy,street14Filter]
}"""


def run(args):
    dest, archive, weights, sets, report = prepare(args, "browser")
    rows = [r for group in sets.values() for r in group]
    files = asset_routes(args.ort, rows)
    for name in ("adaptive-focus.mjs", "cone-focus.mjs", "street13.mjs", "street13-weights.mjs",
                 "street14.mjs", "street14-filter.mjs"):
        files[LOCAL+name] = DEMO/name
    pairs, timings = benchmark(files, weights, len(rows), len(sets["test"]), loader=LOAD,
                               policies=[BASE, report["filter"]], names=NAMES)
    report.update(timings)
    start = 0
    for name, group in sets.items():
        end = start+len(group)
        report[name] = score(group, pairs[start:end], archive.get(name), intervals=name == "test")
        print(name, report[name]["micro"]["street14"], report[name]["crops"], flush=True)
        start = end
    save(dest, report)


if __name__ == "__main__":
    parser = ArgumentParser(description=__doc__)
    for key in ("objects", "facades", "turkiye", "cones", "external", "ort", "output"):
        parser.add_argument("--"+key, type=Path, required=True)
    parser.add_argument("--extra", type=Path, help="Optional additional Turkish evaluation manifest")
    run(parser.parse_args())
