import {test} from 'node:test'
import assert from 'node:assert/strict'
import {RouteGate} from './route-gate.mjs'
import {yawPoint} from './yaw-transform.mjs'

const rad=x=>x*Math.PI/180
const three=x=>[x,0,0]
const refs=x=>[
  {label:'entrance',xyz:[x-1.2,.3,-2.4]},
  {label:'entrance',xyz:[x+1.2,.9,-2.6]},
  {label:'storefront',xyz:[x-1.1,.6,-3.5]},
  {label:'storefront',xyz:[x+1.4,1.2,-3.6]}]
const proposal=(placeId,time,extra={})=>({
  placeId,time,yaw:rad(5),offset:[.75,.01,.1],support:4,
  anchors:refs((placeId-1)*6),...extra})
const travel=(g,ta,tb,xa,xb)=>{
  for(let t=ta+250;t<=tb;t+=250){
    const x=xa+(xb-xa)*(t-ta)/(tb-ta)
    assert.equal(g.observe(t,three(x)),true)
  }
}
const train=()=>{
  const g=new RouteGate()
  assert.equal(g.observe(0,three(0)),true)
  assert.equal(g.archive(1,0),true)
  travel(g,0,3000,0,6)
  assert.equal(g.archive(2,3000),true)
  travel(g,3000,6000,6,0)
  return g
}
const first=(g,t=6000)=>g.review(proposal(1,t),three(0),rad(15))
const second=(g,t=9000,extras={})=>g.review(proposal(2,t,extras),three(6),rad(-179))

test('two distinct older regions connected by a continuous route support an atomic pair',()=>{
  const g=train()
  assert.equal(first(g).state,'pending')
  assert.equal(g.pending,true)
  assert.equal(g.status.support,1)
  assert.equal(g.accept(),false)
  travel(g,6000,9000,0,6)
  const ready=second(g)
  assert.equal(ready.state,'ready')
  assert.equal(g.status.support,2)
  assert.deepEqual(ready.constraints.map(c=>[c.placeId,c.archivedAt,c.time]),[[1,0,6000],[2,3000,9000]])
  assert.deepEqual(ready.constraints[0].position,yawPoint(three(0),rad(5),[.75,.01,.1]))
  assert.deepEqual(ready.constraints[1].position,yawPoint(three(6),rad(5),[.75,.01,.1]))
  assert.ok(Math.abs(ready.constraints[1].yaw-rad(-174))<1e-9)
  assert.ok(Object.isFrozen(ready.constraints)&&Object.isFrozen(ready.constraints[0].position))
  assert.equal(g.accept(),true)
  assert.equal(g.status.confirmed,1)
  assert.equal(g.pending,false)
  assert.equal(g.accept(),false)
})

test('single indistinguishable place and repeated attempts cannot supply second vote',()=>{
  const g=train()
  first(g)
  for(let t=6250;t<=8500;t+=250){
    assert.equal(g.observe(t,three(0)),true)
    assert.equal(first(g,t).state,'pending')
  }
  assert.equal(g.status.support,1)
  assert.equal(g.status.confirmed,0)
  assert.equal(g.accept(),false)
})

test('same-ID repetitions do not replace first constraint or extend the deadline',()=>{
  const g=train()
  first(g)
  assert.equal(g.observe(6250,three(.01)),true)
  const repeated=g.review(proposal(1,6250,{offset:[.76,.01,.1]}),three(.01),rad(14))
  assert.equal(repeated.state,'pending')
  travel(g,6250,9250,.01,6)
  const ready=second(g,9250)
  assert.equal(ready.state,'ready')
  assert.equal(ready.constraints[0].time,6000)
  assert.deepEqual(ready.constraints[0].position,[.75,.01,.1])
  g.reject()
  assert.equal(g.accept(),false)
  assert.equal(g.status.confirmed,0)
})

test('two transform models must agree at both cameras, not just one origin',()=>{
  for(const changes of [{offset:[.98,.01,.1]},{yaw:rad(6.1)}]){
    const g=train();first(g);travel(g,6000,9000,0,6)
    assert.deepEqual(second(g,9000,changes),{state:'conflict',reason:'transform-disagreement'})
    assert.equal(g.pending,false)
    assert.equal(g.accept(),false)
  }
  // Yaw is inside the one-degree tolerance but disagreement at the second
  // camera, away from the origin, exceeds the positional tolerance.
  const g=train();first(g);travel(g,6000,10000,0,12)
  const mismatch=g.review(proposal(2,10000,{yaw:rad(5.9)}),three(12),0)
  assert.equal(mismatch.reason,'transform-disagreement')
})

