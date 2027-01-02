import test from 'node:test'
import assert from 'node:assert/strict'
import {PoseGraph} from './pose-graph.mjs'
import {yawPoint} from './yaw-transform.mjs'

const world=[[-.7,.8,-3],[.65,1.3,-3.3],[-1.2,.6,-4],[1.3,1.7,-4.1]]
const delta=(a,b)=>a.map((v,k)=>v-b[k])
const norm=v=>Math.hypot(...v)
const error=(points)=>Math.sqrt(points.reduce((sum,p,i)=>sum+norm(delta(p,world[i]))**2,0)/points.length)
// Rays are directionally exact in this fixture; range bias is synthetic and
// known to the test, not supplied directly to the solver. Capture centers
// translate by .4 m between normal packets, or stay put in the rotation case.
function fixture({bias=.045,candidateBias=bias,candidateSigma=.04,rawDistortion=0,rotationOnly=false,normal=[0,2,4,6],returns=[8,12],n=12}={}){
  const graph=new PoseGraph(),poses=[],observations=[]
  const position=i=>[rotationOnly?-.8:-.8+i*.2,0,0]
  const yaw=i=>-.12+i*.02
  const from=(xyz,i)=>{
    const relative=delta(xyz,position(i))
    const offset=returns.includes(i)?candidateBias:bias
    const scaled=relative.map(v=>v*(1+offset/norm(relative)))
    return yawPoint(scaled,-yaw(i))
  }
  for(let i=0;i<=n;i++){
    const actual=position(i),raw=actual.map((v,k)=>v+(k===0?rawDistortion*Math.sin(i*Math.PI/12):0)),angle=yaw(i)
    poses.push({time:i*750,raw,position:raw,rawYaw:angle,yaw:angle})
    assert.ok(graph.observe(poses.at(-1)))
    if(normal.includes(i)||returns.includes(i))for(const [j,p] of world.entries())observations.push({
      time:i*750,landmarkId:'L'+j,local:from(p,i),sigma:returns.includes(i)?candidateSigma:.04,kind:returns.includes(i)?'candidate':'normal'
    })
  }
  const landmarks=world.map((p,i)=>({id:'L'+i,label:i%2?'entrance':'storefront',xyz:yawPoint(from(p,0),yaw(0),position(0))}))
  const targets=returns.map((i,k)=>({time:i*750,position:position(i),yaw:yaw(i),placeId:k+1}))
  return {graph,joint:{landmarks,observations,uncertaintyAware:true,multiviewAware:true},targets,poses}
}
const depthOnly=joint=>({...joint,multiviewAware:false})

test('translated pre-return views refine coherent depth bias while preserving accepted camera graph and depth cost',()=>{
  const a=fixture(),b=fixture(),before=b.graph.snapshot()
  assert.ok(a.graph.close(a.targets,depthOnly(a.joint)))
  const token=b.graph.prepare(b.targets,b.joint)
  assert.ok(token)
  assert.deepEqual(b.graph.snapshot(),before)
  assert.ok(b.graph.commit(token))
  assert.equal(b.graph.commit(token),false)
  const old=a.graph.snapshot(),after=b.graph.snapshot(),mv=b.graph.status.joint.multiview
  assert.deepEqual(after.nodes,old.nodes)
  assert.deepEqual(after.edges,old.edges)
  assert.deepEqual(after.constraints,old.constraints)
  assert.deepEqual(after.landmarks.map(l=>l.depthPosition),old.landmarks.map(l=>l.position))
  assert.equal(mv.refinedLandmarks,4)
  assert.equal(mv.geometricallySupported,4)
  assert.ok(mv.maxAppliedShift<=.06000001)
  assert.ok(error(after.landmarks.map(l=>l.position))<.6*error(old.landmarks.map(l=>l.position)),{mv})
  assert.equal(mv.depthCost,a.graph.status.joint.cost)
  assert.equal(b.graph.status.joint.cost,a.graph.status.joint.cost)
  assert.ok(mv.refinedDepthCost>=mv.depthCost,'separate objective; cannot claim depth cost decreased')
  assert.equal(b.graph.status.joint.residualRMSE,mv.refinedResidualRMSE)
  for(const l of after.landmarks){
    assert.ok(l.multiview.applied&&l.multiview.biasSupported&&l.multiview.normalViews===4)
    // The first normal node anchors the segment, so exact raw relative
    // positions recover exact rays even though the depth-conditioned fit
    // has absorbed some coherent bias into the camera path.
    assert.ok(norm(delta(l.multiview.triangulatedPosition,world[Number(l.id.slice(1))]))<1e-8)
    assert.ok(l.multiview.maxRawPoseDisagreement>1e-4)
    assert.ok(Object.isFrozen(l.depthPosition)&&Object.isFrozen(l.multiview)&&Object.isFrozen(l.multiview.triangulatedPosition))
    assert.ok(norm(delta(l.position,l.observedPosition))<=.35)
    for(const o of after.landmarkObservations.filter(f=>f.landmarkId===l.id)){
      const p=after.nodes[o.node]
      assert.ok(norm(delta(yawPoint(o.local,p.yaw,p.position),l.position))<=.10)
      assert.ok(Object.isFrozen(o))
    }
  }
})

