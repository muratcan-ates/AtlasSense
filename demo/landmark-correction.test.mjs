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

const radians=d=>d*Math.PI/180
const rotate=([x,y,z],a,[dx,dy,dz]=[0,0,0])=>[
  Math.cos(a)*x+Math.sin(a)*z+dx,y+dy,-Math.sin(a)*x+Math.cos(a)*z+dz]
const wideFixtures=[
  {label:'entrance',xyz:[-1.8,.5,-3.7],score:.94},
  {label:'storefront',xyz:[1.5,1.1,-3.7],score:.94},
  {label:'entrance',xyz:[.05,.8,-2.5],score:.94},
  {label:'storefront',xyz:[-.6,1,-4.6],score:.94}
]
function biasScan(tr,angle,bias,t,refs=wideFixtures){
  return tr.update(refs.map(p=>({...p,xyz:rotate(rotate(p.xyz,angle,bias),
    tr.status.yaw,tr.status.offset)})),t)
}
function assertAligned(tr,angle,bias,refs=wideFixtures,tol=.002){
  for(const p of refs){
    const got=rotate(rotate(p.xyz,angle,bias),tr.status.yaw,tr.status.offset)
    assert.ok(Math.hypot(...got.map((v,i)=>v-p.xyz[i]))<tol,JSON.stringify(got))
  }
}

test('three stable references correct signed heading plus 3-axis translation, including collinear horizontal anchors',()=>{
  const refs=wideFixtures.slice(0,3).map(p=>({...p,xyz:[p.xyz[0],p.xyz[1],-3.7]}))
  for(const angle of [radians(4),radians(-4)]){
    const tr=train(refs),bias=[.07,-.06,.045]
    assert.equal(biasScan(tr,angle,bias,1250,refs).hold,true)
    assert.equal(tr.status.yaw,0)
    assert.equal(biasScan(tr,angle,bias,1500,refs).changed,true)
    assert.ok(Math.abs(tr.status.yaw)<=radians(3)+1e-8)
    const result=biasScan(tr,angle,bias,1750,refs)
    assert.equal(result.hold,false)
    near(tr.status.yaw,-angle)
    assertAligned(tr,angle,bias,refs)
    // Entire column-major pose is corrected, while the camera projection and
    // capture time remain unchanged.
    const raw={time:1750,...testCamera({x:.18,y:.3,forward:.4,yaw:-12})}
    const corrected=tr.correctedPose(raw)
    for(const i of [0,4,8,12]){
      const expected=rotate(raw.worldFromCamera.slice(i,i+3),tr.status.yaw,
        i===12?tr.status.offset:[0,0,0])
      corrected.worldFromCamera.slice(i,i+3).forEach((v,j)=>near(v,expected[j]))
    }
    assert.equal(corrected.projection,raw.projection)
    assert.equal(corrected.time,raw.time)
  }
})

test('three well-matched stable anchors isolate a moved fourth; exclude its old and new locations and quarantine after independent proof',()=>{
  const tr=train(wideFixtures),angle=radians(-2.5),bias=[.06,.01,-.03]
  const moved=wideFixtures.map((p,i)=>i===3?{...p,xyz:[p.xyz[0]-.19,p.xyz[1],p.xyz[2]+.17]}:p)
  const p=moved[3]
  assert.equal(biasScan(tr,angle,bias,1250,moved).hold,true)
  assert.equal(tr.status.rejected,0)
  assert.equal(tr.status.suspect,1)
  assert.equal(tr.isExcluded(wideFixtures[3]),true)
  assert.equal(tr.isExcluded({...p,xyz:rotate(p.xyz,angle,bias)}),true)
  assert.equal(tr.isExcluded({...p,label:'trash can'}),false)
  assert.equal(tr.isExcluded(wideFixtures[1]),false)
  biasScan(tr,angle,bias,1500,moved)
  assert.equal(tr.status.rejected,0)
  assertAligned(tr,angle,bias,wideFixtures.slice(0,3))
  biasScan(tr,angle,bias,1750,moved)
  assert.equal(tr.status.rejected,1)
  assert.equal(tr.status.suspect,0)
  assert.equal(tr.isExcluded(p),true)
  assert.equal(tr.isExcluded(wideFixtures[3]),true)
  for(let t=2000;t<=5000;t+=250)biasScan(tr,angle,bias,t,moved)
  assert.equal(tr.status.support,3)
  assert.equal(tr.status.rejected,1)
  assert.equal(tr.isExcluded(p),true)
  tr.clear()
  assert.equal(tr.status.rejected,0)
  assert.equal(tr.status.yaw,0)
  assert.equal(tr.isExcluded(p),false)
})

