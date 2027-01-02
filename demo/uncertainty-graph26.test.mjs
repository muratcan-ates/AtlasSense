import test from 'node:test'
import assert from 'node:assert/strict'
import {PoseGraph} from './pose-graph.mjs'
import {yawPoint} from './yaw-transform.mjs'

const world=[[1,.8,-3],[2,1.5,-3],[-.5,.9,-4],[-1,1.8,-5]]
const rms=(points,truth)=>Math.sqrt(points.reduce((n,p,i)=>
  n+Math.hypot(...p.map((v,k)=>v-truth[i][k]))**2,0)/points.length)
function fixture({bias=.075,drift=.04,sigma=null,n=12}={}){
  const graph=new PoseGraph(),truth=[],observations=[]
  const landmarks=world.map((xyz,i)=>({id:'l'+i,label:i%2?'entrance':'storefront',xyz:[...xyz]}))
  for(let i=0;i<=n;i++){
    const p=[Math.sin(i/12)*1.1,0,-i*.11],yaw=.16*i/12
    const raw=p.map((v,k)=>v+(k===0?drift*i/12:0))
    truth.push({position:p,yaw,raw})
    assert.ok(graph.observe({time:i*750,raw,position:raw,rawYaw:yaw,yaw}))
    for(let j=0;j<landmarks.length;j++){
      // Every other synthetic frame has directional depth error. Independent
      // test truth supplies sigma labels here; live heuristics are not oracle.
      const q=world[j].map((v,k)=>v-p[k]+(k===0&&i%2===1?bias:0))
      const local=yawPoint(q,-yaw)
      observations.push({time:i*750,landmarkId:'l'+j,local,sigma:sigma?.(i,j)??(i%2===1?.1:.02)})
    }
  }
  return {graph,truth,joint:{landmarks,observations,uncertaintyAware:true},
    targets:[8,12].map((i,k)=>({time:i*750,position:truth[i].position,yaw:truth[i].yaw,placeId:k+1}))}
}
function errors(f){
  const s=f.graph.snapshot()
  return {camera:rms(s.nodes.map(n=>n.position),f.truth.map(t=>t.position)),
    landmarks:rms(s.landmarks.map(l=>l.position),world)}
}

test('quality-aware weighting reduces influence of noisy observations in a controlled oracle-quality fixture',()=>{
  const a=fixture(),b=fixture()
  assert.ok(a.graph.close(a.targets,{...a.joint,uncertaintyAware:false}))
  const before=b.graph.snapshot(),token=b.graph.prepare(b.targets,b.joint)
  assert.ok(token)
  assert.deepEqual(b.graph.snapshot(),before)
  assert.ok(token.joint.cost<=token.joint.initialCost)
  assert.equal(token.joint.uncertaintyAware,true)
  assert.ok(token.joint.downweightedObservations>0)
  assert.ok(token.joint.weightedResidualRMSE<token.joint.residualRMSE)
  assert.ok(b.graph.commit(token))
  const uniform=errors(a),weighted=errors(b)
  assert.ok(weighted.camera<uniform.camera*.8,{uniform,weighted})
  assert.ok(weighted.landmarks<uniform.landmarks*.8,{uniform,weighted})
  assert.ok(b.graph.snapshot().landmarkObservations.every(f=>Number.isFinite(f.sigma)&&Object.isFrozen(f)))
  assert.ok(b.graph.snapshot().landmarks.every(l=>l.uncertainty.confidence>0&&l.uncertainty.confidence<=1&&Object.isFrozen(l.uncertainty)))
})
test('uncertainty index reflects measurement quality and remains a bounded local evidence proxy',()=>{
  const f=fixture({bias:0,drift:0,sigma:(i,j)=>j===0?.015:.12})
  assert.ok(f.graph.close(f.targets,f.joint))
  const [strong,weak]=f.graph.snapshot().landmarks
  assert.ok(strong.uncertainty.estimatedSigma<weak.uncertainty.estimatedSigma)
  assert.ok(strong.uncertainty.confidence>weak.uncertainty.confidence)
  assert.ok(strong.uncertainty.estimatedSigma>=.015)
  assert.equal(strong.uncertainty.effectiveSupport,strong.observations)
  assert.ok(Math.abs(f.graph.status.joint.minLandmarkEvidence-weak.uncertainty.confidence)<1e-12)
})
test('Huber downweighting is observable but does not waive the maximum raw factor residual',()=>{
  const f=fixture({bias:0,drift:0,sigma:()=>.015})
  f.joint.observations[1].local[0]+=.065
  assert.ok(f.graph.close(f.targets,f.joint))
  assert.ok(f.graph.status.joint.robustDownweightedObservations>0)
  const bad=fixture(),before=bad.graph.snapshot()
  bad.joint.observations[1].local[0]+=.5
  bad.joint.observations[1].sigma=.12
  assert.equal(bad.graph.close(bad.targets,bad.joint),false)
  assert.deepEqual(bad.graph.snapshot(),before)
  assert.equal(bad.graph.status.closures,0)
})
test('uncertainty opt-in refuses incomplete, unbounded and contradictory sigma; disabled path stays legacy',()=>{
  const f=fixture(),before=f.graph.snapshot()
  for(const value of [undefined,NaN,Infinity,-.03,.014999,.120001,'0.02',null]){
    const bad=structuredClone(f.joint);bad.observations[0].sigma=value
    assert.equal(f.graph.close(f.targets,bad),false)
  }
  const bad=structuredClone(f.joint)
  bad.observations.push({...bad.observations[0],sigma:.04})
  assert.equal(f.graph.close(f.targets,bad),false)
  assert.deepEqual(f.graph.snapshot(),before)
  const a=fixture(),b=fixture(),old={...a.joint};delete old.uncertaintyAware
  assert.ok(a.graph.close(a.targets,old))
  assert.ok(b.graph.close(b.targets,{...b.joint,uncertaintyAware:false}))
  assert.deepEqual(a.graph.snapshot(),b.graph.snapshot())
  assert.deepEqual(a.graph.status,b.graph.status)
  assert.equal(a.graph.status.joint.uncertaintyAware,undefined)
  assert.ok(a.graph.snapshot().landmarkObservations.every(f=>!Object.hasOwn(f,'sigma')))
})
test('accepted sigma and weighting mode are immutable within a segment; reset clears uncertainty',()=>{
  const first=fixture({bias:0}),long=fixture({bias:0,n:16})
  assert.ok(first.graph.close(first.targets,first.joint))
  const old=first.graph.snapshot()
  for(const n of long.graph.snapshot().nodes.slice(13)){
    assert.ok(first.graph.observe({time:n.time,raw:n.raw,position:n.position,rawYaw:n.rawYaw,yaw:n.yaw}))
  }
  const next=[14,16].map((i,k)=>({time:750*i,position:long.truth[i].position,yaw:long.truth[i].yaw,placeId:k+1}))
  const before=first.graph.snapshot()
  const edit=structuredClone(long.joint);edit.observations[0].sigma=.03
  assert.equal(first.graph.close(next,edit),false)
  assert.equal(first.graph.close(next,{...long.joint,uncertaintyAware:false}),false)
  assert.deepEqual(first.graph.snapshot(),before)
  assert.ok(first.graph.close(next,long.joint))
  assert.deepEqual(first.graph.snapshot().landmarkObservations.slice(0,old.landmarkObservations.length),old.landmarkObservations)
  first.graph.clear()
  assert.equal(first.graph.status.joint,undefined)
  assert.deepEqual(first.graph.snapshot(),{nodes:[],edges:[],constraints:[]})
})