test('different place IDs with insufficient travel or overlapping geometry are not independent',()=>{
  const g=train();first(g)
  travel(g,6000,6750,0,1.5)
  assert.equal(g.review(proposal(2,6750),three(1.5),0).reason,'insufficient-travel')
  const h=train();first(h);travel(h,6000,9000,0,6)
  assert.equal(second(h,9000,{anchors:refs(0)}).reason,'overlapping-anchors')
})

test('new archives cannot be learned during a pending vote',()=>{
  const g=train();first(g);travel(g,6000,9000,0,6)
  assert.equal(g.archive(3,9000),false)
  assert.equal(g.review(proposal(3,9000),three(6),0).reason,'invalid-proposal')
  assert.equal(g.pending,false)
})

test('interruption and time gaps cannot join previously collected route proof',()=>{
  for(const reason of ['interrupt','gap','jump']){
    const g=train();first(g)
    if(reason==='interrupt'){
      g.interrupt()
      assert.equal(g.observe(6250,three(6)),true)
      assert.equal(second(g,6250).state,'pending')
    }else{
      const t=reason==='gap'?8000:6250
      assert.equal(g.observe(t,three(6)),false)
      assert.equal(second(g,t).state,'conflict')
      assert.equal(g.observe(t+250,three(6)),true)
      assert.equal(second(g,t+250).state,'pending')
    }
    assert.equal(g.accept(),false)
    assert.equal(g.status.confirmed,0)
  }
})

test('deadline remains tied to the original first-place vote',()=>{
  const g=train();first(g)
  for(let t=6250;t<=66000;t+=250){
    assert.equal(g.observe(t,three(0)),true)
    assert.equal(first(g,t).state,'pending')
  }
  assert.equal(g.observe(66250,three(0)),false)
  assert.equal(g.status.reason,'expired')
  assert.equal(g.pending,false)
  assert.equal(g.accept(),false)
})

test('invalid or stale capture and repeated proposal timestamp are rejected',()=>{
  const g=train()
  assert.equal(first(g).state,'pending')
  assert.equal(first(g).state,'conflict')
  assert.equal(g.observe(6000,three(0)),false)
  assert.equal(g.observe(6250,[NaN,0,0]),false)
  assert.equal(g.observe(6250,three(0)),false)
  assert.equal(g.observe(6500,three(0)),true)
  assert.equal(g.review(proposal(1,6500,{offset:[NaN,0,0]}),three(0),0).state,'conflict')
  // A corrected version of the same malformed callback is not new evidence.
  assert.equal(first(g,6500).state,'conflict')
  assert.equal(g.observe(6750,three(0)),true)
  assert.equal(first(g,6750).state,'pending')
})

test('a ready but uncommitted authorization expires on the next frame',()=>{
  const g=train();first(g);travel(g,6000,9000,0,6)
  assert.equal(second(g).state,'ready')
  assert.equal(g.observe(9250,three(6)),true)
  assert.equal(g.pending,false)
  assert.equal(g.accept(),false)
  assert.equal(g.status.reason,'uncommitted')
})

test('stored evidence is detached from proposal and capture source arrays',()=>{
  const g=train(),raw=three(0),model=proposal(1,6250),camera=three(0)
  assert.equal(g.observe(6250,raw),true)
  assert.equal(g.review(model,camera,0).state,'pending')
  raw[0]=1e6;camera[0]=-1e6;model.offset[0]=1e6;model.anchors[0].xyz[0]=6
  travel(g,6250,9250,0,6)
  const ready=second(g,9250)
  assert.equal(ready.state,'ready')
  assert.deepEqual(ready.constraints[0].position,[.75,.01,.1])
})

test('clear removes all archives, continuity, votes and counters',()=>{
  const g=train();first(g);travel(g,6000,9000,0,6)
  second(g);g.accept()
  g.clear()
  assert.equal(g.status.confirmed,0)
  assert.equal(g.status.support,0)
  assert.equal(g.observe(0,three(0)),true)
  assert.equal(g.review(proposal(1,0),three(0),0).reason,'invalid-proposal')
})

test('two fully indistinguishable aliases on a coherent route can remain ambiguous (known limit)',()=>{
  // Gate receives only class, geometry, old IDs and observed XR motion.
  // Even with two votes, a matched fictitious duplicate of BOTH regions
  // can provide identical evidence. It is deliberately not deemed solved.
  const g=train();first(g);travel(g,6000,9000,0,6)
  assert.equal(second(g).state,'ready')
})
