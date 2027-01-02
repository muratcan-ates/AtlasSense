import {rotatePoint,rotatePose,yawQuaternion,quaternionAngle} from './rigid-transform.mjs'
// Native WebXR coordinates, metres. Right-handed, camera looks down -Z.
// Matrices are column-major. Never mix these coordinates with sample/photograph XYZ.
const finite=(v,n)=>v?.length===n && Array.from(v).every(Number.isFinite)
const distance=(a,b)=>Math.hypot(a[0]-b[0],a[1]-b[1],a[2]-b[2])
const radians=degrees=>degrees*Math.PI/180
const dot=(m,i,j)=>m[i]*m[j]+m[i+1]*m[j+1]+m[i+2]*m[j+2]

export function validPose(m,p){
  if(!finite(m,16)||!finite(p,16))return false
  if(Math.abs(m[3])+Math.abs(m[7])+Math.abs(m[11])+Math.abs(m[15]-1)>.001)return false
  for(const i of [0,4,8]){
    if(Math.abs(dot(m,i,i)-1)>.002 || Math.abs(dot(m,i,(i+4)%12))>.002)return false
  }
  const det=m[0]*(m[5]*m[10]-m[6]*m[9])-m[4]*(m[1]*m[10]-m[2]*m[9])+m[8]*(m[1]*m[6]-m[2]*m[5])
  return det>.997 && p[0]>0 && p[5]>0 && Math.abs(p[11]+1)<.001 && Math.abs(p[15])<.001
}

export function testCamera({x=0,y=0,forward=0,yaw=0,pitch=0,roll=0,aspect=1}={}){
  const [h,v,r]=[yaw,pitch,roll].map(radians)
  const cy=Math.cos(h),sy=Math.sin(h),cp=Math.cos(v),sp=Math.sin(v)
  const cr=Math.cos(r),sr=Math.sin(r)
  const right=[cy,0,sy],up=[-sy*sp,cp,cy*sp]
  const worldFromCamera=[
    ...right.map((n,i)=>n*cr+up[i]*sr),0,
    ...up.map((n,i)=>n*cr-right[i]*sr),0,
    -sy*cp,-sp,cy*cp,0,x,y,-forward,1
  ]
  const f=1/Math.tan(radians(33)),near=.05,far=50
  const projection=[f/aspect,0,0,0, 0,f,0,0, 0,0,-(far+near)/(far-near),-1, 0,0,-2*far*near/(far-near),0]
  return {worldFromCamera,projection}
}

export function cameraPoint(world,m){
  // Invert rigid camera-to-world pose using its transposed rotation.
  const x=world[0]-m[12],y=world[1]-m[13],z=world[2]-m[14]
  return [x*m[0]+y*m[1]+z*m[2],x*m[4]+y*m[5]+z*m[6],x*m[8]+y*m[9]+z*m[10]]
}

export function screenPoint([x,y,z],p,clip=true){
  const w=p[3]*x+p[7]*y+p[11]*z+p[15]
  if(!(w>.001))return null
  const u=(1+(p[0]*x+p[4]*y+p[8]*z+p[12])/w)/2
  const v=(1-(p[1]*x+p[5]*y+p[9]*z+p[13])/w)/2
  const d=(p[2]*x+p[6]*y+p[10]*z+p[14])/w
  if(![u,v,d].every(Number.isFinite) || (clip && (Math.abs(d)>1 || u<0 || u>1 || v<0 || v>1)))return null
  return [u,v]
}

export function measure(world,{worldFromCamera:m,projection}){
  const delta=cameraPoint(world,m)
  const screen=screenPoint(delta,projection)
  const x=world[0]-m[12],y=world[1]-m[13],z=world[2]-m[14]
  const horizontal=Math.hypot(x,z),distance=Math.hypot(x,y,z)
  // Ground-relative rather than tilted camera axes. No yaw near the vertical.
  const length=Math.hypot(m[8],m[10])
  if(length<.1 || horizontal<.001)return {screen,horizontal,distance,y,clock:null}
  const right=(x*m[10]-z*m[8])/length, front=(-z*m[10]-x*m[8])/length
  const clock=(Math.round(Math.atan2(right,front)*6/Math.PI)+12)%12 || 12
  return {screen,horizontal,distance,y,right,front,clock}
}

