import {test} from 'node:test'
import assert from 'node:assert/strict'
import {withConeAppearance} from './cone-appearance.mjs'
import {autoMapping} from './live-pipeline.mjs'
import {testCamera} from './motion.mjs'
import {validStreetAppearance,streetDistance} from './street-appearance.mjs'

const labels=['trash can','entrance','storefront']
const red=[216,27,27],blue=[23,23,198],green=[38,215,38]
const item=(label,box=[0,0,1,1])=>({label,score:.9,box})

function camera(paint,width=100,height=100){
  const c={width,height,calls:0}
  c.getContext=()=>({getImageData(x,y,w,h){
    c.calls++
    c.rectangle=[x,y,w,h]
    const data=c.copy=new Uint8ClampedArray(4*w*h)
    for(let j=0;j<h;j++)for(let i=0;i<w;i++){
      const [r,g,b,a=255]=paint((x+i+.5)/width,(y+j+.5)/height)
      data.set([r,g,b,a],4*(j*w+i))
    }
    return {data}
  }})
  return c
}
const read=(label,c)=>withConeAppearance(c,[item(label)])[0].streetAppearance

test('a lid, lintel or fascia, middle and pooled sides use compact class-bound evidence',()=>{
  for(const [index,label] of labels.entries()){
    const top=label==='storefront'?.34:.25
    const paint=(x,y)=>y<top?red:x<.29||x>.71?blue:green
    const a=read(label,camera(paint))
    assert.equal(a.length,7)
    assert.equal(a[0],index+1)
    assert.deepEqual(a.slice(1,4),[0,120,240])
    assert.ok(Object.isFrozen(a))
    assert.ok(validStreetAppearance(label,a))
    assert.equal(streetDistance(label,a,a),0)
    for(const other of labels.filter(k=>k!==label)){
      assert.equal(validStreetAppearance(other,a),false)
      assert.equal(streetDistance(other,a,a),null)
    }
    // Exposure, mirroring and a small camera shift preserve the zones.
    const variant=camera((x,y)=>paint(1-x+.01,y+.01).map(v=>v*.54))
    const d=streetDistance(label,a,read(label,variant))
    assert.ok(d!==null && d<=.20)
    assert.ok(variant.copy.every(v=>v===0))
  }
})

test('relative contrast can describe a neutral entrance, but flat grey or a dark crop cannot',()=>{
  const opening=camera((x,y)=>x>.28&&x<.72&&y>.24?[35,35,35]:[187,187,187])
  assert.deepEqual(read('entrance',opening),[2,360,360,360,4,0,4])
  for(const color of [[110,110,110],[12,4,4],[120,255,130,0],[255,255,255]]){
    for(const label of labels)assert.equal(read(label,camera(()=>color)),undefined)
  }
})

test('wraparound, single-zone disagreements and missing colour do not force a distinction',()=>{
  const a=[1,358,359,2,4,4,4],b=[1,4,3,4,4,4,4]
  assert.ok(streetDistance('trash can',a,b)<=.2)
  for(const second of [[1,0,0,123,4,4,4],[1,0,0,0,4,8,4]]){
    const d=streetDistance('trash can',a,second)
    assert.ok(d>.2 && d<.55)
  }
  assert.equal(streetDistance('trash can',a,[1,360,360,360,8,4,0]),null)
  for(const label of labels){
    const r=read(label,camera(()=>red)),b=read(label,camera(()=>blue))
    const d=streetDistance(label,r,b)
    assert.ok(d>=.55 && d<=1)
    assert.equal(d,streetDistance(label,b,r))
  }
})

