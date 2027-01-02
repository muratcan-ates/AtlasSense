// Additional route corroboration for the opt-in, gravity-aligned graph
// experiment. A single plausible place can still be an impostor. Require
// two independently archived places on a continuous observed XR leg.
// This is evidence, not proof of absolute location or traversability.
import {yawPoint} from './yaw-transform.mjs'

const maxPlaces=8,maxGap=1500,maxAge=60000
const minTravel=3,anchorSeparation=.8,angleTolerance=Math.PI/180,transformTolerance=.12
const vector=p=>Array.isArray(p)&&p.length===3&&p.every(Number.isFinite)
const validTime=t=>Number.isFinite(t)&&t>=0
const placeId=id=>Number.isSafeInteger(id)&&id>0
const distance=(a,b)=>Math.hypot(...a.map((v,i)=>v-b[i]))
const angle=a=>Math.atan2(Math.sin(a),Math.cos(a))
const frozen=p=>Object.freeze(p.slice())
const norm=p=>Math.hypot(...p)
const validAnchors=p=>{
  if(!Number.isInteger(p.support)||p.support<4||p.support>8||
    !Array.isArray(p.anchors)||p.anchors.length!==p.support||
    !p.anchors.every(a=>a&&['entrance','storefront'].includes(a.label)&&vector(a.xyz)))return false
  if(new Set(p.anchors.map(a=>a.label)).size!==2)return false
  return p.anchors.every((a,i)=>p.anchors.slice(i+1).every(b=>distance(a.xyz,b.xyz)>=anchorSeparation))
}
const validProposal=p=>p&&placeId(p.placeId)&&validTime(p.time)&&
  Number.isFinite(p.yaw)&&Math.abs(p.yaw)<=18*Math.PI/180+1e-9&&
  vector(p.offset)&&norm(p.offset)<=2.000001&&validAnchors(p)
const maps=(vote,xyz)=>yawPoint(xyz,vote.yaw,vote.offset)
const compatible=(a,b)=>Math.abs(angle(a.yaw-b.yaw))<=angleTolerance&&
  [a.camera,b.camera].every(xyz=>distance(maps(a,xyz),maps(b,xyz))<=transformTolerance)

function toConstraint(v){
  return Object.freeze({time:v.time,placeId:v.placeId,archivedAt:v.archivedAt,
    position:frozen(maps(v,v.camera)),yaw:angle(v.cameraYaw+v.yaw)})
}

export class RouteGate{
  #archives=new Map()
  #last=-Infinity
  #raw=null
  #travel=0
  #valid=false
  #reviewed=-Infinity
  #first=null
  #ready=null
  #confirmed=0
  #rejected=0
  #status=Object.freeze({state:'learning',pendingPlace:null,support:0,confirmed:0,rejected:0,reason:null})

  get pending(){return this.#first!==null}
  get status(){return this.#status}

  #publish(state,reason=null){
    this.#status=Object.freeze({state,reason,pendingPlace:this.#first?.placeId??null,
      support:this.#ready?2:this.#first?1:0,confirmed:this.#confirmed,rejected:this.#rejected})
  }

  clear(){
    this.#archives.clear()
    this.#last=this.#reviewed=-Infinity
    this.#raw=null
    this.#travel=0
    this.#valid=false
    this.#first=this.#ready=null
    this.#confirmed=this.#rejected=0
    this.#publish('learning')
  }

  // A camera/depth interruption invalidates a candidate and continuity,
  // but not previously learned place IDs or the monotonic clock.
  interrupt(){
    const wasPending=this.pending
    if(wasPending)this.#rejected++
    this.#raw=null
    this.#travel=0
    this.#valid=false
    this.#first=this.#ready=null
    this.#publish(wasPending?'conflict':this.#archives.size?'tracking':'learning',
      wasPending?'interrupted':null)
  }

