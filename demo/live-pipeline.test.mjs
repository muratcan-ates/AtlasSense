import assert from 'node:assert/strict'
import {test} from 'node:test'
import {autoMapping,imageResults} from './live-pipeline.mjs'
import {localModels} from './live-models.mjs'
import {MotionMap,testCamera} from './motion.mjs'

const frame=(time,x=0)=>({...testCamera({x}),time})
const depth={width:96,height:72,getDepthInMeters:()=>2}
const box=(label,score=.9)=>({label,score,box:[.4,.4,.2,.2],depth:.8})
const bench=box('bench')
const hold=()=>Promise.withResolvers()
function scene(detect=()=>[bench],loopClosure=false,poseGraph=false,jointMap=false,uncertaintyMap=false,multiviewMap=false){
  const events=[]
  const state={time:0,events,changes:0,disposals:0}
  state.auto=autoMapping({
    models:{name:'test',open(){},detect,close(){state.disposals++}},
    notice:s=>events.push(s),clock:()=>state.time,changed:()=>state.changes++,loopClosure,poseGraph,jointMap,uncertaintyMap,multiviewMap
  })
  state.send=(time,info=depth,x=0,delay=20)=>{
    state.time=time+delay
    return state.auto.capture(frame(time,x),info,{})
  }
  return state
}

test('ordinary camera filters invalid scores and unknown geometry without adding metres',()=>{
  const objects=imageResults([null,box('car',.59),box('N/A'),box('person'),box('car'),bench,
    {...bench,box:[.7,.7,2,2]}, {...box('dog'),depth:null}],.75)
  assert.deepEqual(objects.map(p=>p.layer),[0,1,2,0])
  assert.ok(objects.every(p=>p.relative))
  assert.equal(objects.at(-1).xyz,null)
  assert.equal(imageResults(Array(44).fill(bench),1).length,20)
})

test('XR has one model call in flight and detaches the input pose and depth',async()=>{
  const pending=hold()
  const {auto,events}=scene(()=>pending.promise)
  assert.equal(auto.wants(0),false)
  await auto.start()
  const sample=frame(0,.35),sensor={...depth}
  const work=auto.capture(sample,sensor,{})
  sample.worldFromCamera.fill(0)
  sensor.getDepthInMeters=()=>{throw Error('expired')}
  assert.equal(auto.wants(500),false)
  pending.resolve([bench])
  await work
  assert.equal(auto.wants(199),false)
  assert.equal(auto.wants(200),true)
  const [pin]=auto.visible(0)
  assert.deepEqual(pin.xyz,[.35,0,-2])
  assert.match(events.at(-1),/1 konum ölçümü/)
})

test('late jobs and stale callbacks cannot restore markers after a reset or close',async()=>{
  for(const action of ['reset','close']){
    const pending=hold(),s=scene(()=>pending.promise)
    await s.auto.start()
    const work=s.send(0)
    s.auto[action]()
    pending.resolve([bench])
    await work
    assert.equal(s.changes,0)
    assert.deepEqual(s.auto.visible(30),[])
    assert.equal(s.auto.wants(500),action==='reset')
    assert.equal(s.disposals,action==='close'?1:0)
  }
})

test('XR text survives missing depth but rejects injected relative depth and late analysis',async()=>{
  const s=scene()
  await s.auto.start()
  await s.send(0,null)
  assert.match(s.events.at(-1),/0 konum ölçümü.*derinlik yok.*Bank.*Sabit adayı/)
  assert.deepEqual(s.auto.visible(20),[])
  await s.send(300,depth,0,1201)
  assert.match(s.events.at(-1),/gecikti/)
  assert.deepEqual(s.auto.visible(1501),[])
  await s.send(1550)
  assert.equal(s.auto.visible(1570).length,1)
  assert.equal(s.auto.visible(3550).length,1)
  assert.match(s.events.at(-1),/Yeni analiz/)
})

