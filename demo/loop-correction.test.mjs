import {test} from 'node:test'
import assert from 'node:assert/strict'
import {LoopCorrection} from './loop-correction.mjs'
import {LandmarkCorrection} from './landmark-correction.mjs'
import {normalizeQuaternion,quaternionAngle,quaternionProduct,rotatePoint,rotatePose,yawQuaternion} from './rigid-transform.mjs'
import {testCamera} from './motion.mjs'

const rad=x=>x*Math.PI/180
const near=(a,b,tol=1e-6)=>assert.ok(Math.hypot(...a.map((v,i)=>v-b[i]))<tol,
  JSON.stringify({actual:a,expected:b}))
const zero=[0,0,0],identity=yawQuaternion(0)
const refs=[
  {label:'entrance',xyz:[-1.4,.3,-3.6],look:[2,5,20,25,3,6,4]},
  {label:'storefront',xyz:[1.4,.9,-3.6],look:[3,20,45,70,6,2,4]},
  {label:'entrance',xyz:[-1.35,1,-1.95],look:[2,150,175,190,5,2,4]},
  {label:'storefront',xyz:[1.4,.45,-1.95],look:[3,205,230,250,2,5,4]}
].map(p=>({...p,score:.96}))
const capture=(tr,time,{points=refs,camera=zero,q=identity,shift=zero,imu=null}={})=>{
  const raw=p=>rotatePoint(p,q,shift)
  const world=p=>rotatePoint(raw(p),tr.status.rotation,tr.status.offset)
  const evidence=imu===true?{up:rotatePoint([0,1,0],q),time}:imu
  return tr.update(points.map(p=>({...p,xyz:world(p.xyz)})),time,evidence,world(camera))
}
const train=(tr,options)=>{
  for(let t=0;t<=1500;t+=250)capture(tr,t,options)
  return tr
}
const depart=(tr,options)=>{
  for(let t=4500;t<=21000;t+=1000)capture(tr,t,{...options,camera:[6,0,.4],points:[]})
}
const returnFrames=(tr,options,from=22000)=>{
  const results=[]
  for(let t=from;t<=from+1500;t+=250)results.push(capture(tr,t,options))
  return results
}
const aligned=(tr,options={},points=refs)=>{
  const {q=identity,shift=zero}=options
  for(const {xyz} of points)near(rotatePoint(rotatePoint(xyz,q,shift),tr.status.rotation,tr.status.offset),xyz,.002)
}

test('disabled mode is a drop-in v0.22 reference correction with no archive or expanded budget',()=>{
  const legacy=new LandmarkCorrection(),tr=new LoopCorrection()
  for(let t=0;t<=2250;t+=250){
    const shift=t>1250?[.12,.02,0]:zero
    assert.deepEqual(capture(tr,t,{shift}),capture(legacy,t,{shift}))
    assert.deepEqual(tr.status,legacy.status)
  }
  const p=testCamera({x:1,y:.6,forward:.2,yaw:18})
  assert.deepEqual(tr.correctedPose(p),legacy.correctedPose(p))
  tr.interrupt();legacy.interrupt()
  assert.deepEqual(tr.status,legacy.status)
  tr.clear();legacy.clear()
  assert.deepEqual(tr.status,legacy.status)
  assert.equal(tr.correctedPose(p),p)
  assert.equal(tr.status.loop,undefined)
})