test('invalid summaries, weak or unsupported classes and tiny crops provide no evidence',()=>{
  const a=[2,4,5,6,4,4,4]
  for(const bad of [null,{},[],Array(7),a.slice(1),[2,...Array(6)],[2,361,2,3,4,5,6],
                     [2,1,2,3,4,9,0],[2,1,2,3,-1,4,4],[2,.5,2,3,4,4,4],
                     [2,NaN,2,3,4,4,4],[2,360,360,360,4,4,4]]){
    assert.equal(validStreetAppearance('entrance',bad),false)
    assert.equal(streetDistance('entrance',a,bad),null)
    assert.equal(streetDistance('entrance',bad,a),null)
  }
  const c=camera(()=>blue)
  const detections=[item('person'),item('building'),item('constructor'),item('door'),
    item('trash can',[.1,.1,.11,.2]),item('storefront',[.1,.1,.15,.16]),
    item('entrance',[.1,.1,.21,.15]),{...item('entrance'),score:.59},
    item('entrance',[.1,.1,NaN,.45]),item('trash can',[-.1,.1,.6,.7])]
  assert.deepEqual(withConeAppearance(c,detections),detections)
  assert.equal(c.calls,0)
  for(const [label,w,h] of [['trash can',12,14],['entrance',12,16],['storefront',16,12]]){
    assert.ok(validStreetAppearance(label,read(label,camera(()=>blue,w,h))))
  }
})

test('mixed captures use a single bounded copy, clear pixels and preserve cone capacity',()=>{
  const c=camera((x,y)=>x<.5?red:blue)
  const items=[item('entrance',[.1,.2,.2,.4]),item('storefront',[.6,.3,.3,.2]),
    item('trash can',[.2,.5,.2,.4]),item('traffic cone',[.65,.5,.2,.4])]
  const seen=withConeAppearance(c,items)
  assert.equal(c.calls,1)
  assert.deepEqual(c.rectangle,[10,20,80,70])
  assert.ok(c.copy.every(v=>v===0))
  assert.deepEqual(seen.slice(0,3).map(p=>p.streetAppearance[1]),[0,240,0])
  assert.equal(seen.at(-1).coneAppearance[0],240)
  assert.ok(items.every(p=>!p.coneAppearance&&!p.streetAppearance))
  const many=withConeAppearance(c,[...Array(25).fill(items[0]),...Array(3).fill(items[3])])
  assert.equal(c.calls,2)
  assert.equal(many.filter(p=>p.coneAppearance).length,3)
  assert.equal(many.filter(p=>p.streetAppearance).length,17)
})

test('injected evidence is discarded even if readback is unavailable or fails',()=>{
  const original=Object.freeze({...item('entrance'),streetAppearance:[2,0,0,0,4,4,4]})
  const bad=new Uint8ClampedArray(30).fill(112)
  for(const c of [null,camera(()=>blue,641,140),
      {width:100,height:100,getContext(){throw Error('unavailable')}},
      {width:100,height:100,getContext:()=>({getImageData:()=>({data:bad})})}]){
    const [first,second]=withConeAppearance(c,[original,{...original,label:'person'}])
    assert.ok(!('streetAppearance' in first) && !('streetAppearance' in second))
  }
  assert.ok(original.streetAppearance)
  assert.ok(bad.every(v=>v===0))
})

test('pixels in the live pipeline break a close tie only for distinct street appearances',async()=>{
  const pose=testCamera()
  const depth={width:192,height:144,getDepthInMeters:()=>2}
  for(const label of labels)for(const same of [true,false]){
    let items,notice,now
    const map=autoMapping({models:{open(){},close(){},detect:()=>items},
      clock:()=>now,notice:text=>{notice=text}})
    await map.start()
    for(const time of [0,250,500,750,1000]){
      const pair=time<750
      items=pair?[item(label,[.39,.4,.1,.2]),item(label,[.51,.4,.1,.2])]:[item(label,[.45,.4,.1,.2])]
      const c=camera(x=>pair && x<.5 && !same?red:blue,200,200)
      now=time+5
      await map.capture({...pose,time},depth,c)
      assert.equal(c.calls,1)
      assert.ok(c.copy.every(v=>v===0))
    }
    const pins=map.visible(now)
    assert.equal(pins.length,2)
    const current=pins.filter(p=>p.current)
    assert.deepEqual(current.map(p=>p.number),same?[]:[26])
    assert.ok(current.every(p=>p.visualMatch && !p.repeated))
    assert.equal(notice.includes('sokak nesnesi görünüm'),!same)
    await map.close()
  }
})
