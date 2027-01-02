import {test} from 'node:test'
import assert from 'node:assert/strict'
import {LoopClosure} from './loop-closure.mjs'
import {inverseYawPoint,yawPoint} from './yaw-transform.mjs'

const origin=[0,1.5,0],away=[0,1.5,4]
const rad=x=>x*Math.PI/180
const refs=[
  {label:'entrance',xyz:[-1,1,-3],look:[2,0,0,0,4,4,4]},
  {label:'entrance',xyz:[1,1,-4.1],look:[2,120,120,120,4,4,4]},
  {label:'storefront',xyz:[-1.8,1.5,-4.2],look:[3,45,45,45,4,4,4]},
  {label:'storefront',xyz:[.6,1.5,-2.5],look:[3,210,210,210,4,4,4]}
].map(p=>({...p,score:.96}))
const shifted=(points,yaw,offset)=>points.map(p=>({...p,xyz:inverseYawPoint(p.xyz,yaw,offset)}))
const offset=[-.9,.02,.15],yaw=rad(12)
const observed=()=>shifted(refs,yaw,offset)
const observedCamera=inverseYawPoint(origin,yaw,offset)
const samePoint=(a,b)=>assert.ok(Math.hypot(...a.map((v,i)=>v-b[i]))<1e-9)
const at=(loop,points,time,camera=origin,learn=true)=>{
  const matched=loop.match(points,time,camera)
  if(learn&&!matched.hold)loop.learn(points,time,camera)
  return matched
}
function learnPlace(loop,points=refs,camera=origin,t=0){
  for(const dt of [0,250,500,750])at(loop,points,t+dt,camera)
}
function leave(loop,t=2000,camera=away){
  at(loop,[],t,camera)
  at(loop,[],t+250,camera)
}
function ready(){
  const loop=new LoopClosure()
  learnPlace(loop)
  assert.equal(loop.status.places,1)
  leave(loop)
  assert.equal(loop.status.state,'away')
  return loop
}
function returned(loop,points=observed(),camera=observedCamera,t=21000){
  const a=at(loop,points,t,camera),b=at(loop,points,t+250,camera),c=at(loop,points,t+500,camera)
  assert.equal(a.proposal,undefined)
  assert.equal(b.proposal,undefined)
  return c
}

test('four distinct fresh structural anchors learn, depart and confirm the original place',()=>{
  const loop=ready()
  const c=returned(loop)
  assert.equal(c.hold,true)
  assert.ok(c.proposal)
  assert.equal(c.proposal.support,4)
  assert.ok(Math.abs(c.proposal.yaw-yaw)<1e-9)
  samePoint(c.proposal.offset,offset)
  samePoint(yawPoint(observedCamera,c.proposal.yaw,c.proposal.offset),origin)
  for(const [i,p] of observed().entries())samePoint(yawPoint(p.xyz,c.proposal.yaw,c.proposal.offset),refs[i].xyz)
  assert.deepEqual(c.proposal.anchorXYZ,refs.map(p=>p.xyz))
  assert.equal(loop.status.state,'candidate')
  assert.equal(loop.status.closures,0)
  assert.equal(loop.accept(c.proposal),true)
  assert.equal(loop.status.state,'accepted')
  assert.equal(loop.status.closures,1)
  assert.equal(loop.accept(c.proposal),false)
  assert.equal(returned(loop,refs,origin,43000).proposal,undefined)
})

test('warmup cannot learn using insufficient frames, omitted updates or multiple calls per capture',()=>{
  const loop=new LoopClosure()
  at(loop,refs,0)
  loop.learn(refs,0,origin)
  at(loop,refs,250,origin,false)
  at(loop,refs,500)
  at(loop,refs,750)
  assert.equal(loop.status.places,0)
  at(loop,refs,1000)
  at(loop,refs,1250)
  assert.equal(loop.status.places,1)
})

