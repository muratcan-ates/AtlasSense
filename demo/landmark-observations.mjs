// Session-local measurement bank for the opt-in joint graph. IDs come only
// from a completed LoopClosure archive. Candidate packets are speculative
// until the route gate AND graph transaction accept both visits.
import {streetDistance,validStreetAppearance} from './street-appearance.mjs'
import {yawPoint} from './yaw-transform.mjs'

const MAX_PLACES=8,MAX_REFS=8,MAX_LANDMARKS=64,MAX_FACTORS=512
const MAX_PER_REF=8,MAX_NORMAL=4,MIN_NORMAL_SPACING=750,MIN_BASELINE=.12
const MIN_YAW=Math.PI/60,MIN_REF_SEPARATION=.8,NEAR=.20,DIFFERENT=.55
const norm=p=>Math.hypot(...p)
const sub=(a,b)=>a.map((v,i)=>v-b[i])
const distance=(a,b)=>norm(sub(a,b))
const wrap=a=>Math.atan2(Math.sin(a),Math.cos(a))
const vector=p=>Array.isArray(p)&&p.length===3&&p.every(Number.isFinite)&&norm(p)<=1e4
const validTime=t=>Number.isFinite(t)&&t>=0
const validSegment=s=>Number.isSafeInteger(s)&&s>=0
const validId=id=>Number.isSafeInteger(id)&&id>0
const frozen=p=>Object.freeze([...p])
const structural=p=>p?.label==='entrance'||p?.label==='storefront'

function independent(refs,measured=false){
  if(!Array.isArray(refs)||refs.length<4||refs.length>MAX_REFS||
    !refs.every(p=>structural(p)&&vector(p.xyz)&&validStreetAppearance(p.label,p.look))||
    new Set(refs.map(p=>p.label)).size!==2)return false
  for(const [i,p] of refs.entries()){
    if(measured){
      if(!Number.isFinite(p.score)||p.score<.72||p.score>1||p.combined||p.duplicateStreet||
        p.visualMatch||p.sharedShop||p.uncertain||p.partial||p.clipped||p.competing||
        p.referenceChanged||p.referenceUncertain||p.current===false||(p.layer!=null&&p.layer!==2))return false
      if(p.box!=null){
        if(!Array.isArray(p.box)||p.box.length!==4||!p.box.every(Number.isFinite))return false
        const [x,y,w,h]=p.box
        if(x<=.002||y<=.002||w<=0||h<=0||x+w>=.998||y+h>=.998)return false
      }
    }
    for(const q of refs.slice(i+1)){
      if(distance(p.xyz,q.xyz)<MIN_REF_SEPARATION)return false
      if(p.label===q.label){
        const d=streetDistance(p.label,p.look,q.look)
        if(d===null||d<DIFFERENT)return false
      }
    }
  }
  // Independent horizontal baseline, including refs on different levels.
  const center=[0,1,2].map(k=>refs.reduce((s,p)=>s+p.xyz[k],0)/refs.length)
  let xx=0,zz=0,xz=0,span=0
  for(const p of refs){
    const [x,,z]=sub(p.xyz,center)
    xx+=x*x;zz+=z*z;xz+=x*z
    for(const q of refs)span=Math.max(span,Math.hypot(p.xyz[0]-q.xyz[0],p.xyz[2]-q.xyz[2]))
  }
  const minor=Math.sqrt(Math.max(0,(xx+zz-Math.hypot(xx-zz,2*xz))/(2*refs.length)))
  return span>=1.4&&minor>=.25
}

// Complete bijection by appearance, with positive disagreement from every
// alternative. No positional rescue of ambiguous or unknown descriptors.
function pairRefs(archived,points){
  if(archived.length!==points.length)return null
  const used=new Set(),pairs=[]
  for(const a of archived){
    let point=null
    for(const p of points){
      if(a.label!==p.label)continue
      const d=streetDistance(p.label,a.look,p.look)
      if(d!==null&&d<=NEAR){
        if(point)return null
        point=p
      }else if(d===null||d<DIFFERENT)return null
    }
    if(!point||used.has(point))return null
    used.add(point);pairs.push({a,p:point})
  }
  return used.size===points.length?pairs:null
}