test('only two nearby, recent observations of a visible structure enable a manual stop',async()=>{
  const s=scene(),map=new MotionMap()
  await s.auto.start()
  async function sample(time,x){
    map.update(frame(time,x))
    await s.send(time,depth,x)
    return s.auto.visible(s.time)[0]
  }
  const first=await sample(0,0)
  assert.equal(map.confirmLandmark(first,20),'stale')
  assert.equal((await sample(250,.3)).repeated,false)
  assert.equal((await sample(500,0)).repeated,false)
  const candidate=await sample(750,.04)
  assert.equal(candidate.repeated,true)
  assert.equal(map.pins.length,0)
  assert.equal(map.confirmLandmark({...candidate,layer:0},770),'stale')
  assert.equal(map.confirmLandmark({...candidate,seen:800},770),'stale')
  assert.equal(map.confirmLandmark({...candidate,xyz:[0,0,3]},770),'stale')
  assert.equal(map.confirmLandmark(candidate,951),'stale')
  assert.equal(map.confirmLandmark(candidate,770),'added')
  assert.equal(map.confirmLandmark(candidate,770),'duplicate')
  assert.deepEqual(map.pins[0].xyz,first.xyz)
  assert.equal(map.pins[0].number,1)
  assert.equal(map.pins[0].score,undefined)
  for(let t=1000;t<=2100;t+=500)map.update(frame(t,0))
  assert.equal(map.confirmLandmark(candidate,2010),'stale')
  map.clear()
  assert.equal(map.pins.length,0)
  assert.equal(map.confirmLandmark(candidate,2010),'stale')
})

test('unavailable model leaves no projected marks and calls dispose',async()=>{
  const s=scene(()=>{throw Error('offline')})
  await s.auto.start()
  await s.send(0)
  assert.equal(s.disposals,1)
  assert.equal(s.auto.wants(300),false)
  assert.match(s.events.at(-1),/Elle işaretleyebilir/)
})

test('ordinary detection can begin before relative depth and recovers from depth failure',async()=>{
  const pending=hold(),log=[]
  const models=localModels({relative:true,progress:msg=>log.push(msg),
    load:async()=>{throw Error('no MediaPipe')},
    backup:async(progress,opts)=>{
      assert.deepEqual(opts,{detectorOnly:true})
      return {name:'backup',detect:()=>[bench],dispose:()=>log.push('detector stopped')}
    },
    depthLoader:()=>pending.promise
  })
  await models.open()
  assert.equal(models.name,'backup')
  assert.deepEqual(await models.detect({}),[bench])
  pending.resolve({attach(){throw Error('no memory')},dispose:()=>log.push('depth stopped')})
  assert.deepEqual(await models.detect({}),[bench])
  assert.deepEqual(await models.detect({}),[bench])
  await models.close()
  assert.deepEqual(log.filter(s=>s.endsWith('stopped')),['depth stopped','detector stopped'])
})

test('closing waits for active inference and pending resources exactly once',async()=>{
  const task=hold(),loading=hold(),released=[]
  const models=localModels({relative:true,
    load:async()=>({detect:()=>task.promise,dispose:()=>released.push(1)}),
    depthLoader:()=>loading.promise
  })
  await models.open()
  const result=models.detect({})
  await assert.rejects(models.detect({}))
  const closed=models.close()
  assert.deepEqual(released,[])
  task.resolve([bench])
  assert.deepEqual(await result,[])
  loading.resolve({dispose:()=>released.push(2)})
  await Promise.all([closed,models.close()])
  assert.deepEqual(released.sort(),[1,2])
  await assert.rejects(models.detect({}))
})

test('XR reports actual shop measurements while waiting for a second consistent capture',async()=>{
  const s=scene(()=>[box('storefront'),box('traffic cone')])
  await s.auto.start()
  await s.send(0)
  assert.match(s.events.at(-1),/2 konum ölçümü.*1 mağaza adayı ikinci ölçümü bekliyor/)
  assert.deepEqual(s.auto.visible(20).map(p=>p.label),['traffic cone'])
  // A renderer callback skipped by throttling is not an analysed frame.
  s.auto.capture(frame(180),null,null)
  await s.send(250)
  assert.doesNotMatch(s.events.at(-1),/bekliyor/)
  const pin=s.auto.visible(270).find(p=>p.label==='storefront')
  const map=new MotionMap()
  map.update(frame(250))
  assert.equal(map.pins.length,0)
  assert.equal(map.confirmLandmark(pin,270),'added')
})