test('opt-in closes a departed, older local place exactly once and rebases the short-horizon estimator',()=>{
  const tr=train(new LoopCorrection({enabled:true}))
  assert.equal(tr.status.loop.places,1)
  depart(tr)
  const drift={q:yawQuaternion(rad(6)),shift:[.94,.06,.31]}
  const results=returnFrames(tr,drift)
  assert.ok(results[0].hold)
  assert.ok(results[1].hold)
  assert.ok(results[2].closedLoop)
  assert.equal(results.filter(r=>r.closedLoop).length,1)
  assert.equal(tr.status.loop.closures,1)
  aligned(tr,drift)
  assert.ok(Math.hypot(...tr.status.offset)>.6)
  const raw=testCamera({x:.2,y:.6,forward:1.2,yaw:-15,pitch:3,roll:-2})
  near(tr.correctedPose(raw).worldFromCamera,rotatePose(raw.worldFromCamera,tr.status.rotation,tr.status.offset))
  assert.ok(Object.isFrozen(tr.status)&&Object.isFrozen(tr.status.rotation)&&Object.isFrozen(tr.status.offset))
  const more={q:drift.q,shift:[1.06,.06,.31]}
  for(let t=23750;t<=26250;t+=250)capture(tr,t,more)
  aligned(tr,more)
  assert.equal(tr.status.loop.closures,1)
})

const tilt=normalizeQuaternion([.5*Math.sin(rad(2.8)),.5*Math.sin(rad(-3.1)),
  .5*Math.sin(rad(2.2)),1])
const shiftTilt=[.07,-.035,.04]
test('fresh gravity required through an existing tilt rebase and after a yaw loop closure',()=>{
  const tr=train(new LoopCorrection({enabled:true}))
  const tilted={q:tilt,shift:shiftTilt,imu:true}
  for(let t=1750;t<=3250;t+=250)capture(tr,t,tilted)
  aligned(tr,tilted)
  assert.ok(Math.abs(tr.status.pitch)>rad(1))
  depart(tr,tilted)
  // The existing correction removes raw tilt; remaining drift is yaw only
  // in its corrected world. Raw up includes the original raw tilt.
  const drift={q:quaternionProduct(tilt,yawQuaternion(rad(5))),
    shift:rotatePoint([.92,.02,.15],tilt,shiftTilt),imu:true}
  assert.equal(capture(tr,22000,drift).hold,true)
  assert.equal(capture(tr,22250,drift).hold,true)
  const before=tr.status.rotation
  assert.equal(capture(tr,22500,{...drift,imu:null}).hold,true)
  assert.equal(tr.status.fusion,'imu-waiting')
  near(tr.status.rotation,before)
  assert.equal(tr.status.loop.closures,0)
  assert.equal(capture(tr,22750,drift).hold,true)
  assert.equal(capture(tr,23000,drift).hold,true)
  assert.ok(capture(tr,23250,drift).closedLoop)
  aligned(tr,drift)
  assert.equal(tr.status.loop.closures,1)
  const frozen=tr.status.rotation
  assert.equal(capture(tr,23500,{...drift,imu:{up:[0,1,0],time:23100}}).hold,true)
  assert.equal(tr.status.fusion,'imu-conflict')
  assert.equal(capture(tr,23750,{...drift,imu:null}).hold,true)
  assert.equal(tr.status.fusion,'imu-waiting')
  near(tr.status.rotation,frozen)
  for(let t=24000;t<=25500;t+=250)capture(tr,t,drift)
  const more={...drift,shift:rotatePoint([1.04,.02,.15],tilt,shiftTilt)}
  for(let t=25750;t<=27250;t+=250)capture(tr,t,more)
  // Raw up must be transformed by the rebased rotation before the fresh
  // inner estimator sees it. Passing raw up unchanged would hold here.
  aligned(tr,more)
  assert.equal(tr.status.fusion,'imu')
  tr.interrupt()
  assert.equal(tr.status.blocked,true)
  tr.clear()
  assert.equal(tr.status.loop.closures,0)
  assert.equal(tr.status.loop.places,0)
  assert.deepEqual(tr.status.offset,zero)
  assert.deepEqual(tr.status.rotation,identity)
})

