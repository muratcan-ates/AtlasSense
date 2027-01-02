// Conservative, session-local recognition of a previously observed place.
// This is a sparse keyframe archive, not global SLAM or a route planner.
// A place keeps only class, coarse appearance and independent depth-backed
// world positions. Never persist camera images, locations or user approvals.
import {streetDistance,validStreetAppearance} from './street-appearance.mjs'
import {yawPoint} from './yaw-transform.mjs'

const maxPlaces=8, maxRefs=8, minRefs=4
const departureRadius=3, approachRadius=2.5, returnRadius=1.25
const revisitAge=20000, window=1500, minFrameSpacing=150
const nearAppearance=.20, differentAppearance=.55
const distance=(a,b)=>Math.hypot(...a.map((v,i)=>v-b[i]))
const subtract=(a,b)=>a.map((v,i)=>v-b[i])
const mean=rows=>[0,1,2].map(i=>rows.reduce((sum,row)=>sum+row[i],0)/rows.length)
const rad=degrees=>Math.PI*degrees/180
const vector=p=>Array.isArray(p)&&p.length===3&&p.every(Number.isFinite)
const isRef=p=>p?.label==='entrance'||p?.label==='storefront'
const bothKinds=refs=>new Set(refs.map(p=>p.label)).size===2
const freezeVector=p=>Object.freeze(p.slice())

function clean(p){
  if(!isRef(p)||!Number.isFinite(p.score)||p.score<.72||!vector(p.xyz)||
     !validStreetAppearance(p.label,p.look)||p.combined||p.duplicateStreet||p.visualMatch)return false
  if(p.box!=null){
    if(!Array.isArray(p.box)||p.box.length!==4||!p.box.every(Number.isFinite))return false
    const [x,y,w,h]=p.box
    if(x<=.002||y<=.002||w<=0||h<=0||x+w>=.998||y+h>=.998)return false
  }
  return true
}

// A single facade is not multiple independent votes. In addition to
// physical separation, insist on a two-dimensional horizontal baseline
// rather than estimating yaw/vertical displacement from a line of shops.
function spread(refs){
  const center=mean(refs.map(p=>p.xyz))
  let xx=0,zz=0,xz=0,span=0
  for(const p of refs){
    const [x,,z]=subtract(p.xyz,center)
    xx+=x*x
    zz+=z*z
    xz+=x*z
    for(const q of refs)span=Math.max(span,Math.hypot(p.xyz[0]-q.xyz[0],p.xyz[2]-q.xyz[2]))
  }
  const minor=Math.sqrt(Math.max(0,(xx+zz-Math.hypot(xx-zz,2*xz))/(2*refs.length)))
  return span>=1.4&&minor>=.25
}

function structural(points){return points.filter(isRef)}

function independent(refs){
  // Exact count matching is deliberate. A moved/missing/merged/weak
  // structural observation cannot disappear as a convenient outlier.
  if(refs.length<minRefs||refs.length>maxRefs||!refs.every(clean)||!bothKinds(refs))return null
  for(const [i,p] of refs.entries())for(const q of refs.slice(i+1)){
    if(distance(p.xyz,q.xyz)<.8)return null
    if(p.label===q.label){
      const d=streetDistance(p.label,p.look,q.look)
      if(d===null||d<differentAppearance)return null
    }
  }
  return spread(refs)?refs:null
}

// Every row and column must have a unique strong appearance match and
// every same-label alternative must positively disagree. Unknown distances
// are not treated as evidence of difference. Do not use proximity to choose
// a convenient match -- positions are what we are trying to correct.
function pairRefs(archived,current){
  if(archived.length!==current.length)return null
  const selected=new Set(),pairs=[]
  for(const a of archived){
    let p=null
    for(const q of current){
      if(a.label!==q.label)continue
      const d=streetDistance(a.label,a.look,q.look)
      if(d!==null&&d<=nearAppearance){if(p)return null;p=q}
      else if(d===null||d<differentAppearance)return null
    }
    if(!p||selected.has(p))return null
    selected.add(p)
    pairs.push({a,p})
  }
  return selected.size===current.length?pairs:null
}

function fit(pairs){
  const cs=mean(pairs.map(({p})=>p.xyz)),ct=mean(pairs.map(({a})=>a.xyz))
  let dot=0,cross=0
  for(const {a,p} of pairs){
    const [x,,z]=subtract(p.xyz,cs),[X,,Z]=subtract(a.xyz,ct)
    dot+=x*X+z*Z
    cross+=z*X-x*Z
  }
  if(Math.hypot(dot,cross)<.5)return null
  const yaw=Math.atan2(cross,dot),offset=subtract(ct,yawPoint(cs,yaw))
  const residuals=pairs.map(({a,p})=>distance(a.xyz,yawPoint(p.xyz,yaw,offset)))
  const heights=pairs.map(({a,p})=>a.xyz[1]-p.xyz[1])
  // All refs agree, including heights; no consensus subset. Yaw is the
  // only rotation we fit, and a strong height gradient could conceal tilt.
  if(Math.max(...residuals)>.05||Math.max(...heights)-Math.min(...heights)>.035)return null
  const error=Math.sqrt(residuals.reduce((n,v)=>n+v*v,0)/pairs.length)
  return {yaw,offset,error,support:pairs.length}
}

