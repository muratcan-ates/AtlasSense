import {test} from 'node:test'
import assert from 'node:assert/strict'
import {xrSession} from './xr-session.mjs'
import {MotionMap,measure,testCamera} from './motion.mjs'

const identity=()=>new Float32Array([1,0,0,0,0,1,0,0,0,0,1,0,0,0,0,1])
const view=()=>({transform:{matrix:identity()},projectionMatrix:identity()})
const point=(x,y,z,emulatedPosition=false)=>({
  getPose:()=>({emulatedPosition,transform:{position:{x,y,z}}})
})

function rig(t,callbacks={}){
  function replace(target,key,value){
    const original=Object.getOwnPropertyDescriptor(target,key)
    Object.defineProperty(target,key,{value,configurable:true})
    t.after(()=>{
      if(original)Object.defineProperty(target,key,original)
      else delete target[key]
    })
  }
  const root=new EventTarget(),canvas=new EventTarget()
  const local=new EventTarget(),viewer=new EventTarget(),session=new EventTarget()
  const log={frames:[],resets:0,ends:0,stops:0,cancels:0,clears:0,freed:0}
  const source={cancel(){log.cancels++}}
  const gl={
    COLOR_BUFFER_BIT:16384,FRAMEBUFFER:36160,
    getContextAttributes(){return {xrCompatible:true}},
    clearColor(...values){assert.deepEqual(values,[0,0,0,0])},
    bindFramebuffer(target,framebuffer){
      assert.equal(target,this.FRAMEBUFFER)
      assert.equal(framebuffer,session.layer.framebuffer)
    },
    clear(bit){assert.equal(bit,this.COLOR_BUFFER_BIT);log.clears++},
    getExtension(name){
      assert.equal(name,'WEBGL_lose_context')
      return {loseContext(){log.freed++}}
    }
  }
  canvas.getContext=(kind,opts)=>{
    assert.equal(kind,'webgl')
    assert.ok(opts.xrCompatible && opts.alpha)
    return gl
  }
  replace(globalThis,'document',{createElement:tag=>{assert.equal(tag,'canvas');return canvas}})
  replace(globalThis,'XRWebGLLayer',class {
    constructor(s,g,opts){
      assert.equal(s,session)
      assert.equal(g,gl)
      assert.equal(opts.alpha,true)
      this.framebuffer={}
    }
  })
  const xr={async requestSession(mode,options){
    assert.equal(mode,'immersive-ar')
    assert.deepEqual(options.requiredFeatures,['local','hit-test','dom-overlay'])
    assert.equal(options.domOverlay.root,root)
    assert.ok(options.optionalFeatures.includes('depth-sensing'))
    assert.ok(options.depthSensing.matchDepthView)
    return session
  }}
  replace(navigator,'xr',xr)
  let id=0
  Object.assign(session,{
    domOverlayState:{type:'screen'},visibilityState:'visible',
    updateRenderState({baseLayer}){this.layer=baseLayer},
    async requestReferenceSpace(type){return {local,viewer}[type]},
    async requestHitTestSource({space}){assert.equal(space,viewer);return source},
    requestAnimationFrame(cb){assert.ok(!this.next);this.next=cb;return id++},
    cancelAnimationFrame(handle){assert.equal(handle,id-1);this.next=null},
    async end(){log.stops++;this.dispatchEvent(new Event('end'))}
  })
  function frame(time,pose={views:[view()]},hits=[]){
    const callback=session.next
    session.next=null
    callback(time,{
      getDepthInformation(view){return session.readDepth(view)},
      getViewerPose(space){assert.equal(space,local);return pose},
      getHitTestResults(key){assert.equal(key,source);return hits}
    })
  }
  const adapter=xrSession(root,{
    onFrame:data=>log.frames.push(data),onReset:()=>log.resets++,onEnd:()=>log.ends++,...callbacks
  })
  return {adapter,session,local,source,canvas,gl,frame,log,xr}
}

test('uses a single local view, nearest hit and transparent layer without forwarding XR frames',async t=>{
  const {adapter,frame,log,local}=rig(t)
  await adapter.start()
  const v=view()
  v.transform.matrix[12]=2.5
  v.projectionMatrix[0]=.75
  const pose={views:[v],transform:{matrix:identity()}}
  const hit={getPose(space){assert.equal(space,local);return point(1,.5,-2).getPose()}}
  frame(12.5,pose,[hit,point(0,0,-3)])
  assert.deepEqual(log.frames[0],{
    time:12.5,worldFromCamera:v.transform.matrix,projection:v.projectionMatrix,hit:[1,.5,-2]
  })
  for(const hits of [[],[{getPose:()=>null}],[point(NaN,1,-2)],[point(0,1,-2,true)]]){
    frame(log.frames.length*20,pose,hits)
    assert.equal(log.frames.at(-1).hit,null)
  }
  assert.equal(log.clears,5)
  assert.equal(log.resets,0)
  adapter.stop()
})

test('drops stale pins on tracking loss, view errors, resets, pauses and hidden sessions',async t=>{
  const {adapter,session,frame,local,log}=rig(t)
  await adapter.start()
  frame(0)
  const broken=view()
  broken.transform.matrix[5]=NaN
  for(const pose of [null,{views:[view()],emulatedPosition:true},{views:[view(),view()]},{views:[broken]}]){
    frame(10,pose)
  }
  assert.equal(log.resets,1)
  frame(20)
  local.dispatchEvent(new Event('reset'))
  frame(30)
  session.visibilityState='visible-blurred'
  session.dispatchEvent(new Event('visibilitychange'))
  assert.equal(log.resets,3)
  frame(40)
  session.visibilityState='visible'
  frame(50)
  frame(1600)
  assert.equal(log.resets,4)
  assert.deepEqual(log.frames.map(f=>f.time),[0,20,30,50,1600])
  adapter.stop()
})