test('interrupted candidate and identical stale timestamps cannot complete the three-capture proof',()=>{
  const tr=train(new LoopCorrection({enabled:true}))
  depart(tr)
  const drift={shift:[.9,0,.2]}
  assert.equal(capture(tr,22000,drift).hold,true)
  assert.equal(capture(tr,22250,drift).hold,true)
  assert.equal(capture(tr,22250,drift).hold,true)
  assert.equal(capture(tr,22500,drift).hold,true)
  assert.equal(tr.status.loop.closures,0)
  tr.interrupt()
  assert.equal(capture(tr,22750,drift).hold,true)
  assert.equal(capture(tr,23000,drift).hold,true)
  assert.ok(capture(tr,23250,drift).closedLoop)
  aligned(tr,drift)
})

test('out-of-budget closure and local corrections never publish a larger transform',()=>{
  const tr=train(new LoopCorrection({enabled:true}))
  depart(tr)
  returnFrames(tr,{shift:[2.12,0,0]})
  assert.equal(tr.status.loop.closures,0)
  assert.deepEqual(tr.status.offset,zero)
  const other=train(new LoopCorrection({enabled:true}))
  depart(other)
  const drift={shift:[1.85,0,0]}
  assert.ok(returnFrames(other,drift).some(r=>r.closedLoop))
  assert.equal(other.status.loop.closures,1)
  for(let t=23750;t<=26000;t+=250)capture(other,t,drift)
  let blocked=false
  for(let t=26250;t<=28250;t+=250){
    const r=capture(other,t,{shift:[2.13,0,0]})
    assert.ok(Math.hypot(...other.status.offset)<=2.000001)
    if(r.hold&&other.status.state==='conflict')blocked=true
  }
  assert.ok(blocked,'total-budget conflict held the map')
  assert.ok(Math.hypot(...other.status.offset)>1.99,'accepted step reached the cumulative limit first')
  assert.equal(other.status.blocked,true)
})

test('yaw and quaternion composition use the same cumulative 20-degree ceiling as translation',()=>{
  const tr=train(new LoopCorrection({enabled:true}))
  depart(tr)
  const drift={q:yawQuaternion(rad(17))}
  assert.ok(returnFrames(tr,drift).some(r=>r.closedLoop))
  for(let t=23750;t<=26000;t+=250)capture(tr,t,drift)
  const more={q:yawQuaternion(rad(21.5))}
  let blocked=false
  for(let t=26250;t<=28500;t+=250){
    const result=capture(tr,t,more)
    assert.ok(quaternionAngle(tr.status.rotation)<=rad(20)+1e-9)
    if(result.hold&&tr.status.state==='conflict'){
      blocked=true
      assert.equal(result.changed,false)
    }
  }
  assert.ok(blocked)
  assert.ok(quaternionAngle(tr.status.rotation)>rad(19.9))
  assert.equal(tr.status.blocked,true)
})

test('previously changed references survive a rebase as nonvoting exclusion guards',()=>{
  const tr=train(new LoopCorrection({enabled:true}))
  depart(tr)
  const far=refs.map(p=>({...p,look:null,xyz:p.xyz.map((v,i)=>v+(i===0?8:0))}))
  for(let t=22000;t<=23500;t+=250)capture(tr,t,{points:far,camera:[8,0,0]})
  const changed=far.map((p,i)=>i===3?{...p,xyz:[p.xyz[0]+.21,p.xyz[1],p.xyz[2]-.11]}:p)
  for(let t=23750;t<=25250;t+=250)capture(tr,t,{points:changed,camera:[8,0,0]})
  assert.equal(tr.status.rejected,1)
  assert.ok(tr.isExcluded(far[3]))
  assert.ok(returnFrames(tr,{shift:[.95,0,.1]},26000).some(r=>r.closedLoop))
  assert.ok(tr.isExcluded(far[3]))
  assert.ok(tr.isExcluded(changed[3]))
  assert.equal(tr.status.rejected,1)
  tr.clear()
  assert.equal(tr.isExcluded(far[3]),false)
  assert.equal(tr.status.rejected,0)
})