export const labels=Object.freeze([
  {name:'Giriş',layer:2}, {name:'Merdiven',layer:2}, {name:'Bina köşesi',layer:2},
  {name:'Koni',layer:1}, {name:'Çöp kutusu',layer:1}, {name:'Bariyer',layer:1},
  {name:'Anlık nokta',layer:0}
])
const life=[2000,300000,Infinity]
const MAX_PINS=24
const pinRadius=.2

// One view for the list, radar and projection. Pairing is temporary: undo
// must reveal the original automatic marker (with its own age and number).
export function overlayPins(manual,estimated){
  if(!manual.length || !estimated.length)return manual.concat(estimated)
  const hidden=new Set(),choices=new Map()
  for(const q of manual){
    const pairs=[]
    for(const p of estimated){
      if(p.layer!==q.layer || p.name!==q.name)continue
      const d=distance(p.xyz,q.xyz)
      if(p.candidate && p.layer===2 && d<.4)hidden.add(p)
      if(p.layer===1 && d<pinRadius)pairs.push({p,d})
    }
    if(pairs.length)choices.set(q,pairs.sort((a,b)=>a.d-b.d ||
      Number(b.p.current)-Number(a.p.current) || a.p.number-b.p.number))
  }
  // One to one, with nearest first. If a manual pin can match two candidates,
  // leave the only possible match of another pin available to it.
  const owner=new Map()
  function assign(q,visited){
    for(const {p} of choices.get(q)){
      if(visited.has(p))continue
      visited.add(p)
      if(!owner.has(p) || assign(owner.get(p),visited)){
        owner.set(p,q)
        return true
      }
    }
    return false
  }
  for(const q of choices.keys())assign(q,new Set())
  return manual.concat(estimated.filter(p=>!hidden.has(p)&&!owner.has(p)))
}

// A frozen marker may outlive its observation in a queued click. Only the
// current semantic snapshot can grant eligibility, never a cached object.
const eligibleLandmarks=new WeakSet()
export function setLandmarkEligibility(marker,eligible){
  if(eligible)eligibleLandmarks.add(marker)
  else eligibleLandmarks.delete(marker)
}

