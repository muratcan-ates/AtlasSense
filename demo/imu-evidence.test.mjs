import {test} from 'node:test'
import assert from 'node:assert/strict'
import {ImuEvidence} from './imu-evidence.mjs'
import {testCamera} from './motion.mjs'

function eventTarget(){
  const handlers=new Map()
  return {
    addEventListener(type,fn){if(!handlers.has(type))handlers.set(type,new Set());handlers.get(type).add(fn)},
    removeEventListener(type,fn){handlers.get(type)?.delete(fn)},
    emit(type,event={}){for(const handler of handlers.get(type)??[])handler(event)},
    count(type){return handlers.get(type)?.size??0}
  }
}

function environment(permission){
  let clock=0
  const win={...eventTarget(),isSecureContext:true,DeviceMotionEvent:{},
    document:{...eventTarget(),hidden:false},
    screen:{orientation:{...eventTarget(),angle:0,type:'portrait-primary'}},
    performance:{now:()=>clock},
    tick(time,event){clock=time+5;this.emit('devicemotion',{timeStamp:time,...event})}}
  if(permission)win.DeviceMotionEvent.requestPermission=permission
  return win
}

const upBody=({worldFromCamera:m})=>[m[1],m[5],m[9]]
const vector=v=>({x:v[0],y:v[1],z:v[2]})
function reading(pose,patch={}){
  return {accelerationIncludingGravity:vector(upBody(pose).map(n=>9.81*n)),
    acceleration:{x:0,y:0,z:0},rotationRate:{alpha:0,beta:0,gamma:0},...patch}
}
function stationary(win,start,pose,patch={}){
  for(let i=0;i<=5;i++)win.tick(start+i*60,reading(pose,patch))
  return start+310
}
const near=(actual,expected,tol=1e-9)=>
  assert.ok(Math.hypot(...actual.map((v,i)=>v-expected[i]))<tol,`${actual} vs ${expected}`)

async function calibrated(){
  const win=environment(),imu=new ImuEvidence()
  assert.equal(await imu.authorize(win),true)
  assert.equal(imu.start(win),true)
  const upright=testCamera(),tilted=testCamera({pitch:20,roll:8})
  assert.equal(imu.sample({...upright,time:stationary(win,0,upright)}),null)
  assert.equal(imu.state,'calibrating')
  const time=stationary(win,500,tilted)
  const evidence=imu.sample({...tilted,time})
  assert.equal(imu.state,'ready')
  assert.deepEqual(evidence.time,time)
  assert.deepEqual(evidence.sensorTime,time-10)
  near(evidence.up,[0,1,0])
  return {imu,win,upright,tilted}
}

test('motion permission must be explicitly granted on a secure context; start never prompts or pre-attaches',async()=>{
  let called=0
  const win=environment(()=>{called++;return Promise.resolve('granted')})
  const imu=new ImuEvidence()
  assert.equal(imu.start(win),false)
  assert.equal(win.count('devicemotion'),0)
  const pending=imu.authorize(win)
  assert.equal(called,1)
  assert.equal(imu.state,'requesting')
  assert.equal(await pending,true)
  assert.equal(imu.state,'granted')
  assert.equal(win.count('devicemotion'),0)
  assert.equal(imu.start(win),true)
  assert.equal(imu.start(win),true)
  assert.equal(win.count('devicemotion'),1)
  imu.stop()
  assert.equal(win.count('devicemotion'),0)
  assert.equal(win.screen.orientation.count('change'),0)
  assert.equal(win.document.count('visibilitychange'),0)
  assert.equal(imu.state,'granted')
  assert.equal(imu.start(win),true)
  assert.equal(called,1)
  assert.equal(imu.state,'waiting')
  imu.stop()
  for(const patch of [{isSecureContext:false},{DeviceMotionEvent:undefined}]){
    const no={...environment(),...patch}
    const adapter=new ImuEvidence()
    assert.equal(await adapter.authorize(no),false)
    assert.equal(adapter.state,'unsupported')
    assert.equal(adapter.start(no),false)
    assert.equal(no.count('devicemotion'),0)
  }
  for(const ask of [()=>Promise.resolve('denied'),()=>{throw new Error('NotAllowedError')} ]){
    const denied=environment(ask),adapter=new ImuEvidence()
    assert.equal(await adapter.authorize(denied),false)
    assert.equal(adapter.state,'denied')
    assert.equal(adapter.start(denied),false)
    assert.equal(denied.count('devicemotion'),0)
  }
})

test('cancelled permission promise cannot attach or regrant after session closes',async()=>{
  let resolve,called=0
  const win=environment(()=>{called++;return new Promise(r=>{resolve=r})})
  const imu=new ImuEvidence()
  const pending=imu.authorize(win)
  imu.stop()
  resolve('granted')
  assert.equal(await pending,false)
  assert.equal(imu.start(win),false)
  assert.equal(win.count('devicemotion'),0)
  assert.equal(called,1)
})

