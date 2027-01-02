// Optional, session-local gravity evidence for three-axis visual correction.
// DeviceMotion does NOT replace the WebXR pose, and rates are never integrated.
// Sources: https://www.w3.org/TR/orientation-event/
// https://developer.mozilla.org/en-US/docs/Web/API/DeviceMotionEvent/requestPermission_static
// Body +X is screen-right, +Y screen-top, +Z towards the user in the default
// screen orientation. W3C accelerationIncludingGravity at rest points UP.
// The assumed camera/body alignment is checked in two distinct poses; no
// evidence is emitted for unsupported orientation, timing, sign or motion.
const G=9.81
const rad=degrees=>degrees*Math.PI/180
const dot=(a,b)=>a.reduce((sum,v,i)=>sum+v*b[i],0)
const norm=v=>Math.hypot(...v)
const unit=v=>v.map(n=>n/norm(v))
const finite=v=>typeof v==='number'&&Number.isFinite(v)
const xyz=v=>v&&[v.x,v.y,v.z].every(finite)?[v.x,v.y,v.z]:null
const rates=v=>v&&[v.alpha,v.beta,v.gamma].every(finite)?[v.alpha,v.beta,v.gamma]:null
const maxGap=100,maxAge=100,settle=250,history=600

function portrait(win){
  const screen=win?.screen?.orientation
  // Natural portrait only. Never assume axes if the orientation API is
  // missing/ambiguous, or if a device's default orientation is landscape.
  if(screen&&(finite(screen.angle)||typeof screen.type==='string'))
    return screen.angle===0&&screen.type==='portrait-primary'
  return win?.orientation===0&&finite(win?.innerWidth)&&
    finite(win?.innerHeight)&&win.innerHeight>=win.innerWidth
}

function validRotation(m){
  if(m?.length!==16||!Array.from(m).every(finite))return false
  if(Math.abs(m[3])+Math.abs(m[7])+Math.abs(m[11])+Math.abs(m[15]-1)>.001)return false
  const a=[m[0],m[1],m[2]],b=[m[4],m[5],m[6]],c=[m[8],m[9],m[10]]
  if([a,b,c].some(v=>Math.abs(norm(v)-1)>.002)||
    [dot(a,b),dot(b,c),dot(a,c)].some(v=>Math.abs(v)>.002))return false
  return dot(a,[b[1]*c[2]-b[2]*c[1],b[2]*c[0]-b[0]*c[2],b[0]*c[1]-b[1]*c[0]])>.997
}

function worldDirection(m,body){
  return unit([0,1,2].map(i=>body[0]*m[i]+body[1]*m[4+i]+body[2]*m[8+i]))
}

export class ImuEvidence{
  #win=null
  #grant=null
  #state='idle'
  #permission=0
  #rows=[]
  #last=-Infinity
  #sampleTime=-Infinity
  #first=null
  #calibrated=false
  #motion=event=>this.#record(event)
  #orientation=()=>this.reset()
  #visibility=()=>this.reset()

