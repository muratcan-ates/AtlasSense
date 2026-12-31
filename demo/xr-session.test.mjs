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
    assert.equal(options.optionalFeatures.includes('camera-access'),Boolean(callbacks.auto))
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
  return {adapter,session,local,source,canvas,gl,frame,log,xr,replace}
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

// Emulate the browser's opaque camera texture separately from app-owned
// framebuffer storage. Tests deliberately never synthesize RGB from depth.
async function cameraRig(t){
  const received=[],warnings=[],reads=[],depthTimes=[],deletions=[]
  let want=true
  const f=rig(t,{
    auto:{wants:()=>want,unavailable:code=>warnings.push(code)},
    onFrame:({time},depth,canvas)=>received.push({time,depth,canvas})
  })
  const {adapter,session,replace,gl}=f
  const rgb={},own={},offscreen={}
  const v={...view(),camera:{width:1280,height:720}}
  let color=130, activeTime
  session.enabledFeatures=['camera-access','depth-sensing']
  session.depthUsage='cpu-optimized'
  session.readDepth=view=>{
    assert.equal(view,v)
    depthTimes.push(activeTime)
    return {time:activeTime}
  }
  replace(globalThis,'XRWebGLBinding',class{
    constructor(s,context){assert.equal(s,session);assert.equal(context,gl)}
    getCameraImage(camera){
      assert.equal(camera,v.camera)
      reads.push(activeTime)
      return rgb
    }
  })
  await adapter.start()
  const noop=()=>{}
  Object.assign(gl,{
    NO_ERROR:0,FRAMEBUFFER_COMPLETE:0x8cd5,
    createShader:()=>({}),createProgram:()=>({}),createBuffer:()=>({}),
    createTexture:()=>own,createFramebuffer:()=>offscreen,
    deleteProgram:noop,deleteShader:noop,deleteFramebuffer:noop,deleteBuffer:noop,
    deleteTexture:tex=>deletions.push(tex),
    bindFramebuffer(_,fbo){gl.bound=fbo},
    getError:()=>0,getShaderParameter:()=>true,getProgramParameter:()=>true,
    shaderSource:noop,compileShader:noop,attachShader:noop,linkProgram:noop,
    bindAttribLocation:noop,getUniformLocation:()=>({}),uniform1i:noop,
    useProgram:noop,bindBuffer:noop,bufferData:noop,
    enableVertexAttribArray:noop,disableVertexAttribArray:noop,vertexAttribPointer:noop,
    bindTexture:(_,tex)=>{gl.source=tex},texParameteri:()=>assert.equal(gl.source,own),
    texImage2D:()=>assert.equal(gl.source,own),
    framebufferTexture2D:(_,a,b,tex)=>assert.equal(tex,own),
    checkFramebufferStatus:()=>gl.FRAMEBUFFER_COMPLETE,viewport:noop,
    drawArrays(){assert.equal(gl.source,rgb);assert.equal(gl.bound,offscreen)},
    readPixels(x,y,w,h,format,type,pixels){
      assert.equal(gl.bound,offscreen)
      pixels.fill(color)
    }
  })
  replace(document,'createElement',tag=>{
    assert.equal(tag,'canvas')
    const output={width:0,height:0,content:0}
    output.getContext=kind=>{
      assert.equal(kind,'2d')
      return {
        createImageData:(w,h)=>({data:new Uint8ClampedArray(4*w*h)}),
        putImageData:image=>{output.content=image.data[0]},
        clearRect:()=>{output.content=0}
      }
    }
    return output
  })
  function send(time){
    activeTime=time
    f.frame(time,{views:[v]})
    assert.equal(gl.bound,session.layer.framebuffer)
    return received.at(-1)
  }
  return {...f,v,send,received,warnings,reads,depthTimes,deletions,own,
    demand:state=>{want=state},color:value=>{color=value}}
}

test('opt-in requests one camera image and exact depth without delaying normal grid samples',async t=>{
  const r=await cameraRig(t)
  r.demand(false)
  assert.deepEqual(r.send(0),{time:0,depth:{time:0},canvas:null})
  r.demand(true)
  const {canvas,depth}=r.send(30)
  assert.deepEqual(depth,{time:30})
  assert.deepEqual([canvas.width,canvas.height,canvas.content],[640,360,130])
  r.demand(false)
  assert.equal(r.send(65).canvas,null)
  r.send(100)
  assert.deepEqual(r.reads,[30])
  assert.deepEqual(r.depthTimes,[0,30,100])
  assert.deepEqual(r.warnings,[])
  r.adapter.stop()
  assert.equal(canvas.width,1)
  assert.deepEqual(r.deletions,[r.own])
})

test('no camera feature grant or unavailable binding leaves the tracked manual session running',async t=>{
  for(const reason of ['permission','unsupported']){
    const r=await cameraRig(t)
    if(reason==='permission')r.session.enabledFeatures=['depth-sensing']
    else delete r.v.camera
    for(const time of [0,50,100])assert.equal(r.send(time).canvas,null)
    assert.deepEqual(r.warnings,[reason])
    assert.deepEqual(r.reads,[])
    assert.equal(r.log.stops,0)
    assert.deepEqual(r.depthTimes,[0,100])
    r.adapter.stop()
  }
})

test('stale images are never reused on a black frame, reset, orientation change or missing depth',async t=>{
  const r=await cameraRig(t)
  const initial=r.send(0).canvas
  r.color(0)
  assert.equal(r.send(45).canvas,null)
  assert.equal(initial.content,0)
  r.local.dispatchEvent(new Event('reset'))
  assert.equal(initial.width,1)
  r.color(9)
  r.v.camera={width:1080,height:1920}
  r.session.readDepth=()=>null
  const {canvas,depth}=r.send(80)
  assert.equal(depth,null)
  assert.notEqual(initial,canvas)
  assert.deepEqual([canvas.width,canvas.height,canvas.content],[360,640,9])
  assert.deepEqual(r.warnings,[])
  r.adapter.stop()
})

test('persistent camera failure degrades once while valid XR frames still arrive',async t=>{
  const r=await cameraRig(t)
  r.v.camera=null
  for(const time of [0,600,1100,1500,1800])assert.equal(r.send(time).canvas,null)
  assert.deepEqual(r.warnings,['capture'])
  assert.equal(r.received.length,5)
  assert.equal(r.log.stops,0)
  r.adapter.stop()
})

test('a GPU read failure releases application resources and leaves no camera texture bound',async t=>{
  const r=await cameraRig(t)
  r.gl.readPixels=()=>{throw new DOMException('Denied','SecurityError')}
  assert.equal(r.send(20).canvas,null)
  assert.equal(r.gl.source,null)
  assert.deepEqual(r.deletions,[r.own])
  assert.deepEqual(r.warnings,['permission'])
  assert.equal(r.send(35).canvas,null)
  assert.deepEqual(r.reads,[20])
  r.adapter.stop()
})
