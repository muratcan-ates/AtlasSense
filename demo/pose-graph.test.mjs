import test from 'node:test'
import assert from 'node:assert/strict'
import {PoseGraph} from './pose-graph.mjs'

const wrap=a=>Math.atan2(Math.sin(a),Math.cos(a))
const norm=a=>Math.hypot(...a)
const delta=(a,b)=>a.map((x,i)=>x-b[i])
const frame=(time,raw,rawYaw=0,position=raw,yaw=rawYaw)=>({time,raw,rawYaw,position,yaw})
function path(n=31){
  const graph=new PoseGraph(),truth=[]
  for(let i=0;i<n;i++){
    // Two distinct prior regions and a curved 3D trajectory, with gradual
    // raw position/orientation drift. Only the two end-loop samples are
    // later corroborated by landmark observations.
    const t=i/(n-1)
    const position=[2.5*Math.sin(t*Math.PI*2),.25*Math.sin(t*Math.PI),5*t]
    const yaw=wrap(2.95+.5*t)
    const raw=position.map((x,k)=>x+t*[.75,.12,-.35][k])
    const rawYaw=wrap(yaw+.16*t)
    truth.push({position,yaw})
    assert.ok(graph.observe(frame(i*750,raw,rawYaw)))
    if(i===3)assert.ok(graph.markPlace(1,i*750))
    if(i===10)assert.ok(graph.markPlace(2,i*750))
  }
  return {graph,truth}
}
function error(nodes,truth,key='position',angleKey='yaw'){
  const squared=nodes.map((p,i)=>norm(delta(p[key],truth[i].position))**2)
  const yawSquared=nodes.map((p,i)=>wrap(p[angleKey]-truth[i].yaw)**2)
  return [Math.sqrt(squared.reduce((a,b)=>a+b,0)/nodes.length),
    Math.sqrt(yawSquared.reduce((a,b)=>a+b,0)/nodes.length)]
}

test('graph optimizes relative raw odometry and two independent map-frame anchor factors',()=>{
  const {graph,truth}=path(),before=graph.snapshot()
  assert.equal(before.nodes.length,31)
  assert.equal(before.edges.length,30)
  assert.equal(before.nodes.find(n=>n.placeId===1).time,2250)
  const targets=[24,30].map((i,k)=>({time:i*750,...truth[i],placeId:k+1,archivedAt:[2250,7500][k]}))
  const token=graph.prepare(targets)
  assert.ok(token)
  assert.deepEqual(graph.snapshot(),before,'prepare is transactional')
  assert.ok(token.cost<token.initialCost)
  assert.ok(graph.commit(token))
  assert.equal(graph.commit(token),false)
  const after=graph.snapshot(),rawError=error(before.nodes,truth),graphError=error(after.nodes,truth)
  assert.ok(graphError[0]<rawError[0]*.55,JSON.stringify({graphError,rawError}))
  assert.ok(graphError[1]<rawError[1]*.55,JSON.stringify({graphError,rawError}))
  assert.deepEqual(after.nodes[0],before.nodes[0],'segment anchor is fixed')
  assert.notDeepEqual(after.nodes[12].position,before.nodes[12].position,'history is optimized, not only endpoint')
  assert.deepEqual(after.nodes.map(n=>n.raw),before.nodes.map(n=>n.raw))
  assert.deepEqual(after.edges,before.edges,'raw odometry is not edited')
  assert.equal(after.constraints.length,2)
  assert.deepEqual(after.constraints.map(c=>c.archivedNode),[3,10])
  assert.equal(graph.status.closures,1)
  assert.equal(graph.status.state,'optimized')
  for(const c of after.constraints){
    assert.ok(norm(delta(after.nodes[c.node].position,c.position))<.08)
    assert.ok(Math.abs(wrap(after.nodes[c.node].yaw-c.yaw))<Math.PI/120)
  }
})

