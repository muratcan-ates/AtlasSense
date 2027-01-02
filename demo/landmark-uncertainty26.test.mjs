import {test} from 'node:test'
import assert from 'node:assert/strict'
import {LandmarkObservations} from './landmark-observations.mjs'
import {inverseYawPoint} from './yaw-transform.mjs'

const rad=x=>x*Math.PI/180
const camera=[0,1.5,0],bCamera=[6,1.5,0]
const box=[.2,.2,.2,.2]
const A=[
  {label:'entrance',xyz:[-1,1,-3],look:[2,0,0,0,4,4,4]},
  {label:'entrance',xyz:[1,1,-4.1],look:[2,120,120,120,4,4,4]},
  {label:'storefront',xyz:[-1.8,1.5,-4.2],look:[3,45,45,45,4,4,4]},
  {label:'storefront',xyz:[.6,1.5,-2.5],look:[3,210,210,210,4,4,4]}
].map(p=>({...p,score:.96,layer:2,box,
  measurementQuality:{depth:-p.xyz[2],spread:.005,coverage:1,pixels:9,cellWidth:.07,cellHeight:.07}}))
const B=A.map(p=>({...p,xyz:[p.xyz[0]+6,p.xyz[1],p.xyz[2]],
  look:p.look.map((v,i)=>i>=1&&i<=3?(v+70)%360:v)}))
const change=(points,index,extra)=>points.map((p,i)=>i===index?{...p,...extra}:p)
const updateQuality=(extra,points=A)=>change(points,0,{measurementQuality:{...points[0].measurementQuality,...extra}})
const create=(option=true)=>new LandmarkObservations({uncertaintyAware:option})
const register=(bank,refs=A,id=1,time=750,segment=0)=>bank.register({placeId:id,time,refs},segment)
const normal=(points=A,where=camera,option=true)=>{
  const bank=create(option)
  assert.equal(register(bank),true)
  const packet=bank.observe(points,750,where,0,0)
  assert.ok(packet)
  return packet
}
const sigma=(points,where)=>normal(points,where).observations[0].sigma
const rawYaw=rad(8),rawOffset=[-.6,.02,.15]
const proposal=(id,refs,time)=>({placeId:id,time,yaw:rawYaw,offset:rawOffset,support:refs.length,
  anchors:refs.map(({label,xyz})=>({label,xyz}))})
const returned=(bank,id,refs,time,where)=>bank.candidate(proposal(id,refs,time),
  refs.map(p=>({...p,xyz:inverseYawPoint(p.xyz,rawYaw,rawOffset)})),
  time,inverseYawPoint(where,rawYaw,rawOffset),-rawYaw,0)
const twoPlaces=(option=true)=>{
  const bank=create(option)
  assert.equal(register(bank),true)
  assert.equal(bank.commit(bank.observe(A,750,camera,0,0)),true)
  assert.equal(register(bank,B,2,4000),true)
  assert.equal(bank.commit(bank.observe(B,4000,bCamera,0,0)),true)
  return bank
}

test('uncertainty opt-in emits finite bounded immutable weights only; default retains the v0.25 schema',()=>{
  const packet=normal()
  for(const f of packet.observations){
    assert.ok(Number.isFinite(f.sigma)&&f.sigma>=.015&&f.sigma<=.12)
    assert.ok(Object.isFrozen(f))
    assert.equal('measurementQuality' in f,false)
  }
  const legacy=normal(A,camera,false)
  assert.deepEqual(legacy.observations,packet.observations.map(({sigma,...f})=>f))
  assert.equal('referenceYaw' in legacy,false)
  const legacyBank=twoPlaces(false)
  const legacyBundle=legacyBank.bundle([returned(legacyBank,1,A,21000,camera),
    returned(legacyBank,2,B,25000,bCamera)],0)
  assert.equal('uncertaintyAware' in legacyBundle,false)
})

