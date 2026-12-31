"""Offline cone appearance coverage in the labelled video16 boxes.

Run python tests/appearance18_smoke.py ml/data/video16 after preparing both
splits with ml/video16.py. No detector, WebXR depth or phone pose is used.
Outputs counts only. No frames, crops or descriptors are saved.
"""
import argparse
from base64 import b64encode
import json
from pathlib import Path
import subprocess
import sys

from PIL import Image

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT/"ml"))
from video16 import REFERENCE_SHA, development_rows, external_rows

CHECK = r"""
import {createInterface} from 'node:readline'
import {appearanceDistance,validAppearance,withConeAppearance} from './demo/cone-appearance.mjs'

const counts=()=>({total:0,supported:0,similar:0,uncertain:0,different:0})
const summary=()=>({frames:0,boxes:0,supported:0,sameNext:counts(),differentHere:counts()})
function compare(group,a,b){
  group.total++
  const d=appearanceDistance(a,b)
  if(d===null)return
  group.supported++
  if(d<=.20)group.similar++
  else if(d>=.55)group.different++
  else group.uncertain++
}

const clips={},total=summary()
let sequence,lastTime
const prior=new Map()
for await(const line of createInterface({input:process.stdin,crlfDelay:Infinity})){
  const row=JSON.parse(line)
  const {width,height,boxes,rgb}=row
  if(sequence!==row.sequence || lastTime+500!==row.time_ms)prior.clear()
  sequence=row.sequence
  lastTime=row.time_ms
  const pixels=Buffer.from(rgb,'base64')
  // Simulate 2D canvas readback from the pinned RGB pixels, without resizing.
  const canvas={width,height,getContext:()=>({
    getImageData(x,y,w,h){
      const data=new Uint8ClampedArray(w*h*4)
      for(let j=0;j<h;j++)for(let i=0;i<w;i++){
        const src=((y+j)*width+x+i)*3,dst=(j*w+i)*4
        data[dst]=pixels[src]
        data[dst+1]=pixels[src+1]
        data[dst+2]=pixels[src+2]
        data[dst+3]=255
      }
      return {data}
    }
  })}
  // Supply only the box coordinates and category, never the identity.
  const items=boxes.map(({box,label})=>({label,box,score:1}))
  const result=withConeAppearance(canvas,items)
  pixels.fill(0)
  const clip=clips[sequence]??=summary()
  for(const group of [total,clip]){
    group.frames++
    group.boxes+=boxes.length
    for(const [i,entry] of boxes.entries()){
      const a=result[i].coneAppearance
      if(validAppearance(a))group.supported++
      if(prior.has(entry.track_id))compare(group.sameNext,prior.get(entry.track_id),a)
      for(let j=0;j<i;j++)compare(group.differentHere,a,result[j].coneAppearance)
    }
  }
  prior.clear()
  for(const [i,entry] of boxes.entries())prior.set(entry.track_id,result[i].coneAppearance)
}
console.log(JSON.stringify({total,clips}))
"""


def assess(rows):
    with subprocess.Popen(["node", "--input-type=module", "-e", CHECK], cwd=ROOT,
                          stdin=subprocess.PIPE, stdout=subprocess.PIPE, text=True) as proc:
        with proc.stdin as pipe:
            for row in rows:
                with Image.open(row["path"]) as image:
                    rgb = b64encode(image.tobytes()).decode("ascii")
                print(json.dumps(dict(row, rgb=rgb)), file=pipe)
        result = proc.stdout.read()
        if proc.wait():
            raise RuntimeError("Appearance check failed")
    counts = json.loads(result)
    if (counts["total"]["frames"] != len(rows)
            or counts["total"]["boxes"] != sum(len(r["boxes"]) for r in rows)):
        raise ValueError("Missing observations")
    return counts


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("folder", type=Path, nargs="?", default=ROOT/"ml/data/video16")
    folder = parser.parse_args().folder
    report = dict(video16_sha256=REFERENCE_SHA,
                  scope="Labelled boxes on original RGB. No detector, 3D, depth or accuracy estimate.",
                  sameNext="Consecutive 500 ms observations of the same labelled cone in one clip.",
                  differentHere="Unordered pairs of different labelled cones within the same frame.",
                  thresholds=dict(similar_max=.20, different_min=.55),
                  development=assess(development_rows(folder/"train.jsonl")),
                  test=assess(external_rows(folder/"data.jsonl")))
    print(json.dumps(report, indent=2))
