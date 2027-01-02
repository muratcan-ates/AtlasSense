import {test} from 'node:test'
import assert from 'node:assert/strict'
import {loopFrames,loopSteps,returnStep} from './loop-lab23.mjs'
import {MotionMap,testCamera,validPose} from './motion.mjs'
import {rotatePose,rotatePoint,yawQuaternion,quaternionConjugate} from './rigid-transform.mjs'

test('camera-free replay compares revisiting, changed reference and similar street',()=>{
  const same=loopFrames(),changed=loopFrames('changed'),similar=loopFrames('similar')
  for(const rows of [same,changed,similar]){
    assert.equal(rows.length,loopSteps)
    assert.ok(rows.every(r=>Number.isFinite(r.raw)&&Number.isFinite(r.fixed)))
    assert.equal(rows[returnStep].fix.loop.closures,0)
  }
  assert.ok(same.at(-1).raw>.9)
  assert.ok(same.at(-1).fixed<.10)
  assert.equal(same.at(-1).fix.loop.closures,1)
  for(const rows of [changed,similar]){
    assert.equal(rows.at(-1).fix.loop.closures,0)
    assert.ok(rows.at(-1).fixed>.9)
  }
})

test('indistinguishable nearby alias is an explicit failure case, not a claimed safe result',()=>{
  const alias=loopFrames('alias')
  assert.equal(alias.at(-1).raw,0)
  assert.equal(alias.at(-1).fix.loop.closures,1)
  assert.ok(alias.at(-1).fixed>1)
})

test('expanded loop budget explicitly gates a larger pose transform and leaves old manual pin unchanged',()=>{
  const map=new MotionMap(),pose=testCamera(),hit=[0,0,-2]
  for(const time of [0,40,80,120])map.update({time,...pose,hit})
  assert.equal(map.pin(0,120),'added')
  const saved=map.pins[0]
  const q=yawQuaternion(.23),bias=[1.1,.05,.2],inv=quaternionConjugate(q)
  const offset=rotatePoint(bias.map(n=>-n),inv)
  // Consecutive frames can have gradual accumulated drift; this direct
  // transform test uses a single matching raw pose after explicit rebasing.
  assert.equal(map.setCorrection(offset,inv),false)
  assert.equal(map.setCorrection(offset,inv,true),true)
  assert.equal(map.target,null)
  assert.equal(map.pins[0],saved)
  assert.equal(map.setCorrection([2.1,0,0],inv,true),false)
  assert.equal(map.setCorrection(offset,.36,true),false)
  assert.ok(validPose(map.pose.worldFromCamera,map.pose.projection))
  const raw=rotatePose(pose.worldFromCamera,q,bias),rawHit=rotatePoint(hit,q,bias)
  map.clear()
  for(const time of [0,40,80,120])map.update({time,worldFromCamera:raw,projection:pose.projection,hit:rawHit})
  assert.equal(map.setCorrection(offset,inv,true),true)
  assert.ok(map.pose.worldFromCamera.every((v,i)=>Math.abs(v-pose.worldFromCamera[i])<1e-9))
  for(const time of [160,200,240,280])map.update({time,worldFromCamera:raw,projection:pose.projection,hit:rawHit})
  assert.ok(Math.hypot(...map.target.map((v,i)=>v-hit[i]))<1e-9)
})
