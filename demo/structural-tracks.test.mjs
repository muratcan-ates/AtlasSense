import assert from 'node:assert/strict'
import {test} from 'node:test'
import {testCamera,screenPoint,cameraPoint} from './motion.mjs'
import {StructuralTracks} from './structural-tracks.mjs'
const descriptor=Object.freeze(Array.from({length:48},(_,i)=>i%3-1))
const second=Object.freeze(descriptor.map(v=>-v))
const box=[.15,.15,.7,.7]
const target=[0,0,-2.2]
function frame(time,x=0,{points=[{xyz:target,descriptor}],yaw=0,label='storefront',bounds=box}={}){
  const {worldFromCamera:pose,projection}=testCamera({x,yaw})
  return {time,pose,observations:[{label,box:bounds,features:points.map(p=>{
    const [u,v]=screenPoint(cameraPoint(p.xyz,pose),projection,false)
    return {quality:.8,u,v,...p}
  })}]}
}
function confirmed(){
  const t=new StructuralTracks()
  t.update(frame(0,0))
  t.update(frame(200,.21))
  const r=t.update(frame(400,.42))
  assert.equal(r.status.validated,1);return t
}

test('identical physical feature validates from three translated views despite moving boxes',()=>{
  const t=new StructuralTracks(),id=t.update(frame(0,0)).points[0].id
  const b=t.update(frame(200,.22,{bounds:[.1,.1,.6,.7]}))
  assert.equal(b.status.validated,0)
  const r=t.update(frame(400,.44,{bounds:[.25,.2,.65,.6]}))
  assert.equal(r.status.validated,1)
  const [p]=r.points
  assert.equal(p.id,id);assert.equal(p.views,3);assert.ok(p.current)
  assert.deepEqual(p.xyz,target)
  assert.deepEqual(p.observedXYZ,target)
  assert.ok(Object.isFrozen(p)&&Object.isFrozen(p.xyz)&&Object.isFrozen(r.points)&&Object.isFrozen(r.status))
})

test('pure rotations and repeated same camera views never increase viewpoint support',()=>{
  const t=new StructuralTracks()
  for(let i=0;i<10;i++){
    const r=t.update(frame(i*200,0,{yaw:i-4}))
    assert.equal(r.status.validated,0)
    assert.equal(r.points[0].views,1)
  }
})

test('same pixel from duplicate boxes never creates duplicate point or extra independent view',()=>{
  const t=new StructuralTracks()
  for(let i=0;i<3;i++){
    const f=frame(i*200,i*.21);f.observations.push(f.observations[0])
    const r=t.update(f);assert.equal(r.points.length,1)
    assert.equal(r.points[0].views,i+1)
    assert.equal(r.status.held,1)
  }
  assert.equal(t.status.validated,1)
})

test('mutual descriptor margin rejects ambiguous repeated features; no greedy duplicate IDs',()=>{
  const t=new StructuralTracks()
  const first=t.update(frame(0,0)).points[0]
  const r=t.update(frame(200,.21,{points:[{xyz:[-.05,0,-2.2],descriptor},{xyz:[.05,0,-2.2],descriptor}]}))
  assert.equal(r.status.matched,0);assert.equal(r.status.created,0);assert.equal(r.status.held,2)
  assert.equal(r.points[0].id,first.id);assert.equal(r.points[0].views,1)
  assert.equal(r.points[0].current,false)
  const fresh=new StructuralTracks()
  assert.equal(fresh.update(frame(0,0,{points:[{xyz:[-.05,0,-2.2],descriptor},{xyz:[.05,0,-2.2],descriptor}]})).points.length,0)
})

test('two coherent features with clearly different descriptors track independently',()=>{
  const t=new StructuralTracks()
  const points=[{xyz:[-.05,0,-2.2],descriptor},{xyz:[.05,0,-2.2],descriptor:second}]
  for(let i=0;i<3;i++){
    const result=t.update(frame(i*200,i*.21,{points:i%2?points.slice().reverse():points}))
    assert.equal(result.points.length,2)
    if(i===2){assert.equal(result.status.validated,2);assert.deepEqual(result.points.map(p=>p.xyz),points.map(p=>p.xyz))}
  }
})

test('nearby geometric contradiction invalidates old support without moving the point',()=>{
  const t=confirmed(),prior=t.points[0]
  const r=t.update(frame(600,.63,{points:[{xyz:[.17,0,-2.2],descriptor}]}))
  assert.equal(r.status.held,1);assert.equal(r.status.created,0)
  assert.equal(r.status.validated,0);assert.equal(r.points[0].views,0)
  assert.equal(r.points[0].current,false);assert.deepEqual(r.points[0].xyz,prior.xyz)
  const reacquire=t.update(frame(800,.63))
  assert.equal(reacquire.points[0].views,1);assert.equal(reacquire.status.validated,0)
})

