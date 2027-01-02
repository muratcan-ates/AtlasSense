import test from 'node:test'
import assert from 'node:assert/strict'
import {PoseGraph} from './pose-graph.mjs'
import {yawPoint} from './yaw-transform.mjs'

const wrap=a=>Math.atan2(Math.sin(a),Math.cos(a))
const distance=(a,b)=>Math.hypot(...a.map((v,i)=>v-b[i]))
const rmse=values=>Math.sqrt(values.reduce((s,v)=>s+v*v,0)/values.length)
function route(n=31){
  const graph=new PoseGraph(),truth=[]
  for(let i=0;i<n;i++){
    const t=i/30
    const position=[1.8*Math.sin(t*Math.PI),.2*Math.sin(t*Math.PI),4*t]
    const yaw=wrap(3+.35*t)
    const raw=position.map((v,k)=>v+t*[.52,.10,-.28][k])
    truth.push({position,yaw})
    assert.ok(graph.observe({time:i*750,raw,rawYaw:wrap(yaw+.11*t),
      position:raw,yaw:wrap(yaw+.11*t)}))
    if(i===3)assert.ok(graph.markPlace(1,i*750))
    if(i===10)assert.ok(graph.markPlace(2,i*750))
  }
  return {graph,truth}
}
const landmarkTruth=[
  [-1.0,.8,1.3],[.2,1.7,1.5],[1.8,.5,1.7],[3,1.2,2.6],
  [-1.2,.9,4.0],[.2,1.8,4.8],[1.7,.6,5.0],[2.8,1.3,4.4]
]
function targets(truth,a=24,b=30){
  return [a,b].map((i,k)=>({time:i*750,...truth[i],placeId:k+1,archivedAt:[2250,7500][k]}))
}
function bundle(truth,extra=false){
  const landmarks=landmarkTruth.map((xyz,i)=>({id:'L'+i,label:i%2?'storefront':'entrance',
    xyz:xyz.map((v,k)=>v+.055*Math.sin(i*1.7+k*2.3+.8))}))
  const observations=[]
  for(let j=0;j<landmarks.length;j++){
    const indices=j<4?[0,3,8,14,18,24]:[4,10,15,20,26,30]
    if(extra)indices.push(j<4?36:40)
    for(const i of indices){
      const {position,yaw}=truth[i]
      const local=yawPoint(landmarkTruth[j].map((v,k)=>v-position[k]),-yaw)
        .map((v,k)=>v+.004*Math.sin(i*1.31+j*.73+k))
      observations.push({time:i*750,landmarkId:'L'+j,local})
    }
  }
  return {landmarks,observations}
}

test('joint optimization improves camera history and static 3D landmark estimates together',()=>{
  const {graph,truth}=route(),before=graph.snapshot(),joint=bundle(truth)
  const poseOnly=route().graph;assert.ok(poseOnly.close(targets(truth)))
  const token=graph.prepare(targets(truth),joint)
  assert.ok(token,'valid same-segment landmark factors')
  assert.deepEqual(graph.snapshot(),before)
  assert.ok(Object.isFrozen(token.latestPose.position))
  assert.ok(token.joint.cost<token.joint.initialCost)
  assert.ok(graph.commit(token))
  assert.equal(graph.commit(token),false)
  const after=graph.snapshot()
  assert.equal(after.landmarks.length,8)
  assert.equal(after.landmarkObservations.length,48)
  assert.equal(graph.status.joint.landmarks,8)
  assert.equal(graph.status.joint.observations,48)
  const cameraError=rmse(after.nodes.map((n,i)=>distance(n.position,truth[i].position)))
  const cameraBefore=rmse(before.nodes.map((n,i)=>distance(n.position,truth[i].position)))
  const cameraLegacy=rmse(poseOnly.snapshot().nodes.map((n,i)=>distance(n.position,truth[i].position)))
  const objectInitial=rmse(joint.landmarks.map((l,i)=>distance(l.xyz,landmarkTruth[i])))
  const objectFinal=rmse(after.landmarks.map((l,i)=>distance(l.position,landmarkTruth[i])))
  assert.ok(cameraError<cameraBefore*.5,{cameraError,cameraBefore,cameraLegacy})
  assert.ok(cameraError<cameraLegacy,{cameraError,cameraLegacy})
  assert.ok(objectFinal<objectInitial,{objectFinal,objectInitial})
  assert.deepEqual(after.nodes[0],before.nodes[0])
  assert.deepEqual(after.edges,before.edges)
  assert.ok(after.landmarks.every(l=>Object.isFrozen(l)&&Object.isFrozen(l.position)&&Object.isFrozen(l.observedPosition)))
  assert.ok(after.landmarkObservations.every(f=>Object.isFrozen(f)&&Object.isFrozen(f.local)))
  assert.ok(graph.status.joint.residualRMSE<graph.status.joint.initialResidualRMSE)
  assert.deepEqual(token.latestPose.position,after.nodes.at(-1).position)
  assert.equal(token.latestPose.yaw,after.nodes.at(-1).yaw)
})

