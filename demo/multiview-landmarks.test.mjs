import test from 'node:test'
import assert from 'node:assert/strict'
import {yawPoint} from './yaw-transform.mjs'
import {triangulateLandmark} from './multiview-landmarks.mjs'

const truth=[.35,1.2,-4]
const centers=[[-.8,.1,.03],[-.25,.2,-.01],[.24,-.1,.02],[.8,.05,0]]
const distance=(a,b)=>Math.hypot(...a.map((v,i)=>v-b[i]))
function referenceFor(bias){return [truth[0],truth[1],truth[2]-bias]}
function observations({bias=.045,cameras=centers,target=truth,rawCameras=cameras}={}){
  return cameras.map((camera,i)=>{
    const yaw=(i-1.5)*.13,d=target.map((v,j)=>v-camera[j]),r=Math.hypot(...d)
    const b=Array.isArray(bias)?bias[i]:bias
    return {camera:[...camera],rawCamera:[...rawCameras[i]],yaw,local:yawPoint(d,-yaw).map(v=>v*(r+b)/r)}
  })
}
const freezeAll=views=>Object.freeze(views.map(r=>Object.freeze({
  ...r,camera:Object.freeze(r.camera),rawCamera:Object.freeze(r.rawCamera),local:Object.freeze(r.local)
})))

test('geometry conditionally recovers positive and negative range biases independent of yaw and depth magnitude',()=>{
  for(const bias of [.045,-.035]){
    const views=freezeAll(observations({bias})),reference=Object.freeze(referenceFor(bias)),before=JSON.stringify(views)
    const result=triangulateLandmark(views,reference)
    assert.ok(result&&result.biasSupported)
    assert.ok(distance(result.position,truth)<1e-9)
    assert.ok(Math.abs(result.medianRangeBias-bias)<1e-9)
    assert.equal(result.viewCount,4)
    assert.equal(result.independentViews,4)
    assert.ok(result.baseline>1.5&&result.rawBaseline>1.5)
    assert.ok(result.parallaxDeg>5)
    assert.ok(result.maxPerpendicular<1e-9&&result.heldOutMax<1e-9)
    assert.ok(result.leaveOneOutMax<1e-9)
    assert.ok(Object.isFrozen(result)&&Object.isFrozen(result.position))
    assert.equal(JSON.stringify(views),before)
    assert.deepEqual(triangulateLandmark([...views].reverse(),reference).position,result.position)
  }
})

test('clean, already-refined, opposite or mixed depth evidence never moves a baseline point',()=>{
  const clean=triangulateLandmark(observations({bias:0}),truth)
  assert.ok(clean&&!clean.biasSupported)
  assert.ok(distance(clean.position,truth)<1e-9)
  const already=triangulateLandmark(observations(),truth)
  assert.ok(already&&!already.biasSupported)
  const opposite=triangulateLandmark(observations(),referenceFor(-.04))
  assert.ok(opposite&&!opposite.biasSupported)
  const alternating=triangulateLandmark(observations({bias:[.04,-.04,.04,-.04]}),referenceFor(.04))
  assert.ok(alternating&&!alternating.biasSupported)
  assert.ok(distance(alternating.position,truth)<1e-9)
})

test('three independent translated views suffice but near repetitions and fake corrected-pose baselines do not',()=>{
  assert.ok(triangulateLandmark(observations().slice(0,3),referenceFor(.045))?.biasSupported)
  assert.equal(triangulateLandmark(observations().slice(0,2),referenceFor(.045)),null)
  const near=centers.map((_,i)=>[i*.04,0,0])
  assert.equal(triangulateLandmark(observations({cameras:near}),referenceFor(.045)),null)
  assert.equal(triangulateLandmark(observations({rawCameras:near}),referenceFor(.045)),null)
  assert.equal(triangulateLandmark(observations({cameras:near,rawCameras:centers}),referenceFor(.045)),null)
  const repeated=observations({cameras:[centers[0],centers[1],centers[1],centers[1]]})
  assert.equal(triangulateLandmark(repeated,referenceFor(.045)),null)
})

test('parallel rays, pure forward motion and a single dominant baseline are rejected',()=>{
  const parallel=observations().map(v=>({...v,yaw:0,local:[0,0,-4]}))
  assert.equal(triangulateLandmark(parallel,referenceFor(.045)),null)
  const forwardCameras=[[0,0,-.7],[0,0,0],[0,0,.7]]
  const forward=observations({cameras:forwardCameras,target:[0,0,-4]})
  assert.equal(triangulateLandmark(forward,[0,0,-4.045]),null)
  // Main span and angle are strong; removing the far camera leaves only a
  // 0.21m pair at 8m (<2°). That pair cannot independently predict depth.
  const dominant=observations({cameras:[[0,0,0],[.21,0,0],[1.6,0,0]],target:[0,0,-8]})
  assert.equal(triangulateLandmark(dominant,[0,0,-8.045]),null)
})

test('duplicated views never add support or conceal an incompatible ray or offset',()=>{
  const views=observations(),repeat={...views[1],camera:[...views[1].camera],rawCamera:[...views[1].rawCamera]}
  const verified=triangulateLandmark([...views,repeat,repeat],referenceFor(.045))
  assert.ok(verified?.biasSupported)
  assert.equal(verified.viewCount,6)
  assert.equal(verified.independentViews,4)
  assert.ok(distance(verified.position,truth)<1e-9)
  const badRay={...repeat,local:repeat.local.map((v,i)=>v+(i===0?.1:0))}
  assert.equal(triangulateLandmark([...views,badRay],referenceFor(.045)),null)
  const badRange={...repeat,local:repeat.local.map(v=>v*.985)}
  const conflicting=triangulateLandmark([...views,badRange],referenceFor(.045))
  assert.ok(conflicting&&!conflicting.biasSupported)
})

test('behind-camera, excessive correction/depth disagreement, malformed and unbounded input fail closed',()=>{
  const views=observations(),reference=referenceFor(.045)
  assert.equal(triangulateLandmark(views.map(v=>({...v,local:v.local.map(x=>-x)})),reference),null)
  assert.equal(triangulateLandmark(views,referenceFor(.10)),null)
  assert.equal(triangulateLandmark(observations({bias:.11}),reference),null)
  assert.equal(triangulateLandmark(views.map(v=>({...v,rawCamera:undefined})),reference),null)
  assert.equal(triangulateLandmark(views.map(v=>({...v,yaw:Infinity})),reference),null)
  assert.equal(triangulateLandmark(views.map(v=>({...v,local:[0,0,0]})),reference),null)
  assert.equal(triangulateLandmark(views,[NaN,1,-4]),null)
  assert.equal(triangulateLandmark(Array(17).fill(views[0]),reference),null)
})

test('small bearing noise retains a stable held-out fit for a coherent axial-depth bias',()=>{
  const views=observations({bias:[.047,.046,.046,.047]}).map((v,i)=>({
    ...v,local:v.local.map((x,j)=>x+(j===0?(i%2?1:-1)*.002*(i<2?1:.5):0))
  }))
  const reference=referenceFor(.045),fit=triangulateLandmark(views,reference)
  assert.ok(fit?.biasSupported)
  assert.ok(distance(fit.position,truth)<.006)
  assert.ok(fit.maxPerpendicular>0&&fit.leaveOneOutMax>0)
  assert.ok(fit.leaveOneOutMax<.015&&fit.heldOutMax<.01)
})
