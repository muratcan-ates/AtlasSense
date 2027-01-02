import {test} from 'node:test'
import assert from 'node:assert/strict'
import {fitRigid,identityQuaternion,normalizeQuaternion,quaternionAngle,quaternionConjugate,
  quaternionProduct,quaternionStep,rigidEuler,rotatePoint,rotatePose,yawQuaternion} from './rigid-transform.mjs'
import {testCamera,measure,validPose} from './motion.mjs'
const near=(a,b,tol=1e-9)=>assert.ok(Math.hypot(...a.map((v,i)=>v-b[i]))<tol,`${a} != ${b}`)
const axis=(x,y,z,a)=>normalizeQuaternion([x*Math.sin(a/2),y*Math.sin(a/2),z*Math.sin(a/2),Math.cos(a/2)])
const xyz=[[-1.7,.4,-4],[1.2,1.1,-3.4],[.2,.6,-2.7],[-.7,1.2,-4.8]]
test('quaternion composition, inverse, Y-X-Z Euler diagnostics and bounded interpolation',()=>{
  const pitch=.03,yaw=-.07,roll=.048
  const rotation=quaternionProduct(quaternionProduct(yawQuaternion(yaw),axis(1,0,0,pitch)),axis(0,0,1,roll))
  near(Object.values(rigidEuler(rotation)),[yaw,pitch,roll])
  const q=quaternionStep(rotation,.33)
  assert.ok(Math.abs(quaternionAngle(q)-.33*quaternionAngle(rotation))<1e-9)
  const p=[1,.7,-3]
  near(rotatePoint([0,0,1],yawQuaternion(Math.PI/2)),[1,0,0])
  near(rotatePoint(rotatePoint(p,rotation),quaternionConjugate(rotation)),p)
  near(quaternionProduct(rotation,quaternionConjugate(rotation)),identityQuaternion())
  near(rotatePoint(p,rotation),rotatePoint(rotatePoint(rotatePoint(p,axis(0,0,1,roll)),axis(1,0,0,pitch)),yawQuaternion(yaw)))
})
test('Horn estimates a signed proper 3D rigid transform from noncollinear triples and accepts gravity without bias when consistent',()=>{
  const q=normalizeQuaternion([-.034,.044,.027,.99]),t=[.16,-.05,.08]
  const source=xyz.map(p=>rotatePoint(p,quaternionConjugate(q),rotatePoint(t.map(n=>-n),quaternionConjugate(q))))
  for(const count of [3,4]){
    for(const gravity of [null,rotatePoint([0,1,0],quaternionConjugate(q))]){
      const fit=fitRigid(source.slice(0,count),xyz.slice(0,count),{gravity})
      assert.ok(fit)
      near(fit.offset,t)
      assert.ok(quaternionAngle(q,fit.rotation)<1e-10)
      source.forEach((p,i)=>near(rotatePoint(p,fit.rotation,fit.offset),xyz[i]))
    }
  }
  assert.equal(fitRigid(xyz.slice(0,2),source.slice(0,2)),null)
  const line=[[-1,0,-3],[0,0,-3],[1,0,-3]]
  assert.equal(fitRigid(line,line,{gravity:[0,1,0]}),null)
  assert.equal(fitRigid([[0,0,0],[2,0,0],[1,0,.01]],line),null)
})
test('correct entire column-major pose while preserving projected image and proper basis',()=>{
  const q=normalizeQuaternion([.04,-.03,.02,.996]),offset=[-.05,.08,.03],point=[.7,.1,-3.5]
  const raw=testCamera({x:.21,y:.15,forward:.16,yaw:13,pitch:4,roll:-5})
  const corrected={...raw,worldFromCamera:rotatePose(raw.worldFromCamera,q,offset)}
  assert.ok(validPose(corrected.worldFromCamera,raw.projection))
  near(measure(rotatePoint(point,q,offset),corrected).screen,measure(point,raw).screen)
  near(corrected.worldFromCamera.slice(12,15),rotatePoint(raw.worldFromCamera.slice(12,15),q,offset))
  assert.equal(raw.worldFromCamera[12],.21)
})