test('missing camera evidence creates separate anchored segment, never a connecting edge',()=>{
  const g=new PoseGraph()
  for(const t of [0,750,1500])assert.ok(g.observe(frame(t,[0,0,t/1500])))
  g.interrupt()
  for(const t of [2250,3000,3750])assert.ok(g.observe(frame(t,[0,0,t/1500])))
  const s=g.snapshot()
  assert.equal(g.status.segments,2)
  assert.equal(s.edges.length,4)
  assert.equal(s.nodes[3].segment,1)
  assert.ok(s.edges.every(e=>s.nodes[e.from].segment===s.nodes[e.to].segment))
  assert.equal(g.close([{time:1500,position:[.1,0,1],yaw:0,placeId:1},
    {time:3750,position:[.1,0,2.5],yaw:0,placeId:2}]),false)
  assert.deepEqual(g.snapshot(),s)
  assert.ok(g.close([{time:3000,position:[.08,0,2],yaw:0,placeId:1},
    {time:3750,position:[.1,0,2.5],yaw:0,placeId:2}]))
  assert.deepEqual(g.snapshot().nodes.slice(0,4),s.nodes.slice(0,4))
})

test('rejects a long sample gap, a pose jump, invalid capture and replay timestamp',()=>{
  const g=new PoseGraph()
  assert.ok(g.observe(frame(0,[0,0,0])))
  assert.ok(g.observe(frame(3000,[0,0,.3])))
  assert.ok(g.observe(frame(3250,[4,0,.3])))
  assert.equal(g.observe(frame(3250,[4,0,.3])),false)
  assert.ok(g.observe(frame(3500,[4,0,.3])))
  assert.equal(g.observe(frame(3750,[NaN,0,0])),false)
  assert.ok(g.observe(frame(4000,[4,0,.3])))
  assert.equal(g.status.segments,5)
  assert.equal(g.status.edges,0)
})

test('inconsistent or excessive anchor targets leave every estimate and constraint intact',()=>{
  const g=new PoseGraph()
  for(let i=0;i<=5;i++)assert.ok(g.observe(frame(i*750,[0,0,i*.25])))
  const original=g.snapshot()
  const targets=[{time:3000,position:[1.5,0,1],yaw:0,placeId:1},
    {time:3750,position:[-1.5,0,1.25],yaw:0,placeId:2}]
  assert.equal(g.close(targets),false)
  assert.equal(g.status.state,'conflict')
  assert.deepEqual(g.snapshot(),original)
  assert.equal(g.close([{...targets[0],position:[2.1,0,1]},targets[1]]),false)
  assert.equal(g.close([targets[0],{...targets[1],placeId:1}]),false)
  assert.equal(g.close([targets[0],{...targets[1],yaw:1}]),false)
  assert.equal(g.close([targets[0]]),false)
  assert.deepEqual(g.snapshot(),original)
})

test('yaw seam uses wrapped relative angular measurements and anchor residuals',()=>{
  const g=new PoseGraph()
  const yaws=[3.10,3.13,-3.13,-3.09,-3.04,-2.98]
  yaws.forEach((yaw,i)=>assert.ok(g.observe(frame(i*750,[i*.1,0,0],yaw))))
  const s=g.snapshot()
  assert.ok(s.edges.every(e=>Math.abs(e.yaw)<.1))
  const c=[4,5].map((i,k)=>({time:i*750,position:[i*.1,0,0],yaw:wrap(yaws[i]-.02),placeId:k+1}))
  assert.ok(g.close(c))
  assert.ok(Math.abs(wrap(g.snapshot().nodes.at(-1).yaw-c.at(-1).yaw))<.005)
})