// Relative changes can be detected even inside a broad proximity gate.
function sameShape(pairs,tolerance=.10){
  for(const [i,{a,p}] of pairs.entries())for(const {a:b,p:q} of pairs.slice(i+1)){
    if(Math.abs(distance(a.xyz,b.xyz)-distance(p.xyz,q.xyz))>tolerance||
      Math.abs((a.xyz[1]-b.xyz[1])-(p.xyz[1]-q.xyz[1]))>.065)return false
  }
  return true
}
// Research weighting only: these metre-valued proxies are NOT calibrated
// standard deviations or probabilities. Use physically meaningful capture
// metadata when present. Absent or malformed metadata must never create a
// more trustworthy measurement than a supported, low-spread patch.
const MIN_SIGMA=.015,MAX_SIGMA=.12,NEAR_VIEW=.15
const clamp=(v,lo,hi)=>Math.max(lo,Math.min(hi,v))
const median=values=>{
  const a=values.slice().sort((x,y)=>x-y),mid=Math.floor(a.length/2)
  return a.length%2?a[mid]:(a[mid-1]+a[mid])/2
}
function depthNoise(quality,range){
  if(quality==null)return .04
  const {depth,spread,coverage,pixels,cellWidth,cellHeight}=quality
  if(![depth,spread,coverage,pixels,cellWidth,cellHeight].every(Number.isFinite)||
    depth<.3||depth>5||depth>range+.03||spread<0||spread>5||
    coverage<.75||coverage>1||!Number.isInteger(pixels)||pixels<7||pixels>25||
    cellWidth<=0||cellWidth>10||cellHeight<=0||cellHeight>10||
    ![9,15,25].some(n=>Math.abs(pixels/n-coverage)<1e-8))return MAX_SIGMA
  // MAD, inlier coverage and physical sampling cell size are snapshot
  // evidence, not detector claims. None reveal a common-mode depth bias.
  return Math.hypot(1.4826*spread,.18*Math.hypot(cellWidth,cellHeight),
    .045*(1-coverage),.025/Math.sqrt(pixels))
}
function sigmaFor(pair,pairs,local,referenceYaw,previous){
  const {a,p}=pair,range=norm(local)
  const rangeTerm=.018+.004*range
  const scoreTerm=.045*(1-p.score)/.28
  const boxTerm=p.box==null?.02:.025*clamp(1-Math.min(p.box[2],p.box[3])/.12,0,1)
  // Relative inter-landmark lengths are invariant to the proposed rigid
  // correction. A median across neighbours is less sensitive to a single
  // incongruent peer than assigning that same bad edge to every endpoint.
  const differences=pairs.filter(q=>q!==pair).map(({a:b,p:q})=>
    Math.abs(distance(a.xyz,b.xyz)-distance(p.xyz,q.xyz)))
  const geometryTerm=.7*median(differences)
  const base=Math.hypot(rangeTerm,scoreTerm,boxTerm,depthNoise(p.measurementQuality,range),geometryTerm)
  // The same relative ray from almost the same viewpoint remains correlated
  // even across a valid return. Compare against committed observations in
  // the archive-aligned yaw frame, not moving or corrected global positions.
  // Never rewrite previous factor weights to add a new observation.
  const ray=yawPoint(local,referenceYaw)
  let repeats=0
  for(const b of previous){
    const old=b.observations.find(o=>o.landmarkId===a.id)
    if(old&&distance(ray,yawPoint(old.local,b.referenceYaw))<NEAR_VIEW)repeats++
  }
  return clamp(base*Math.sqrt(1+.5*repeats),MIN_SIGMA,MAX_SIGMA)
}

function candidateAnchors(proposal,refs,time){
  return proposal?.time===time&&proposal.support===refs.length&&
    Number.isFinite(proposal.yaw)&&Math.abs(proposal.yaw)<=18*Math.PI/180+1e-9&&
    vector(proposal.offset)&&norm(proposal.offset)<=2.000001&&
    Array.isArray(proposal.anchors)&&proposal.anchors.length===refs.length&&
    proposal.anchors.every((a,i)=>a?.label===refs[i].label&&vector(a.xyz)&&
      distance(a.xyz,refs[i].xyz)<1e-9)
}

export class LandmarkObservations{
  #places=new Map()
  #committed=[]
  #issued=new WeakSet()
  #last=-Infinity
  #lastCommit=-Infinity
  #uncertaintyAware
  #multiviewAware

  constructor({uncertaintyAware=false,multiviewAware=false}={}){
    this.#multiviewAware=multiviewAware===true
    this.#uncertaintyAware=uncertaintyAware===true||this.#multiviewAware
  }