test('clean depth and supported box carry greater weight than uncertain measurements',()=>{
  const clean=sigma(A)
  const noPatch=sigma(change(A,0,{measurementQuality:null}))
  assert.ok(noPatch>clean)
  assert.ok(sigma(updateQuality({spread:.025}))>clean)
  assert.ok(sigma(updateQuality({coverage:7/9,pixels:7}))>clean)
  assert.ok(sigma(updateQuality({cellWidth:.15,cellHeight:.15}))>clean)
  assert.ok(sigma(change(A,0,{score:.73}))>clean)
  assert.ok(sigma(change(A,0,{box:[.2,.2,.035,.035]}))>clean)
  const noPatchAll=A.map(p=>({...p,measurementQuality:undefined}))
  assert.ok(sigma(noPatchAll,[0,1.5,3])>sigma(noPatchAll,camera))
})

test('invalid patch evidence cannot manufacture low sigma and all values stay bounded',()=>{
  for(const extra of [
    {depth:NaN},{depth:5.1},{depth:4.5},{spread:-1},{spread:Infinity},
    {coverage:.71},{coverage:1.1},{pixels:3},{pixels:8,coverage:1},
    {cellWidth:0},{cellHeight:Infinity}
  ])assert.equal(sigma(updateQuality(extra)),.12,JSON.stringify(extra))
  assert.equal(sigma(updateQuality({spread:1})),.12)
})

test('sub-threshold rigid-invariant geometry discrepancy inflates weight proxy without relaxing shape rejection',()=>{
  const clean=sigma(A)
  const shifted=change(A,0,{xyz:[-1.06,1,-3]})
  assert.ok(sigma(shifted)>clean)
  const bank=create()
  assert.equal(register(bank),true)
  assert.equal(bank.observe(change(A,0,{xyz:[-1.5,1,-3]}),750,camera,0,0),null)
  assert.equal(bank.status.observations,0)
})

test('a repeated bearing/range from a nearby viewpoint is less independent even after yaw change',()=>{
  const bank=create()
  assert.equal(register(bank),true)
  const first=bank.observe(A,750,camera,0,0)
  assert.equal(bank.commit(first),true)
  const sameRay=bank.observe(A,1500,camera,rad(6),0)
  assert.ok(sameRay)
  assert.ok(Math.abs(sameRay.observations[0].sigma/first.observations[0].sigma-Math.sqrt(1.5))<1e-9)
  const distinctRay=bank.observe(A,2250,[.45,1.5,0],0,0)
  assert.ok(distinctRay)
  assert.ok(distinctRay.observations[0].sigma<sameRay.observations[0].sigma)
  assert.equal(bank.commit(sameRay),false,'staged older packet is never committed')
  assert.equal(bank.commit(distinctRay),true)
})

test('return uncertainty uses archive-aligned rays, preserves prior immutable factors and commits pair atomically',()=>{
  const bank=twoPlaces()
  const first=returned(bank,1,A,21000,camera),second=returned(bank,2,B,25000,bCamera)
  assert.ok(first&&second)
  const bundle=bank.bundle([first,second],0)
  assert.equal(bundle.uncertaintyAware,true)
  assert.equal(bundle.observations.length,16)
  assert.equal(bundle.landmarks.length,8)
  const history=bundle.observations.filter(f=>f.time===750)
  for(const [i,f] of first.observations.entries()){
    assert.ok(Math.abs(f.sigma/history[i].sigma-Math.sqrt(1.5))<1e-9)
    assert.ok(bundle.observations.includes(f))
  }
  assert.equal(bank.commitPair([first,second]),true)
  assert.deepEqual(bank.bundle([],0),bundle)
  const extra=[returned(bank,1,A,28000,camera),returned(bank,2,B,30000,bCamera)]
  const newBundle=bank.bundle(extra,0)
  assert.ok(newBundle)
  for(const f of bundle.observations)assert.ok(newBundle.observations.includes(f))
  assert.ok(extra[0].observations.every((f,i)=>f.sigma>=first.observations[i].sigma))
})