test('keyframe cadence and forced candidate capture keep bounded immutable observation data',()=>{
  const g=new PoseGraph(),p=[0,0,0]
  assert.ok(g.observe(frame(0,p)))
  p[0]=5
  assert.deepEqual(g.snapshot().nodes[0].raw,[0,0,0])
  assert.ok(g.observe(frame(250,[.01,0,0])))
  assert.equal(g.status.nodes,1)
  assert.ok(g.pin(250))
  assert.equal(g.status.nodes,2)
  assert.equal(g.pin(250),true)
  assert.equal(g.status.nodes,2)
  assert.ok(g.markPlace(1,250))
  assert.equal(g.markPlace(2,250),false)
  const s=g.snapshot()
  assert.ok(Object.isFrozen(s.nodes[0].raw))
  assert.ok(Object.isFrozen(s.nodes[0]))
  assert.ok(Object.isFrozen(s.edges[0].delta))
  assert.ok(Object.isFrozen(s.nodes))
  assert.ok(g.observe(frame(500,[.02,0,0])))
  assert.equal(g.pin(250),false)
  assert.equal(g.status.nodes,2)
  assert.ok(g.observe(frame(750,[.38,0,0])))
  assert.equal(g.status.nodes,3)
})

test('graph memory limit is fail-closed and all evidence disappears on reset',()=>{
  const g=new PoseGraph()
  for(let i=0;i<120;i++)assert.ok(g.observe(frame(i*750,[i*.01,0,0])))
  assert.equal(g.status.nodes,120)
  assert.equal(g.observe(frame(120*750,[1.2,0,0])),false)
  assert.equal(g.status.state,'full')
  assert.equal(g.status.nodes,120)
  assert.equal(g.close([{time:118*750,position:[1.18,0,0],yaw:0,placeId:1},
    {time:120*750,position:[1.2,0,0],yaw:0,placeId:2}]),false)
  assert.equal(g.status.closures,0)
  g.clear()
  assert.deepEqual(g.snapshot(),{nodes:[],edges:[],constraints:[]})
  assert.equal(g.status.segments,0)
  assert.ok(g.observe(frame(0,[0,0,0])))
  assert.equal(g.status.nodes,1)
})

test('new capture invalidates an uncommitted optimization token',()=>{
  const {graph,truth}=path()
  const targets=[24,30].map((i,k)=>({time:i*750,...truth[i],placeId:k+1}))
  const token=graph.prepare(targets)
  assert.ok(token)
  assert.ok(graph.observe(frame(30*750+100,[.8,.12,4.65],-2.65)))
  assert.equal(graph.commit(token),false)
  assert.equal(graph.status.closures,0)
  assert.equal(graph.status.constraints,0)
})

test('later graph closure retains earlier accepted factors and optimizes only within its segment',()=>{
  const g=new PoseGraph()
  for(let i=0;i<=10;i++)assert.ok(g.observe(frame(i*750,[i*.1,0,0])))
  assert.ok(g.close([{time:8*750,position:[.7,0,0],yaw:0,placeId:1},
    {time:10*750,position:[.9,0,0],yaw:0,placeId:2}]))
  const first=g.snapshot()
  for(let i=11;i<=20;i++)assert.ok(g.observe(frame(i*750,[i*.1,0,0],0,[i*.1-.1,0,0],0)))
  assert.ok(g.close([{time:18*750,position:[1.6,0,0],yaw:0,placeId:1},
    {time:20*750,position:[1.8,0,0],yaw:0,placeId:2}]))
  const second=g.snapshot()
  assert.deepEqual(second.constraints.slice(0,2),first.constraints)
  assert.equal(second.constraints.length,4)
  assert.equal(g.status.closures,2)
  assert.ok(second.constraints.every(c=>norm(delta(second.nodes[c.node].position,c.position))<.08))
})

test('archive topology cannot claim a missing or mismatched learning capture',()=>{
  const {graph,truth}=path()
  const original=graph.snapshot()
  const targets=[24,30].map((i,k)=>({time:i*750,...truth[i],placeId:k+1,archivedAt:[2250,7500][k]}))
  assert.equal(graph.close([{...targets[0],archivedAt:7500},targets[1]]),false)
  assert.deepEqual(graph.snapshot(),original)
  assert.ok(graph.close(targets))
})
