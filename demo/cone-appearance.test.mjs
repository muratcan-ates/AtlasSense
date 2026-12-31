import assert from 'node:assert/strict'
import {test} from 'node:test'
import {autoMapping} from './live-pipeline.mjs'
import {testCamera,measure} from './motion.mjs'
import {appearanceDistance,validAppearance,withConeAppearance} from './cone-appearance.mjs'

// A small Canvas 2D test double. getImageData must be an independent copy,
// just as on the browser's camera canvas.
function camera(paint,width=200,height=200){
  const c={width,height,calls:0}
  c.getContext=kind=>{
    assert.equal(kind,'2d')
    return {getImageData(x,y,w,h){
      c.calls++
      c.rect=[x,y,w,h]
      c.buffer=new Uint8ClampedArray(w*h*4)
      for(let j=0;j<h;j++)for(let i=0;i<w;i++){
        const color=paint(x+i+.5,y+j+.5)
        c.buffer.set([color[0],color[1],color[2],color[3]??255],(j*w+i)*4)
      }
      return {data:c.buffer}
    }}
  }
  return c
}
const sensor={width:192,height:144,getDepthInMeters:()=>2}
const cone={label:'traffic cone',score:.91,box:[.3,.1,.4,.8]}
const read=(c,item=cone)=>withConeAppearance(c,[item])[0].coneAppearance
const orange=[235,88,23],yellow=[230,211,40]

// Truncated conical silhouette, with a sloped upper stripe and rubber foot.
// Parameters act on the illustration only. The detection stays centred.
function fixture({color=orange,light=1,tilt=0,dx=0,dy=0,width=1,
                  stripe=.37,base=true,noise=0}={}){
  return camera((x,y)=>{
    const v=(y-20)/160-dy
    const u=(x-100)/80-dx+tilt*(v-.5)
    const inCone=Math.abs(u)<width*(.082+.42*v)
    let rgb=[100,96,93]
    if(inCone && v>=0 && v<=1){
      const level=v-.2*tilt*u
      rgb=level>.84 && base?[33,30,27]:Math.abs(level-stripe)<.09?[244,242,234]:color
    }
    return rgb.map((n,i)=>n*light+noise*Math.sin(x*4.1+y*5.3+i))
  })
}

test('paint, bands and base are quantised and do not identify a physical cone',()=>{
  const a=read(fixture()),b=read(fixture({color:yellow}))
  assert.ok(validAppearance(a)&&validAppearance(b))
  assert.ok(Object.isFrozen(a))
  assert.equal(a.length,6)
  assert.ok(a[2]>a[3] && a[5]>=3)
  assert.equal(appearanceDistance(a,read(fixture())),0)
  assert.ok(appearanceDistance(a,b)>=.55)
  assert.equal(appearanceDistance(a,b),appearanceDistance(b,a))
  assert.ok(appearanceDistance(a,read(fixture({stripe:.73})))>=.55)
  const noFoot=read(fixture({base:false}))
  assert.ok(noFoot[5]<a[5] && appearanceDistance(a,noFoot)>.20)
})

test('independent changes in exposure, width, roll and pan preserve useful support',()=>{
  const a=read(fixture())
  for(const variant of [{light:.42},{light:1.12},{width:.87},{tilt:-.22},{tilt:.24},{dx:.054},
                        {dx:-.05,noise:4},{dy:.022,tilt:.15,noise:3,light:.63}]){
    const b=read(fixture(variant)),d=appearanceDistance(a,b)
    assert.ok(d!==null && d<=.20,JSON.stringify({variant,a,b,d}))
  }
})

test('hue wraps, quantisation is bounded and malformed vectors give no evidence',()=>{
  const a=[358,0,4,0,0,4]
  assert.equal(appearanceDistance(a,[3,0,4,0,0,4]),0)
  assert.equal(appearanceDistance(a,[178,0,4,0,0,4]),1)
  for(const v of [null,{},[],[0,0,0,0,0],Array(6),[NaN,...a.slice(1)],
                  [360,...a.slice(1)],[0,-1,0,0,0,0],[0,4,5,4,4,4],[0,0,.1,0,0,0]]){
    assert.equal(validAppearance(v),false)
    assert.equal(appearanceDistance(v,a),null)
    assert.equal(appearanceDistance(a,v),null)
  }
})