test('quality fields cannot restore changed, ambiguous, unsupported or transient observations',()=>{
  const bank=create()
  assert.equal(register(bank),true)
  assert.equal(bank.observe(change(A,0,{referenceChanged:true}),750,camera,0,0),null)
  assert.equal(bank.observe(change(A,0,{score:.71}),1500,camera,0,0),null)
  assert.equal(bank.observe(change(A,1,{look:A[0].look}),2250,camera,0,0),null)
  const mixed=[...A,{label:'person',xyz:[0,1,-1],score:1,layer:0,
    measurementQuality:A[0].measurementQuality}]
  const good=bank.observe(mixed,3000,camera,0,0)
  assert.ok(good)
  assert.equal(good.observations.length,4)
  assert.equal(bank.commit(good),true)
  assert.equal(bank.observe(A,3750,[.45,1.5,0],0,1),null)
})

test('an entirely saturated return fails closed, mixed quality stays eligible, and v0.25 behavior is unchanged',()=>{
  const bad=A.map(p=>({...p,measurementQuality:{...p.measurementQuality,spread:NaN}}))
  const bank=twoPlaces()
  assert.equal(returned(bank,1,bad,21000,camera),null)
  assert.equal(bank.status.observations,8,'rejection persists no factor')
  assert.equal(returned(bank,1,A,21000,camera),null,'same capture cannot be reused')
  const mixed=change(bad,0,{measurementQuality:A[0].measurementQuality})
  const first=returned(bank,1,mixed,22000,camera)
  assert.ok(first)
  assert.equal(first.observations.filter(f=>f.sigma===.12).length,3)
  const second=returned(bank,2,B,26000,bCamera)
  assert.ok(bank.bundle([first,second],0))
  assert.equal(bank.commitPair([first,second]),true)
  const legacy=twoPlaces(false)
  const a=returned(legacy,1,bad,21000,camera)
  assert.ok(a)
  assert.ok(legacy.commitPair([a,returned(legacy,2,B,25000,bCamera)]))
})

test('multiview provenance is issued by the measurement bank, not supplied by a detector',()=>{
  const bank=new LandmarkObservations({multiviewAware:true})
  assert.equal(register(bank),true)
  const observed=A.map(p=>({...p,kind:'candidate'}))
  const early=bank.observe(observed,750,camera,0,0)
  assert.ok(early.observations.every(f=>f.kind==='normal'&&Number.isFinite(f.sigma)&&Object.isFrozen(f)))
  assert.equal(bank.commit(early),true)
  assert.equal(register(bank,B,2,4000),true)
  assert.equal(bank.commit(bank.observe(B,4000,bCamera,0,0)),true)
  const a=returned(bank,1,A.map(p=>({...p,kind:'normal'})),21000,camera)
  const b=returned(bank,2,B,25000,bCamera)
  assert.ok(a.observations.every(f=>f.kind==='candidate'))
  const bundle=bank.bundle([a,b],0)
  assert.equal(bundle.multiviewAware,true)
  assert.equal(bundle.uncertaintyAware,true)
  assert.equal(bundle.observations.filter(f=>f.kind==='normal').length,8)
  assert.equal(bundle.observations.filter(f=>f.kind==='candidate').length,8)
  assert.equal(bank.commitPair([a,b]),true)
  assert.deepEqual(bank.bundle([],0),bundle)
  const prior=twoPlaces()
  const old=prior.bundle([returned(prior,1,A,21000,camera),returned(prior,2,B,25000,bCamera)],0)
  assert.equal('multiviewAware' in old,false)
  assert.deepEqual(old.observations,bundle.observations.map(({kind,...f})=>f))
  bank.clear()
  assert.equal(bank.status.observations,0)
})