test('stop cancels handle zero, even queued frames and repeated close events are harmless',async t=>{
  const {adapter,session,log,local}=rig(t)
  await adapter.start()
  const queued=session.next
  adapter.stop()
  adapter.stop()
  assert.equal(session.next,null)
  queued(10,{})
  local.dispatchEvent(new Event('reset'))
  session.dispatchEvent(new Event('end'))
  assert.deepEqual(log,{frames:[],resets:0,ends:1,stops:1,cancels:1,clears:0,freed:1})
  await assert.rejects(adapter.start(),{name:'InvalidStateError'})
})

test('browser exit tears down the adapter without ending the session again',async t=>{
  const {adapter,session,log}=rig(t)
  await adapter.start()
  session.dispatchEvent(new Event('end'))
  assert.equal(log.ends,1)
  assert.equal(log.stops,0)
  assert.equal(log.cancels,1)
})

test('closing a pending permission request ends a late grant without starting tracking',async t=>{
  const {adapter,session,xr,log}=rig(t)
  const grant=Promise.withResolvers()
  xr.requestSession=()=>grant.promise
  const setup=adapter.start()
  adapter.stop()
  grant.resolve(session)
  await assert.rejects(setup,{name:'AbortError'})
  assert.equal(log.stops,1)
  assert.equal(log.ends,1)
  assert.equal(session.next,undefined)
})

test('closing during hit-test setup releases the late subscription',async t=>{
  const {adapter,session,source,log}=rig(t)
  const pending=Promise.withResolvers()
  session.requestHitTestSource=()=>{adapter.stop();return pending.promise}
  const setup=adapter.start()
  pending.resolve(source)
  await assert.rejects(setup,{name:'AbortError'})
  assert.equal(log.cancels,1)
  assert.equal(log.ends,1)
  assert.equal(session.next,undefined)
})

test('unsupported hit testing releases the partial session and rejects without an end callback',async t=>{
  const {adapter,session,log}=rig(t)
  session.requestHitTestSource=async()=>{throw new DOMException('Unavailable','NotSupportedError')}
  await assert.rejects(adapter.start(),{name:'NotSupportedError'})
  assert.equal(log.stops,1)
  assert.equal(log.freed,1)
  assert.equal(log.ends,0)
})

test('a lost rendering context terminates tracking',async t=>{
  const {adapter,canvas,log}=rig(t)
  await adapter.start()
  canvas.dispatchEvent(new Event('webglcontextlost'))
  assert.equal(log.ends,1)
  assert.equal(log.stops,1)
})

test('native XR views drive the motion map and reference-space resets clear the old coordinates',async t=>{
  const map=new MotionMap()
  const {adapter,frame,local}=rig(t,{
    onFrame:sample=>map.update(sample),onReset:()=>map.clear(),onEnd:()=>map.clear()
  })
  await adapter.start()
  function camera(time,x,hit){
    const {worldFromCamera,projection}=testCamera({x})
    const view={transform:{matrix:Float32Array.from(worldFromCamera)},projectionMatrix:Float32Array.from(projection)}
    frame(time,{views:[view]},hit?[point(0,0,-2)]:[])
  }
  for(let i=0;i<5;i++)camera(i*40,0,true)
  assert.equal(map.pin(0,160),'added')
  camera(200,.25,false)
  assert.deepEqual(map.pins[0].xyz,[0,0,-2])
  assert.ok(measure(map.pins[0].xyz,map.pose).screen[0]<.5)
  assert.equal(map.target,null)
  local.dispatchEvent(new Event('reset'))
  assert.deepEqual(map.pins,[])
  assert.deepEqual([...map.surface()],[])
  camera(240,2,false)
  assert.equal(map.pose.worldFromCamera[12],2)
  adapter.stop()
  assert.equal(map.pose,null)
})

test('aligned CPU depth is sampled no faster than 10Hz and missing data keeps hit testing alive',async t=>{
  const received=[]
  const {adapter,session,frame}=rig(t,{onFrame:(sample,depth)=>received.push([sample.hit,depth])})
  let calls=0
  session.depthUsage='cpu-optimized'
  const v=view()
  const depth={getDepthInMeters:()=>2}
  session.readDepth=current=>{
    assert.equal(current,v)
    if(++calls===2)throw new Error('depth unavailable')
    return depth
  }
  await adapter.start()
  for(const when of [0,30,100,206])frame(when,{views:[v]},[point(0,0,-2)])
  assert.equal(calls,3)
  assert.deepEqual(received.map(r=>r[1]),[depth,null,null,depth])
  for(const [hit] of received)assert.deepEqual(hit,[0,0,-2])
  adapter.stop()
})

test('no depth permission still permits a viewer ray and never reads the depth buffer',async t=>{
  const {adapter,session,frame,log}=rig(t)
  let attempted=false
  Object.defineProperty(session,'depthUsage',{get(){throw new DOMException('Disabled','InvalidStateError')}})
  session.readDepth=()=>{attempted=true}
  await adapter.start()
  frame(10,{views:[view()]},[point(0,0,-1.5)])
  assert.equal(attempted,false)
  assert.deepEqual(log.frames[0].hit,[0,0,-1.5])
  adapter.stop()
})