test('three total anchors with one conflicting measurement cannot resolve blame or change the pose',()=>{
  const refs=wideFixtures.slice(0,3),tr=train(refs)
  const changed=refs.map((p,i)=>i===2?{...p,xyz:[p.xyz[0]+.2,p.xyz[1],p.xyz[2]-.2]}:p)
  for(let t=1250;t<=2500;t+=250)assert.equal(biasScan(tr,radians(2),[.08,0,0],t,changed).hold,true)
  assert.equal(tr.status.state,'conflict')
  assert.equal(tr.status.rejected,0)
  assert.equal(tr.status.yaw,0)
  assert.deepEqual(tr.status.offset,[0,0,0])
})

test('disjoint majority hypotheses cannot select one of two contradictory headings',()=>{
  const refs=[
    {label:'entrance',score:.95,xyz:[0,1,-3.5]},
    {label:'entrance',score:.95,xyz:[-2,1,-3.5]},
    {label:'storefront',score:.95,xyz:[2,1,-3.5]},
    {label:'storefront',score:.95,xyz:[0,1,-1.5]},
    {label:'entrance',score:.95,xyz:[0,1,-5.5]}
  ],tr=train(refs),center=refs[0].xyz
  const conflicting=refs.map((p,i)=>{
    const angle=i<3?radians(4):radians(-4)
    return {...p,xyz:rotate(p.xyz.map((v,j)=>v-center[j]),angle,center)}
  })
  for(let t=1250;t<=2500;t+=250)assert.equal(tr.update(conflicting,t).hold,true)
  assert.equal(tr.status.state,'conflict')
  assert.equal(tr.status.rejected,0)
  assert.equal(tr.status.yaw,0)
  assert.deepEqual(tr.status.offset,[0,0,0])
})

test('pitch inconsistency and ambiguous associations are held, never silently converted to heading',()=>{
  const tr=train(wideFixtures),pitch=radians(3)
  const tilted=wideFixtures.map(p=>{
    const [x,y,z]=p.xyz
    return {...p,xyz:[x,Math.cos(pitch)*y-Math.sin(pitch)*z,Math.sin(pitch)*y+Math.cos(pitch)*z]}
  })
  for(let t=1250;t<=2000;t+=250)assert.equal(tr.update(tilted,t).hold,true)
  assert.equal(tr.status.yaw,0)
  assert.deepEqual(tr.status.offset,[0,0,0])
  // Current anchor detections near old labels, but beyond the translation/
  // yaw association radius, are uncertainty not evidence to add fresh IDs.
  for(let t=2250;t<=3000;t+=250)assert.equal(biasScan(tr,0,[.72,0,0],t).hold,true)
  assert.equal(tr.status.yaw,0)
  assert.deepEqual(tr.status.offset,[0,0,0])
})

test('a wide bank never silently downgrades to the two-landmark translation mode, even after expiry',()=>{
  const tr=train(wideFixtures),two=wideFixtures.slice(0,2)
  for(let t=1250;t<=3000;t+=250)biasScan(tr,0,[.12,0,0],t,two)
  assert.deepEqual(tr.status.offset,[0,0,0])
  tr.interrupt()
  for(let t=22250;t<=30000;t+=250)biasScan(tr,0,[.24,0,0],t,two)
  assert.deepEqual(tr.status.offset,[0,0,0])
  assert.equal(tr.status.yaw,0)
  tr.clear()
  assert.deepEqual(tr.status.offset,[0,0,0])
})

