// Isolated, bounded diagnostic bank in raw XR coordinates. Never an input
// to semantic markers, automatic correction, or place identity.
import {structuralFeatureDistance,validStructuralDescriptor} from './structural-features.mjs'

const labels=new Set(['entrance','storefront'])
const MAX_TRACKS=96,MAX_INPUT=64,MAX_OBSERVATIONS=16,MAX_VIEWS=8
const TTL=8000,GAP=1500,CURRENT=1200
const GATE=.12,CONFLICT=.35,LOOK=.16,MARGIN=.08,BASE=.18,SPAN=.35,ANGLE=4*Math.PI/180
const finite=(v,n)=>(Array.isArray(v)||ArrayBuffer.isView(v))&&v.length===n&&Array.from(v).every(Number.isFinite)
const dot=(a,b)=>a.reduce((s,v,i)=>s+v*b[i],0)
const sub=(a,b)=>a.map((v,i)=>v-b[i])
const length=a=>Math.hypot(...a)
const distance=(a,b)=>length(sub(a,b))
const vector=a=>Object.freeze(Array.from(a))
const median=a=>{const b=a.slice().sort((x,y)=>x-y);return (b[(b.length-1)>>1]+b[b.length>>1])/2}
const centre=views=>vector([0,1,2].map(i=>median(views.map(v=>v.xyz[i]))))

function validPose(p){
  if(!finite(p,16)||Math.abs(p[3])+Math.abs(p[7])+Math.abs(p[11])+Math.abs(p[15]-1)>.001)return false
  const a=Array.from(p).slice(0,3),b=Array.from(p).slice(4,7),c=Array.from(p).slice(8,11)
  if([a,b,c].some(x=>Math.abs(dot(x,x)-1)>.002)||
     [dot(a,b),dot(a,c),dot(b,c)].some(x=>Math.abs(x)>.002))return false
  return dot(a,[b[1]*c[2]-b[2]*c[1],b[2]*c[0]-b[0]*c[2],b[0]*c[1]-b[1]*c[0]])>.997
}
function validBox(b){
  return finite(b,4)&&b[2]>.02&&b[3]>.02&&b[0]>=.005&&b[1]>=.005&&b[0]+b[2]<=.995&&b[1]+b[3]<=.995
}
function validFeature(f,b,p,c){
  if(!f||!Number.isFinite(f.u)||!Number.isFinite(f.v)||f.u<b[0]||f.v<b[1]||
    f.u>b[0]+b[2]||f.v>b[1]+b[3]||!Number.isFinite(f.quality)||f.quality<=0||f.quality>1||
    !validStructuralDescriptor(f.descriptor)||!finite(f.xyz,3))return false
  const delta=sub(Array.from(f.xyz),c),z=-dot(delta,[p[8],p[9],p[10]])
  return z>=.25&&z<=6&&length(delta)<=7
}
function unique(pairs){
  if(!pairs?.length)return null
  pairs.sort((a,b)=>a.look-b.look||a.distance-b.distance||a.track.id-b.track.id)
  // Spatial gate is necessary but never resolves similar descriptors.
  return pairs.length===1||pairs[1].look-pairs[0].look>=MARGIN?pairs[0]:null
}
function estimate(views){
  if(views.length<3)return {reason:'view-support'}
  let span=0,angle=0
  for(let i=0;i<views.length;i++)for(let j=0;j<i;j++){
    span=Math.max(span,distance(views[i].camera,views[j].camera))
    angle=Math.max(angle,Math.acos(Math.min(1,Math.max(-1,dot(views[i].ray,views[j].ray)))))
  }
  if(span<SPAN||angle<ANGLE)return {reason:'parallax'}
  const xyz=centre(views)
  for(const v of views){
    const d=sub(xyz,v.camera),along=dot(d,v.ray)
    if(along<.25||length(d.map((n,i)=>n-along*v.ray[i]))>.055||distance(xyz,v.xyz)>.085)
      return {reason:'geometry'}
  }
  // Remove each observation in turn to prevent an influential outlier.
  for(let i=0;i<views.length;i++)
    if(distance(centre(views.filter((_,j)=>j!==i)),xyz)>.045)return {reason:'geometry'}
  return {xyz,reason:'validated'}
}
function frameFeatures(observations,pose,c){
  const candidates=[]
  let rejected=0
  for(const o of observations.slice(0,MAX_OBSERVATIONS)){
    if(!labels.has(o?.label)||!validBox(o.box)||!Array.isArray(o.features)){rejected++;continue}
    for(const f of o.features.slice(0,8)){
      if(!validFeature(f,o.box,pose,c)){rejected++;continue}
      const delta=sub(Array.from(f.xyz),c),r=length(delta)
      candidates.push({label:o.label,u:f.u,v:f.v,xyz:vector(f.xyz),descriptor:vector(f.descriptor),
        quality:f.quality,camera:c,ray:vector(delta.map(x=>x/r))})
    }
  }
  candidates.sort((a,b)=>b.quality-a.quality||a.u-b.u||a.v-b.v||a.label.localeCompare(b.label))
  const features=[],block=new Set()
  // Overlapping boxes seeing the same image feature count only once.
  for(let i=0;i<candidates.length;i++)for(let j=0;j<i;j++){
    const a=candidates[i],b=candidates[j]
    if(Math.hypot(a.u-b.u,a.v-b.v)>.004)continue
    const d=structuralFeatureDistance(a.descriptor,b.descriptor)
    if(a.label===b.label&&distance(a.xyz,b.xyz)<=.018&&d!==null&&d<=.03)block.add(i)
    else{block.add(i);block.add(j)} // conflict at same pixel
  }
  for(let i=0;i<candidates.length;i++)if(!block.has(i)){
    if(features.length<MAX_INPUT)features.push(candidates[i]);else rejected++
  }
  return {features,rejected,held:block.size}
}
const blank=(time=null,reason='idle')=>({time,tracks:0,matched:0,created:0,validated:0,current:0,held:0,rejected:0,reason})