test('XR shop candidates cannot bridge an unavailable image, missing depth, reset or late result',async()=>{
  for(const action of ['camera','depth','reset','late']){
    const s=scene(()=>[box('storefront')])
    await s.auto.start()
    await s.send(0)
    if(action==='camera')s.auto.capture(frame(200),depth,null)
    if(action==='depth')await s.send(200,null)
    if(action==='reset')s.auto.reset()
    if(action==='late')await s.send(200,depth,0,1201)
    await s.send(1450)
    assert.deepEqual(s.auto.visible(1470),[])
    assert.match(s.events.at(-1),/ikinci ölçümü bekliyor/)
    await s.send(1700)
    assert.equal(s.auto.visible(1720)[0].repeated,true)
    await s.auto.close()
    assert.deepEqual(s.auto.visible(1800),[])
  }
})

const narrowDoor={...box('entrance'),box:[.26,.89,.04,.10]}
const coarse=48*48
async function depthPass(s,time,{x=0,read=()=>2,width=120,height=160}={}){
  let calls=0
  const work=s.send(time,{width,height,getDepthInMeters(u,v){return read(u,v,++calls)}},x)
  const captured=calls
  await work
  assert.equal(calls,captured,'depth reads must finish before inference yields')
  assert.ok(calls<=coarse+4*11*11)
  return calls
}

test('a narrow entrance needs one hint and then two measured positions to repeat',async()=>{
  const s=scene(()=>[narrowDoor])
  await s.auto.start()
  assert.equal(await depthPass(s,0),coarse)
  assert.deepEqual(s.auto.visible(s.time),[])
  assert.ok(await depthPass(s,1000)>coarse)
  const [first]=s.auto.visible(s.time)
  assert.equal(first.repeated,false)
  await depthPass(s,1250)
  const [next]=s.auto.visible(s.time)
  assert.equal(next.number,first.number)
  assert.equal(next.repeated,true)
})

test('the small-box hint carries neither camera pose nor depth to the next image',async()=>{
  const s=scene(()=>[narrowDoor])
  await s.auto.start()
  await depthPass(s,0,{x:-.1,read:()=>4})
  await depthPass(s,250,{x:.15,read:()=>1.5})
  const [pin]=s.auto.visible(s.time)
  assert.equal(pin.seen,250)
  assert.equal(pin.xyz[2],-1.5)
  const expectedX=.15+(2*.28-1)*1.5/frame(250,.15).projection[0]
  assert.ok(Math.abs(pin.xyz[0]-expectedX)<1e-9)
})

test('a missing detection, reset or expired hint cannot place the previous entrance',async()=>{
  for(const action of ['missing','reset','gap']){
    let detections=[narrowDoor]
    const s=scene(()=>detections)
    await s.auto.start()
    await depthPass(s,0)
    if(action==='missing'){
      detections=[]
      await depthPass(s,250)
      assert.deepEqual(s.auto.visible(s.time),[])
      detections=[narrowDoor]
    }
    if(action==='reset')s.auto.reset()
    assert.equal(await depthPass(s,action==='gap'?1001:500),coarse)
    assert.deepEqual(s.auto.visible(s.time),[])
  }
})

test('missing and mixed fine depth cannot turn a valid coarse grid into a location',async()=>{
  for(const fine of [()=>NaN,u=>u<.28?1:4]){
    const s=scene(()=>[narrowDoor])
    await s.auto.start()
    await depthPass(s,0)
    assert.ok(await depthPass(s,250,{read:(u,v,i)=>i<=coarse?2:fine(u)})>coarse)
    assert.deepEqual(s.auto.visible(s.time),[])
  }
})

test('crowded narrow detections bound extra depth reads and never oversample a 48px sensor',async()=>{
  const doors=Array.from({length:10},(_,i)=>({...narrowDoor,box:[.02+i*.1,.89,.04,.1]}))
  const s=scene(()=>doors)
  await s.auto.start()
  assert.equal(await depthPass(s,0),coarse)
  assert.ok(await depthPass(s,250)>coarse)
  s.auto.reset()
  for(const t of [500,750])assert.equal(await depthPass(s,t,{width:48,height:48}),coarse)
  assert.deepEqual(s.auto.visible(s.time),[])
})

