// How often does a depth tile actually cover the tiny cone after a pan?
// Both versions get the same boxes. No detector, phone or video is involved.
import assert from 'node:assert/strict'
import {resolve} from 'node:path'
import {pathToFileURL} from 'node:url'
import {testCamera,measure,cameraPoint} from '../demo/motion.mjs'
import {imageResults} from '../demo/live-pipeline.mjs'
import * as current from '../demo/semantic-map.mjs'

const versions={current}
if(process.argv[2])versions.previous=await import(pathToFileURL(resolve(process.argv[2],'semantic-map.mjs')))
const world=[.03,-.52,-3.6],frames=64
const scenarios=['still','pan','panAndSlide','missingDepth']
function sample(key,i){
  const pan=key!=='still',slide=pan && key!=='pan'
  const pose=testCamera({x:slide?.14*Math.sin(.53*i):0,forward:slide?.08*Math.cos(.4*i):0,
    yaw:pan?13*Math.sin(.42*i):0,pitch:-8,roll:pan?3*Math.cos(.29*i):0,aspect:.85})
  const [u,v]=measure(world,pose).screen
  const z=-cameraPoint(world,pose.worldFromCamera)[2]
  const w=.14*pose.projection[0]/(2*z),h=.38*pose.projection[5]/(2*z)
  // Width is always too small for three distinct 48-grid samples.
  assert.ok(w*48<2 && w*128>3)
  const detections=[{label:'traffic cone',score:.89,box:[u-w/2,v-h/2,w,h]}]
  const missing=key==='missingDepth' && i%8===4
  let reads=0
  const sensor={width:192,height:144,getDepthInMeters(x,y){
    reads++
    if(Math.abs(x-u)<w/2 && Math.abs(y-v)<h/2)return missing?NaN:z
    return 4.8
  }}
  return {sample:{...pose,time:i*250},sensor,detections,missing,reads:()=>reads}
}
function run(api,key){
  const map=new api.SemanticMap()
  let hints=null,updated=0,rejected=0,missing=0,peakReads=0
  for(let i=0;i<frames;i++){
    const f=sample(key,i)
    const token=api.snapshotDepth(f.sample,f.sensor,hints)
    hints=api.depthHints(token,imageResults(f.detections,1))
    const now=f.sample.time+12
    const markers=map.ingest(token,f.detections,now)
    peakReads=Math.max(peakReads,f.reads())
    if(f.missing){
      missing++
      assert.equal(markers.length,0)
    }
    assert.ok(map.visible(now).length<=1)
    if(!markers.length)continue
    const p=markers[0]
    assert.equal(p.seen,f.sample.time)
    if(Math.hypot(...world.map((v,j)=>v-p.xyz[j]))<.01)updated++
    else rejected++
  }
  return {updated,wrongPosition:rejected,missing,peakReads}
}
const results={}
for(const key of scenarios){
  const row=results[key]={}
  for(const [name,api] of Object.entries(versions))row[name]=run(api,key)
  assert.equal(row.current.wrongPosition,0)
  assert.ok(row.current.peakReads<=48*48+11*11)
  assert.ok(row.current.updated>=frames-row.current.missing-1)
}
console.log(JSON.stringify({frames,results},null,2))
