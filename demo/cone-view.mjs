// Cone-only, local to one XR map. No image, crop, pose matrix, detector ID
// or person is kept. All values below are geometric or small colour summaries.
import {validAppearance,appearanceDistance} from './cone-appearance.mjs'

const degrees=a=>Math.cos(a*Math.PI/180)
const uniqueView=degrees(7),wideView=degrees(28)
const dot=(a,b)=>a[0]*b[0]+a[2]*b[2]
const delta=(a,b)=>Math.hypot(a[0]-b[0],a[1]-b[1],a[2]-b[2])
const shift=(p,s,r)=>p.map((v,i)=>v+r*s[i])
const average=(samples,key)=>[0,1,2].map(i=>samples.reduce((sum,s)=>sum+s[key][i],0)/samples.length)

export function coneEvidence(item,m,appearance){
  if(validAppearance(appearance))item.look=Object.freeze(appearance.slice())
  const [x,y,z]=item.xyz
  const range=Math.hypot(m[12]-x,m[14]-z)
  if(range<.5 || Math.abs(m[13]-y)>1.5*range)return
  const [width,height]=item.size
  if(width<.12 || width>.8 || height<.18 || height>1.6)return
  const [u,v,w,h]=item.box
  if(u<.005 || v<.005 || u+w>.995 || v+h>.995)return
  item.direction=[(m[12]-x)/range,(m[13]-y)/range,(m[14]-z)/range]
}

// Model the measured near face as center + r * direction-to-camera.
// Direction has unit horizontal length. Fit one shared horizontal radius
// and a 3D center by eliminating the mean. Rotating in place is insufficient.
function estimate(samples){
  if(samples.length<3 || !samples.some(a=>samples.some(b=>dot(a.dir,b.dir)<=wideView)))return null
  const origin=average(samples,'at'),direction=average(samples,'dir')
  let cov=0,spread=0
  for(const {at,dir} of samples)for(let i=0;i<3;i++){
    const change=dir[i]-direction[i]
    cov+=change*(at[i]-origin[i])
    spread+=change*change
  }
  if(spread<.08)return null
  const radius=cov/spread
  if(radius<.035 || radius>.185)return null
  const center=shift(origin,direction,-radius)
  let error=0
  for(const {at,dir,width} of samples){
    if(radius<.11*width || radius>.46*width)return null
    const residual=delta(at,shift(center,dir,radius))
    if(residual>.045)return null
    error+=residual*residual
  }
  if(error>samples.length*.025**2)return null
  return {center:Object.freeze(center),radius}
}

// Return a residual only for plausible measurements of this same surface.
// An unsupported observation still has to pass the ordinary movement gate.
export function faceError(p,fit){
  if(!fit || !p.direction)return null
  const d=delta(p.xyz,shift(fit.center,p.direction,fit.radius))
  return d<=.065?d:null
}

export function updateConeView(point,prior,time){
  const look=point.look
  const looks=(prior?.looks??[]).filter(s=>time-s.time<8000).slice(-3)
  if(look)looks.push({look,time})
  let samples=(prior?.samples??[]).filter(s=>time-s.time<8000)
  let fit=prior?.fit
  if(fit && faceError(point,fit)===null){
    samples=[]
    fit=null
  }
  // Repeated views from one direction cannot refit the radius. Keep the
  // learned radius, but avoid locking the center indefinitely after a small,
  // sustained displacement. Three independent readings must agree within 2 cm.
  let corrections=[]
  if(fit && faceError(point,fit)>.04){
    const center=shift(point.xyz,point.direction,-fit.radius)
    const recent=(prior.corrections??[]).filter(s=>time-s.time<=1500)
    if(recent.every(s=>delta(s.center,center)<=.02))corrections=recent
    corrections.push({center,time})
    if(corrections.length===3){
      fit={center:Object.freeze(average(corrections,'center')),radius:fit.radius}
      corrections=[]
      samples=[]
    }
  }
  if(point.direction){
    const dir=point.direction
    if(!samples.some(s=>dot(dir,s.dir)>uniqueView)){
      samples=samples.slice(-9)
      samples.push({at:point.xyz,dir,width:point.size[0],time})
      const next=estimate(samples)
      if(next && (!fit || delta(next.center,fit.center)>.015)){
        fit=next
        corrections=[]
      }
    }
  }
  // A split neighbour can repeat at almost the same viewpoint. Indicate
  // that uncertainty even when it has already passed the repeat gate.
  const pendingView=(point.newNeighbor || prior?.pendingView) &&
    !samples.some(a=>samples.some(b=>dot(a.dir,b.dir)<=degrees(12)))
  return {samples,fit,looks,pendingView,corrections}
}

// Never associate on colour alone. In a geometric near-tie require two
// independent prior observations of each candidate and clear disagreement
// for EVERY alternative. Both sides of the assignment must choose each other.
export function visualChoice(edges,points,time){
  let chosen=null
  for(const edge of edges){
    const p=points[edge.i]
    if(!p.look || !edge.track.view || edge.d>.35)return null
    const past=edge.track.view.looks.filter(s=>time-s.time<8000)
    if(past.length<2)return null
    const scores=past.map(s=>appearanceDistance(s.look,p.look))
    if(scores.filter(d=>d!==null && d<=.20).length>=2){
      if(chosen || edge.d>.2 || scores.some(d=>d>=.55))return null
      chosen=edge
    }else if(!scores.every(d=>d!==null && d>=.55))return null
  }
  return chosen
}