export class StructuralTracks{
  #tracks=[]
  #time=null
  #camera=null
  #serial=0
  #status=Object.freeze(blank())
  get status(){return this.#status}
  get points(){return this.snapshot(this.#time).points}
  clear(){
    this.#tracks=[];this.#time=null;this.#camera=null;this.#status=Object.freeze(blank())
  }
  interrupt(time){
    // Loss of synchronized evidence breaks the coordinate bank. IDs never
    // recycle within an instance even after reset.
    this.clear()
    if(Number.isFinite(time)&&time>=0)this.#time=time
    this.#status=Object.freeze(blank(this.#time,'interrupted'))
    return Object.freeze({status:this.#status,points:Object.freeze([])})
  }
  snapshot(now=this.#time){
    if(this.#time===null)
      return Object.freeze({status:this.#status,points:Object.freeze([])})
    if(!Number.isFinite(now)||now<this.#time||now-this.#time>TTL)
      return Object.freeze({status:Object.freeze(blank(null,'stale')),points:Object.freeze([])})
    const points=Object.freeze(this.#tracks.filter(t=>now-t.lastSeen<=TTL).map(t=>Object.freeze({
      id:t.id,label:t.label,xyz:t.xyz,observedXYZ:t.observedXYZ,validated:t.validated,
      current:t.lastSeen===this.#time&&now-t.lastSeen<=CURRENT&&t.reason!=='conflict',
      lastSeen:t.lastSeen,views:t.views.length,support:t.views.length,reason:t.reason
    })))
    const status=Object.freeze({...this.#status,tracks:points.length,validated:points.filter(p=>p.validated).length,
      current:points.filter(p=>p.current).length})
    return Object.freeze({status,points})
  }
  update({time,pose,observations}={}){
    // A delayed packet must not clear a newer valid bank.
    if(Number.isFinite(time)&&this.#time!==null&&time<=this.#time)return this.snapshot(this.#time)
    if(!Number.isFinite(time)||time<0||!validPose(pose)||!Array.isArray(observations))return this.interrupt(time)
    const camera=vector(Array.from(pose).slice(12,15))
    if(this.#time!==null&&(time-this.#time>GAP||
      this.#camera&&distance(camera,this.#camera)>.35+.004*(time-this.#time)))this.clear()
    this.#camera=camera
    this.#tracks=this.#tracks.filter(t=>time-t.lastSeen<=TTL)
    const {features,rejected,held}=frameFeatures(observations,pose,camera)
    const status=blank(time,'updated')
    status.rejected=rejected;status.held=held
    const rows=new Map(),columns=new Map(),near=new Map(),conflicts=new Set()
    for(const f of features)for(const t of this.#tracks){
      const d=distance(f.xyz,t.xyz),look=structuralFeatureDistance(f.descriptor,t.descriptor)
      // A nearly coincident measured point whose appearance changed drastically
      // is also suspect. Do not create a duplicate ID from appearance alone.
      if(d<=.035&&(look===null||look>LOOK)){
        if(!near.has(f))near.set(f,[])
        near.get(f).push(t)
        continue
      }
      if(look===null||look>LOOK||d>CONFLICT)continue
      if(!near.has(f))near.set(f,[])
      near.get(f).push(t)
      if(f.label!==t.label||d>GATE||distance(f.xyz,t.firstXYZ)>.18)continue
      const match={feature:f,track:t,look,distance:d}
      if(!rows.has(f))rows.set(f,[])
      if(!columns.has(t))columns.set(t,[])
      rows.get(f).push(match);columns.get(t).push(match)
    }
    // A potentially moved point without any plausible correspondence is
    // withheld. It cannot renew a track or create a nearby parallel one.
    for(const [f,list] of near)if(!rows.has(f))for(const t of list)conflicts.add(t)
    const choices=new Map(Array.from(columns,([t,pairs])=>[t,unique(pairs)]))
    const used=new Set()
    for(const f of features){
      const pair=unique(rows.get(f))
      if(pair&&choices.get(pair.track)===pair&&!conflicts.has(pair.track)){
        const t=pair.track
        if(t.validated&&distance(t.xyz,f.xyz)>.085){
          conflicts.add(t);status.held++;continue
        }
        const view={camera:f.camera,xyz:f.xyz,ray:f.ray}
        const independent=t.views.every(v=>distance(v.camera,view.camera)>=BASE)
        const proposed=independent?t.views.concat(view).slice(-MAX_VIEWS):t.views
        const result=estimate(proposed)
        if(t.validated&&independent&&(!result.xyz||distance(t.xyz,result.xyz)>.055)){
          conflicts.add(t);status.held++;continue
        }
        t.views=proposed;t.lastSeen=time;t.observedXYZ=f.xyz
        t.validated=!!result.xyz;t.xyz=result.xyz??centre(t.views);t.reason=result.reason
        used.add(t);status.matched++
      }else if(near.has(f)){
        status.held++
      }else{
        // Same-frame repeated patterns nearby are ambiguous before a
        // first association too. No confidence-only admission.
        const duplicate=features.some(g=>{
          if(g===f)return false
          const separation=distance(f.xyz,g.xyz)
          if(separation<=.015)return true
          if(separation>GATE)return false
          const d=structuralFeatureDistance(f.descriptor,g.descriptor)
          return d!==null&&d<=LOOK
        })
        if(duplicate){status.held++;continue}
        if(this.#tracks.length>=MAX_TRACKS){status.rejected++;continue}
        const t={id:++this.#serial,label:f.label,descriptor:f.descriptor,firstXYZ:f.xyz,xyz:f.xyz,
          observedXYZ:f.xyz,lastSeen:time,validated:false,reason:'view-support',views:[{camera:f.camera,xyz:f.xyz,ray:f.ray}]}
        this.#tracks.push(t);used.add(t);status.created++
      }
    }
    for(const t of this.#tracks)if(!used.has(t)){
      t.reason=conflicts.has(t)||columns.has(t)?'conflict':'not-seen'
      if(conflicts.has(t)){
        t.validated=false
        t.views=[] // contradictory measurement breaks prior certification
      }
    }
    this.#time=time;this.#status=Object.freeze(status)
    const result=this.snapshot(time)
    this.#status=result.status
    return result
  }
}
