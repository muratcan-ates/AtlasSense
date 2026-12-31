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
function scene(detect=()=>[bench]){
  const events=[]
  const state={time:0,events,changes:0,disposals:0}
  state.auto=autoMapping({
    models:{name:'test',open(){},detect,close(){state.disposals++}},
    notice:s=>events.push(s),clock:()=>state.time,changed:()=>state.changes++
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