test('weak perpendicular geometry holds vertical-only corrections; deep independent landmarks can corroborate actual vertical translation',()=>{
  const shallow=wideFixtures.slice(0,3).map(p=>({...p,xyz:[p.xyz[0],p.xyz[1],-3.7]}))
  const tr=train(shallow)
  for(let t=1250;t<=2000;t+=250)assert.equal(biasScan(tr,0,[0,.12,0],t,shallow).hold,true)
  assert.equal(tr.status.yaw,0)
  assert.deepEqual(tr.status.offset,[0,0,0])
  const deep=train(wideFixtures)
  biasScan(deep,0,[0,.12,0],1250)
  biasScan(deep,0,[0,.12,0],1500)
  assertAligned(deep,0,[0,.12,0])
})

test('wide session can reacquire three fresh stable references after expiry but cannot reconstruct old absolute position',()=>{
  const tr=train(wideFixtures)
  const newRefs=wideFixtures.slice(0,3).map(p=>({...p,xyz:[p.xyz[0]+3.5,p.xyz[1],p.xyz[2]]}))
  for(let t=22500;t<=23500;t+=250)biasScan(tr,0,[0,0,0],t,newRefs)
  assert.equal(tr.status.support,3)
  const angle=radians(2),bias=[.045,.015,0]
  biasScan(tr,angle,bias,23750,newRefs)
  assert.equal(biasScan(tr,angle,bias,24000,newRefs).changed,true)
  assertAligned(tr,angle,bias,newRefs)
})

test('multi mode can learn a newly arriving different-class reference when previously banked same-class references agree',()=>{
  const same=wideFixtures.slice(0,3).map(p=>({...p,label:'entrance'})),store=wideFixtures[3]
  const tr=train(same)
  assert.equal(tr.status.yaw,0)
  // Until the different class is learned, no transform comes from a
  // homogeneous bank. Smooth direct measurements permit safe expansion.
  const refs=[...same,store]
  for(let t=1250;t<=2250;t+=250)biasScan(tr,0,[0,0,0],t,refs)
  assert.equal(tr.status.support,4)
  biasScan(tr,radians(-2),[.05,0,0],2500,refs)
  biasScan(tr,radians(-2),[.05,0,0],2750,refs)
  assertAligned(tr,radians(-2),[.05,0,0],refs)
})

import {normalizeQuaternion,quaternionAngle,quaternionConjugate,
  rotatePoint,rotatePose} from './rigid-transform.mjs'

const fullBias=normalizeQuaternion([.5*Math.sin(radians(2.8)),.5*Math.sin(radians(-3.1)),
  .5*Math.sin(radians(2.2)),1])