function snapshot(refs){
  return Object.freeze(refs.map(p=>Object.freeze({
    label:p.label,xyz:freezeVector(p.xyz),look:freezeVector(p.look)
  })))
}

export class LoopClosure{
  #places=[]
  #nextId=1
  #last=-Infinity
  #frame=0
  #camera=null
  #candidate=null
  #learning=null
  #pending=null
  #allowLearn=false
  #closures=0
  #conflicts=0
  #status=Object.freeze({state:'learning',places:0,support:0,closures:0,conflicts:0})
  get status(){return this.#status}

  #publish(state,support=0){
    if(state==='conflict'&&this.#status.state!=='conflict')this.#conflicts++
    this.#status=Object.freeze({state,places:this.#places.length,support,
      closures:this.#closures,conflicts:this.#conflicts})
  }

  clear(){
    this.#places=[]
    this.#nextId=1
    this.#last=-Infinity
    this.#frame=0
    this.#camera=null
    this.#candidate=this.#learning=this.#pending=null
    this.#allowLearn=false
    this.#closures=this.#conflicts=0
    this.#publish('learning')
  }

  interrupt(){
    this.#candidate=this.#learning=this.#pending=null
    this.#allowLearn=false
    for(const place of this.#places)place.departure=null
    this.#publish(this.#places.some(p=>p.away)?'away':this.#places.length?'tracking':'learning')
  }

  // Departure is a separate observed event, not merely the passing of
  // time, a new detector image, or a single discontinuous camera position.
  #depart(camera,time){
    for(const place of this.#places){
      if(place.away)continue
      if(distance(place.camera,camera)<departureRadius){place.departure=null;continue}
      const prior=place.departure
      if(!prior||time-prior.last>window){
        place.departure={first:time,last:time}
        continue
      }
      if(time-prior.first>=250){
        place.away=true
        place.departure=null
      }else prior.last=time
    }
  }

  match(points,time,camera){
    this.#allowLearn=false
    this.#pending=null
    if(!Number.isFinite(time)||time<0||time<=this.#last||
       !vector(camera)||!Array.isArray(points)||points.length>100){
      this.#candidate=this.#learning=null
      for(const place of this.#places)place.departure=null
      this.#publish('conflict')
      return {hold:true}
    }
    if(time-this.#last>window)this.interrupt()
    this.#last=time
    this.#frame++
    this.#camera=freezeVector(camera)
    this.#depart(camera,time)
    const rawRefs=structural(points)
    const near=this.#places.filter(p=>p.away&&time-p.lastVisit>=revisitAge&&
      distance(p.camera,camera)<=approachRadius)
    if(!near.length){
      this.#candidate=null
      this.#allowLearn=true
      this.#publish(this.#places.some(p=>p.away)?'away':this.#places.length?'tracking':'learning')
      return {hold:false}
    }

    // No current structural candidate: no position proof, clear any streak.
    // Other current object classes may still be handled by ordinary mapping;
    // this frame must never teach a replacement place near an old keyframe.
    if(!rawRefs.length){
      this.#candidate=null
      this.#learning=null
      this.#publish('away')
      return {hold:false}
    }
    const conflict=()=>{
      this.#candidate=this.#learning=null
      this.#publish('conflict')
      return {hold:true}
    }
    const refs=independent(rawRefs)
    if(!refs||near.length!==1)return conflict()
    const place=near[0]
    // Check *all* archived places for a visually and geometrically
    // indistinguishable signature, even if the camera prior favors one.
    let model=null
    for(const other of this.#places){
      const pairs=pairRefs(other.refs,refs)
      const fitted=pairs&&fit(pairs)
      if(!fitted)continue
      if(other!==place)return conflict()
      model=fitted
    }
    if(!model||Math.abs(model.yaw)>rad(18)||
       distance(camera,yawPoint(camera,model.yaw,model.offset))>2||
       distance(place.camera,yawPoint(camera,model.yaw,model.offset))>returnRadius||
       refs.some(p=>distance(p.xyz,yawPoint(p.xyz,model.yaw,model.offset))>2))return conflict()

    const prior=this.#candidate
    const consistent=prior?.place===place&&time-prior.last<=window&&
      Math.abs(prior.model.yaw-model.yaw)<=rad(1)&&
      [camera,...refs.map(p=>p.xyz)].every(xyz=>distance(
        yawPoint(xyz,prior.model.yaw,prior.model.offset),yawPoint(xyz,model.yaw,model.offset))<=.075)
    if(!consistent){
      this.#candidate={place,model,first:time,last:time,count:1,counted:time}
    }else{
      // Compare every frame with the previous transform, plus the original
      // transform below, to avoid a series of individually tiny changes.
      const original=prior.original??prior.model
      if(Math.abs(original.yaw-model.yaw)>rad(1)||
         refs.some(({xyz})=>distance(yawPoint(xyz,original.yaw,original.offset),
           yawPoint(xyz,model.yaw,model.offset))>.075)){
        this.#candidate={place,model,first:time,last:time,count:1,counted:time}
      }else this.#candidate={...prior,model,original,last:time,
        ...(time-prior.counted>=minFrameSpacing?{count:prior.count+1,counted:time}:{})}
    }
    const streak=this.#candidate
    this.#learning=null
    this.#publish('candidate',model.support)
    if(streak.count<3||time-streak.first<500)return {hold:true}
    const anchors=Object.freeze(place.refs.map(({label,xyz})=>Object.freeze({label,xyz})))
    // Recognizing a place need not move the map. Like the short-horizon
    // estimator, keep millimetre-scale measurement jitter inside a small
    // deadband; never apply the noisy correction simply to count a closure.
    const tiny=Math.abs(model.yaw)<rad(.2)&&[camera,...refs.map(p=>p.xyz)].every(
      xyz=>distance(xyz,yawPoint(xyz,model.yaw,model.offset))<.025)
    const proposal=Object.freeze({...model,yaw:tiny?0:model.yaw,
      offset:freezeVector(tiny?[0,0,0]:model.offset),placeId:place.id,
      anchors,anchorXYZ:Object.freeze(anchors.map(a=>a.xyz)),time})
    this.#pending={place,proposal}
    return {hold:true,proposal}
  }

  // The wrapper invokes learn only after a healthy unchanged local update.
  // Skipping one such update breaks the learning chain. A stale result or
  // retry for the same frame cannot create a keyframe.
  learn(points,time,camera){
    if(!this.#allowLearn||time!==this.#last||!vector(camera)||
       distance(camera,this.#camera)>1e-9||!Array.isArray(points)||points.length>100)return
    this.#allowLearn=false
    const refs=independent(structural(points))
    if(!refs||this.#places.length>=maxPlaces||
       this.#places.some(p=>distance(camera,p.camera)<departureRadius)){
      this.#learning=null
      return
    }
    const prior=this.#learning
    const pairs=prior&&pairRefs(prior.refs,refs)
    const repeat=prior?.frame===this.#frame-1&&time-prior.last<=window&&
      distance(camera,prior.camera)<=.75&&pairs&&pairs.every(({a,p})=>distance(a.xyz,p.xyz)<=.06)
    if(!repeat)this.#learning={
      frame:this.#frame,refs:snapshot(refs),camera:freezeVector(camera),first:time,last:time,count:1,counted:time}
    else this.#learning={...prior,frame:this.#frame,last:time,
      ...(time-prior.counted>=minFrameSpacing?{count:prior.count+1,counted:time}:{})}
    const sample=this.#learning
    if(sample.count<4||time-sample.first<750)return
    const id=this.#nextId++
    this.#places.push({id,refs:sample.refs,camera:sample.camera,
      lastVisit:time,away:false,departure:null})
    this.#learning=null
    this.#publish('tracking',sample.refs.length)
    return Object.freeze({placeId:id,time,refs:sample.refs})
  }

  // Strict route mode can retain a candidate without changing the archive.
  defer(proposal){
    if(!this.#pending||this.#pending.proposal!==proposal)return false
    this.#pending=this.#candidate=this.#learning=null
    this.#allowLearn=false
    this.#publish('candidate',proposal.support)
    return true
  }

  accept(proposal,verifiedPlaces=[]){
    if(!this.#pending||this.#pending.proposal!==proposal)return false
    const {place}=this.#pending
    place.lastVisit=proposal.time
    for(const p of this.#places)if(verifiedPlaces.includes(p.id))p.lastVisit=proposal.time
    // The map frame just changed. Require renewed departure evidence for
    // all places; never carry a path estimate across a coordinate jump.
    for(const p of this.#places){p.away=false;p.departure=null}
    this.#pending=this.#candidate=this.#learning=null
    this.#allowLearn=false
    this.#closures++
    this.#publish('accepted',proposal.support)
    return true
  }

  reject(proposal){
    if(!this.#pending||this.#pending.proposal!==proposal)return false
    this.#pending=this.#candidate=this.#learning=null
    this.#allowLearn=false
    this.#publish('conflict')
    return true
  }
}
