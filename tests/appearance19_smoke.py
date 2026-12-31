"""Coverage of local appearance evidence on held-out annotated street boxes.

From the repository root after preparing the local data sets, run
python tests/appearance19_smoke.py --objects ml/data/objects/data.jsonl \
    --external ml/data/turkiye/external.jsonl --extra ml/data/turkiye14/external14.jsonl

Pairs are distinct annotations of the same class within one image. These
need not represent different physical objects. No detector, depth or
cross-frame identification is evaluated. Count the descriptor alone and
after the map rejects edge crops. Both use the same input denominators.
"""
import argparse
from base64 import b64encode
from collections import Counter
import json
from pathlib import Path
import subprocess
import sys

from PIL import Image

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT/"ml"))
from compact_eval import external_rows
from features import read_rows
from mobile_eval import TEST_SHA, signature
from turkiye14 import external_rows as extra_rows

LABELS = ("trash can", "entrance", "storefront")
CHECK = r"""
import {createInterface} from 'node:readline'
import {withConeAppearance} from './demo/cone-appearance.mjs'
import {streetDistance,validStreetAppearance} from './demo/street-appearance.mjs'
import {partialBox} from './demo/street-view.mjs'

const classes={},afterEdgeGuard={},edgeBoxes={}
function tally(groups,results){
  for(const [i,{label,streetAppearance:a}] of results.entries()){
    const group=groups[label]??={boxes:0,supported:0,pairs:0,comparable:0,similar:0,uncertain:0,different:0}
    group.boxes++
    if(validStreetAppearance(label,a))group.supported++
    for(let j=0;j<i;j++){
      if(label!==results[j].label)continue
      group.pairs++
      const d=streetDistance(label,a,results[j].streetAppearance)
      if(d===null)continue
      group.comparable++
      if(d<=.20)group.similar++
      else if(d>=.55)group.different++
      else group.uncertain++
    }
  }
}
for await(const line of createInterface({input:process.stdin,crlfDelay:Infinity})){
  const {width,height,boxes,rgba}=JSON.parse(line)
  const pixels=Buffer.from(rgba,'base64')
  const canvas={width,height,getContext:()=>({
    getImageData(x,y,w,h){
      const data=new Uint8ClampedArray(w*h*4)
      for(let j=0;j<h;j++){
        const start=4*((j+y)*width+x)
        data.set(pixels.subarray(start,start+w*4),j*w*4)
      }
      return {data}
    }
  })}
  const results=withConeAppearance(canvas,boxes)
  pixels.fill(0)
  for(const {box,label} of results)if(partialBox(box))edgeBoxes[label]=(edgeBoxes[label]??0)+1
  tally(classes,results)
  tally(afterEdgeGuard,results.map(p=>partialBox(p.box)?{label:p.label}:p))
}
console.log(JSON.stringify({classes,afterEdgeGuard,edgeBoxes}))
"""


def assess(rows):
    totals, pairs = Counter(), Counter()
    frames = 0
    with subprocess.Popen(["node", "--input-type=module", "-e", CHECK], cwd=ROOT,
                          stdin=subprocess.PIPE, stdout=subprocess.PIPE, text=True) as proc:
        with proc.stdin as pipe:
            for row in rows:
                boxes = [dict(box=b["box"], label=b["label"], score=1)
                         for b in row["boxes"] if b["label"] in LABELS]
                if not boxes:
                    continue
                if len(boxes) > 20 or len({(b["label"], tuple(b["box"])) for b in boxes}) != len(boxes):
                    raise ValueError("Unexpected repeated box or exceeded per-frame budget")
                frames += 1
                for label, n in Counter(b["label"] for b in boxes).items():
                    totals[label] += n
                    pairs[label] += n*(n-1)//2
                with Image.open(row["path"]) as original:
                    image = original.convert("RGBA")
                image.thumbnail((640, 640), Image.Resampling.BILINEAR)
                rgba = b64encode(image.tobytes()).decode("ascii")
                print(json.dumps(dict(width=image.width, height=image.height,
                                      boxes=boxes, rgba=rgba)), file=pipe)
        result = proc.stdout.read()
        if proc.wait():
            raise RuntimeError("Appearance evaluation failed")
    counts = json.loads(result)
    for stage in ("classes", "afterEdgeGuard"):
        for label, total in totals.items():
            group = counts[stage][label]
            if (group["boxes"] != total or group["pairs"] != pairs[label]
                    or group["comparable"] != sum(group[k] for k in ("similar", "uncertain", "different"))):
                raise ValueError("Inconsistent annotation counts")
    return dict(testImages=len(rows), withTarget=frames, **counts)


def run(args):
    objects = [row for row in read_rows([args.objects]) if row["fold"] == "test"]
    if signature(objects) != TEST_SHA["LVIS v1"]:
        raise ValueError("Changed LVIS test split or annotations")
    groups = dict(lvis=objects, external=external_rows(args.external), turkiye14=extra_rows(args.extra))
    if len({r["digest"] for rows in groups.values() for r in rows}) != sum(map(len, groups.values())):
        raise ValueError("Duplicate test photo")
    return {name: assess(rows) for name, rows in groups.items()}


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    for name in ("objects", "external", "extra"):
        parser.add_argument("--"+name, type=Path, required=True)
    print(json.dumps(run(parser.parse_args()), indent=2, sort_keys=True))
