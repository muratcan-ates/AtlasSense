import {test} from 'node:test'
import assert from 'node:assert/strict'
import {LandmarkObservations} from './landmark-observations.mjs'
import {inverseYawPoint,yawPoint} from './yaw-transform.mjs'

const rad=x=>x*Math.PI/180
const A=[
  {label:'entrance',xyz:[-1,1,-3],look:[2,0,0,0,4,4,4]},
  {label:'entrance',xyz:[1,1,-4.1],look:[2,120,120,120,4,4,4]},
  {label:'storefront',xyz:[-1.8,1.5,-4.2],look:[3,45,45,45,4,4,4]},
  {label:'storefront',xyz:[.6,1.5,-2.5],look:[3,210,210,210,4,4,4]}
].map(p=>({...p,score:.96,layer:2}))
const other=(dx,paint=70)=>A.map(p=>({...p,xyz:[p.xyz[0]+dx,p.xyz[1],p.xyz[2]],
  look:p.look.map((v,i)=>i>=1&&i<=3?(v+paint)%360:v)}))
const B=other(6),cameraA=[0,1.5,0],cameraB=[6,1.5,0]
const yaw=rad(8),offset=[-.6,.02,.15]
const clone=p=>structuredClone(p)
const near=(a,b)=>assert.ok(Math.hypot(...a.map((v,i)=>v-b[i]))<1e-9)
const packet=(placeId,refs,time)=>({placeId,time,refs})
const proposal=(placeId,refs,time)=>({placeId,time,yaw,offset,support:refs.length,
  anchors:refs.map(({label,xyz})=>({label,xyz}))})
const observed=points=>points.map(p=>({...p,xyz:inverseYawPoint(p.xyz,yaw,offset)}))
const returned=(bank,id,refs,time,camera,segment=0)=>bank.candidate(
  proposal(id,refs,time),observed(refs),time,inverseYawPoint(camera,yaw,offset),-yaw,segment)
const altered=(points,index,extra)=>points.map((p,i)=>i===index?{...p,...extra}:p)
const register=(bank,refs=A,id=1,time=750,segment=0)=>bank.register(packet(id,refs,time),segment)
const ready=()=>{
  const bank=new LandmarkObservations()
  assert.equal(register(bank),true)
  assert.equal(bank.commit(bank.observe(A,750,cameraA,0,0)),true)
  assert.equal(register(bank,B,2,4000),true)
  assert.equal(bank.commit(bank.observe(B,4000,cameraB,0,0)),true)
  return bank
}
const stage=(bank,t1=21000,t2=25000)=>[
  returned(bank,1,A,t1,cameraA),returned(bank,2,B,t2,cameraB)
]

test('two separate archived places produce immutable exact-time camera-relative factors and commit together',()=>{
  const bank=ready()
  const [first,second]=stage(bank)
  assert.ok(first&&second)
  assert.equal(first.kind,'candidate')
  assert.equal(first.placeId,1)
  assert.deepEqual(bank.status,{places:2,landmarks:8,observations:8,segments:1})
  assert.equal(bank.commit(first),false,'a candidate never commits alone')
  const bundle=bank.bundle([first,second],0)
  assert.equal(bundle.landmarks.length,8)
  assert.equal(bundle.observations.length,16)
  assert.deepEqual(bundle.landmarks.map(l=>l.id),['1:0','1:1','1:2','1:3','2:0','2:1','2:2','2:3'])
  for(const batch of [first,second]){
    const expected=observed(batch.placeId===1?A:B)
    for(const [i,o] of batch.observations.entries()){
      assert.equal(o.time,batch.time)
      near(yawPoint(o.local,batch.yaw,batch.camera),expected[i].xyz)
      assert.ok(bundle.observations.includes(o))
    }
    assert.ok(Object.isFrozen(batch)&&Object.isFrozen(batch.camera)&&Object.isFrozen(batch.observations)&&
      Object.isFrozen(batch.observations[0])&&Object.isFrozen(batch.observations[0].local))
  }
  assert.ok(Object.isFrozen(bundle)&&Object.isFrozen(bundle.landmarks)&&Object.isFrozen(bundle.landmarks[0].xyz))
  assert.equal(bank.commitPair([first,second]),true)
  assert.deepEqual(bank.bundle([],0),bundle)
  assert.equal(bank.status.observations,16)
  assert.equal(bank.commitPair([first,second]),false)
})

