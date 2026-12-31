import {test} from 'node:test'
import assert from 'node:assert/strict'
import {StreetTemporal} from './street-temporal.mjs'

const frame=(time,width=640,height=480)=>({time,width,height})
const shop=(x=.1,y=.2,w=.2,h=.3)=>({label:'storefront',box:[x,y,w,h],score:.8})
const cone={label:'traffic cone',box:[.1,.2,.01,.02],score:.73}
const waiting={items:[],pending:1,pendingObstacles:0}

test('by default only storefronts wait, output uses current order, score, depth and geometry',()=>{
  const gate=new StreetTemporal()
  const others=['person','traffic cone','trash can','entrance','bicycle'].map(label=>({...cone,label}))
  const previous={...shop(),depth:.1}
  const current={...shop(.12,.19,.22,.28),score:.72,depth:.8}
  assert.deepEqual(gate.update([previous,...others],frame(0)),{items:others,pending:1,pendingObstacles:0})
  const items=Object.freeze([cone,current,...others.slice(3)])
  const result=gate.update(items,frame(250))
  assert.deepEqual(result,{items,pending:0,pendingObstacles:0})
  assert.equal(result.items[1],current)
  assert.deepEqual(gate.update([cone],frame(500)),{items:[cone],pending:0,pendingObstacles:0})
  assert.deepEqual(gate.update([current],frame(750)),waiting)
})

test('no promotion from a single frame, repeated candidates or duplicate array references',()=>{
  const gate=new StreetTemporal()
  const a=shop(),b=shop(.11)
  assert.deepEqual(gate.update([a,a,b],frame(0)),waiting)
  assert.deepEqual(gate.update([a,a,b],frame(500)),{items:[a],pending:0,pendingObstacles:0})
  assert.deepEqual(gate.update([],frame(600)),{items:[],pending:0,pendingObstacles:0})
  assert.deepEqual(gate.update([a],frame(700)),waiting)
})

test('one-to-one assignment favours greater overlap and handles reordered neighbours',()=>{
  const gate=new StreetTemporal()
  const a=shop(.2),b=shop(.6)
  assert.equal(gate.update([a,b],frame(20)).pending,2)
  const weak={...shop(.14),score:.99},strong=shop(.21),other=shop(.59)
  const result=gate.update([weak,other,cone,strong],frame(420))
  assert.deepEqual(result,{items:[other,cone,strong],pending:1,pendingObstacles:0})
  // Confirmed stores still require an immediately preceding observation.
  assert.deepEqual(gate.update([],frame(820)),{items:[],pending:0,pendingObstacles:0})
  assert.deepEqual(gate.update([other],frame(1100)),waiting)
})

test('large shifts or scale jumps restart the two-frame check',()=>{
  for(const next of [shop(.2),shop(.1,.4),shop(.1,.2,.12),shop(.1,.2,.2,.17)]){
    const gate=new StreetTemporal()
    gate.update([shop()],frame(0))
    assert.deepEqual(gate.update([next],frame(50)),waiting)
    assert.deepEqual(gate.update([next],frame(100)),{items:[next],pending:0,pendingObstacles:0})
  }
})

test('a 2000 ms gap is accepted, longer gaps, resolution changes and reset start fresh',()=>{
  const gate=new StreetTemporal(),a=shop()
  gate.update([a],frame(0))
  assert.deepEqual(gate.update([a],frame(2000)),{items:[a],pending:0,pendingObstacles:0})
  assert.deepEqual(gate.update([a],frame(4001)),waiting)
  assert.deepEqual(gate.update([a],frame(4100,480,640)),waiting)
  assert.deepEqual(gate.update([a],frame(4200,480,640)),{items:[a],pending:0,pendingObstacles:0})
  gate.reset()
  assert.deepEqual(gate.update([a],frame(4300,480,640)),waiting)
  assert.deepEqual(new StreetTemporal().update([a],frame(4400,480,640)),waiting)
})

test('duplicates in time, reversed clocks and malformed headers cannot seed a match',()=>{
  for(const invalid of [frame(250),frame(200),frame(-1),frame(NaN),frame(Infinity),
    frame(500,0),frame(500,1.5),frame(500,640,NaN),{},null,undefined]){
    const gate=new StreetTemporal()
    gate.update([shop()],frame(250))
    assert.deepEqual(gate.update([shop(),cone],invalid),{items:[cone],pending:1,pendingObstacles:0})
    assert.deepEqual(gate.update([shop()],frame(750)),waiting)
  }
})

test('malformed detections never generate votes or carry an old box forward',()=>{
  const gate=new StreetTemporal()
  const broken=[null,{},undefined,{...shop(),label:42},{...shop(),score:1.2},
    {...shop(),score:NaN},{...shop(),score:.59},shop(.9),shop(.1,.8),shop(-.1),
    shop(.1,.1,0),shop(.1,.2,.3,-.5),shop(Infinity),shop(NaN),{...shop(),box:Array(4)}]
  gate.update([shop()],frame(0))
  assert.deepEqual(gate.update([...broken,cone],frame(250)),{items:[cone],pending:0,pendingObstacles:0})
  assert.deepEqual(gate.update([shop()],frame(500)),waiting)
  assert.deepEqual(gate.update(null,frame(750)),{items:[],pending:0,pendingObstacles:0})
  assert.deepEqual(gate.update([shop()],frame(1000)),waiting)
})