test('XR revokes stale approval after a miss for all structures, including old marker references',async()=>{
  for(const label of ['entrance','bench','storefront','stop sign']){
    for(const lost of ['missing','depth','camera','malformed','reset']){
      let items=[box(label)]
      const s=scene(()=>items),map=new MotionMap()
      await s.auto.start()
      await s.send(0)
      await s.send(250)
      const [first]=s.auto.visible(270)
      assert.ok(first.repeated && first.current)
      map.update(frame(500))
      if(lost==='missing')items=[]
      if(lost==='malformed')items=[{...box(label),box:[.5,.5,.01,.01]}]
      if(lost==='camera')s.auto.capture(frame(500),depth,null)
      else if(lost==='reset')s.auto.reset()
      else await s.send(500,lost==='depth'?null:depth,0,10)
      assert.equal(map.confirmLandmark(first,515),'stale')
      if(lost!=='reset'){
        const [old]=s.auto.visible(515)
        assert.equal(old.current,false)
        assert.equal(old.repeated,false)
        assert.equal(old.seen,250)
        assert.equal(map.confirmLandmark(old,515),'stale')
      }
      items=[box(label)]
      await s.send(750)
      assert.ok(!s.auto.visible(770)[0]?.repeated)
      await s.send(1000)
      map.update(frame(1000))
      const [current]=s.auto.visible(1020)
      assert.ok(current.repeated && current.current)
      assert.notEqual(current.xyz,first.xyz)
      assert.equal(map.confirmLandmark(first,1020),'stale')
      assert.equal(map.confirmLandmark(current,1020),'added')
      await s.auto.close()
      assert.equal(map.confirmLandmark(current,1020),'stale')
    }
  }
})

test('XR reports a displaced cone without pretending it moved after one measurement',async()=>{
  const s=scene(()=>[box('traffic cone')])
  await s.auto.start()
  await s.send(0)
  await s.send(250)
  await s.send(500,depth,.3)
  assert.match(s.events.at(-1),/1 konum farkı yeniden ölçüm bekliyor/)
  assert.equal(s.auto.visible(520)[0].seen,250)
  await s.send(750,depth,.3)
  assert.doesNotMatch(s.events.at(-1),/yeniden ölçüm/)
  assert.equal(s.auto.visible(770)[0].xyz[0],.3)
})

test('missing depth disarms approval before a slow detector returns',async()=>{
  const delayed=hold(),map=new MotionMap()
  let calls=0
  const s=scene(()=>++calls===3?delayed.promise:[bench])
  await s.auto.start()
  await s.send(0)
  await s.send(250)
  const [candidate]=s.auto.visible(270)
  assert.equal(candidate.repeated,true)
  map.update(frame(500))
  const pending=s.send(500,null)
  assert.equal(s.auto.visible(515)[0].current,false)
  assert.equal(map.confirmLandmark(candidate,515),'stale')
  delayed.resolve([bench])
  await pending
  assert.equal(s.auto.visible(520)[0].repeated,false)
})

test('a nearby cone pending a second measurement does not occupy a live map slot',async()=>{
  const a={...box('traffic cone'),box:[.45,.45,.1,.1]}
  const b={...a,box:[.59,.45,.1,.1]}
  let items=[a]
  const s=scene(()=>items)
  await s.auto.start()
  await s.send(0)
  await s.send(250)
  items=[b,a]
  await s.send(500)
  assert.equal(s.auto.visible(520).length,1)
  assert.match(s.events.at(-1),/2 konum ölçümü · 1 yakın nesne ayrı konum için ikinci ölçümü bekliyor/)
  await s.send(750)
  assert.doesNotMatch(s.events.at(-1),/ikinci ölçümü bekliyor/)
  assert.equal(s.auto.visible(770).length,2)
  s.auto.reset()
  assert.deepEqual(s.auto.visible(800),[])
})

test('unavailable camera frames close the timestamp window without throttling recovery',async()=>{
  let runs=0
  const s=scene(()=>{runs++;return [bench]})
  await s.auto.start()
  await s.send(0)
  s.auto.capture(frame(500),depth,null)
  const status=s.events.at(-1)
  for(const t of [NaN,Infinity,400,500]){
    assert.equal(s.auto.wants(t),false)
    s.auto.capture(frame(t),depth,{})
  }
  assert.equal(runs,1)
  assert.equal(s.events.at(-1),status)
  assert.equal(s.auto.wants(501),true)
  await s.send(501)
  assert.equal(runs,2)
  assert.equal(s.auto.visible(521)[0].repeated,false)
  s.auto.reset()
  assert.equal(s.auto.wants(0),true)
})

