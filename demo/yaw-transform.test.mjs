import {test} from 'node:test'
import assert from 'node:assert/strict'
import {yawPoint,inverseYawPoint,yawPose} from './yaw-transform.mjs'
import {MotionMap,testCamera,measure,validPose} from './motion.mjs'

const close=(a,b,tol=1e-9)=>assert.ok(Math.hypot(...a.map((v,i)=>v-b[i]))<tol,`${a} != ${b}`)
test('positive +Y rotates +Z toward +X; raw and corrected projection agree',()=>{
  close(yawPoint([0,0,2],Math.PI/2),[2,0,0])
  const a=.13,t=[.08,-.04,.05],point=[-1,.3,-3.5],raw=testCamera({x:.2,y:.1,forward:.25,yaw:12,pitch:-4,roll:8})
  const corrected={...raw,worldFromCamera:yawPose(raw.worldFromCamera,a,t)}
  assert.ok(validPose(corrected.worldFromCamera,raw.projection))
  close(inverseYawPoint(yawPoint(point,a,t),a,t),point)
  close(measure(yawPoint(point,a,t),corrected).screen,measure(point,raw).screen)
  close(yawPoint(raw.worldFromCamera.slice(12,15),a,t),corrected.worldFromCamera.slice(12,15))
  assert.equal(raw.worldFromCamera[12],.2)
})

test('motion map rotates raw poses and hits once, clears aim/grid and preserves previously saved pins',()=>{
  const map=new MotionMap(),hit=[0,0,-2],truePose=testCamera({x:0})
  for(const time of [0,40,80,120])assert.equal(map.update({time,...truePose,hit}),'ok')
  assert.equal(map.pin(0,120),'added')
  const pin=map.pins[0],angle=.09,delta=[.12,.01,-.03]
  const rawCamera=yawPose(truePose.worldFromCamera,-angle,
    yawPoint(delta,-angle).map(x=>-x))
  const rawHit=inverseYawPoint(hit,angle,delta)
  assert.equal(map.update({time:160,worldFromCamera:rawCamera,projection:truePose.projection,hit:rawHit}),'ok')
  assert.equal(map.setCorrection(delta,angle),true)
  close(map.pose.worldFromCamera,truePose.worldFromCamera)
  assert.equal(map.target,null)
  assert.equal(Array.from(map.surface()).length,0)
  // Repeat an unchanged correction; do not churn the transient surface.
  assert.equal(map.setCorrection(delta,angle),false)
  for(const time of [200,240,280,320])assert.equal(map.update({time,worldFromCamera:rawCamera,
    projection:truePose.projection,hit:rawHit}),'ok')
  close(map.target,hit)
  assert.equal(map.pin(0,320),'duplicate')
  assert.equal(map.pins[0],pin)
  assert.equal(map.setCorrection([.7,0,0],0),false)
  assert.equal(map.setCorrection([0,0,0],.3),false)
  // New correction is applied to the raw pose, not the previous correction.
  const next=.06
  assert.equal(map.setCorrection(delta,next),true)
  close(map.pose.worldFromCamera,yawPose(rawCamera,next,delta))
  assert.equal(map.update({time:1300,...truePose,hit}),'reset')
  close(map.pose.worldFromCamera,truePose.worldFromCamera)
  assert.equal(map.pins.length,0)
})
