import assert from 'node:assert/strict'
import {test} from 'node:test'
import {SemanticMap,depthHints,snapshotDepth} from './semantic-map.mjs'
import {testCamera,cameraPoint,measure} from './motion.mjs'
import {autoMapping} from './live-pipeline.mjs'

const labels=['trash can','entrance','storefront']
const pose=testCamera()
const sensor={width:192,height:144,getDepthInMeters:()=>2}
const appearance=(label,hue)=>[labels.indexOf(label)+1,hue,hue,hue,4,4,4]
function box(label,x,{width=.27,height=.45,camera=pose,hue,score=.9}={}){
  const point=[x,0,-2],[u,v]=measure(point,camera).screen
  const z=-cameraPoint(point,camera.worldFromCamera)[2]
  const w=width*camera.projection[0]/(2*z),h=height*camera.projection[5]/(2*z)
  return {label,score,box:[u-w/2,v-h/2,w,h],
    streetAppearance:hue===undefined?undefined:appearance(label,hue)}
}
function scan(map,time,items,camera=pose,info=sensor){
  return map.ingest(snapshotDepth({time,...camera},info),items,time+5)
}
const near=(x,y)=>assert.ok(Math.abs(x-y)<1e-6,x+' vs '+y)

test('overlapping street detections compete inside their class before the shop gate',()=>{
  const map=new SemanticMap()
  for(const t of [0,250,500,750]){
    const camera=testCamera({x:.45*Math.sin(t),yaw:-8*Math.sin(t)})
    const detections=labels.flatMap(label=>[
      box(label,0,{width:.8,height:.8,camera}),
      box(label,.16,{width:.44,height:.44,camera,score:t?.99:.76})])
    const m=camera.worldFromCamera
    const pins=scan(map,t,detections.reverse(),camera,{...sensor,getDepthInMeters:u=>
      2/(m[10]-m[2]*(2*u-1)/camera.projection[0])})
    assert.equal(map.mergedStreetObjects,3)
    assert.equal(map.mergedCones,0)
    assert.equal(map.pendingStorefronts,t?0:1)
    assert.equal(pins.length,t?3:2)
    assert.equal(new Set(pins.map(p=>p.label)).size,pins.length)
    for(const pin of pins){
      assert.ok(Math.abs(pin.xyz[0])<.003) // cell-centre sampling on an oblique plane
      assert.equal(pin.repeated,pin.layer===2 && t>0)
    }
  }
  map.interrupt(1000)
  assert.equal(map.mergedStreetObjects,0)
  assert.equal(map.visible(1005).length,3)
  map.clear()
  assert.deepEqual(map.visible(0),[])
})

test('two neighbouring owners remain separate as their boxes grow and scores reverse',()=>{
  for(const label of labels){
    const map=new SemanticMap()
    for(const t of [0,250,500,750]){
      const w=t<500?.21:.88
      const items=[box(label,-.115,{width:w}),box(label,.115,{width:w,score:t<500?.8:.99})]
      const pins=scan(map,t,items)
      if(!t && label==='storefront')continue
      assert.equal(map.mergedStreetObjects,0)
      assert.deepEqual(pins.map(p=>p.number),t<500?[25,26]:[26,25])
    }
  }
})

test('same-class candidates with different measured ranges or strongly opposed looks are not collapsed',()=>{
  for(const mode of ['range','colour']){
    const map=new SemanticMap()
    const items=[-.078,.078].map((x,i)=>box('trash can',x,{width:.8,hue:mode==='colour'?i*150:0}))
    const info=mode==='range'?{...sensor,getDepthInMeters:u=>u<.5?2:2.16}:sensor
    assert.equal(scan(map,0,items,pose,info).length,2)
    assert.equal(map.mergedStreetObjects,0)
  }
})

test('a close appearance tie keeps the last measured anchor without granting stop approval',()=>{
  for(const label of labels)for(const side of [-1,1])for(const same of [true,false]){
    const map=new SemanticMap()
    const pair=[box(label,-.16,{hue:0}),box(label,.16,{hue:same?0:240})]
    for(const t of [0,250,500])scan(map,t,pair)
    const middle=box(label,0,{hue:side===1&&!same?240:0})
    for(const t of [750,1000,1250,1500]){
      const updates=scan(map,t,[middle])
      assert.equal(map.visible(t+5).length,2)
      if(same || label==='storefront' && t===750){
        assert.deepEqual(updates,[])
        continue
      }
      assert.equal(updates.length,1)
      const [selected]=updates
      assert.equal(selected.number,side===1?26:25)
      assert.equal(selected.visualMatch,true)
      assert.equal(selected.repeated,false)
      near(selected.xyz[0],side*.16)
      for(const key of ['look','view','looks','streetAppearance','box','size','clipped']){
        assert.ok(!(key in selected))
      }
    }
    if(!same && label==='entrance'){
      const real=[pair[side===1?1:0]]
      assert.equal(scan(map,1750,real)[0].repeated,false)
      assert.equal(scan(map,2000,real)[0].repeated,true)
    }
  }
})

