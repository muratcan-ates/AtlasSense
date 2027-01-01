import {test} from 'node:test'
import assert from 'node:assert/strict'
import {LandmarkCorrection} from './landmark-correction.mjs'
import {testCamera,MotionMap} from './motion.mjs'
import {SemanticMap,snapshotDepth} from './semantic-map.mjs'

const fixtures=[{label:'entrance',xyz:[-1,0,-3],score:.9},
  {label:'storefront',xyz:[1,0,-3],score:.9}]
const shifted=(points,delta)=>points.map(p=>({...p,xyz:p.xyz.map((v,i)=>v+delta[i])}))
function train(points=fixtures){
  const tracker=new LandmarkCorrection()
  for(let t=0;t<=1000;t+=250)tracker.update(points,t)
  return tracker
}
const scan=(tr,delta,t,points=fixtures)=>tr.update(shifted(points,
  delta.map((v,i)=>v+tr.status.offset[i])),t)
const near=(a,b,tol=1e-7)=>assert.ok(Math.abs(a-b)<tol,a+' vs '+b)

test('signed three-axis translation, bounded step and immutable pose copies',()=>{
  const tr=train(),shift=[.2,-.06,.1]
  assert.equal(tr.status.state,'corrected')
  assert.equal(scan(tr,shift,1250).hold,true)
  assert.deepEqual(tr.status.offset,[0,0,0])
  assert.equal(scan(tr,shift,1500).changed,true)
  assert.ok(Math.hypot(...tr.status.offset)<=.150001)
  assert.equal(scan(tr,shift,1750).hold,false)
  for(const [i,x] of shift.entries())near(tr.status.offset[i],-x)
  const raw={time:1750,...testCamera({x:.2,y:.5,forward:.3,yaw:20})}
  const corrected=tr.correctedPose(raw)
  assert.deepEqual(corrected.worldFromCamera.slice(0,12),raw.worldFromCamera.slice(0,12))
  assert.equal(corrected.projection,raw.projection)
  assert.equal(corrected.time,raw.time)
  near(raw.worldFromCamera[12],.2)
  near(corrected.worldFromCamera[12],0)
  assert.ok(Object.isFrozen(tr.status)&&Object.isFrozen(tr.status.offset))
  tr.clear()
  assert.equal(tr.correctedPose(raw),raw)
})

test('weak, competing, coincident, and same-type measurements cannot train a pair',()=>{
  for(const list of [fixtures.slice(0,1),
    [fixtures[0],{...fixtures[1],label:'entrance'}],
    [fixtures[0],{...fixtures[1],xyz:[-.6,0,-3]}],
    [fixtures[0],{...fixtures[1],duplicateStreet:true}],
    [fixtures[0],{...fixtures[1],combined:true}],
    [fixtures[0],{...fixtures[1],score:.71}]]){
    const tr=train(list)
    for(let t=1250;t<=2500;t+=250)scan(tr,[.12,0,0],t,list)
    assert.deepEqual(tr.status.offset,[0,0,0])
  }
})

test('single bad frame, rotation disagreement, jump, interruption and expiry inhibit correction',()=>{
  const tr=train()
  scan(tr,[.14,0,0],1250)
  scan(tr,[0,0,0],1500)
  assert.deepEqual(tr.status.offset,[0,0,0])
  const moved=fixtures.map((p,i)=>({...p,xyz:[p.xyz[0],p.xyz[1],p.xyz[2]+(i?.06:0)]}))
  for(let t=1750;t<=2250;t+=250)assert.ok(scan(tr,[.08,0,0],t,moved).hold)
  assert.equal(tr.status.state,'conflict')
  assert.deepEqual(tr.status.offset,[0,0,0])
  for(let t=2500;t<=3000;t+=250)scan(tr,[.38,0,0],t)
  assert.equal(tr.status.state,'conflict')
  assert.deepEqual(tr.status.offset,[0,0,0])
  scan(tr,[.09,0,0],3250)
  tr.interrupt()
  scan(tr,[.09,0,0],3500)
  assert.deepEqual(tr.status.offset,[0,0,0])
  scan(tr,[.09,0,0],3750)
  near(tr.status.offset[0],-.09)
  for(let t=4000;t<=5000;t+=250)scan(tr,[.19,0,0],t,fixtures.slice(0,1))
  assert.equal(tr.status.state,'waiting')
  near(tr.status.offset[0],-.09)
  tr.interrupt()
  scan(tr,[.19,0,0],25500)
  scan(tr,[.19,0,0],25750)
  near(tr.status.offset[0],-.09)
})

test('manual pins remain fixed while new surface measurements use corrected pose',()=>{
  const map=new MotionMap(),pose=testCamera()
  const update=(time,x)=>map.update({time,...testCamera({x}),hit:[x,0,-2]})
  for(const t of [0,40,80,120])update(t,0)
  assert.equal(map.pin(0,120),'added')
  assert.deepEqual(map.pins[0].xyz,[0,0,-2])
  assert.equal(map.setCorrection([-.1,0,0]),true)
  assert.equal(map.target,null)
  assert.equal(Array.from(map.surface()).length,0)
  near(map.pose.worldFromCamera[12],-.1)
  for(const t of [160,200,240,280])assert.equal(update(t,.1),'ok')
  near(map.pose.worldFromCamera[12],0)
  near(map.target[0],0)
  assert.equal(map.pin(0,280),'duplicate')
  assert.equal(map.setCorrection([-.1,0,0]),false)
  assert.equal(map.update({time:1200,...pose}),'reset')
  near(map.pose.worldFromCamera[12],0)
  assert.equal(map.pins.length,0)
})

test('semantic map shares correction with observations and revokes uncertain stops',()=>{
  const map=new SemanticMap()
  const points=[...fixtures,{label:'trash can',xyz:[0,-.5,-3],score:.9}]
  const hits=points.map(({label,xyz:[x,y]})=>{
    const pose=testCamera(),u=.5+x*pose.projection[0]/6,v=.5-y*pose.projection[5]/6
    return {label,score:.95,box:[u-.06,v-.07,.12,.14]}
  })
  const take=(time,x)=>{
    const token=snapshotDepth({time,...testCamera({x})},{width:192,height:144,getDepthInMeters:()=>3})
    return map.ingest(token,hits,time)
  }
  for(let t=0;t<=1000;t+=250)take(t,0)
  const bin=map.visible(1000).find(p=>p.label==='trash can')
  assert.ok(bin)
  take(1250,.13)
  assert.equal(map.correction.blocked,true)
  assert.ok(map.visible(1250).every(p=>!p.repeated))
  take(1500,.13)
  near(map.correction.offset[0],-.13)
  take(1750,.13)
  const result=map.visible(1750).find(p=>p.label==='trash can')
  assert.equal(result.number,bin.number)
  near(result.xyz[0],bin.xyz[0])
  map.clear()
  assert.deepEqual(map.correction.offset,[0,0,0])
  assert.deepEqual(map.visible(0),[])
})