test('archive metadata and normal observations copy input and include structural classes only',()=>{
  const bank=new LandmarkObservations(),refs=clone(A),camera=clone(cameraA)
  assert.equal(register(bank,refs),true)
  const expected=clone(refs),batch=bank.observe([...refs,{label:'cone',xyz:[0,0,-1],score:1,layer:1},
    {label:'person',xyz:[1,1,-1],score:1,layer:0},{label:'trash can',xyz:[2,0,-1],score:1,layer:1}],750,camera,0,0)
  assert.equal(batch.observations.length,4)
  refs[0].xyz[0]=100;refs[1].look[1]=30;camera[0]=999
  assert.equal(bank.commit(batch),true)
  near(batch.camera,cameraA)
  near(yawPoint(batch.observations[0].local,batch.yaw,batch.camera),expected[0].xyz)
  assert.ok(bank.observe(expected,1500,[.2,1.5,0],0,0))
  assert.equal(bank.bundle([],0),null,'one region is insufficient')
})

test('detection order changes do not relabel immutable archive nodes',()=>{
  const bank=new LandmarkObservations()
  assert.equal(register(bank),true)
  const batch=bank.observe([A[3],A[1],A[0],A[2]],750,cameraA,rad(7),0)
  assert.deepEqual(batch.observations.map(o=>o.landmarkId),['1:0','1:1','1:2','1:3'])
  for(const [i,o] of batch.observations.entries())
    near(yawPoint(o.local,batch.yaw,batch.camera),A[i].xyz)
  assert.equal(bank.commit(batch),true)
})

test('bad archive geometry, malformed identities and shared physical anchors are rejected',()=>{
  for(const refs of [
    A.slice(0,3),altered(A,0,{label:'trash can'}),
    altered(A,0,{look:null}),altered(A,1,{look:A[0].look}),
    altered(A,0,{xyz:A[3].xyz}),A.map((p,i)=>({...p,xyz:[i*2,1,-3]}))
  ])assert.equal(register(new LandmarkObservations(),refs),false)
  const bank=new LandmarkObservations()
  assert.equal(register(bank),true)
  assert.equal(register(bank,A,2,4000),false)
  assert.equal(register(bank,B,1,4000),false)
  assert.equal(register(bank,B,2,4000,-1),false)
})

test('a partial, weak, changed, ambiguous or out-of-range capture never creates a normal packet',()=>{
  const variants=[
    A.slice(0,3),altered(A,0,{score:.71}),altered(A,0,{score:NaN}),
    altered(A,0,{look:null}),altered(A,0,{look:A[1].look}),
    altered(A,0,{xyz:A[3].xyz}),altered(A,0,{xyz:[-.65,1,-3]}),
    altered(A,0,{xyz:[-1,1,-3.3]}),altered(A,0,{combined:true}),
    altered(A,0,{duplicateStreet:true}),altered(A,0,{visualMatch:true}),
    altered(A,0,{referenceChanged:true}),altered(A,0,{referenceUncertain:true}),
    altered(A,0,{partial:true}),altered(A,0,{current:false}),altered(A,0,{layer:1}),
    altered(A,0,{box:[0,.1,.1,.2]}),
    [...A,{...A[0],xyz:[5,1,-3],look:[2,260,260,260,4,4,4]}],
    A.map(p=>({...p,xyz:[p.xyz[0],p.xyz[1],p.xyz[2]-11]}))
  ]
  for(const points of variants){
    const bank=new LandmarkObservations()
    assert.equal(register(bank),true)
    assert.equal(bank.observe(points,750,cameraA,0,0),null,JSON.stringify(points))
    assert.equal(bank.status.observations,0)
    assert.equal(bank.observe(A,750,cameraA,0,0),null,'capture timestamp not reusable')
  }
})