  // Only chronological, depth-backed snapshots should enter here. Raw XR
  // positions measure continuity/travel, never a second absolute fix.
  observe(time,rawCamera){
    this.#valid=false
    // Authorization applies only to the current capture. Failure to commit
    // a ready pair before the next frame discards the pair.
    if(this.#ready)this.reject('uncommitted')
    if(!validTime(time)||time<=this.#last||!vector(rawCamera)){
      this.interrupt()
      if(validTime(time)&&time>this.#last)this.#last=time
      this.#publish('conflict','invalid-capture')
      return false
    }
    const dt=time-this.#last,prior=this.#raw
    this.#last=time
    this.#raw=frozen(rawCamera)
    if(prior){
      const step=distance(rawCamera,prior)
      // A teleport or unobserved time interval does not supply an edge.
      if(dt>maxGap||step>.20+3.5*dt/1000){
        if(this.pending)this.#rejected++
        this.#first=this.#ready=null
        this.#travel=0
        this.#publish('conflict','discontinuous')
        return false
      }
      this.#travel+=step
    }else this.#travel=0
    if(this.#first&&time-this.#first.time>maxAge){
      this.reject('expired')
      // Require a fresh frame after expiry, not a retry of this capture.
      return false
    }
    this.#valid=true
    return true
  }

  // Register only a completed archive event. Re-registration cannot
  // rewrite the place's original learned time.
  archive(id,time){
    if(!this.#valid||this.pending||!placeId(id)||time!==this.#last||
      this.#archives.has(id)||this.#archives.size>=maxPlaces)return false
    this.#archives.set(id,time)
    this.#publish('tracking')
    return true
  }

  #conflict(reason){
    this.#first=this.#ready=null
    this.#rejected++
    this.#publish('conflict',reason)
    return Object.freeze({state:'conflict',reason})
  }

  review(proposal,camera,yaw){
    const fresh=this.#valid&&this.#last>this.#reviewed
    if(fresh)this.#reviewed=this.#last
    if(!fresh||!validProposal(proposal)||proposal.time!==this.#last||
      !vector(camera)||!Number.isFinite(yaw)||
      !this.#archives.has(proposal?.placeId)||this.#archives.get(proposal?.placeId)>=proposal.time)
      return this.#conflict('invalid-proposal')
    if(this.#ready)return this.#conflict('uncommitted')
    const v=Object.freeze({time:proposal.time,placeId:proposal.placeId,
      archivedAt:this.#archives.get(proposal.placeId),yaw:proposal.yaw,
      offset:frozen(proposal.offset),camera:frozen(camera),cameraYaw:angle(yaw),
      raw:this.#raw,travel:this.#travel,anchors:Object.freeze(
        proposal.anchors.map(a=>Object.freeze({label:a.label,xyz:frozen(a.xyz)})))})
    if(!vector(maps(v,camera)))return this.#conflict('invalid-target')
    const first=this.#first
    if(!first){
      this.#first=v
      this.#publish('pending','second-place-required')
      return Object.freeze({state:'pending',reason:'second-place-required'})
    }
    // New archives learned while uncertain cannot verify that uncertainty.
    if(v.archivedAt>=first.time)return this.#conflict('new-archive')
    if(v.time-first.time>maxAge)return this.#conflict('expired')
    if(!compatible(first,v))return this.#conflict('transform-disagreement')
    if(first.placeId===v.placeId){
      // Same-place repetitions do not refresh the original timestamp, raw
      // path, camera or transform, and never supply a second vote.
      this.#publish('pending','same-place')
      return Object.freeze({state:'pending',reason:'same-place'})
    }
    if(v.travel-first.travel<minTravel||distance(v.raw,first.raw)<minTravel||
      distance(v.camera,first.camera)<minTravel||
      distance(maps(v,v.camera),maps(first,first.camera))<minTravel)
      return this.#conflict('insufficient-travel')
    // Even if classified differently, shared physical anchors are not
    // independent votes.
    if(first.anchors.some(a=>v.anchors.some(b=>distance(a.xyz,b.xyz)<anchorSeparation)))
      return this.#conflict('overlapping-anchors')
    const constraints=Object.freeze([toConstraint(first),toConstraint(v)])
    this.#ready=constraints
    this.#publish('ready')
    return Object.freeze({state:'ready',constraints})
  }

  accept(){
    if(!this.#ready)return false
    this.#first=this.#ready=null
    this.#confirmed++
    this.#publish('accepted')
    return true
  }

  reject(reason='rejected'){
    if(!this.pending&&!this.#ready)return false
    this.#first=this.#ready=null
    this.#rejected++
    this.#publish('conflict',reason)
    return true
  }
}