test('wrong measurements, moving objects and missing second region reject the whole transaction',()=>{
  const {graph,truth}=route(),before=graph.snapshot(),joint=bundle(truth)
  const bad=structuredClone(joint)
  bad.observations.at(-1).local[0]+=1
  assert.equal(graph.close(targets(truth),bad),false)
  const moving=structuredClone(joint);moving.landmarks[0].label='cone'
  assert.equal(graph.close(targets(truth),moving),false)
  assert.equal(graph.close(targets(truth),{...joint,observations:joint.observations.filter(f=>f.time!==30*750)}),false)
  const unknown=structuredClone(joint);unknown.observations.at(-1).landmarkId='unknown'
  assert.equal(graph.close(targets(truth),unknown),false)
  const stale=structuredClone(joint);stale.observations.at(-1).time=31*750
  assert.equal(graph.close(targets(truth),stale),false)
  const duplicate=structuredClone(joint)
  duplicate.observations.push({...duplicate.observations[0],local:[0,0,0]})
  assert.equal(graph.close(targets(truth),duplicate),false)
  assert.deepEqual(graph.snapshot(),before)
  assert.equal(graph.status.closures,0)
  assert.equal(graph.status.joint,undefined)
})

test('repeated joint closure retains exact previous static factors and priors; rejects edits or omission',()=>{
  const {graph,truth}=route(41),joint=bundle(truth,true)
  // Recreate initial closure at its actual latest capture.
  const firstRoute=route(),g=firstRoute.graph
  assert.ok(g.close(targets(firstRoute.truth),bundle(firstRoute.truth)))
  const first=g.snapshot()
  for(const n of graph.snapshot().nodes.slice(31))assert.ok(g.observe({time:n.time,raw:n.raw,rawYaw:n.rawYaw,
    position:n.observedPosition,yaw:n.observedYaw}))
  const secondTargets=targets(truth,36,40)
  const bad=structuredClone(joint);bad.landmarks[0].xyz[0]+=.01
  const before=g.snapshot()
  assert.equal(g.close(secondTargets,bad),false)
  assert.equal(g.close(secondTargets),false)
  assert.deepEqual(g.snapshot(),before)
  assert.ok(g.close(secondTargets,joint))
  const second=g.snapshot()
  assert.deepEqual(second.constraints.slice(0,2),first.constraints)
  assert.deepEqual(second.landmarkObservations.slice(0,48),first.landmarkObservations)
  assert.equal(second.landmarkObservations.length,56)
  assert.equal(second.landmarks.length,8)
  assert.deepEqual(second.landmarks.map(l=>l.observedPosition),first.landmarks.map(l=>l.observedPosition))
  assert.equal(g.status.closures,2)
})

test('invalidated token and cross-segment factors cannot edit accepted graph; clear deletes static evidence',()=>{
  const {graph,truth}=route(),joint=bundle(truth),token=graph.prepare(targets(truth),joint)
  assert.ok(token)
  graph.interrupt()
  for(let i=31;i<36;i++)assert.ok(graph.observe({time:i*750,raw:[0,0,i*.1],rawYaw:0,
    position:[0,0,i*.1],yaw:0}))
  assert.equal(graph.commit(token),false)
  const before=graph.snapshot(),newTargets=[34,35].map((i,k)=>({time:i*750,position:[0,0,i*.1],yaw:0,placeId:k+1}))
  assert.equal(graph.close(newTargets,joint),false)
  assert.deepEqual(graph.snapshot(),before)
  graph.clear()
  assert.deepEqual(graph.snapshot(),{nodes:[],edges:[],constraints:[]})
  assert.equal(graph.status.joint,undefined)
})

test('identical factor repeats do not add support or mutable storage and legacy null opt-out matches',()=>{
  const {graph,truth}=route(),joint=bundle(truth)
  joint.observations.push({...joint.observations[0],local:[...joint.observations[0].local]})
  assert.ok(graph.close(targets(truth),joint))
  assert.equal(graph.snapshot().landmarkObservations.length,48)
  joint.landmarks[0].xyz[0]=100
  joint.observations[0].local[0]=100
  assert.notEqual(graph.snapshot().landmarks[0].observedPosition[0],100)
  assert.notEqual(graph.snapshot().landmarkObservations[0].local[0],100)
  const a=route(),b=route()
  assert.ok(a.graph.close(targets(a.truth)))
  assert.ok(b.graph.close(targets(b.truth),null))
  assert.deepEqual(a.graph.snapshot(),b.graph.snapshot())
  assert.deepEqual(a.graph.status,b.graph.status)
})
