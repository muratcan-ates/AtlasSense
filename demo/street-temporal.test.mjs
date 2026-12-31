import {test} from 'node:test'
import assert from 'node:assert/strict'
import {StreetTemporal} from './street-temporal.mjs'

const frame=(time,width=640,height=480)=>({time,width,height})
const shop=(x=.1,y=.2,w=.2,h=.3)=>({label:'storefront',box:[x,y,w,h],score:.8})
const cone={label:'traffic cone',box:[.1,.2,.01,.02],score:.73}
const waiting={items:[],pending:1}

test('only storefronts wait, output uses current order, score, depth and geometry',()=>{
  const gate=new StreetTemporal()
  const others=['person','traffic cone','trash can','entrance','bicycle'].map(label=>({...cone,label}))
  const previous={...shop(),depth:.1}
  const current={...shop(.12,.19,.22,.28),score:.72,depth:.8}
  assert.deepEqual(gate.update([previous,...others],frame(0)),{items:others,pending:1})
  const items=Object.freeze([cone,current,...others.slice(3)])
  const result=gate.update(items,frame(250))
  assert.deepEqual(result,{items,pending:0})
  assert.equal(result.items[1],current)
  assert.deepEqual(gate.update([cone],frame(500)),{items:[cone],pending:0})
  assert.deepEqual(gate.update([current],frame(750)),waiting)
})

test('no promotion from a single frame, repeated candidates or duplicate array references',()=>{
  const gate=new StreetTemporal()
  const a=shop(),b=shop(.11)
  assert.deepEqual(gate.update([a,a,b],frame(0)),waiting)
  assert.deepEqual(gate.update([a,a,b],frame(500)),{items:[a],pending:0})
  assert.deepEqual(gate.update([],frame(600)),{items:[],pending:0})
  assert.deepEqual(gate.update([a],frame(700)),waiting)
})

test('one-to-one assignment favours greater overlap and handles reordered neighbours',()=>{
  const gate=new StreetTemporal()
  const a=shop(.2),b=shop(.6)
  assert.equal(gate.update([a,b],frame(20)).pending,2)
  const weak={...shop(.14),score:.99},strong=shop(.21),other=shop(.59)
  const result=gate.update([weak,other,cone,strong],frame(420))
  assert.deepEqual(result,{items:[other,cone,strong],pending:1})
  // Confirmed stores still require an immediately preceding observation.
  assert.deepEqual(gate.update([],frame(820)),{items:[],pending:0})
  assert.deepEqual(gate.update([other],frame(1100)),waiting)
})

test('large shifts or scale jumps restart the two-frame check',()=>{
  for(const next of [shop(.2),shop(.1,.4),shop(.1,.2,.12),shop(.1,.2,.2,.17)]){
    const gate=new StreetTemporal()
    gate.update([shop()],frame(0))
    assert.deepEqual(gate.update([next],frame(50)),waiting)
    assert.deepEqual(gate.update([next],frame(100)),{items:[next],pending:0})
  }
})

test('a 2000 ms gap is accepted, longer gaps, resolution changes and reset start fresh',()=>{
  const gate=new StreetTemporal(),a=shop()
  gate.update([a],frame(0))
  assert.deepEqual(gate.update([a],frame(2000)),{items:[a],pending:0})
  assert.deepEqual(gate.update([a],frame(4001)),waiting)
  assert.deepEqual(gate.update([a],frame(4100,480,640)),waiting)
  assert.deepEqual(gate.update([a],frame(4200,480,640)),{items:[a],pending:0})
  gate.reset()
  assert.deepEqual(gate.update([a],frame(4300,480,640)),waiting)
  assert.deepEqual(new StreetTemporal().update([a],frame(4400,480,640)),waiting)
})

test('duplicates in time, reversed clocks and malformed headers cannot seed a match',()=>{
  for(const invalid of [frame(250),frame(200),frame(-1),frame(NaN),frame(Infinity),
    frame(500,0),frame(500,1.5),frame(500,640,NaN),{},null,undefined]){
    const gate=new StreetTemporal()
    gate.update([shop()],frame(250))
    assert.deepEqual(gate.update([shop(),cone],invalid),{items:[cone],pending:1})
    assert.deepEqual(gate.update([shop()],frame(750)),waiting)
  }
})

test('malformed detections never generate votes or carry an old box forward',()=>{
  const gate=new StreetTemporal()
  const broken=[null,{},undefined,{...shop(),label:42},{...shop(),score:1.2},
    {...shop(),score:NaN},{...shop(),score:.59},shop(.9),shop(.1,.8),shop(-.1),
    shop(.1,.1,0),shop(.1,.2,.3,-.5),shop(Infinity),shop(NaN),{...shop(),box:Array(4)}]
  gate.update([shop()],frame(0))
  assert.deepEqual(gate.update([...broken,cone],frame(250)),{items:[cone],pending:0})
  assert.deepEqual(gate.update([shop()],frame(500)),waiting)
  assert.deepEqual(gate.update(null,frame(750)),{items:[],pending:0})
  assert.deepEqual(gate.update([shop()],frame(1000)),waiting)
})

test('stored coordinates are copied and the number of storefronts is bounded',()=>{
  const gate=new StreetTemporal(),original=shop()
  gate.update([original],frame(20))
  original.box[0]=.7
  const current=shop()
  assert.deepEqual(gate.update([current],frame(280)),{items:[current],pending:0})
  gate.reset()
  const many=Array.from({length:60},(_,i)=>shop(i*.015,.2,.01,.1))
  assert.deepEqual(gate.update([...many,cone],frame(300)),{items:[cone],pending:20})
  assert.deepEqual(gate.update([...many,cone],frame(600)),{items:[...many.slice(0,20),cone],pending:0})
})
