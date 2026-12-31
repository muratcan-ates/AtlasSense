import assert from 'node:assert/strict'
import {test} from 'node:test'
import {SemanticMap,snapshotDepth} from './semantic-map.mjs'
import {cameraPoint,measure,testCamera} from './motion.mjs'
import {autoMapping} from './live-pipeline.mjs'

const cone=(pose,x=0,z=0,width=.34)=>{
  const pos=[x,0,z],d=-cameraPoint(pos,pose.worldFromCamera)[2]
  const [u,v]=measure(pos,pose).screen
  const w=width*pose.projection[0]/(2*d),h=.65*pose.projection[5]/(2*d)
  return {label:'traffic cone',score:.9,box:[u-w/2,v-h/2,w,h]}
}
const depth=z=>({width:160,height:144,getDepthInMeters:()=>z})
function scan(map,t,angle,r=.095,options={}){
  const a=angle*Math.PI/180
  const camera=testCamera({x:2.3*Math.sin(a),forward:-2.3*Math.cos(a),yaw:-angle})
  const hit=cone(camera,0,0,options.width)
  const token=snapshotDepth({...camera,time:t},depth(2.3-r))
  return map.ingest(token,options.empty?[]:[hit],t+10)
}
function established(){
  const map=new SemanticMap()
  for(const [i,angle] of [0,15,30,45].entries())scan(map,i*250,angle)
  return map
}
test('a near-face estimate requires distinct and well-separated bearings',()=>{
  for(const angles of [[0,0,0,0],[0,5,10,15],[0,2,35,37],[0,0,180,180]]){
    const map=new SemanticMap()
    for(const [i,a] of angles.entries()){
      const [p]=scan(map,i*250,a,.08)
      assert.ok(p && !p.axisEstimate)
    }
  }
  const map=new SemanticMap()
  for(const [i,angle] of [0,15,30,45].entries()){
    const [p]=scan(map,i*250,angle)
    assert.equal(Boolean(p.axisEstimate),i>=2)
    if(i>=2)assert.ok(Math.hypot(...p.xyz)<.001)
    assert.ok(Object.isFrozen(p) && Object.isFrozen(p.xyz))
    for(const key of ['view','look','direction','samples','size','box','fit'])assert.ok(!(key in p))
  }
})
test('depth at the center, reversed bias and implausible radii cannot train an axis',()=>{
  for(const [radius,width] of [[0,.3],[-.085,.3],[.14,.20],[.08,.1]]){
    const map=new SemanticMap()
    for(const [i,a] of [0,15,30,45,60].entries()){
      const [p]=scan(map,i*250,a,radius,{width})
      assert.ok(!p?.axisEstimate)
    }
  }
})
test('a missing view carries a last-known center only until expiry or reset',()=>{
  const map=established()
  assert.deepEqual(scan(map,1000,90,.095,{empty:true}),[])
  const [old]=map.visible(1010)
  assert.ok(old.axisEstimate && !old.current)
  const [back]=scan(map,7500,170)
  assert.equal(back.number,old.number)
  assert.ok(back.axisEstimate && back.current)
  assert.deepEqual(map.visible(15500),[])
  assert.ok(!scan(map,15750,180)[0].axisEstimate)
  map.clear()
  assert.deepEqual(map.visible(0),[])
  assert.ok(!scan(map,0,180)[0].axisEstimate)
})
test('a single conflicting depth does not overwrite the fit or cause a new slot',()=>{
  const map=established()
  assert.deepEqual(scan(map,1000,55,0),[])
  assert.equal(map.pendingRelocations,1)
  assert.equal(map.visible(1010)[0].seen,750)
  const [back]=scan(map,1250,65)
  assert.ok(back.axisEstimate && back.current)
  assert.equal(back.number,25)
  assert.equal(map.pendingRelocations,0)
  for(const t of [1500,1750])scan(map,t,65,0)
  const [moved]=map.visible(1760)
  assert.equal(moved.number,25)
  assert.ok(moved.current && !moved.axisEstimate)
})
test('newly split cone remains marked unverified from one direction even when repeated',()=>{
  const map=new SemanticMap()
  const observe=(t,x,pair)=>{
    const pose=testCamera({x,forward:-2})
    const hits=pair?[cone(pose,0,0,.23),cone(pose,.4,0,.23)]:[cone(pose,0,0,.23)]
    map.ingest(snapshotDepth({...pose,time:t},depth(2)),hits,t+10)
    return map.visible(t+10)
  }
  for(const t of [0,250,500,750,1000])observe(t,0,t>=500)
  const pins=observe(1250,0,false)
  assert.ok(!pins[0].pendingView)
  assert.ok(pins[1].pendingView && !pins[1].current)
  const next=observe(1500,.6,true)
  assert.equal(next[1].number,26)
  assert.ok(next[1].current && !next[1].pendingView)
})
test('late readback cannot bypass the XR age limit',async()=>{
  const camera=testCamera({forward:-2})
  let now=10,status=''
  const object=cone(camera)
  const auto=autoMapping({models:{open(){},close(){},detect:()=>[object]},clock:()=>now,notice:s=>{status=s}})
  await auto.start()
  const canvas={width:240,height:240,getContext:()=>({getImageData:()=>{
    now=1201
    return {data:new Uint8ClampedArray(0)}
  }})}
  await auto.capture({...camera,time:0},depth(2),canvas)
  assert.match(status,/gecikti/)
  assert.deepEqual(auto.visible(1201),[])
  await auto.close()
})

test('one small offset is ignored, three coherent offsets can release a locked centre',()=>{
  const map=established()
  const base=map.visible(760)[0]
  const first=scan(map,1000,0,.145)[0]
  assert.deepEqual(first.xyz,base.xyz)
  scan(map,1250,0,.145)
  scan(map,1500,0,0,{empty:true})
  for(const t of [1750,2000]){
    const [held]=scan(map,t,0,.145)
    assert.deepEqual(held.xyz,base.xyz)
  }
  const [shifted]=scan(map,2250,0,.145)
  assert.equal(shifted.number,base.number)
  assert.ok(shifted.axisEstimate)
  assert.ok(Math.abs(shifted.xyz[2]-.05)<.001)
  for(let t=2500;t<=30000;t+=250)scan(map,t,0,.145)
  assert.deepEqual(map.visible(30010)[0].xyz,shifted.xyz)
})
