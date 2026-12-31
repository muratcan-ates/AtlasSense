// Paired replay of synthetic 3D points under camera motion and occlusions.
// Run: node tests/xr_recovery.mjs [path-to-trusted-v0.13-demo-directory]
// See xr-recovery.md for assumptions and the exact baseline commit.
import assert from 'node:assert/strict'
import {resolve} from 'node:path'
import {pathToFileURL} from 'node:url'
import {cameraPoint,measure,testCamera} from '../demo/motion.mjs'
import {imageResults} from '../demo/live-pipeline.mjs'
import * as current from '../demo/semantic-map.mjs'

const versions={current}
if(process.argv[2])versions.baseline=await import(pathToFileURL(resolve(process.argv[2],'semantic-map.mjs')))
const distance=(a,b)=>Math.hypot(...a.map((x,i)=>x-b[i]))
const rmsCm=values=>!values.length?null:Number((100*Math.sqrt(values.reduce((s,x)=>s+x*x,0)/values.length)).toFixed(2))
const frames=120,periodMs=250
const scene=depth=>[[-.18,.05,-depth],[.18,.05,-depth]]

// Head motion and small deterministic errors are shared by all replays.
// Distinct targets occupy separate halves of the simulated depth image.
// Each half reports the axial distance to its target before sensor noise.
function capture(i,label,second,recovering,points){
  const time=i*periodMs
  const motion={x:.22*Math.sin(i*.14),y:.03*Math.sin(i*.09),forward:.15*Math.cos(i*.23),
    yaw:4*Math.sin(i*.07),pitch:3*Math.cos(i*.12),roll:6*Math.sin(i*.06),aspect:.76}
  const view=testCamera(motion)
  const pose=testCamera({...motion,x:motion.x+.012*Math.cos(1.8*i),yaw:motion.yaw+.22*Math.sin(2*i)})
  const targets=points.slice(0,second?2:1).map((p,j)=>{
    const [u,v]=measure(p,view).screen
    const z=-cameraPoint(p,view.worldFromCamera)[2]+.018*Math.sin(i*2.1+j)
    // Scale the box size with range. Keep the original image jitter and
    // width of the two separate sampling regions on the depth sensor.
    const scale=2.6/(-p[2])
    return {u,z:z+(recovering?.042:0),detection:{label,score:.91,
      box:[u+.005*Math.sin(i*1.5+j)-.035*scale,v+.003*Math.sin(i*1.2)-.06*scale,.07*scale,.12*scale]}}
  })
  const sensor={width:160,height:120,getDepthInMeters(u){
    return targets[Number(second && u>(targets[0].u+targets[1].u)/2)].z
  }}
  const detections=targets.map(t=>t.detection)
  if(i%2)detections.reverse()
  return {pose:{time,...pose},sensor,detections}
}

function replay({snapshotDepth,SemanticMap,depthHints},label,scenario,depth=2.6,refine=false){
  const points=scene(depth)
  const map=new SemanticMap()
  const errors=[],jitter=[],ids=points.map(()=>new Set())
  let hints=null,previous,missingDepth=0,falseUpdates=0,active=0,shownPair=0,pairFrames=0,unwantedPair=0,armedOnReturn=0,misses=0
  for(let i=0;i<frames;i++){
    const dropped=scenario==='dropout' && i%12===6
    const recovering=scenario==='dropout' && i%12===7
    const second=scenario==='neighbours'?i>=12:
      scenario==='isolatedError'?i%12===6:scenario==='repeatedError' && (i===6||i===7)
    const {pose,sensor,detections}=capture(i,label,second,recovering,points)
    const now=pose.time+30
    const frame=snapshotDepth(pose,sensor,hints)
    if(refine)hints=depthHints(frame,imageResults(dropped?[]:detections,1))
    if(!frame)missingDepth++
    if(depth===2.6)assert.ok(frame)
    if(dropped)misses++
    const observed=map.ingest(frame,dropped?[]:detections,now)
    const visible=map.visible(now)
    const matches=points.map(p=>observed.find(item=>distance(item.xyz,p)<.15))
    if(matches[0])active++
    if(second && scenario==='neighbours'){
      pairFrames++
      if(matches.every(Boolean))shownPair++
    }else{
      if(visible.length>1)unwantedPair++
      if(observed.length>1)falseUpdates++
    }
    if(recovering && observed.some(m=>m.repeated))armedOnReturn++
    for(const [j,item] of matches.entries())if(item)ids[j].add(item.number)
    // Every replay contains the first target. Include remembered positions
    // on missed frames as well as the newly accepted observations.
    const first=visible.find(m=>m.number===25)
    if(depth===2.6)assert.ok(first)
    if(!first){previous=null;continue}
    errors.push(distance(first.xyz,points[0]))
    if(previous)jitter.push(distance(first.xyz,previous))
    previous=first.xyz
  }
  return {misses,missingDepth,active,pairFrames,shownPair,unwantedPair,falseUpdates,armedOnReturn,
    slotsPerTarget:ids.map(s=>s.size),positionRmseCm:rmsCm(errors),frameStepRmsCm:rmsCm(jitter)}
}

const results=[]
for(const [label,scenario] of [['entrance','dropout'],['traffic cone','neighbours'],['traffic cone','isolatedError']]){
  const row={label,scenario}
  for(const [name,api] of Object.entries(versions))row[name]=replay(api,label,scenario)
  const m=row.current
  assert.equal(m.unwantedPair,0)
  assert.equal(m.active,frames-m.misses)
  assert.equal(m.armedOnReturn,0)
  assert.equal(m.shownPair,Math.max(0,m.pairFrames-1))
  assert.deepEqual(m.slotsPerTarget,[1,Number(scenario==='neighbours')])
  results.push(row)
}
// Stress conditions are observations, not acceptance criteria. At long
// range, the grid may be too sparse for either object to receive depth.
const byRange=[1.8,2.6,3.5,4.5,5,5.5].map(depth=>{
  const row={depthMeters:depth}
  for(const [name,api] of Object.entries(versions)){
    const {missingDepth,pairFrames,shownPair}=replay(api,'traffic cone','neighbours',depth)
    const live=replay(api,'traffic cone','neighbours',depth,true)
    assert.equal(missingDepth,live.missingDepth)
    row[name]={missingDepth,pairFrames,shownPair,withDepthHints:live.shownPair}
  }
  return row
})
const repeatedError={}
for(const [name,api] of Object.entries(versions)){
  const {unwantedPair,falseUpdates}=replay(api,'traffic cone','repeatedError')
  repeatedError[name]={falseUpdates,unwantedPair}
}
// A false pair can pass the split test for one live frame. It must not
// become a remembered marker after both erroneous observations end.
assert.ok(repeatedError.current.falseUpdates<=1)
assert.equal(repeatedError.current.falseUpdates,repeatedError.current.unwantedPair)
console.log(JSON.stringify({frames,periodMs,results,byRange,repeatedError},null,2))