test('weak/overlapping/visually ambiguous and collinear references cannot teach a keyframe',()=>{
  const invalid=[
    refs.slice(0,3),
    refs.map(p=>({...p,label:'entrance',look:[2,...p.look.slice(1)]})),
    refs.map((p,i)=>i===0?{...p,score:.71}:p),
    refs.map((p,i)=>i===0?{...p,duplicateStreet:true}:p),
    refs.map((p,i)=>i===0?{...p,visualMatch:true}:p),
    refs.map((p,i)=>i===0?{...p,combined:true}:p),
    refs.map((p,i)=>i===0?{...p,box:[0,.1,.15,.2]}:p),
    refs.map((p,i)=>i===0?{...p,look:undefined}:p),
    refs.map((p,i)=>i===0?{...p,xyz:refs[3].xyz}:p),
    refs.map((p,i)=>i===0?{...p,look:refs[1].look}:p),
    refs.map((p,i)=>({...p,xyz:[2*i,1,-3]})),
    [...refs,...Array.from({length:5},()=>refs[0])]
  ]
  for(const points of invalid){
    const loop=new LoopClosure()
    learnPlace(loop,points)
    assert.equal(loop.status.places,0)
  }
})

test('one camera jump, no departure, or a too-early revisit cannot prove closure',()=>{
  for(const how of ['none','single','early']){
    const loop=new LoopClosure()
    learnPlace(loop)
    if(how==='single')at(loop,[],2000,away)
    if(how==='early')leave(loop)
    const result=returned(loop,observed(),observedCamera,how==='early'?4000:21000)
    assert.equal(result.proposal,undefined,how)
    assert.equal(loop.status.closures,0)
  }
})

test('a partial or conflicting return resets proof and never estimates from the convenient subset',()=>{
  const variants=[
    observed().slice(0,3),
    observed().map((p,i)=>i===0?{...p,xyz:[p.xyz[0]+.18,p.xyz[1],p.xyz[2]]}:p),
    observed().map((p,i)=>i===0?{...p,look:[2,250,250,250,4,4,4]}:p),
    observed().map((p,i)=>i===0?{...p,look:undefined}:p),
    observed().map((p,i)=>i===0?{...p,look:refs[1].look}:p),
    observed().map((p,i)=>i===0?{...p,xyz:[p.xyz[0],p.xyz[1]+.055,p.xyz[2]]}:p),
    observed().map((p,i)=>i===0?{...p,combined:true}:p),
    [...observed(),{...refs[0],xyz:[4,1,-4],look:[2,270,270,270,4,4,4]}]
  ]
  for(const variant of variants){
    const loop=ready(),result=returned(loop,variant)
    assert.equal(result.proposal,undefined)
    assert.equal(loop.status.state,'conflict')
    assert.equal(loop.status.closures,0)
    assert.equal(loop.status.places,1)
  }
})

test('conflicting or indistinguishable archived streets never produce a correction',()=>{
  const loop=ready()
  const other=refs.map(p=>({...p,xyz:p.xyz.map((v,i)=>v+away[i]-origin[i])}))
  const otherCamera=away
  learnPlace(loop,other,otherCamera,3000)
  assert.equal(loop.status.places,2)
  assert.equal(returned(loop).proposal,undefined)
  assert.equal(loop.status.state,'conflict')
  assert.equal(loop.status.closures,0)
})

test('camera and physical displacement limits reject large or implausible corrections',()=>{
  const variants=[
    {yaw:rad(24),offset,camera:observedCamera},
    {yaw:0,offset:[-2.3,0,0],camera:[2.3,1.5,0]},
    {yaw,offset,camera:[2.4,1.5,0]},
  ]
  for(const v of variants){
    const loop=ready()
    assert.equal(returned(loop,shifted(refs,v.yaw,v.offset),v.camera).proposal,undefined)
    assert.equal(loop.status.state,'conflict')
  }
  const loop=ready()
  assert.equal(returned(loop,observed(),[5,1.5,0]).proposal,undefined)
  assert.equal(loop.status.state,'away')
})

test('gaps, invalid time, explicit interruption and missing captures break consecutive confirmation',()=>{
  for(const gap of ['time','interrupt','duplicate','miss','changed']){
    const loop=ready(),p=observed()
    assert.equal(at(loop,p,21000,observedCamera).proposal,undefined)
    assert.equal(at(loop,p,21250,observedCamera).proposal,undefined)
    const t=gap==='time'?23500:21500
    if(gap==='interrupt')loop.interrupt()
    if(gap==='duplicate')assert.equal(at(loop,p,21250,observedCamera).hold,true)
    if(gap==='miss')at(loop,[],21400,observedCamera)
    if(gap==='changed')at(loop,p.map((q,i)=>i===0?{...q,xyz:[4,1,-4]}:q),21400,observedCamera)
    assert.equal(at(loop,p,t,observedCamera).proposal,undefined,gap)
    assert.equal(at(loop,p,t+250,observedCamera).proposal,undefined,gap)
    assert.ok(at(loop,p,t+500,observedCamera).proposal,gap)
  }
})

