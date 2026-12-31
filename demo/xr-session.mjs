import {cameraReader} from './xr-camera.mjs'

// One immersive session per instance. Camera pixel access is explicit opt-in.
// The browser's viewer ray intersects tracked planes. A missing hit is not free space.
function hitPoint(frame,source,local){
  const result=frame.getHitTestResults(source)[0]
  const pose=result?.getPose(local)
  if(!pose || pose.emulatedPosition)return null
  const {x,y,z}=pose.transform.position
  return [x,y,z].every(Number.isFinite)?[x,y,z]:null
}

const matrix=m=>m?.length===16 && m.every(Number.isFinite)
const unsupported=()=>new DOMException('WebXR AR kullanılamıyor.','NotSupportedError')
const aborted=()=>new DOMException('AR oturumu kapatıldı.','AbortError')

// An XRSession may have already been ended by the browser between operations.
function release(source){
  try{source?.cancel()}catch{}
}
function end(session){
  try{session?.end().catch(()=>{})}catch{}
}

export function xrSession(root,{onFrame,onReset,onEnd,auto}){
  let started=false,closed=false,lost=false
  let session,local,source,canvas,gl,layer,raf,lastTime
  let cpuDepth=false,nextDepth=0
  let reader,missingSince,failed=false

  function clearCamera(){
    reader?.dispose()
    reader=missingSince=undefined
  }
  function unavailable(reason){
    clearCamera()
    failed=true
    auto.unavailable(reason)
  }
  function capture(time,view){
    if(!auto || failed || !auto.wants(time))return null
    if(!globalThis.XRWebGLBinding || !('camera' in view)){
      unavailable('unsupported')
      return null
    }
    if(session.enabledFeatures && !session.enabledFeatures.includes('camera-access')){
      unavailable('permission')
      return null
    }
    let output=null
    try{
      reader??=cameraReader(session,gl)
      output=reader.read(view,layer.framebuffer)
    }catch(error){
      unavailable(['SecurityError','NotAllowedError'].includes(error?.name)?'permission':'capture')
      return null
    }
    // A provider may miss the first few images during startup.
    if(output)missingSince=undefined
    else{
      missingSince??=time
      if(time-missingSince>=1500)unavailable('capture')
    }
    return output
  }

  function reset(){
    if(closed || lost)return
    lost=true
    lastTime=undefined
    nextDepth=0
    clearCamera()
    onReset()
  }
  function visibility(){
    if(session.visibilityState!=='visible')reset()
  }
  function ended(){close(false,true)}
  function stop(){close(true,true)}

  function close(requestEnd,notify){
    if(closed)return
    closed=true
    globalThis.removeEventListener?.('pagehide',stop)
    session?.removeEventListener('end',ended)
    session?.removeEventListener('visibilitychange',visibility)
    local?.removeEventListener('reset',reset)
    canvas?.removeEventListener('webglcontextlost',stop)
    if(raf!==undefined){
      try{session.cancelAnimationFrame(raf)}catch{}
    }
    clearCamera()
    release(source)
    if(requestEnd)end(session)
    // This canvas is private to the session. Release its GPU context on repeated visits.
    gl?.getExtension?.('WEBGL_lose_context')?.loseContext?.()
    session=local=source=canvas=gl=layer=undefined
    if(notify)onEnd()
  }

  function draw(time,frame){
    // The DOM overlay is the only UI. Submit transparent pixels over the AR view.
    gl.bindFramebuffer(gl.FRAMEBUFFER,layer.framebuffer)
    gl.clear(gl.COLOR_BUFFER_BIT)
    if(session.visibilityState!=='visible')return reset()
    const pose=frame.getViewerPose(local)
    if(!pose || pose.emulatedPosition || pose.views.length!==1)return reset()
    const view=pose.views[0]
    const worldFromCamera=view.transform.matrix,projection=view.projectionMatrix
    if(!matrix(worldFromCamera) || !matrix(projection) || !Number.isFinite(time))return reset()
    if(lastTime!==undefined && time<=lastTime)return reset()
    // A long pause can occur without a visibility event. Do not bridge it with stale pins.
    if(lastTime!==undefined && time-lastTime>1000)reset()
    if(closed)return
    lost=false
    lastTime=time
    // Depth is optional and only valid synchronously inside this exact XR frame.
    const image=capture(time,view)
    if(closed)return
    let depth=null
    if(cpuDepth && (time>=nextDepth || image)){
      // An extra detector frame cannot postpone the periodic surface scan.
      if(time>=nextDepth)nextDepth=time+100
      try{depth=frame.getDepthInformation?.(view)??null}catch{/* use plane hits alone */}
    }
    onFrame({time,worldFromCamera,projection,hit:hitPoint(frame,source,local)},depth,image)
  }

  function tick(time,frame){
    if(closed)return
    raf=undefined
    try{
      draw(time,frame)
      if(!closed)raf=session.requestAnimationFrame(tick)
    }catch(error){
      stop()
      throw error
    }
  }

  // Call directly from a user gesture. Do not await a capability check before requesting.
  async function start(){
    if(started || closed)throw new DOMException('Yeni oturum gerekli.','InvalidStateError')
    started=true
    try{
      if(!globalThis.navigator?.xr?.requestSession || !globalThis.XRWebGLLayer)throw unsupported()
      globalThis.addEventListener?.('pagehide',stop)
      const next=await navigator.xr.requestSession('immersive-ar',{
        requiredFeatures:['local','hit-test','dom-overlay'],domOverlay:{root},
        optionalFeatures:auto?['depth-sensing','camera-access']:['depth-sensing'],
        depthSensing:{usagePreference:['cpu-optimized'],
          dataFormatPreference:['luminance-alpha','float32'],matchDepthView:true}
      })
      if(closed){end(next);throw aborted()}
      session=next
      // depthUsage can throw when depth-sensing was declined.
      try{cpuDepth=session.depthUsage==='cpu-optimized'}catch{cpuDepth=false}
      session.addEventListener('end',ended)
      session.addEventListener('visibilitychange',visibility)
      // Projection into CSS coordinates assumes a screen overlay, not a floating panel.
      if('domOverlayState' in session && session.domOverlayState?.type!=='screen')throw unsupported()
      canvas=document.createElement('canvas')
      const options={alpha:true,antialias:false,depth:false}
      gl=canvas.getContext('webgl',{...options,xrCompatible:true})
      if(!gl)throw unsupported()
      if(!gl.getContextAttributes?.()?.xrCompatible && gl.makeXRCompatible)await gl.makeXRCompatible()
      if(closed)throw aborted()
      canvas.addEventListener('webglcontextlost',stop)
      gl.clearColor(0,0,0,0)
      layer=new XRWebGLLayer(session,gl,options)
      session.updateRenderState({baseLayer:layer})

      const [space,viewer]=await Promise.all([
        session.requestReferenceSpace('local'),session.requestReferenceSpace('viewer')
      ])
      if(closed)throw aborted()
      local=space
      local.addEventListener('reset',reset)
      const pending=await session.requestHitTestSource({space:viewer})
      if(closed){release(pending);throw aborted()}
      if(!pending)throw unsupported()
      source=pending
      raf=session.requestAnimationFrame(tick)
    }catch(error){
      if(closed)throw aborted()
      close(true,false)
      throw error
    }
  }

  return {start,stop}
}
