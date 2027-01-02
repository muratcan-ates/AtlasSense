import assert from 'node:assert/strict'
import {test} from 'node:test'
import {snapshotDepth,structuralCapturePose,structuralDepthPoint} from './semantic-map.mjs'
import {structuralObservations,fromStructuralCanvas} from './structural-evidence.mjs'
import {makeStructuralScene} from './structural-scene28.mjs'
import {autoMapping} from './live-pipeline.mjs'
import {testCamera} from './motion.mjs'

const box=[.2,.2,.6,.6]
const frame={...testCamera({x:.3}),time:100}
const depth=z=>({width:96,height:72,getDepthInMeters:()=>z})
function canvas(frame,reads=[]){
  return {width:frame.width,height:frame.height,getContext(){return {getImageData(x,y,w,h){
    const data=new Uint8ClampedArray(w*h*4)
    for(let j=0;j<h;j++)data.set(frame.data.subarray(4*((y+j)*frame.width+x),4*((y+j)*frame.width+x+w)),j*w*4)
    reads.push(data);return {data}
  }}}}
}
test('structural depth comes from captured pose and a coherent local depth patch only',()=>{
  const sample={...frame,worldFromCamera:frame.worldFromCamera.slice()}
  const snapshot=snapshotDepth(sample,depth(2))
  sample.worldFromCamera.fill(0)
  assert.deepEqual(structuralCapturePose(snapshot),Array.from(frame.worldFromCamera))
  assert.deepEqual(structuralDepthPoint(snapshot,box,.5,.5),[.3,0,-2])
  assert.equal(structuralDepthPoint({time:100},box,.5,.5),null)
  assert.equal(structuralDepthPoint(snapshot,box,.201,.5),null)
  assert.equal(structuralDepthPoint(snapshot,[0,.2,.8,.6],.5,.5),null)
  const split=snapshotDepth(frame,{width:96,height:96,getDepthInMeters:u=>u<.5?2:2.3})
  assert.equal(structuralDepthPoint(split,box,.5,.5),null)
  assert.equal(structuralDepthPoint(snapshotDepth(frame,depth(NaN)),box,.5,.5),null)
})
test('image/depth bridge removes ambiguous duplicate boxes and wipes its readback',()=>{
  const s=makeStructuralScene('shift',0),snapshot=snapshotDepth(s.sample,s.depth),reads=[]
  const obs=fromStructuralCanvas(snapshot,s.detections,canvas(s.frame,reads))
  assert.ok(obs.flatMap(o=>o.features).length>0)
  assert.equal(reads.length,1);assert.ok(reads[0].every(n=>n===0))
  assert.ok(s.frame.data.some(Boolean))
  assert.deepEqual(structuralObservations(snapshot,[{...s.detections[0],label:'person'}],s.frame),[])
  const copies=[s.detections[0],{...s.detections[0],score:.91}]
  assert.equal(structuralObservations(snapshot,copies,s.frame).flatMap(o=>o.features).length,0)
  assert.deepEqual(structuralObservations(null,s.detections,s.frame),[])
})

test('opt-in live pipeline tracks physical features without changing v0.27 markers or pose',async()=>{
  let now=0,detections=[]
  const create=structuralMap=>autoMapping({models:{name:'fixture',open(){},close(){},detect(){return detections}},
    clock:()=>now,notice:()=>{},structuralMap,multiviewMap:true})
  const old=create(false),next=create(true)
  await old.start();await next.start()
  for(let i=0;i<10;i++){
    const s=makeStructuralScene('shift',i);now=s.sample.time+20;detections=s.detections
    await old.capture(s.sample,s.depth,canvas(s.frame)); await next.capture(s.sample,s.depth,canvas(s.frame))
    assert.deepEqual(next.visible(now),old.visible(now))
    assert.deepEqual(next.correction,old.correction)
    assert.deepEqual(next.trajectory,old.trajectory)
    assert.deepEqual(next.landmarkMap,old.landmarkMap)
    assert.equal(old.structuralState(now),null)
  }
  assert.ok(next.structuralState(now).points.some(p=>p.validated&&p.current))
  const lost={...testCamera(),time:3000};now=3020
  await next.capture(lost,null,{});assert.equal(next.structuralState(now).points.length,0)
  next.reset();assert.equal(next.structuralState(now).points.length,0)
  next.close();old.close(); assert.equal(next.structuralState(now).points.length,0)
})
test('opt-in late image/reset cannot revive physical points',async()=>{
  let now=20,resolve
  const s=makeStructuralScene('shift',0)
  let active=true
  const a=autoMapping({models:{name:'fixture',open(){},close(){},detect(){return active?new Promise(r=>{resolve=r}):s.detections}},
    clock:()=>now,notice:()=>{},structuralMap:true})
  await a.start()
  const pending=a.capture(s.sample,s.depth,canvas(s.frame));a.reset();resolve(s.detections);await pending
  assert.equal(a.structuralState(now).points.length,0)
  active=false;now=1400;await a.capture(s.sample,s.depth,canvas(s.frame))
  assert.equal(a.structuralState(now).points.length,0);a.close()
})