  get status(){
    return Object.freeze({places:this.#places.size,
      landmarks:[...this.#places.values()].reduce((s,p)=>s+p.refs.length,0),
      observations:this.#committed.reduce((s,b)=>s+b.observations.length,0),
      segments:new Set(this.#committed.map(b=>b.segment)).size,
      ...(this.#multiviewAware?{multiviewAware:true}:{})})
  }
  clear(){
    this.#places.clear();this.#committed=[];this.#issued=new WeakSet()
    this.#last=this.#lastCommit=-Infinity
  }
  // Revoke all staged packets, not committed history. The graph starts
  // a disconnected segment following an interruption.
  interrupt(){this.#issued=new WeakSet()}

  register(learned,segment=0){
    const {placeId,time,refs}=learned??{}
    if(!validId(placeId)||!validTime(time)||time<this.#last||!validSegment(segment)||
      this.#places.has(placeId)||this.#places.size>=MAX_PLACES||!independent(refs)||
      this.status.landmarks+refs.length>MAX_LANDMARKS)return false
    // Shared physical anchors cannot receive new IDs in another archive.
    if([...this.#places.values()].some(place=>place.refs.some(a=>
      refs.some(p=>distance(a.xyz,p.xyz)<MIN_REF_SEPARATION))))return false
    const copied=refs.map((p,i)=>Object.freeze({id:`${placeId}:${i}`,label:p.label,
      xyz:frozen(p.xyz),look:frozen(p.look)}))
    this.#places.set(placeId,Object.freeze({placeId,time,segment,refs:Object.freeze(copied)}))
    return true
  }

  #frame(points,time,camera,yaw,segment){
    if(!validTime(time)||time<=this.#last)return null
    // Consume timestamps even on a bad observation: a retry is not proof.
    this.#last=time
    if(!vector(camera)||!Number.isFinite(yaw)||!validSegment(segment)||
      !Array.isArray(points)||points.length>100)return null
    const refs=points.filter(structural)
    if(!independent(refs,true)||refs.some(p=>{
      const d=distance(p.xyz,camera)
      return !Number.isFinite(d)||d<.05||d>10
    }))return null
    return refs
  }
  #match(refs){
    // Match uniquely across the session, not just within the favoured place.
    const matches=[]
    for(const place of this.#places.values()){
      const pairs=pairRefs(place.refs,refs)
      if(pairs&&sameShape(pairs))matches.push({place,pairs})
    }
    return matches.length===1?matches[0]:null
  }
  #fitsCapacity(extra){
    const all=this.#committed.concat(extra),counts=new Map()
    let total=0
    const times=new Set()
    for(const batch of all){
      // One complete reference packet per capture, even across segments.
      if(times.has(batch.time))return false
      times.add(batch.time)
      total+=batch.observations.length
      if(total>MAX_FACTORS)return false
      for(const {landmarkId} of batch.observations){
        const n=(counts.get(landmarkId)??0)+1
        if(n>MAX_PER_REF)return false
        counts.set(landmarkId,n)
      }
    }
    return true
  }
  #packet(match,time,camera,yaw,segment,kind,correctionYaw=0){
    const referenceYaw=wrap(yaw+correctionYaw)
    const previous=this.#uncertaintyAware?this.#committed.filter(b=>
      b.segment===segment&&b.placeId===match.place.placeId):[]
    const observations=match.pairs.map(pair=>{
      const {a,p}=pair
      // No proposed world correction here. This is a relative vector in
      // the original capture's gravity-aligned yaw camera frame.
      const local=frozen(yawPoint(sub(p.xyz,camera),-yaw))
      return Object.freeze({time,landmarkId:a.id,local,...(this.#uncertaintyAware?
        {sigma:sigmaFor(pair,match.pairs,local,referenceYaw,previous)}:{}),
        ...(this.#multiviewAware?{kind}:{})})
    })
    // A candidate composed entirely of saturated (least trusted) proxies
    // supplies no usable quality corroboration. Reject the entire return,
    // not a convenient subset. Mixed-quality returns still face all the old
    // appearance/geometry/route checks. This does not resolve clean aliases.
    if(this.#uncertaintyAware&&kind==='candidate'&&observations.every(o=>o.sigma===MAX_SIGMA))return null
    const batch=Object.freeze({time,placeId:match.place.placeId,segment,kind,
      camera:frozen(camera),yaw:wrap(yaw),observations:Object.freeze(observations),
      ...(this.#uncertaintyAware?{referenceYaw}:{})})
    if(!this.#fitsCapacity([batch]))return null
    this.#issued.add(batch)
    return batch
  }

  observe(points,time,camera,yaw,segment){
    const refs=this.#frame(points,time,camera,yaw,segment)
    if(!refs)return null
    const match=this.#match(refs)
    if(!match||match.place.segment!==segment||time<match.place.time||
      match.pairs.some(({a,p})=>distance(a.xyz,p.xyz)>.15))return null
    const existing=this.#committed.filter(b=>b.placeId===match.place.placeId)
    const normal=existing.filter(b=>b.kind==='normal')
    // Reserve half the history for verified returns. Sample changing
    // viewpoints, rather than filling the cap from near-identical frames.
    if(normal.length>=MAX_NORMAL)return null
    const prior=normal.filter(b=>b.segment===segment).at(-1)
    if(prior&&(time-prior.time<MIN_NORMAL_SPACING||
      distance(prior.camera,camera)<MIN_BASELINE&&Math.abs(wrap(prior.yaw-yaw))<MIN_YAW))return null
    return this.#packet(match,time,camera,yaw,segment,'normal')
  }

  candidate(proposal,points,time,camera,yaw,segment){
    const refs=this.#frame(points,time,camera,yaw,segment)
    if(!refs||!validId(proposal?.placeId))return null
    const match=this.#match(refs)
    if(!match||match.place.segment!==segment||match.place.placeId!==proposal.placeId||time<=match.place.time||
      !candidateAnchors(proposal,match.place.refs,time)||
      distance(camera,yawPoint(camera,proposal.yaw,proposal.offset))>2.000001||
      match.pairs.some(({a,p})=>distance(a.xyz,yawPoint(p.xyz,proposal.yaw,proposal.offset))>.08||
        distance(p.xyz,yawPoint(p.xyz,proposal.yaw,proposal.offset))>2.000001))return null
    return this.#packet(match,time,camera,yaw,segment,'candidate',proposal.yaw)
  }

  commit(batch){
    if(!batch||!this.#issued.has(batch)||batch.kind!=='normal'||batch.time<=this.#lastCommit||
      batch.time!==this.#last||!this.#fitsCapacity([batch]))return false
    this.#issued.delete(batch)
    this.#committed.push(batch)
    this.#lastCommit=batch.time
    return true
  }

  bundle(extraBatches=[],segment){
    if(!validSegment(segment)||!Array.isArray(extraBatches)||
      (extraBatches.length!==0&&extraBatches.length!==2)||
      extraBatches.some(b=>!b||!this.#issued.has(b)||b.kind!=='candidate'||
        b.segment!==segment||b.time<=this.#lastCommit)||
      (extraBatches.length===2&&(extraBatches[0].placeId===extraBatches[1].placeId||
        extraBatches[0].time>=extraBatches[1].time||extraBatches[1].time!==this.#last||
        extraBatches[1].time-extraBatches[0].time>60000))||!this.#fitsCapacity(extraBatches))return null
    const batches=this.#committed.concat(extraBatches).filter(b=>b.segment===segment)
    const landmarks=[],observations=[],eligible=new Set()
    for(const place of this.#places.values()){
      if(place.segment!==segment)continue
      const group=batches.filter(b=>b.placeId===place.placeId)
      // All the refs must have repeated independent observations in the
      // current segment. A partially observed place cannot join the solve.
      if(new Set(group.map(b=>b.time)).size<2)continue
      const ids=new Set(place.refs.map(a=>a.id))
      const factors=group.flatMap(b=>b.observations)
      if(place.refs.some(a=>new Set(factors.filter(o=>o.landmarkId===a.id).map(o=>o.time)).size<2))continue
      eligible.add(place.placeId)
      landmarks.push(...place.refs.map(({id,label,xyz})=>Object.freeze({id,label,xyz})))
      observations.push(...factors.filter(o=>ids.has(o.landmarkId)))
    }
    if(eligible.size<2||extraBatches.some(b=>!eligible.has(b.placeId)))return null
    observations.sort((a,b)=>a.time-b.time||a.landmarkId.localeCompare(b.landmarkId))
    return Object.freeze({landmarks:Object.freeze(landmarks),observations:Object.freeze(observations),
      ...(this.#uncertaintyAware?{uncertaintyAware:true}:{}),
      ...(this.#multiviewAware?{multiviewAware:true}:{})})
  }

  // Call only after graph and route transaction acceptance. Validate
  // both packets before persisting either one, so capacity and stale-token
  // failures cannot leave a half-committed pair.
  commitPair(batches){
    if(!Array.isArray(batches)||batches.length!==2||
      !this.bundle(batches,batches[0]?.segment))return false
    for(const batch of batches)this.#issued.delete(batch)
    this.#committed.push(...batches)
    this.#lastCommit=batches[1].time
    return true
  }
}