test('no extraction for people, bad boxes, tiny cones, uncertain or unusable input',()=>{
  const c=camera(()=>orange)
  const weak={...cone,score:.59}
  const items=[null,{},weak,{...cone,score:1.01},{...cone,label:'person'},
    ...[[0,0,.035,.1],[0,0,.05,.075],[-.1,0,.3,.5],[0,.2,.4,.81],
        [0,0,NaN,.1],[.2,.3,.5,.1]].map(box=>({...cone,box}))]
  assert.deepEqual(withConeAppearance(c,items),items)
  assert.equal(c.calls,0)
  for(const unavailable of [null,{},camera(()=>orange,1024,512),
    {width:200,height:200,getContext:()=>null},
    {width:200,height:200,getContext:()=>({getImageData(){throw Error('tainted')}})}]){
    assert.equal(read(unavailable),undefined)
  }
  for(const paint of [()=>[255,255,255],()=>[41,19,0],()=>[255,130,12,0],
                       (x,y)=>y<90?orange:[15,89,215]]){
    assert.equal(read(camera(paint)),undefined)
  }
})

test('one read per capture, no metadata reuse, no retained pixel data or new non-cone tags',()=>{
  const c=camera(x=>x<100?orange:yellow)
  const first=Object.freeze({...cone,box:[.1,.1,.2,.4]})
  const second={...cone,box:[.7,.4,.2,.4]}
  const person={...cone,label:'person',coneAppearance:[0,0,0,0,0,0]}
  const [a,b,p]=withConeAppearance(c,[first,second,person])
  assert.equal(c.calls,1)
  assert.deepEqual(c.rect,[20,20,160,140])
  assert.ok(c.buffer.every(n=>n===0))
  assert.ok(appearanceDistance(a.coneAppearance,b.coneAppearance)>=.55)
  assert.ok(!('coneAppearance' in first))
  assert.ok(!('coneAppearance' in p))
  assert.equal(person.coneAppearance.length,6)
  assert.equal(read(null,a),undefined)
  const many=withConeAppearance(c,Array(28).fill(first))
  assert.equal(c.calls,2)
  assert.equal(many.filter(p=>p.coneAppearance).length,20)
})

test('the automatic map uses colour only for a close geometric tie with distinct observed paint',async()=>{
  for(const [second,center,expected] of [
    [yellow,orange,25],[yellow,yellow,26],[orange,orange,null],
    [yellow,[40,72,234],null],[yellow,[96,96,96],null]
  ]){
    const pose=testCamera()
    const proposal=x=>{
      const [u,v]=measure([x,0,-2],pose).screen
      return {...cone,box:[u-.05,v-.095,.1,.19]}
    }
    let now,items,notice
    const map=autoMapping({models:{open(){},close(){},detect:()=>items},
      clock:()=>now,notice:s=>{notice=s}})
    await map.start()
    const capture=async(time,detections,paint)=>{
      now=time+10
      items=detections
      const c=camera(paint)
      await map.capture({...pose,time},sensor,c)
      assert.equal(c.calls,1)
      assert.ok(c.buffer.every(n=>n===0))
    }
    const pair=[proposal(-.17),proposal(.17)]
    await capture(0,pair,x=>x<100?orange:second)
    await capture(250,pair.slice().reverse(),x=>x<100?orange:second)
    await capture(500,[proposal(0)],()=>center)
    const visible=map.visible(now)
    assert.equal(visible.length,2)
    assert.deepEqual(visible.filter(p=>p.current).map(p=>p.number),expected?[expected]:[])
    assert.equal(visible.filter(p=>p.visualMatch).length,expected?1:0)
    assert.equal(notice.includes('görünüm'),!!expected)
    for(const p of visible){
      for(const key of ['look','view','looks','coneAppearance','box'])assert.ok(!(key in p))
    }
    await map.close()
    assert.deepEqual(map.visible(now),[])
  }
})

test('a late detector, lost depth or session reset cannot trigger a pixel read',async()=>{
  for(const failure of ['reset','stale','depth','close']){
    const pending=Promise.withResolvers()
    const c=camera(()=>orange)
    const map=autoMapping({models:{open(){},close(){},detect:()=>pending.promise},
      clock:()=>failure==='stale'?1500:10,notice(){}})
    await map.start()
    const result=map.capture({...testCamera(),time:0},failure==='depth'?null:sensor,c)
    assert.equal(map.wants(300),false)
    if(failure==='reset')map.reset()
    if(failure==='close')await map.close()
    pending.resolve([cone])
    await result
    assert.equal(c.calls,0,failure)
    assert.deepEqual(map.visible(1600),[])
    if(failure!=='close')await map.close()
  }
})
