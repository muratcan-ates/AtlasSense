import {test} from 'node:test'
import assert from 'node:assert/strict'
import {tiltFrames,tiltSteps} from './tilt-lab22.mjs'
import {MotionMap,testCamera,validPose,measure} from './motion.mjs'
import {rotatePoint,rotatePose,yawQuaternion,quaternionProduct,quaternionConjugate} from './rigid-transform.mjs'

test('three-axis camera-free replay compares valid, missing and conflicting gravity',()=>{
 const valid=tiltFrames('valid'),missing=tiltFrames('missing'),conflict=tiltFrames('conflict')
 assert.equal(valid.length,tiltSteps)
 for(const rows of [valid,missing,conflict])assert.ok(rows.every(r=>Number.isFinite(r.raw)&&Number.isFinite(r.fixed)))
 assert.ok(valid.at(-1).raw>4&&valid.at(-1).fixed<.3)
 assert.equal(valid.at(-1).fix.rejected,1)
 assert.equal(valid.at(-1).fix.support,3)
 assert.equal(missing.at(-1).fix.fusion,'visual')
 assert.equal(conflict.at(-1).fix.fusion,'imu-conflict')
 assert.ok(conflict.at(-1).fix.blocked)
})
test('full rotation consistently transforms fresh hits and camera, preserves manual pins',()=>{
 const map=new MotionMap(),pose=testCamera({x:.1,y:.2,yaw:7,pitch:4,roll:-3}),hit=[.1,.1,-2]
 for(const t of [0,40,80,120])assert.equal(map.update({time:t,...pose,hit}),'ok')
 assert.equal(map.pin(0,120),'added')
 const saved=map.pins[0]
 const q=quaternionProduct(yawQuaternion(.04),[Math.sin(.035/2),0,0,Math.cos(.035/2)])
 const bias=[.08,-.025,.03],inv=quaternionConjugate(q),offset=rotatePoint(bias.map(x=>-x),inv)
 const raw=rotatePose(pose.worldFromCamera,q,bias),rawHit=rotatePoint(hit,q,bias)
 assert.equal(map.update({time:160,worldFromCamera:raw,projection:pose.projection,hit:rawHit}),'ok')
 assert.equal(map.setCorrection(offset,inv),true)
 assert.ok(validPose(map.pose.worldFromCamera,map.pose.projection))
 assert.ok(map.pose.worldFromCamera.every((v,i)=>Math.abs(v-pose.worldFromCamera[i])<1e-8))
 assert.equal(map.target,null)
 for(const t of [200,240,280,320])map.update({time:t,worldFromCamera:raw,projection:pose.projection,hit:rawHit})
 assert.ok(Math.hypot(...map.target.map((v,i)=>v-hit[i]))<1e-8)
 assert.equal(map.pin(0,320),'duplicate')
 assert.equal(map.pins[0],saved)
 assert.equal(map.setCorrection(offset,inv.map(x=>-x)),false)
 assert.equal(map.setCorrection([0,0,0],[0,0,0,0]),false)
 assert.equal(map.update({time:1200,...pose,hit}),'reset')
 assert.equal(map.pins.length,0)
 assert.ok(Math.abs(measure(hit,map.pose).distance-measure(hit,pose).distance)<1e-8)
})
