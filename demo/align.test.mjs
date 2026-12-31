import {test} from 'node:test'
import assert from 'node:assert/strict'
import {createFrame,registerFrames} from './align.mjs'

function image(pixel,w=192,h=144){
  const data=new Uint8ClampedArray(w*h*4)
  for(let y=0;y<h;y++)for(let x=0;x<w;x++){
    const i=(y*w+x)*4
    data[i]=data[i+1]=data[i+2]=pixel(x,y)
    data[i+3]=255
  }
  return {data,width:w,height:h}
}
const frame=(...args)=>createFrame(image(...args))
const pattern=(x,y)=> 110+40*Math.sin(x*.33)+27*Math.cos(y*.46)+
  44*Math.sin((x+12)*(y+17)*.0018)+29*Math.cos((x-21)*(y-40)*.005)+
  27*Math.sin(x*x*4.11+y*y*2.784+x*y*1.37)
const reference=frame(pattern)

test('keeps a compact grayscale copy and rejects mismatched, tiny or invalid frames',()=>{
  const input=image(pattern,384,288)
  const reduced=createFrame(input)
  assert.equal(reduced.width,192)
  assert.equal(reduced.height,144)
  assert.equal(reduced.data.length,192*144)
  input.data.fill(0)
  assert.ok(reduced.data.some(v=>v>0))
  assert.equal(createFrame({data:new Uint8Array(0),width:80,height:80}),null)
  assert.equal(frame(pattern,32,32),null)
  for(const b of [null,{},frame(pattern,144,192),{...reference,data:new Uint8Array(4)}]){
    assert.equal(registerFrames(reference,b).reason,'format')
  }
})

test('identical and independently brightened scenes align at zero shift',()=>{
  for(const next of [frame(pattern),frame((x,y)=>pattern(x,y)*.8+30)]){
    const result=registerFrames(reference,next)
    assert.equal(result.ok,true)
    assert.equal(result.dx,0)
    assert.equal(result.dy,0)
    assert.ok(result.matches>=7)
  }
})

test('translated background survives a new foreground object',()=>{
  for(const [dx,dy] of [[9,-6],[-11,5],[0,4]]){
    const next=frame((x,y)=> x>60&&x<131&&y>40&&y<102 ? 10 : pattern(x-dx,y-dy))
    const result=registerFrames(reference,next)
    assert.equal(result.ok,true)
    assert.equal(result.dx,dx/192)
    assert.equal(result.dy,dy/144)
  }
})

test('flat, purely linear and repeated patterns do not identify a scene',()=>{
  for(const draw of [()=>80,x=>x,(x,y)=>(Math.floor(x/4)+Math.floor(y/4))%2*255]){
    const input=frame(draw)
    assert.equal(registerFrames(input,input).ok,false)
  }
})

test('too much pan, zoom, opposing movement and unrelated texture fail closed',()=>{
  let seed=255
  const noise=()=>{ seed=(Math.imul(1664525,seed)+1013904223)>>>0;return seed>>>24 }
  const wrong=[
    frame((x,y)=>pattern(x-20,y)),
    frame((x,y)=>pattern(x+47,y)),
    frame((x,y)=>pattern(x*1.3,y*1.3)),
    frame((x,y)=>pattern(x+(y<72?6:-6),y)),
    frame(noise)
  ]
  for(const b of wrong){
    const result=registerFrames(reference,b)
    assert.equal(result.ok,false)
    assert.equal(result.dx,0)
    assert.equal(result.dy,0)
  }
  assert.equal(registerFrames(frame(noise),frame(noise)).ok,false)
})