// A sparse trace of measured surface intersections. Never interpolate between
// hits. Evict old cells, keep no pictures and do not expose a persistence API.
export class MotionMap{
  #pose=null
  #rawPose=null
  #translation=[0,0,0]
  #rotation=yawQuaternion(0)
  #samples=[]
  #cells=new Map()
  #pins=[]
  #serial=0
  #time=-Infinity
  #target=null
  get pose(){return this.#pose}
  get target(){return this.#target}
  get pins(){return this.#pins.slice()}
  get full(){return this.#pins.length>=MAX_PINS}
  get time(){return this.#time}
  *surface(){
    for(const cell of this.#cells.values())if(cell.seen>1)yield cell.at
  }
  clear(){
    this.#pose=null
    this.#rawPose=null
    this.#translation=[0,0,0]
    this.#rotation=yawQuaternion(0)
    this.#time=-Infinity
    this.#pins=[]
    this.#samples=[]
    this.#cells.clear()
    this.#target=null
  }
  // Automatic and manual pins share the session map frame. Existing
  // pins stay fixed; fresh poses and hits use the same rigid transform.
  // Always recalculate the last raw pose, never accumulate rotations.
  setCorrection(offset,rotation=0,closedLoop=false){
    // The larger session-local budget is explicit and only used after a
    // verified opt-in loop closure. Legacy local corrections keep v0.22 limits.
    const angleLimit=radians(closedLoop===true?20:10)+1e-6
    const translationLimit=closedLoop===true?2.001:.601
    // Preserve the numeric yaw API used by earlier experiments.
    if(typeof rotation==='number'&&(!Number.isFinite(rotation)||Math.abs(rotation)>angleLimit))return false
    const q=typeof rotation==='number'?yawQuaternion(rotation):rotation
    if(!finite(offset,3)||Math.hypot(...offset)>translationLimit||
       !finite(q,4)||Math.abs(Math.hypot(...q)-1)>.00001||
       quaternionAngle(q,yawQuaternion(0))>angleLimit)return false
    if(quaternionAngle(q,this.#rotation)<1e-9&&offset.every((n,i)=>n===this.#translation[i]))return false
    this.#translation=Array.from(offset)
    this.#rotation=Array.from(q)
    if(this.#rawPose){
      this.#pose={...this.#pose,worldFromCamera:rotatePose(this.#rawPose,this.#rotation,this.#translation)}
    }
    this.#samples=[]
    this.#cells.clear()
    this.#target=null
    return true
  }
  update({time,worldFromCamera:m,projection,hit}){
    if(!validPose(m,projection)||!Number.isFinite(time)||time<0){
      this.clear()
      return 'lost'
    }
    if(time<=this.#time)return 'ignored'
    let reset=false
    if(this.#pose){
      const dt=time-this.#time
      const prior=this.#pose.worldFromCamera
      // Reject implausible jumps or stale gaps rather than moving the old map.
      if(dt>750 || distance(rotatePoint(Array.from(m).slice(12,15),this.#rotation,this.#translation),
                            prior.slice(12,15))>.35+.004*dt){
        this.clear()
        reset=true
      }
    }
    this.#time=time
    this.#rawPose=Array.from(m)
    const corrected=rotatePose(this.#rawPose,this.#rotation,this.#translation)
    if(finite(hit,3))hit=rotatePoint(hit,this.#rotation,this.#translation)
    this.#pose={worldFromCamera:corrected,projection:Array.from(projection)}
    this.#pins=this.#pins.filter(p=>time-p.created<life[p.layer])
    for(const [key,cell] of this.#cells){
      if(time-cell.time<15000)break
      this.#cells.delete(key)
    }
    const info=finite(hit,3)?measure(hit,this.#pose):null
    if(!info?.screen || info.distance<.25 || info.distance>6){
      this.#samples=[]
      this.#target=null
    }else{
      const at=Array.from(hit)
      const key=at.map(n=>Math.floor(n/.1)).join(',')
      const prior=this.#cells.get(key)
      this.#cells.delete(key)
      this.#cells.set(key,{time,at,seen:(prior?.seen??0)+1})
      if(this.#cells.size>640)this.#cells.delete(this.#cells.keys().next().value)
      this.#samples=this.#samples.filter(s=>time-s.time<=300)
      const last=this.#samples.at(-1)
      if(!last || time-last.time>130 || this.#samples.some(s=>distance(at,s.at)>.09))this.#samples=[]
      this.#samples.push({at,time})
      // Require a short dwell on the same surface, not a single ray intersection.
      this.#target=null
      if(this.#samples.length>=4 && time-this.#samples[0].time>=120){
        const n=this.#samples.length
        const mean=at.map((_,i)=>this.#samples.reduce((v,s)=>v+s.at[i],0)/n)
        const candidate=measure(mean,this.#pose)
        // A short physical displacement can still be a large screen displacement
        // near the lens. Never activate a reticle on an off-screen average.
        if(candidate.screen && candidate.distance>=.25 && candidate.distance<=6 &&
            Math.hypot(candidate.screen[0]-info.screen[0],candidate.screen[1]-info.screen[1])<=.045){
          this.#target=Object.freeze(mean)
        }
      }
    }
    return reset?'reset':'ok'
  }
  #ready(now){
    return this.#target && Number.isFinite(now) && now-this.#time<=200 && now>=this.#time
  }
  // This measures the separation of two marks. The operator must aim at the
  // same physical feature. No inference of object identity or true accuracy.
  compareLastStop(now){
    const stop=this.#pins.findLast(p=>p.layer===2)
    if(!stop || !this.#ready(now))return null
    return {stop,meters:distance(stop.xyz,this.#target)}
  }
  pin(index,now){
    const label=Number.isInteger(index)?labels[index]:null
    if(!label || !this.#ready(now))return 'stale'
    return this.#add(label,this.#target)
  }
  // The caller verifies the live candidate identity and asks the user first.
  confirmLandmark(p,now){
    if(!this.#pose || !Number.isFinite(now) || now<this.#time || now-this.#time>200 ||
       !eligibleLandmarks.has(p) || !p?.automatic || p.layer!==2 || !p.candidate || !p.repeated || !finite(p.xyz,3) ||
       !Number.isFinite(p.seen) || p.seen>this.#time || now-p.seen>1200 ||
       !measure(p.xyz,this.#pose).screen)return 'stale'
    return this.#add({name:p.name,layer:2},p.xyz)
  }
  #add(label,xyz){
    if(this.full)return 'full'
    if(this.#pins.some(p=>p.name===label.name && distance(p.xyz,xyz)<pinRadius))return 'duplicate'
    // The visual slot can be reused after expiry. A saved stop has a separate ID.
    let number=1
    while(this.#pins.some(p=>p.number===number))number++
    this.#pins.push(Object.freeze({...label,number,uid:++this.#serial,created:this.#time,xyz:Object.freeze([...xyz])}))
    return 'added'
  }
  undo(){return this.#pins.pop()}
}