test('no visual vote from one look, a wrong label, a replay, expired evidence or a recycled slot',()=>{
  for(const mode of ['one','type','late','cleared','replay']){
    const map=new SemanticMap()
    const pair=[box('entrance',-.16,{hue:0}),box('entrance',.16,{hue:240})]
    scan(map,0,pair)
    if(mode==='cleared'){
      scan(map,250,pair)
      map.clear()
      scan(map,0,pair)
    }
    if(mode==='replay')scan(map,0,pair)
    if(mode==='type'||mode==='late')scan(map,250,pair)
    const middle=box('entrance',0,{hue:0})
    if(mode==='type')middle.streetAppearance=appearance('trash can',0)
    const time=mode==='late'?8200:500
    assert.deepEqual(scan(map,time,[middle]),[])
    assert.ok(map.visible(time+5).every(p=>!p.current))
  }
})

test('a short matching history limits drift after a gap, sustained changes still move the pin',()=>{
  for(const label of labels){
    const map=new SemanticMap()
    const see=(t,x)=>scan(map,t,[box(label,x,{hue:235})])[0]
    for(const t of [0,250,500])see(t,0)
    scan(map,750,[])
    if(label==='storefront')assert.equal(see(3750,.08),undefined)
    const back=see(4000,.08)
    near(back.xyz[0],0)
    assert.equal(back.number,25)
    assert.equal(back.repeated,label==='storefront')
    see(4250,.08)
    near(see(4500,.08).xyz[0],.08)
  }
})

test('a partially visible box matching a known surface cannot make a phantom or rearm a stop',()=>{
  for(const label of labels)for(const axis of [0,1])for(const side of [-1,1]){
    const map=new SemanticMap()
    const full=box(label,0,{width:1.6,height:1.6})
    for(const t of [0,250,500])scan(map,t,[full])
    const margin=2/pose.projection[axis?5:0]
    const camera=testCamera(axis?{y:-side*margin}:{x:side*margin})
    const clipped=box(label,0,{width:1.6,height:1.6})
    // The pin now projects exactly at the image edge. Only half remains.
    clipped.box[axis+2]/=2
    clipped.box[axis]=side>0?0:1-clipped.box[axis+2]
    for(const t of [750,1000,1250]){
      assert.deepEqual(scan(map,t,[clipped],camera),[])
      assert.equal(map.partialObjects.length,1)
      const [last]=map.visible(t+5)
      assert.equal(last.seen,500)
      assert.ok(!last.current&&!last.repeated)
      near(last.xyz[0],0)
    }
    if(label==='storefront')assert.deepEqual(scan(map,1500,[full]),[])
    const [restored]=scan(map,1750,[full])
    assert.equal(restored.number,25)
    assert.equal(map.partialObjects.length,0)
    assert.equal(restored.repeated,label==='storefront')
  }
})

test('a partial doorway or shop cannot qualify for a stop until fully framed twice',()=>{
  for(const label of ['entrance','storefront']){
    const map=new SemanticMap()
    const clipped={label,score:.92,box:[0,.35,.25,.3]}
    const full={label,score:.92,box:[.01,.35,.25,.3]}
    scan(map,0,[clipped])
    assert.deepEqual(scan(map,250,[clipped]),[])
    assert.deepEqual(map.visible(255),[])
    const first=scan(map,500,[full])
    assert.ok(!first[0]?.repeated)
    assert.equal(scan(map,750,[full])[0].repeated,true)
  }
})