test('pure rotation, insufficient normal samples and clean range retain depth-only position',()=>{
  for(const options of [{rotationOnly:true},{normal:[0,4]},{normal:[]},{bias:0}]){
    const a=fixture(options),b=fixture(options)
    assert.ok(a.graph.close(a.targets,depthOnly(a.joint)))
    assert.ok(b.graph.close(b.targets,b.joint))
    assert.equal(b.graph.status.joint.multiview.refinedLandmarks,0)
    assert.deepEqual(a.graph.snapshot().nodes,b.graph.snapshot().nodes)
    assert.deepEqual(a.graph.snapshot().landmarks.map(l=>l.position),b.graph.snapshot().landmarks.map(l=>l.position))
  }
})

test('inconsistent bearings fall back; corrupt depth still rejects the entire transaction',()=>{
  const f=fixture()
  f.joint.observations.find(o=>o.landmarkId==='L0'&&o.time===1500).local[0]+=.06
  assert.ok(f.graph.close(f.targets,f.joint))
  const l=f.graph.snapshot().landmarks[0]
  assert.equal(l.multiview.applied,false)
  assert.deepEqual(l.position,l.depthPosition)
  const bad=fixture(),before=bad.graph.snapshot()
  bad.joint.observations[0].local[0]+=.4
  assert.equal(bad.graph.close(bad.targets,bad.joint),false)
  assert.deepEqual(bad.graph.snapshot(),before)
  assert.equal(bad.graph.status.closures,0)
})

test('valid bearing correction is withheld when it would violate the original depth residual bound',()=>{
  const f=fixture({candidateBias:.13,candidateSigma:.12})
  assert.ok(f.graph.close(f.targets,f.joint))
  const rejected=f.graph.snapshot().landmarks.filter(l=>l.multiview.reason==='factor-bound')
  assert.ok(rejected.length>0,JSON.stringify(f.graph.snapshot().landmarks.map(l=>l.multiview)))
  for(const l of rejected)assert.deepEqual(l.position,l.depthPosition)
})

test('long normal passes and disagreement with the raw relative trajectory withhold refinement',()=>{
  for(const [options,reason] of [[{normal:[0,2,6,11]},'view-span-limit'],[{rawDistortion:.14},'raw-solved-disagreement']]){
    const f=fixture(options)
    assert.ok(f.graph.close(f.targets,f.joint))
    assert.ok(f.graph.snapshot().landmarks.every(l=>!l.multiview.applied&&l.multiview.reason===reason))
  }
})

test('kind must match verified-return timestamps; missing provenance, disabled uncertainty, and edited factors reject',()=>{
  const f=fixture(),before=f.graph.snapshot()
  for(const kind of ['candidate',undefined,'unknown']){
    const joint=structuredClone(f.joint);joint.observations[0].kind=kind
    assert.equal(f.graph.close(f.targets,joint),false)
    assert.deepEqual(f.graph.snapshot(),before)
  }
  const bad=structuredClone(f.joint)
  bad.observations.at(-1).kind='normal'
  assert.equal(f.graph.close(f.targets,bad),false)
  assert.equal(f.graph.close(f.targets,{...f.joint,uncertaintyAware:false}),false)
  assert.deepEqual(f.graph.snapshot(),before)
  assert.ok(f.graph.close(f.targets,f.joint))
  const first=f.graph.snapshot(),next=fixture({returns:[8,12,14,16],n:16})
  for(const pose of next.poses.slice(13))assert.ok(f.graph.observe(pose))
  const newTargets=next.targets.slice(2)
  const stale=structuredClone(next.joint);stale.observations[0].kind='candidate'
  const pre=f.graph.snapshot()
  assert.equal(f.graph.close(newTargets,stale),false)
  assert.equal(f.graph.close(newTargets,depthOnly(next.joint)),false)
  assert.deepEqual(f.graph.snapshot(),pre)
  assert.ok(f.graph.close(newTargets,next.joint))
  assert.deepEqual(f.graph.snapshot().landmarkObservations.slice(0,first.landmarkObservations.length),first.landmarkObservations)
})

test('a subsequent closure uses only the depth-fit seed and does not turn postprocessing into a graph factor',()=>{
  const a=fixture(),b=fixture()
  assert.ok(a.graph.close(a.targets,depthOnly(a.joint)))
  assert.ok(b.graph.close(b.targets,b.joint))
  const next=fixture({returns:[8,12,14,16],n:16})
  for(const p of next.poses.slice(13)){
    assert.ok(a.graph.observe(p));assert.ok(b.graph.observe(p))
  }
  const targets=next.targets.slice(2)
  assert.ok(a.graph.close(targets,depthOnly(next.joint)))
  assert.ok(b.graph.close(targets,next.joint))
  const old=a.graph.snapshot(),after=b.graph.snapshot()
  assert.deepEqual(old.nodes,after.nodes)
  assert.deepEqual(old.landmarks.map(l=>l.position),after.landmarks.map(l=>l.depthPosition))
  assert.equal(a.graph.status.joint.cost,b.graph.status.joint.cost)
  b.graph.clear()
  assert.deepEqual(b.graph.snapshot(),{nodes:[],edges:[],constraints:[]})
  assert.equal(b.graph.status.joint,undefined)
})