test('subpixel motion of a 2.5-cell wide cone keeps fine depth available without replacing bad base depth',async()=>{
  const cone=u=>({...box('traffic cone'),box:[u-.026,.45,.052,.1]})
  const aligned=cone(24.5/48)
  let item=aligned
  const s=scene(()=>[item])
  await s.auto.start()
  assert.equal(await depthPass(s,0),coarse)
  const [first]=s.auto.visible(s.time)
  assert.equal(first.current,true)
  item=cone(.5)
  assert.equal(await depthPass(s,250),coarse+121)
  const [moved]=s.auto.visible(s.time)
  assert.equal(moved.number,first.number)
  assert.equal(moved.seen,250)
  item=aligned
  await depthPass(s,500,{read:(u,v,i)=>i<=coarse&&Math.abs(u-.51)<.04?NaN:2})
  const [stale]=s.auto.visible(s.time)
  assert.equal(stale.current,false)
  assert.equal(stale.seen,250)
})


test('loop archive diagnostics are opt-in and cleared with the camera session',async()=>{
  const on=scene(()=>[bench],true),off=scene()
  await on.auto.start()
  await off.auto.start()
  await on.send(0)
  await off.send(0)
  assert.equal(on.auto.correction.loop.places,0)
  assert.match(on.events.at(-1),/Bölge referansları öğreniliyor/)
  assert.equal(off.auto.correction.loop,undefined)
  assert.doesNotMatch(off.events.at(-1),/Bölge referansları/)
  on.auto.reset()
  assert.equal(on.auto.correction.loop.closures,0)
  assert.deepEqual(on.auto.visible(20),[])
  await on.auto.close()
  await off.auto.close()
})

test('strict route option creates raw pose graph and reset discards all session nodes',async()=>{
  const on=scene(()=>[bench],false,true)
  await on.auto.start()
  await on.send(0)
  await on.send(250,depth,.1)
  await on.send(500,depth,.4)
  assert.ok(on.auto.correction.graph.nodes>=2)
  assert.match(on.events.at(-1),/rota düğümü/)
  assert.ok(on.auto.trajectory.nodes.length>=2)
  on.auto.reset()
  assert.equal(on.auto.correction.graph.nodes,0)
  assert.deepEqual(on.auto.trajectory.nodes,[])
  await on.auto.close()
})


test('joint history is opt-in, separate from obstacles, and reset with the session',async()=>{
  const legacy=scene(),s=scene(()=>[box('person'),box('traffic cone'),box('trash can')],false,false,true)
  assert.equal(legacy.auto.correction.landmarkEvidence,undefined)
  await s.auto.start()
  for(let i=0;i<10;i++)await s.send(i*250,depth,i*.08)
  assert.ok(s.auto.trajectory.nodes.length>0)
  assert.equal(s.auto.correction.landmarkEvidence.observations,0)
  assert.deepEqual(s.auto.landmarkMap,[])
  s.auto.reset()
  assert.equal(s.auto.trajectory.nodes.length,0)
  assert.deepEqual(s.auto.landmarkMap,[])
  s.auto.close()
})


test('uncertainty opt-in implies the structural graph while dynamic observations and reset remain separate',async()=>{
  const s=scene(()=>[box('person'),box('traffic cone'),box('trash can')],false,false,false,true)
  await s.auto.start()
  for(let i=0;i<6;i++)await s.send(i*250,depth,i*.08)
  assert.ok(s.auto.correction.graph.nodes>0)
  assert.ok(s.auto.correction.landmarkEvidence)
  assert.equal(s.auto.correction.landmarkEvidence.observations,0)
  assert.deepEqual(s.auto.landmarkMap,[])
  s.auto.reset()
  assert.equal(s.auto.trajectory.nodes.length,0)
  assert.deepEqual(s.auto.landmarkMap,[])
  await s.auto.close()
})


test('multiview opt-in is session-local and implies uncertainty and joint structure tracking',async()=>{
  const s=scene(()=>[box('person'),box('traffic cone'),box('trash can')],false,false,false,false,true)
  await s.auto.start()
  for(let i=0;i<6;i++)await s.send(i*250,depth,i*.08)
  assert.ok(s.auto.correction.graph.nodes>0)
  assert.equal(s.auto.correction.landmarkEvidence.multiviewAware,true)
  assert.equal(s.auto.correction.landmarkEvidence.observations,0)
  assert.deepEqual(s.auto.landmarkMap,[])
  s.auto.reset()
  assert.equal(s.auto.trajectory.nodes.length,0)
  assert.deepEqual(s.auto.landmarkMap,[])
  await s.auto.close()
})