test('narrow street boxes can schedule rotated fine tiles but never propagate missing depth',()=>{
  for(const label of labels){
    const first=snapshotDepth({time:0,...pose},sensor)
    const item={label,u:.5,v:.5,box:[.481,.45,.038,.1],score:.95}
    const hints=depthHints(first,[item])
    assert.ok(hints.targets[0].ray)
    const camera=testCamera({yaw:12})
    const [u]=measure([0,0,-2],camera).screen
    const proposal={...item,box:[u-.019,.45,.038,.1]}
    const map=new SemanticMap()
    for(const time of [250,500]){
      const snap=snapshotDepth({time,...camera},sensor,hints)
      const hits=map.ingest(snap,[proposal],time+5)
      if(time===250 && label==='storefront')continue
      assert.equal(hits.length,1)
      near(hits[0].xyz[0],0)
    }
    const missing=snapshotDepth({time:750,...camera},{...sensor,
      getDepthInMeters:x=>Math.abs(x-u)<.04?NaN:2},hints)
    assert.deepEqual(map.ingest(missing,[proposal],755),[])
  }
})

test('XR reports street and cone merges separately and rejects a stalled readback',async()=>{
  let now=0,summary='',delay=0
  const canvas={width:320,height:320,getContext:()=>({getImageData(x,y,w,h){
    now+=delay
    return {data:new Uint8ClampedArray(4*w*h)}
  }})}
  const items=['traffic cone','entrance'].flatMap(label=>[0,.13].map(x=>box(label,x,{width:.58})))
  const auto=autoMapping({models:{open(){},detect:()=>items,close(){}},clock:()=>now,notice:s=>{summary=s}})
  await auto.start()
  await auto.capture({time:0,...pose},sensor,canvas)
  assert.match(summary,/1 yinelenen koni kutusu/)
  assert.match(summary,/1 yinelenen sokak tespiti/)
  assert.equal(auto.visible(10).length,2)
  now=250
  delay=1201
  await auto.capture({time:250,...pose},sensor,canvas)
  assert.match(summary,/gecikti/)
  assert.ok(auto.visible(now).every(p=>!p.current))
  await auto.close()
})


test('slow pans from both directions and diagonal corner crops never drag a building along',()=>{
  const f=pose.projection[0]/4
  for(const corner of [true,false])for(const reverse of [true,false]){
    const map=new SemanticMap()
    const xs=[0,0,.4,.65,.9,1.15,1.4,1.65,1.9,1.9]
    if(reverse)xs.reverse()
    for(const [i,x] of xs.entries()){
      const camera=testCamera({x,y:corner?-x:0})
      const l=Math.max(0,.5+(-1-x)*f),w=.5+(1-x)*f-l
      const item={label:'storefront',score:.9,box:corner?[l,l,w,w]:[l,.2,w,.6]}
      scan(map,i*250,[item],camera)
      const pins=map.visible(i*250+10)
      assert.ok(pins.length<=1)
      for(const pin of pins){
        near(pin.xyz[0],0)
        near(pin.xyz[1],0)
        if(x>0)assert.ok(!pin.repeated && !pin.current)
      }
    }
    assert.equal(map.visible(2300).length,1)
  }
})

test('competing proposals cannot arm a stop or make the first score the permanent winner',()=>{
  for(const label of labels)for(const first of [-1,1]){
    const map=new SemanticMap()
    for(const t of [0,250,500,750]){
      const direction=t===0?first:-first
      const items=[-1,1].map(side=>box(label,side*.09,{width:.82,height:.84,score:side===direction?.95:.88}))
      const pins=scan(map,t,items)
      assert.equal(map.mergedStreetObjects,1)
      if(t===0 && label==='storefront')continue
      assert.equal(pins.length,1)
      near(pins[0].xyz[0],0)
      assert.equal(pins[0].competing,true)
      assert.equal(pins[0].repeated,false)
    }
    const clean=box(label,.09,{width:.82,height:.84})
    const [firstClear]=scan(map,1000,[clean])
    near(firstClear.xyz[0],.09)
    assert.ok(!firstClear.repeated && !firstClear.competing)
    const [secondClear]=scan(map,1250,[clean])
    assert.equal(secondClear.repeated,label!=='trash can')
    assert.equal(secondClear.number,25)
  }
})

test('a conflict cannot borrow depth from the gap between two measured boxes',()=>{
  const map=new SemanticMap()
  // The centres are over four coarse cells apart. Corrupt only the
  // intervening cell. Reuse a measured proposal, never the gap or its depth.
  const camera=testCamera()
  camera.projection[0]=3
  const depth={...sensor,getDepthInMeters:u=>u>.5 && u<.52?3:2}
  const items=[-.11,.11].map(x=>box('entrance',x,{camera,width:.68,height:.65}))
  for(const t of [0,250,500]){
    const [pin]=scan(map,t,items,camera,depth)
    assert.ok(pin.competing && !pin.repeated)
    near(Math.abs(pin.xyz[0]),.11)
    near(pin.xyz[2],-2)
  }
})