test('stored coordinates are copied and the number of storefronts is bounded',()=>{
  const gate=new StreetTemporal(),original=shop()
  gate.update([original],frame(20))
  original.box[0]=.7
  const current=shop()
  assert.deepEqual(gate.update([current],frame(280)),{items:[current],pending:0,pendingObstacles:0})
  gate.reset()
  const many=Array.from({length:60},(_,i)=>shop(i*.015,.2,.01,.1))
  assert.deepEqual(gate.update([...many,cone],frame(300)),{items:[cone],pending:20,pendingObstacles:0})
  assert.deepEqual(gate.update([...many,cone],frame(600)),{items:[...many.slice(0,20),cone],pending:0,pendingObstacles:0})
})

const weak=(label='traffic cone',x=.3)=>({label,score:.71,box:[x,.3,.04,.08]})
const guarded=()=>new StreetTemporal({confirmObstacles:true})
const pendingObstacle={items:[],pending:0,pendingObstacles:1}
const clear=items=>({items,pending:0,pendingObstacles:0})

test('weak obstacles pass by default, and only the opt-in gate waits for repeated small detections',()=>{
  const bin=weak('trash can'),first=weak(),person=weak('person'),door=weak('entrance')
  const items=[first,bin,person,door]
  assert.deepEqual(new StreetTemporal().update(items,frame(0)),clear(items))
  const gate=guarded()
  assert.deepEqual(gate.update([...items,shop()],frame(0)),{items:[person,door],pending:1,pendingObstacles:2})
  const moved={...weak('traffic cone',.315),depth:.5,score:.699}
  const next=[bin,person,moved,shop()]
  const result=gate.update(next,frame(500))
  assert.deepEqual(result,clear(next))
  assert.equal(result.items[2],moved)
})

test('strong, broad, tall, low in the frame and relatively near obstacles can pass immediately',()=>{
  for(const label of ['traffic cone','trash can']){
    for(const change of [{score:.72},{box:[.1,.2,.08,.08]},{box:[.1,.2,.03,.16]},
      {box:[.2,.82,.04,.08]},{depth:.75},{depth:1}]){
      const item={...weak(label),...change}
      assert.deepEqual(guarded().update([item],frame(0)),clear([item]))
    }
    for(const depth of [null,undefined,.74,0,NaN,-1,1.01,Infinity]){
      const item={...weak(label),depth}
      assert.deepEqual(guarded().update([item],frame(0)),pendingObstacle)
    }
    // A prior strong current-frame observation can support a later weak one.
    const gate=guarded()
    gate.update([{...weak(label),score:.9}],frame(0))
    assert.deepEqual(gate.update([weak(label)],frame(750)),clear([weak(label)]))
  }
})

test('obstacle votes expire on missing, stale, invalid, resized and reset frames',()=>{
  const box=weak()
  for(const at of [frame(751),frame(0),frame(-1),frame(NaN),frame(500,480,640)]){
    const gate=guarded()
    gate.update([box],frame(0))
    assert.deepEqual(gate.update([box],at),pendingObstacle)
  }
  const gate=guarded()
  gate.update([box,shop()],frame(0))
  // The 2 second storefront window must not keep the small obstacle alive.
  assert.deepEqual(gate.update([shop(),box],frame(900)),{items:[shop()],pending:0,pendingObstacles:1})
  assert.deepEqual(gate.update([],frame(920)),clear([]))
  assert.deepEqual(gate.update([box],frame(1000)),pendingObstacle)
  gate.reset()
  assert.deepEqual(gate.update([box],frame(1100)),pendingObstacle)
  assert.deepEqual(gate.update([box],frame(1100)),pendingObstacle)
  assert.deepEqual(gate.update([box],frame(1200)),pendingObstacle)
})

test('one vote per obstacle, class-specific, similar size, copied geometry, no prior detection replay',()=>{
  const gate=guarded(),candidate=weak()
  assert.deepEqual(gate.update([candidate,candidate],frame(0)),pendingObstacle)
  candidate.box[0]=.51
  const best=weak(),nearby=weak('traffic cone',.287)
  assert.deepEqual(gate.update([weak('trash can'),nearby,best],frame(250)),{
    items:[best],pending:0,pendingObstacles:2})
  for(const item of [weak('trash can'),weak('traffic cone',.34),{...weak(),box:[.3,.3,.02,.08]}]){
    gate.reset()
    gate.update([weak()],frame(0))
    assert.deepEqual(gate.update([item],frame(250)),pendingObstacle)
  }
  gate.reset()
  const strong={...weak(),score:.93}
  assert.deepEqual(gate.update([weak(),strong],frame(0)),clear([strong]))
  assert.deepEqual(gate.update([strong,nearby],frame(250)),{...pendingObstacle,items:[strong]})
  assert.deepEqual(gate.update([],frame(500)),clear([]))
})