test('normal sampling uses time and baseline, rejects stale and cloned tokens, and reserves returns',()=>{
  const bank=new LandmarkObservations()
  assert.equal(register(bank),true)
  const first=bank.observe(A,750,cameraA,0,0)
  assert.equal(bank.commit({...first}),false)
  assert.equal(bank.commit(first),true)
  assert.equal(bank.observe(A,1000,[.2,1.5,0],0,0),null)
  assert.equal(bank.observe(A,1500,[.02,1.5,0],0,0),null)
  const stale=bank.observe(A,2000,[.3,1.5,0],0,0)
  const next=bank.observe(A,2100,[.4,1.5,0],0,0)
  assert.ok(stale&&next)
  assert.equal(bank.commit(stale),false)
  assert.equal(bank.commit(next),true)
  assert.equal(bank.commit(bank.observe(A,3000,[.45,1.5,0],rad(6),0)),true)
  assert.equal(bank.commit(bank.observe(A,4000,[.9,1.5,0],0,0)),true)
  assert.equal(bank.observe(A,5000,[1.5,1.5,0],0,0),null)
  assert.equal(bank.status.observations,16)
  assert.ok(returned(bank,1,A,21000,cameraA),'candidate budget has been reserved')
})

test('candidate rejects unsupported proposal, mutated geometry, incomplete and competing place matches',()=>{
  for(const [extra,points] of [
    [{support:3},observed(A)],
    [{anchors:proposal(1,A,21000).anchors.slice().reverse()},observed(A)],
    [{time:21001},observed(A)],
    [{yaw:rad(25)},observed(A)],
    [{offset:[3,0,0]},observed(A)],
    [{},observed(A).slice(0,3)],
    [{},altered(observed(A),0,{xyz:[0,1,-3]})],
    [{},altered(observed(A),1,{referenceChanged:true})]
  ]){
    const bank=ready()
    const p={...proposal(1,A,21000),...extra}
    assert.equal(bank.candidate(p,points,21000,inverseYawPoint(cameraA,yaw,offset),-yaw,0),null)
    assert.equal(bank.status.observations,8)
  }
  const bank=ready(),same=other(-6,0)
  assert.equal(register(bank,same,3,8000),true)
  assert.equal(bank.observe(A,9000,cameraA,0,0),null,'appearance plus geometry ambiguous elsewhere')
  assert.equal(returned(bank,1,A,21000,cameraA),null)
})

test('speculative pair authorization is exact, distinct, latest, bounded and interrupted safely',()=>{
  for(const variant of ['single','clone','reverse','segment','interrupted','same-place','stale','expired']){
    const bank=ready()
    let pair=stage(bank)
    if(variant==='single')pair=[pair[0]]
    if(variant==='clone')pair=[pair[0],{...pair[1]}]
    if(variant==='reverse')pair.reverse()
    if(variant==='segment')pair=[pair[0],returned(bank,2,B,26000,cameraB,1)]
    if(variant==='interrupted')bank.interrupt()
    if(variant==='same-place')pair=[pair[0],returned(bank,1,A,26000,cameraA)]
    if(variant==='stale')bank.observe([],26000,cameraB,0,0)
    if(variant==='expired')pair=[pair[0],returned(bank,2,B,85000,cameraB)]
    assert.equal(bank.bundle(pair,0),null,variant)
    assert.equal(bank.commitPair(pair),false,variant)
    assert.equal(bank.status.observations,8,variant)
  }
  const bank=ready()
  assert.equal(bank.observe(A,5000,cameraA,0,1),null,'old archive is not owned by disconnected segment')
  assert.equal(bank.bundle([],1),null)
  bank.clear()
  assert.deepEqual(bank.status,{places:0,landmarks:0,observations:0,segments:0})
  assert.equal(register(bank),true,'clear resets clock and IDs')
})

test('joint factor history is an exact immutable superset on repeat solves; cap fails rather than evicting',()=>{
  const bank=ready(),first=stage(bank)
  const initial=bank.bundle(first,0)
  assert.equal(bank.commitPair(first),true)
  for(let i=0;i<6;i++){
    const time=28000+i*4000,pair=stage(bank,time,time+2000)
    const bundle=bank.bundle(pair,0)
    assert.ok(bundle)
    for(const o of initial.observations)assert.ok(bundle.observations.includes(o))
    assert.deepEqual(bundle.landmarks,initial.landmarks)
    assert.equal(bank.commitPair(pair),true)
  }
  assert.equal(bank.status.observations,64)
  assert.equal(returned(bank,1,A,59000,cameraA),null,'eight packets per ref reached')
  const cap=new LandmarkObservations()
  for(let i=0;i<8;i++)assert.equal(register(cap,other(i*6),i+1,i*1000),true)
  assert.equal(register(cap,other(48),9,9000),false)
  assert.equal(cap.status.places,8)
})
