// Synthetic capture/ingest replay, no network, tracking hardware or image model.
// Run: node tests/xr_stability.mjs [path-to-trusted-baseline-demo-directory]
// To compare against the preceding release in a fresh directory:
//   base=$(mktemp -d)
//   git archive 6716d5a demo | tar -x -C "$base"
//   node tests/xr_stability.mjs "$base/demo"
import {resolve} from 'node:path'
import {pathToFileURL} from 'node:url'
import {cameraPoint,measure,testCamera} from '../demo/motion.mjs'
import * as current from '../demo/semantic-map.mjs'
import assert from 'node:assert/strict'

// The virtual phone translates, rotates, pitches and rolls as it observes a
// single labelled point. Jitter is deterministic, not a measured noise model.
// Plane depth is that of the true point in the capture-time camera, before
// perturbing the depth stream and the independently reported phone pose.
const truth=[.12,.08,-2.6]
const frames=100
function capture(i,faults){
  const time=250*i
  const motion={x:.37*Math.sin(.074*i),y:.05*Math.sin(.14*i),forward:.29*Math.sin(.11*i),
    yaw:6*Math.cos(.09*i),pitch:3*Math.sin(.13*i),roll:8*Math.sin(.15*i),aspect:.78}
  const pose=testCamera(motion)
  const [u,v]=measure(truth,pose).screen
  const jump=faults && i%25===8
  const spike=faults && i%25===15
  const background=faults && i%25===21
  const reported=testCamera({...motion,x:motion.x+.01*Math.sin(i*1.5)+(jump?.32:0),
    yaw:motion.yaw+.35*Math.cos(i*1.8)})
  const axial=-cameraPoint(truth,pose.worldFromCamera)[2]
  const depth=axial+.034*Math.sin(i*2.6)+(spike?.32:background?1.15:0)
  const box=[u+.009*Math.cos(i*2.1)-.06,v+.009*Math.sin(i*1.9)-.09,.12,.18]
  return {sample:{time,...reported},box,sensor:{width:160,height:120,getDepthInMeters:()=>depth}}
}

const cm=meters=>Number((100*meters).toFixed(2))
const rms=values=>Math.sqrt(values.reduce((sum,v)=>sum+v**2,0)/values.length)
const distance=(a,b)=>Math.hypot(...a.map((x,i)=>x-b[i]))
function replay({SemanticMap,snapshotDepth},label,faults){
  const map=new SemanticMap()
  const errors=[],steps=[]
  let previous,updated=0,duplicates=0
  for(let i=0;i<frames;i++){
    const {sample,sensor,box}=capture(i,faults)
    const token=snapshotDepth(sample,sensor)
    assert.ok(token)
    const now=sample.time+50
    const accepted=map.ingest(token,[{label,score:.9,box}],now)
    const visible=map.visible(now)
    assert.ok(visible.length)
    updated+=Number(accepted.length>0)
    duplicates+=Number(visible.length>1)
    // Always include stale display positions. Where the map shows more than
    // one point, use the newest, and report the duplicate frames separately.
    const [pin]=visible.sort((a,b)=>b.seen-a.seen)
    errors.push(distance(pin.xyz,truth))
    if(previous)steps.push(distance(pin.xyz,previous))
    previous=pin.xyz
  }
  return {updatedFrames:updated,duplicateFrames:duplicates,positionRmseCm:cm(rms(errors)),
    worstErrorCm:cm(Math.max(...errors)),frameStepRmsCm:cm(rms(steps))}
}

const sources={current}
if(process.argv[2]){
  const path=resolve(process.argv[2],'semantic-map.mjs')
  sources.baseline=await import(pathToFileURL(path))
}
const results=[]
for(const label of ['entrance','traffic cone']){
  for(const faults of [false,true]){
    const row={label,faults}
    for(const [version,module] of Object.entries(sources))row[version]=replay(module,label,faults)
    assert.equal(row.current.duplicateFrames,0)
    assert.equal(row.current.updatedFrames,faults?88:100)
    assert.ok(row.current.worstErrorCm<10)
    results.push(row)
  }
}
console.log(JSON.stringify({frames,periodMs:250,results},null,2))
