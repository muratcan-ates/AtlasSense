import {test} from 'node:test'
import assert from 'node:assert/strict'
import {cameraPoint,measure,overlayPins,testCamera} from './motion.mjs'
import {depthHints,SemanticMap,snapshotDepth} from './semantic-map.mjs'
import {autoMapping,imageResults} from './live-pipeline.mjs'

const depth=getDepthInMeters=>({width:192,height:144,getDepthInMeters})
const pose=testCamera()
const box=(u,v,w,h,score=.9)=>({label:'traffic cone',box:[u-w/2,v-h/2,w,h],score})
function target(x,z=2,width=.3,score=.9,camera=pose){
  const [u,v]=measure([x,0,-z],camera).screen
  return box(u,v,width*camera.projection[0]/(2*z),.52*camera.projection[5]/(2*z),score)
}
function scan(map,time,items,z=2,camera=pose){
  const token=snapshotDepth({time,...camera},depth(()=>z))
  return map.ingest(token,items,time+10)
}

test('duplicate boxes collapse before slot allocation, even below detector NMS',()=>{
  const map=new SemanticMap()
  const a=target(0,2,.24),b=target(.13,2,.24,.79)
  const points=scan(map,0,[b,a,target(-.36)])
  assert.deepEqual(points.map(p=>p.number),[25,26])
  assert.equal(map.mergedCones,1)
  // The displaced echo now has the higher confidence. Its position must
  // not win over the agreeing measurement and must not split after repeats.
  for(const time of [250,500,750]){
    const hits=scan(map,time,[{...b,score:.99},target(-.36),a])
    assert.equal(hits.length,2)
    assert.equal(map.mergedCones,1)
    assert.deepEqual(map.visible(time+10).map(p=>p.number),[25,26])
    assert.ok(Math.abs(hits.find(p=>p.number===25).xyz[0])<1e-6)
  }
  map.interrupt(850)
  assert.equal(map.mergedCones,0)
  map.clear()
  assert.equal(scan(map,0,[b]).length,1)
})

test('two earlier independent world positions survive increased image overlap',()=>{
  const map=new SemanticMap()
  for(const t of [0,250])assert.equal(scan(map,t,[target(0,2,.2),target(.23,2,.2)]).length,2)
  const hits=scan(map,500,[target(.23,2,.52),target(0,2,.52)])
  assert.deepEqual(hits.map(p=>p.number),[26,25])
  assert.equal(map.mergedCones,0)
})

test('current XR notice distinguishes merged proposals from measured locations',async()=>{
  let notice=''
  const auto=autoMapping({models:{open(){},close(){},detect:()=>[target(0),target(.13)]},
    notice:s=>{notice=s},clock:()=>50})
  await auto.start()
  await auto.capture({...pose,time:0},depth(()=>2),{})
  assert.match(notice,/2 tespit · 1 konum ölçümü · 1 yinelenen koni kutusu/)
  assert.equal(auto.visible(50).length,1)
  auto.reset()
  assert.equal(auto.visible(60).length,0)
  await auto.close()
})

test('a range jump does not rearm a pin or occupy a spare slot, even after an interruption',()=>{
  const map=new SemanticMap()
  const a=target(0)
  for(const t of [0,250])scan(map,t,[a])
  map.interrupt(1500)
  for(const t of [2250,2500,2750,3000,3250,3500,5000,7000,8200]){
    assert.deepEqual(scan(map,t,[a],3),[])
    assert.equal(map.pendingRelocations,1)
    const old=map.visible(t+10)
    assert.equal(old.length,1)
    assert.equal(old[0].current,false)
    assert.equal(old[0].seen,250)
    assert.deepEqual(old[0].xyz,[0,0,-2])
  }
  assert.deepEqual(map.visible(8250),[])
})

test('only two agreeing fresh range and size changes relocate a unique cone',()=>{
  for(const gap of ['camera','missing','range','size','timeout']){
    const map=new SemanticMap()
    const a=target(0),far=target(0,3)
    for(const time of [0,250])scan(map,time,[a])
    assert.deepEqual(scan(map,500,[far],3),[])
    if(gap==='camera')map.interrupt(750)
    if(gap==='missing')scan(map,750,[])
    if(gap==='range')scan(map,750,[target(0,2.7)],2.7)
    if(gap==='size')scan(map,750,[a],3)
    const time=gap==='timeout'?2250:1000
    assert.deepEqual(scan(map,time,[far],3),[],gap)
    const [moved]=scan(map,time+250,[far],3)
    assert.equal(moved.number,25)
    assert.deepEqual(moved.xyz,[0,0,-3])
    assert.equal(map.visible(time+260).length,1)
    assert.ok(!('box' in moved) && !('size' in moved))
    // A similarly supported return towards the camera reuses the slot.
    assert.deepEqual(scan(map,time+500,[a]),[])
    assert.equal(scan(map,time+750,[a])[0].number,25)
  }
})