  get state(){return this.#state}
  get status(){return this.#state}

  // Called explicitly inside the user's button event, before awaiting XR.
  // On platforms without requestPermission the user's opt-in only grants
  // an attempt to receive events; the browser may still provide no data.
  async authorize(win){
    if(this.#win)return this.#grant===win
    if(this.#grant===win&&win)return true
    const id=++this.#permission
    if(!win||win.isSecureContext!==true||!win.DeviceMotionEvent){
      this.#grant=null
      this.#state='unsupported'
      return false
    }
    this.#grant=null
    this.#state='requesting'
    try{
      const permission=typeof win.DeviceMotionEvent.requestPermission==='function'?
        await win.DeviceMotionEvent.requestPermission():'granted'
      if(id!==this.#permission)return false
      if(permission!=='granted'){
        this.#state='denied'
        return false
      }
      this.#grant=win
      this.#state='granted'
      return true
    }catch{
      if(id===this.#permission)this.#state='denied'
      return false
    }
  }

  // Only an active session may listen. No permission prompt here.
  start(win){
    if(this.#win===win&&win)return true
    if(!win||this.#grant!==win||win.isSecureContext!==true)return false
    this.stop()
    this.#win=win
    try{
      win.addEventListener('devicemotion',this.#motion)
      win.addEventListener('orientationchange',this.#orientation)
      win.screen?.orientation?.addEventListener?.('change',this.#orientation)
      win.document?.addEventListener?.('visibilitychange',this.#visibility)
      this.reset()
      return true
    }catch{
      this.stop()
      this.#state='unsupported'
      return false
    }
  }

  stop(){
    ++this.#permission
    const win=this.#win
    if(win){
      this.#win=null
      win.removeEventListener?.('devicemotion',this.#motion)
      win.removeEventListener?.('orientationchange',this.#orientation)
      win.screen?.orientation?.removeEventListener?.('change',this.#orientation)
      win.document?.removeEventListener?.('visibilitychange',this.#visibility)
    }
    this.reset()
  }

  reset(){
    this.#rows=[]
    this.#last=this.#sampleTime=-Infinity
    this.#first=null
    this.#calibrated=false
    this.#state=this.#win?portrait(this.#win)?'waiting':'orientation':
      this.#grant?'granted':'idle'
  }

  #waiting(){
    this.#rows=[]
    this.#state='waiting'
    return null
  }

  #record(event){
    const win=this.#win
    if(!win)return
    if(!portrait(win)||win.document?.hidden){this.reset();return}
    const time=event.timeStamp
    // Both WebXR rAF and DOM event times are relative to the page time
    // origin; do not mix Date.now() or silently convert epoch timestamps.
    const now=win.performance?.now?.()
    if(!finite(time)||time<0||time<=this.#last||
       (finite(now)&&(time>now+5||now-time>1000))){
      this.#waiting()
      return
    }
    if(time-this.#last>maxGap)this.#rows=[]
    this.#last=time
    const gravity=xyz(event.accelerationIncludingGravity)
    const linear=xyz(event.acceleration)
    const gyro=rates(event.rotationRate)
    if(!gravity||!linear||!gyro||Math.abs(norm(gravity)-G)>.45||
       norm(linear)>.25||norm(gyro)>3){
      this.#waiting()
      return
    }
    const body=unit(gravity)
    this.#rows=this.#rows.filter(row=>time-row.time<=history)
    if(this.#rows.some(row=>dot(row.body,body)<Math.cos(rad(1.5))))this.#rows=[]
    this.#rows.push({time,body})
    // Bounded transient history; never stores raw events or writes storage.
    if(this.#rows.length>100)this.#rows.shift()
    if(!this.#calibrated)this.#state='calibrating'
  }

  sample(sample){
    if(!this.#win)return null
    const {time,worldFromCamera}=sample??{}
    if(!portrait(this.#win)||this.#win.document?.hidden){this.reset();return null}
    if(!finite(time)||time<0||time<=this.#sampleTime||!validRotation(worldFromCamera)){
      this.#state='waiting'
      return null
    }
    this.#sampleTime=time
    const last=this.#rows.at(-1)
    if(!last||time<last.time||time-last.time>maxAge||
       this.#rows.length<4||last.time-this.#rows[0].time<settle){
      this.#state='waiting'
      return null
    }
    const body=unit([0,1,2].map(i=>this.#rows.reduce((sum,row)=>sum+row.body[i],0)))
    const up=worldDirection(worldFromCamera,body)
    if(!this.#calibrated){
      this.#state='calibrating'
      // Sign, axis and initial camera alignment check. Two gravity vectors
      // separated by a deliberate tilt provide better evidence than a
      // single pose (which cannot check rotation about gravity).
      if(up[1]<Math.cos(rad(5))){this.#first=null;return null}
      if(!this.#first){this.#first={body,time:last.time};return null}
      const similarity=dot(this.#first.body,body)
      if(last.time<=this.#first.time||similarity>Math.cos(rad(12))||similarity<Math.cos(rad(75)))return null
      this.#calibrated=true
      this.#first=null
    }
    this.#state='ready'
    // No check that up is still close to world +Y: disagreement is the
    // very quantity the geometric/IMU fusion must independently verify.
    return Object.freeze({time,sensorTime:last.time,up:Object.freeze(up)})
  }
}