test('two distinct stable postures calibrate, actual tilted pose agrees; raw rotation drift is observable',async()=>{
  const {imu,win,tilted}=await calibrated()
  // Same physical posture but a reported camera matrix with added pitch
  // and roll error. Convert sensor up using the RAW pose, not the correction.
  const raw=testCamera({pitch:24,roll:11})
  const time=stationary(win,1000,tilted)
  const result=imu.sample({...raw,time})
  const m=raw.worldFromCamera,body=upBody(tilted)
  const expected=[0,1,2].map(i=>body[0]*m[i]+body[1]*m[i+4]+body[2]*m[i+8])
  near(result.up,expected)
  assert.ok(Math.hypot(result.up[0],result.up[2])>.05)
  assert.ok(Object.isFrozen(result)&&Object.isFrozen(result.up))
  assert.equal(result.time,time)
  assert.equal(imu.sample({...raw,time}),null)
})

test('same orientation, opposite acceleration sign and mismatched camera axes do not calibrate',async()=>{
  const win=environment(),imu=new ImuEvidence()
  await imu.authorize(win);imu.start(win)
  const upright=testCamera(),tilted=testCamera({pitch:25})
  for(const start of [0,500]){
    const time=stationary(win,start,upright)
    assert.equal(imu.sample({...upright,time}),null)
  }
  let time=stationary(win,1000,tilted)
  assert.equal(imu.sample({...upright,time}),null)
  imu.reset()
  const opposite=pose=>({accelerationIncludingGravity:vector(upBody(pose).map(n=>-9.81*n))})
  time=stationary(win,1500,upright,opposite(upright))
  assert.equal(imu.sample({...upright,time}),null)
  time=stationary(win,2000,tilted,opposite(tilted))
  assert.equal(imu.sample({...tilted,time}),null)
})

test('stale/future events and gaps never become synchronized evidence',async()=>{
  const {imu,win,tilted}=await calibrated()
  assert.equal(imu.sample({...tilted,time:905}),null) // last sensor sample at 800
  win.tick(1010,reading(tilted))
  assert.equal(imu.sample({...tilted,time:1000}),null) // future relative to XR
  assert.equal(imu.sample({...tilted,time:1020}),null) // insufficient stationary interval
  win.tick(1100,reading(tilted))
  win.tick(1205,reading(tilted)) // gap > 100 ms
  win.tick(1260,reading(tilted))
  assert.equal(imu.sample({...tilted,time:1270}),null)
  win.tick(1240,reading(tilted)) // out of order
  assert.equal(imu.sample({...tilted,time:1280}),null)
  const time=stationary(win,1500,tilted)
  assert.ok(imu.sample({...tilted,time}))
  assert.equal(imu.sample({...tilted,time:time+101}),null)
})

test('null, incomplete, moving, excessive rate and changing gravity require a new stationary interval',async()=>{
  const {imu,win,tilted,upright}=await calibrated()
  let start=1000
  for(const patch of [
    {rotationRate:null},{rotationRate:{alpha:null,beta:0,gamma:0}},
    {rotationRate:{alpha:3,beta:3,gamma:0}},{acceleration:null},
    {acceleration:{x:.4,y:0,z:0}},{accelerationIncludingGravity:{x:0,y:0,z:0}},
    {accelerationIncludingGravity:{x:0,y:9.81,z:null}}
  ]){
    win.tick(start,reading(tilted,patch))
    assert.equal(imu.sample({...tilted,time:start+10}),null)
    const time=stationary(win,start+60,tilted)
    assert.ok(imu.sample({...tilted,time}))
    start+=500
  }
  for(let i=0;i<10;i++)win.tick(start+i*50,reading(i%2?upright:tilted))
  assert.equal(imu.sample({...tilted,time:start+460}),null)
})

test('orientation, visibility, invalid pose, explicit reset and session teardown fail closed',async()=>{
  const {imu,win,tilted,upright}=await calibrated()
  assert.equal(imu.sample(null),null)
  const time=stationary(win,1000,tilted)
  assert.equal(imu.sample({...tilted,time,worldFromCamera:[]}),null)
  win.screen.orientation.type='landscape-primary'
  win.screen.orientation.angle=90
  win.screen.orientation.emit('change')
  assert.equal(imu.state,'orientation')
  assert.equal(imu.sample({...tilted,time:stationary(win,1400,tilted)}),null)
  win.screen.orientation.type='portrait-primary'
  win.screen.orientation.angle=0
  win.screen.orientation.emit('change')
  assert.equal(imu.sample({...upright,time:stationary(win,2000,upright)}),null)
  assert.ok(imu.sample({...tilted,time:stationary(win,2500,tilted)}))
  win.document.hidden=true;win.document.emit('visibilitychange')
  assert.equal(imu.sample({...tilted,time:stationary(win,3000,tilted)}),null)
  win.document.hidden=false;win.document.emit('visibilitychange')
  assert.equal(imu.sample({...upright,time:stationary(win,3500,upright)}),null)
  assert.ok(imu.sample({...tilted,time:stationary(win,4000,tilted)}))
  imu.reset()
  assert.equal(win.count('devicemotion'),1)
  assert.equal(imu.sample({...tilted,time:stationary(win,4500,tilted)}),null)
  imu.stop()
  assert.equal(imu.sample({...upright,time:stationary(win,5000,upright)}),null)
  assert.equal(win.count('devicemotion'),0)
})

test('unknown screen orientation does not guess camera-axis mapping',async()=>{
  const win=environment(),imu=new ImuEvidence()
  delete win.screen.orientation.type
  assert.equal(await imu.authorize(win),true)
  assert.equal(imu.start(win),true)
  assert.equal(imu.state,'orientation')
  const upright=testCamera()
  assert.equal(imu.sample({...upright,time:stationary(win,0,upright)}),null)
})
