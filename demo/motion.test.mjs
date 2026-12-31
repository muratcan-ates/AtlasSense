import {test} from 'node:test'
import assert from 'node:assert/strict'
import {MotionMap, testCamera, measure, cameraPoint, validPose} from './motion.mjs'

const close=(a,b)=>assert.ok(Math.abs(a-b)<1e-6,a+' != '+b)
const xyz=[0,0,-3]
const pose=testCamera()
function dwell(map,at=xyz,t=0){
  for(let i=0;i<5;i++)map.update({...pose,time:t+i*40,hit:at})
}

test('world point stays at one coordinate as camera moves and turns away and back',()=>{
  const map=new MotionMap()
  dwell(map)
  assert.equal(map.pin(0,160),'added')
  for(let k=1;k<=20;k++){
    const t=k/20
    const camera=testCamera({forward:t,x:t,yaw:180*t})
    map.update({...camera,time:160+k*20,hit:null})
    assert.deepEqual(map.pins[0].xyz,xyz)
  }
  const back=measure(map.pins[0].xyz,map.pose)
  assert.equal(back.screen,null)
  close(back.distance,Math.sqrt(5))
  assert.equal(back.clock,5)
  const left=measure(xyz,testCamera({yaw:90}))
  assert.equal(left.clock,9)
  close(left.distance,3)
  const facing=measure(xyz,testCamera({forward:1}))
  assert.equal(facing.clock,12)
  close(facing.distance,2)
  assert.deepEqual(facing.screen,[.5,.5])
})

test('full rigid transform inverts translations, pitch, roll and yaw including portrait',()=>{
  for(const aspect of [.55,1,1.95])for(let yaw=-180;yaw<=180;yaw+=15){
    const view=testCamera({x:-1.4,y:.7,forward:2,yaw,pitch:24,roll:40,aspect})
    const m=view.worldFromCamera
    assert.ok(validPose(m,view.projection))
    const local=[.15,-.25,-2]
    const world=[0,1,2].map(i=>m[i+12]+local.reduce((sum,n,j)=>sum+n*m[i+4*j],0))
    cameraPoint(world,m).forEach((n,i)=>close(n,local[i]))
    const [u,v]=measure(world,view).screen
    assert.ok(u>.5 && v>.5)
  }
  assert.equal(measure(xyz,testCamera({pitch:-90})).clock,null)
  assert.equal(measure([0,.1,0],pose).clock,null)
  assert.equal(measure([0,0,2],pose).screen,null)
})

test('reticle needs recent and consistent intersections, never an invented depth',()=>{
  const map=new MotionMap()
  for(const hit of [null, [0,0,-.1],[0,0,-9],[0,0,1],[0,NaN,-1],[10,0,-1]]){
    dwell(map,hit,Number.isFinite(map.time)?map.time+20:0)
    assert.equal(map.target,null)
  }
  for(let i=0;i<15;i++)map.update({...pose,time:map.time+30,hit:[i%2*.2,0,-2]})
  assert.equal(map.pin(1,map.time),'stale')
  dwell(map,xyz,map.time+10)
  assert.equal(map.pin(1,map.time+250),'stale')
  assert.equal(map.pin(1,map.time),'added')
  assert.equal(map.pin(1,map.time),'duplicate')
  map.update({...pose,time:map.time+25,hit:null})
  assert.equal(map.pin(3,map.time),'stale')
  assert.equal(map.undo().name,'Merdiven')
  assert.equal(map.pins.length,0)
})

test('tracking loss, reflected poses, sudden origin jump or a long pause clear both stores',()=>{
  for(const patch of [
    {worldFromCamera:null},
    {worldFromCamera:pose.worldFromCamera.map((v,i)=>i===0?-1:v)},
    {projection:pose.projection.map((v,i)=>i===7?NaN:v)},
    testCamera({x:2}), {time:1001}
  ]){
    const map=new MotionMap()
    dwell(map)
    map.pin(0,map.time)
    assert.equal([...map.surface()].length,1)
    map.update({...pose,time:180,hit:null,...patch})
    assert.deepEqual(map.pins,[])
    assert.deepEqual([...map.surface()],[])
    assert.equal(map.target,null)
  }
})

test('a repeated sample cannot confirm a surface or renew an expired mark',()=>{
  const map=new MotionMap()
  for(let i=0;i<10;i++)map.update({...pose,time:0,hit:xyz})
  assert.equal(map.target,null)
  assert.deepEqual([...map.surface()],[])
  dwell(map,xyz,20)
  for(const index of [0,3,6])map.pin(index,map.time)
  assert.equal(map.update({...pose,time:100,hit:xyz}),'ignored')
  const start=map.time
  for(let ms=500;ms<=300000;ms+=500){
    map.update({...pose,time:start+ms,hit:null})
    if(ms===2000)assert.deepEqual(map.pins.map(p=>p.layer),[2,1])
    if(ms===15000)assert.deepEqual([...map.surface()],[])
  }
  assert.deepEqual(map.pins.map(p=>p.layer),[2])
})

test('bounded map rejects overflow, points are immutable and independent of sensor buffers',()=>{
  const map=new MotionMap()
  for(let i=0;i<25;i++){
    const at=[(i%5-2)*.3,0,-2-Math.floor(i/5)*.3]
    dwell(map,at,i*200)
    assert.equal(map.pin(0,map.time),i===24?'full':'added')
    at[0]=987
  }
  assert.equal(map.pins.length,24)
  assert.throws(()=>{map.pins[0].xyz[0]=88},TypeError)
  assert.notEqual(map.pins[0].xyz[0],987)
  map.clear()
  for(let i=0;i<700;i++){
    const hit=[(i%28-14)*.11,(Math.floor(i/28)-12)*.11,-4.5]
    for(let j=0;j<2;j++)map.update({...pose,time:2*i+j,hit})
  }
  assert.equal([...map.surface()].length,640)
})

test('a recent but off-screen average cannot be pinned in portrait view',()=>{
  const map=new MotionMap()
  for(let time=0;time<=200;time+=20){
    map.update({...testCamera({aspect:.46}),time,hit:[0,0,-.255]})
  }
  assert.ok(map.target)
  map.update({...testCamera({aspect:.46,x:.089}),time:300,hit:[.089,0,-.255]})
  assert.equal(map.target,null)
  assert.equal(map.pin(0,300),'stale')
})

test('rechecking a marked feature reports the new sample separation without changing the original pin',()=>{
  const map=new MotionMap()
  dwell(map)
  assert.equal(map.compareLastStop(160),null)
  map.pin(0,160)
  dwell(map,[.15,0,-3],200)
  map.pin(3,360)
  const first=map.compareLastStop(360)
  assert.equal(first.stop.number,1)
  close(first.meters,.15)
  assert.deepEqual(map.pins[0].xyz,xyz)
  assert.equal(map.compareLastStop(561),null)
  map.clear()
  assert.equal(map.compareLastStop(562),null)
})