const fullShift=[.07,-.035,.04]
function fullScan(tr,t,q=fullBias,shift=fullShift,refs=wideFixtures,evidence=true){
  const pts=refs.map(p=>({...p,xyz:rotatePoint(rotatePoint(p.xyz,q,shift),
    tr.status.rotation,tr.status.offset)}))
  const imu=evidence===true?{up:rotatePoint([0,1,0],q),time:t}:evidence
  return tr.update(pts,t,imu)
}
function alignedFull(tr,refs,q=fullBias,shift=fullShift){
  for(const p of refs){
    const xyz=rotatePoint(rotatePoint(p.xyz,q,shift),tr.status.rotation,tr.status.offset)
    assert.ok(Math.hypot(...xyz.map((v,i)=>v-p.xyz[i]))<.002,JSON.stringify(xyz))
  }
}
test('fused gravity and noncollinear reference observations correct all three axes over two confirmed captures',()=>{
  for(const refs of [wideFixtures,wideFixtures.slice(0,3)]){
    const tr=train(refs)
    assert.equal(fullScan(tr,1250).hold,true)
    assert.equal(tr.status.fusion,'imu')
    assert.deepEqual(tr.status.rotation,[0,0,0,1])
    assert.equal(fullScan(tr,1500).changed,true)
    assert.ok(quaternionAngle(tr.status.rotation)<=radians(3)+1e-9)
    for(let t=1750;t<=2250;t+=250)fullScan(tr,t)
    alignedFull(tr,refs)
    assert.ok(quaternionAngle(tr.status.rotation,quaternionConjugate(fullBias))<1e-7)
    assert.ok(Math.abs(tr.status.pitch)>radians(1)&&Math.abs(tr.status.roll)>radians(1)&&Math.abs(tr.status.yaw)>radians(1))
    assert.ok(Object.isFrozen(tr.status.rotation))
    const raw={time:2250,...testCamera({x:.3,y:.6,forward:.4,roll:4,pitch:-2,yaw:10})}
    const got=tr.correctedPose(raw)
    const want=rotatePose(raw.worldFromCamera,tr.status.rotation,tr.status.offset)
    want.forEach((v,i)=>near(got.worldFromCamera[i],v))
    assert.equal(got.projection,raw.projection)
    assert.equal(got.time,raw.time)
  }
})
test('full transform survives a temporarily absent inertial sample and clears on reset; stale or contradictory gravity cannot alter it',()=>{
  const tr=train(wideFixtures),q=fullBias
  for(let t=1250;t<=2000;t+=250)fullScan(tr,t)
  alignedFull(tr,wideFixtures)
  const rotation=tr.status.rotation,offset=tr.status.offset
  assert.equal(fullScan(tr,2250,q,fullShift,wideFixtures,null).hold,true)
  assert.equal(tr.status.fusion,'imu-waiting')
  assert.equal(fullScan(tr,2500,q,fullShift,wideFixtures,{up:[0,1,0],time:2200}).hold,true)
  assert.equal(tr.status.fusion,'imu-conflict')
  assert.equal(fullScan(tr,2750,q,fullShift,wideFixtures,{up:[0,1,0],time:2750}).hold,true)
  assert.equal(tr.status.fusion,'imu-conflict')
  assert.equal(tr.status.rotation,rotation)
  assert.equal(tr.status.offset,offset)
  assert.equal(fullScan(tr,3000).hold,false)
  tr.clear()
  assert.deepEqual(tr.status.rotation,[0,0,0,1])
  assert.equal(tr.status.fusion,'visual')
})
test('full inlier geometry must be conditioned; two or nearly collinear anchors cannot grant rotation',()=>{
  const refs=wideFixtures.slice(0,3).map((p,i)=>({...p,xyz:[i*1.2-1.2,.9,-4]}))
  for(const set of [wideFixtures.slice(0,2),refs]){
    const tr=train(set)
    for(let t=1250;t<=2250;t+=250)assert.equal(fullScan(tr,t,fullBias,fullShift,set).hold,true)
    assert.deepEqual(tr.status.rotation,[0,0,0,1])
    assert.deepEqual(tr.status.offset,[0,0,0])
  }
})
test('full fusion excludes changed fourth reference with 3 corroborators but cannot guess which of 3 total moved',()=>{
  const changed=wideFixtures.map((p,i)=>i===3?{...p,xyz:[p.xyz[0]+.21,p.xyz[1],p.xyz[2]-.11]}:p)
  const tr=train(wideFixtures)
  for(let t=1250;t<=2250;t+=250)fullScan(tr,t,fullBias,fullShift,changed)
  alignedFull(tr,wideFixtures.slice(0,3))
  assert.equal(tr.status.rejected,1)
  assert.equal(tr.isExcluded(wideFixtures[3]),true)
  assert.equal(tr.isExcluded(changed[3]),true)
  assert.equal(tr.isExcluded(wideFixtures[1]),false)
  const three=wideFixtures.slice(0,3),tr3=train(three)
  const moved=three.map((p,i)=>i===2?{...p,xyz:[p.xyz[0]+.2,p.xyz[1],p.xyz[2]-.18]}:p)
  for(let t=1250;t<=2250;t+=250)assert.equal(fullScan(tr3,t,fullBias,fullShift,moved).hold,true)
  assert.equal(tr3.status.rejected,0)
  assert.deepEqual(tr3.status.rotation,[0,0,0,1])
})
test('single inconsistent inertial-visual frame cannot move the map or authorize a stale candidate',()=>{
  const tr=train(wideFixtures)
  assert.equal(fullScan(tr,1250).hold,true)
  assert.equal(fullScan(tr,1500,fullBias,fullShift,wideFixtures,{up:[0,1,0],time:1500}).hold,true)
  assert.deepEqual(tr.status.rotation,[0,0,0,1])
  assert.equal(fullScan(tr,1750).hold,true)
  assert.equal(tr.status.rotation[3],1)
  assert.equal(fullScan(tr,2000).changed,true)
})