test('parallax of a far feature is checked as well as baseline',()=>{
  const t=new StructuralTracks(),points=[{xyz:[0,0,-5.95],descriptor}]
  for(let i=0;i<3;i++)t.update(frame(i*200,i*.185,{points}))
  assert.equal(t.points[0].views,3);assert.equal(t.status.validated,0);assert.equal(t.points[0].reason,'parallax')
})

test('ray and leave-one-out consistency blocks divergent depth estimates',()=>{
  const t=new StructuralTracks(),points=xyz=>[{xyz,descriptor}]
  t.update(frame(0,0,{points:points([-.055,0,-2.2])}))
  t.update(frame(200,.21,{points:points([.055,0,-2.2])}))
  const r=t.update(frame(400,.42,{points:points([.05,.07,-2.2])}))
  assert.equal(r.status.validated,0);assert.equal(r.points[0].reason,'geometry')
})

test('invalid inputs, class restrictions, bad pose, gaps, stale points and reset fail closed',()=>{
  const t=confirmed(),id=t.points[0].id
  assert.equal(t.snapshot(1601).points[0].current,false)
  assert.equal(t.snapshot(8401).points.length,0)
  assert.equal(t.update(frame(600,.6,{label:'traffic cone'})).status.current,0)
  const fresh=t.update(frame(2201,0))
  assert.equal(fresh.status.validated,0);assert.notEqual(fresh.points[0].id,id)
  const f=frame(2401,0);f.pose[0]=10
  assert.equal(t.update(f).points.length,0)
  const invalid=frame(2600,0);invalid.observations[0].features[0].descriptor=Array(48).fill(0)
  assert.equal(t.update(invalid).status.rejected,1)
  const b=frame(2800,0);b.observations[0].box=[0,0,1,1]
  assert.equal(t.update(b).points.length,0)
  t.update(frame(3000,0))
  assert.equal(t.interrupt(3200).status.reason,'interrupted');assert.equal(t.points.length,0)
  t.clear();assert.equal(t.status.time,null)
})

test('caller mutation cannot modify retained camera, depth or descriptor evidence',()=>{
  const t=new StructuralTracks()
  const f=frame(0,0,{points:[{xyz:[...target],descriptor:[...descriptor]}]})
  t.update(f)
  f.pose.fill(0);f.observations[0].features[0].xyz.fill(5);f.observations[0].features[0].descriptor.fill(0)
  t.update(frame(200,.21));const r=t.update(frame(400,.42))
  assert.equal(r.status.validated,1);assert.deepEqual(r.points[0].xyz,target)
})

test('coincident changed appearance and abrupt pose jumps do not yield parallel or inherited position',()=>{
  const t=confirmed(),prior=t.points[0]
  const r=t.update(frame(600,.63,{points:[{xyz:[.01,0,-2.2],descriptor:second}]}))
  assert.equal(r.status.held,1);assert.equal(r.status.created,0)
  assert.equal(r.points.length,1);assert.equal(r.points[0].id,prior.id);assert.ok(!r.points[0].validated)
  // Jump more than 1.15 m in a 200 ms interval; fresh bank, new IDs.
  const jump=t.update({...frame(800,2.2,{points:[{xyz:[2.2,0,-2.2],descriptor}]})})
  assert.equal(jump.points.length,1);assert.notEqual(jump.points[0].id,prior.id)
  assert.equal(jump.status.validated,0)
  assert.deepEqual(t.update({time:600,pose:null,observations:[]}),jump)
})

test('bounded input, track count, independent view history and aging',()=>{
  const t=new StructuralTracks()
  const ps=Array.from({length:64},(_,i)=>({xyz:[(i%8-3.5)*.17,(Math.floor(i/8)-3.5)*.17,-3],descriptor}))
  function batch(time,ps){
    const f=frame(time,0,{points:ps})
    const features=f.observations[0].features
    f.observations=[]
    for(let i=0;i<features.length;i+=8)f.observations.push({label:'storefront',box,features:features.slice(i,i+8)})
    return f
  }
  assert.equal(t.update(batch(0,ps)).points.length,64)
  const shifted=ps.map(p=>({...p,xyz:[p.xyz[0],p.xyz[1],-4]}))
  const full=t.update(batch(200,shifted));assert.equal(full.points.length,96);assert.equal(full.status.rejected,32)
  // Keep the update clock alive while withholding all feature observations.
  for(let i=1;i<=9;i++)t.update({...frame(i*1000+200,0),observations:[]})
  assert.equal(t.points.length,0)
  const views=new StructuralTracks()
  for(let i=0;i<12;i++){
    const x=(i%4-1.5)*.21, y=(Math.floor(i/4)-1)*.21
    const {worldFromCamera:pose,projection}=testCamera({x,y})
    const [u,v]=screenPoint(cameraPoint(target,pose),projection)
    const r=views.update({time:i*200,pose,observations:[{label:'entrance',box,features:[{u,v,xyz:target,descriptor,quality:.8}]}]})
    assert.equal(r.points.length,1);assert.ok(r.points[0].views<=8)
  }
  assert.equal(views.points[0].views,8);assert.equal(views.status.validated,1)
})