test('the same old cone cannot accept two independent range returns',()=>{
  const map=new SemanticMap()
  for(const t of [0,250])scan(map,t,[target(0)])
  for(const t of [500,750,1000]){
    const both=scan(map,t,[target(-.16,3),target(.16,3)],3)
    assert.equal(both.length,0)
    assert.deepEqual(map.visible(t+10).map(p=>[p.number,p.seen]),[[25,250]])
  }
})

test('after a miss one noisy return is held but agreeing raw observations can shift the anchor',()=>{
  const map=new SemanticMap()
  for(const t of [0,250])scan(map,t,[target(0)])
  scan(map,500,[])
  const [back]=scan(map,750,[target(.14)])
  assert.deepEqual(back.xyz,[0,0,-2])
  assert.equal(back.current,true)
  scan(map,1000,[target(.14)])
  const [moved]=scan(map,1250,[target(.14)])
  assert.ok(Math.abs(moved.xyz[0]-.14)<1e-6)
  assert.equal(moved.number,back.number)
})

test('a narrow cone schedules the new ray then moves its depth tile with the phone',()=>{
  const world=[0,0,-2.5],map=new SemanticMap()
  let hints
  function frame(time,options,valid=true){
    const camera=testCamera(options)
    const [u,v]=measure(world,camera).screen
    const z=-cameraPoint(world,camera.worldFromCamera)[2]
    const item=box(u,v,.039,.095)
    let reads=0
    const sensor=depth(()=>++reads>48*48 && !valid ? NaN : z)
    const token=snapshotDepth({...camera,time},sensor,hints)
    assert.ok(reads<=48*48+121)
    hints=depthHints(token,imageResults([item],1))
    return map.ingest(token,[item],time+20)
  }
  assert.deepEqual(frame(0,{}),[])
  // A 10 degree pan shifts the centre out of the original 11x11 tile.
  const [first]=frame(250,{yaw:10})
  assert.ok(first.current)
  const [next]=frame(500,{x:.34,yaw:-9,pitch:3,roll:5})
  assert.equal(next.number,first.number)
  assert.equal(next.seen,500)
  assert.ok(Math.hypot(...next.xyz.map((n,i)=>n-world[i]))<.001)
  assert.deepEqual(frame(750,{x:.45,yaw:-10},false),[])
  assert.equal(map.visible(770)[0].current,false)
  assert.deepEqual(frame(1800,{x:.45,yaw:-10}),[])
  assert.equal(map.visible(1820)[0].seen,500)
})

test('manual overrides are one-to-one, order independent, temporary and class specific',()=>{
  const pin=(x,number)=>Object.freeze({number,name:'Koni',layer:1,xyz:[x,0,-2]})
  const a=pin(0,1),b=pin(.25,2)
  const auto=Object.freeze([pin(.1,25),pin(-.17,26)])
  assert.deepEqual(overlayPins([a],auto),[a,auto[1]])
  for(const manual of [[a,b],[b,a]]){
    for(const observed of [auto,[...auto].reverse()])assert.deepEqual(overlayPins(manual,observed),manual)
  }
  assert.deepEqual(overlayPins([],auto),auto)
  const other=[{...pin(0,27),name:'Çöp kutusu'},pin(.21,28),{...pin(0,29),layer:0}]
  assert.deepEqual(overlayPins([a],other),[a,...other])
})

test('non-cones still suppress a chain of near-identical measured candidates',()=>{
  for(const label of ['person','trash can','entrance']){
    const map=new SemanticMap()
    const detections=[0,.07,.14].map((x,i)=>({...target(x,2,.3,.98-i/10),label}))
    const hits=scan(map,0,detections)
    assert.equal(hits.length,1,label)
    assert.equal(hits[0].score,.98)
    assert.equal(map.mergedCones,0)
  }
})