test('tiny successive corrections cannot accumulate into a different confirmed transform',()=>{
  const loop=ready()
  for(const [index,dx] of [0,.06,.12].entries()){
    const delta=[offset[0]+dx,offset[1],offset[2]]
    const result=at(loop,shifted(refs,yaw,delta),21000+index*250,inverseYawPoint(origin,yaw,delta))
    assert.equal(result.proposal,undefined)
  }
})

test('proposals are immutable and rejection/clear revoke pending tokens and memory',()=>{
  const loop=ready()
  const p=returned(loop).proposal
  assert.ok(Object.isFrozen(p)&&Object.isFrozen(p.offset)&&Object.isFrozen(p.anchors)&&Object.isFrozen(p.anchors[0].xyz))
  assert.equal(loop.reject({...p}),false)
  assert.equal(loop.reject(p),true)
  assert.equal(loop.accept(p),false)
  assert.equal(loop.status.state,'conflict')
  assert.equal(loop.status.closures,0)
  const fresh=returned(loop,observed(),observedCamera,22000).proposal
  assert.ok(fresh)
  loop.clear()
  assert.equal(loop.accept(fresh),false)
  assert.equal(loop.status.places,0)
  assert.equal(loop.status.closures,0)
  assert.equal(loop.status.conflicts,0)
  assert.equal(loop.status.state,'learning')
})

test('archive is bounded and retains its measured immutable positions',()=>{
  const loop=new LoopClosure()
  for(let i=0;i<12;i++){
    const camera=[i*4,origin[1],origin[2]]
    const local=refs.map(p=>({...p,xyz:p.xyz.map((v,j)=>v+camera[j]-origin[j])}))
    learnPlace(loop,local,camera,i*1000)
    local[0].xyz[0]=99
  }
  assert.equal(loop.status.places,8)
})

test('small depth noise and detector ordering do not change place identity',()=>{
  const loop=ready()
  const noise=[[.005,.004,-.002],[-.005,.001,.003],[.004,-.003,-.003],[-.004,-.002,.002]]
  const sample=observed().map((p,i)=>({...p,xyz:p.xyz.map((v,j)=>v+noise[i][j])}))
  const result=returned(loop,sample.reverse())
  assert.ok(result.proposal)
  assert.equal(result.proposal.support,4)
  assert.ok(result.proposal.error<.01)
  assert.ok(Math.abs(result.proposal.yaw-yaw)<rad(.3))
  assert.ok(distanceForTest(result.proposal.offset,offset)<.025)
})
const distanceForTest=(a,b)=>Math.hypot(...a.map((v,i)=>v-b[i]))

test('the archive owns its descriptors and coordinates rather than retaining caller arrays',()=>{
  const loop=new LoopClosure()
  const first=refs.map(p=>({...p,xyz:p.xyz.slice(),look:p.look.slice()}))
  learnPlace(loop,first)
  for(const p of first){p.xyz[0]=99;p.look[1]=360;p.look[2]=360}
  leave(loop)
  const result=returned(loop)
  assert.ok(result.proposal)
  assert.deepEqual(result.proposal.anchorXYZ,refs.map(p=>p.xyz))
})

test('a like-looking place outside the approach radius cannot close the old loop',()=>{
  const loop=ready()
  const remote=[4,origin[1],0]
  const elsewhere=refs.map(p=>({...p,xyz:p.xyz.map((v,i)=>v+remote[i]-origin[i])}))
  assert.equal(returned(loop,elsewhere,remote).proposal,undefined)
  assert.equal(loop.status.closures,0)
})

test('a nearly unchanged return is recognized without adding noise to its coordinates',()=>{
  const loop=ready(),tiny=rad(.05),bias=[.005,0,-.003]
  const result=returned(loop,shifted(refs,tiny,bias),inverseYawPoint(origin,tiny,bias))
  assert.ok(result.proposal)
  assert.equal(result.proposal.yaw,0)
  assert.deepEqual(result.proposal.offset,[0,0,0])
  assert.equal(loop.accept(result.proposal),true)
  assert.equal(loop.status.closures,1)
})
