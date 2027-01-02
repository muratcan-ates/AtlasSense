// Camera-conditional structural bearing check for the v0.27 experiment.
// A depth point supplies its normalized direction; depth magnitude cannot
// affect the least-squares ray intersection. This is NOT independent pose,
// place identity, metric scale, calibrated uncertainty or navigation evidence.
import {yawPoint} from './yaw-transform.mjs'

const rad=x=>x*Math.PI/180
const DEG=180/Math.PI
const LIMIT=16
const MIN_SEPARATION=.20,MIN_BASELINE=.35
const MIN_PARALLAX=rad(5),MIN_HELD_OUT_PARALLAX=rad(2)
const MAX_PERP=.03,MAX_ANGLE=rad(.5),MAX_LOO_SHIFT=.06
const MAX_SHIFT=.085,MAX_DEPTH_DISAGREEMENT=.095,MIN_BIAS=.015
const EPS=1e-10
const norm=x=>Math.hypot(...x)
const add=(a,b)=>a.map((v,i)=>v+b[i])
const sub=(a,b)=>a.map((v,i)=>v-b[i])
const scale=(a,s)=>a.map(v=>v*s)
const dot=(a,b)=>a.reduce((v,x,i)=>v+x*b[i],0)
const dist=(a,b)=>norm(sub(a,b))
const finite3=a=>Array.isArray(a)&&a.length===3&&a.every(Number.isFinite)&&norm(a)<=1e4
const clamp=(v,a,b)=>Math.max(a,Math.min(b,v))
const median=values=>{
  const xs=values.slice().sort((a,b)=>a-b),m=Math.floor(xs.length/2)
  return xs.length%2?xs[m]:(xs[m-1]+xs[m])/2
}

// Three-dimensional Gaussian elimination with partial pivoting. The inverse
// infinity-norm check limits poorly conditioned ray intersections even if a
// floating-point pivot happens to be nonzero.
function solve3(A,b){
  const m=A.map((row,i)=>[...row,b[i]])
  for(let k=0;k<3;k++){
    let pivot=k
    for(let i=k+1;i<3;i++)if(Math.abs(m[i][k])>Math.abs(m[pivot][k]))pivot=i
    if(!Number.isFinite(m[pivot][k])||Math.abs(m[pivot][k])<EPS)return null
    ;[m[pivot],m[k]]=[m[k],m[pivot]]
    for(let i=k+1;i<3;i++){
      const t=m[i][k]/m[k][k]
      for(let j=k;j<4;j++)m[i][j]-=t*m[k][j]
    }
  }
  const x=[0,0,0]
  for(let i=2;i>=0;i--){
    let v=m[i][3]
    for(let j=i+1;j<3;j++)v-=m[i][j]*x[j]
    x[i]=v/m[i][i]
  }
  return x.every(Number.isFinite)?x:null
}

function lineAngle(a,b){
  // Oppositely directed collinear rays still offer zero line parallax.
  return Math.acos(clamp(Math.abs(dot(a.u,b.u)),0,1))
}
function span(rays){
  let baseline=0,rawBaseline=0,parallax=0
  for(const [i,a] of rays.entries())for(const b of rays.slice(i+1)){
    baseline=Math.max(baseline,dist(a.camera,b.camera))
    rawBaseline=Math.max(rawBaseline,dist(a.rawCamera,b.rawCamera))
    parallax=Math.max(parallax,lineAngle(a,b))
  }
  return {baseline,rawBaseline,parallax}
}

function fitRays(rays,minAngle,maxCondition){
  if(span(rays).parallax<minAngle)return null
  // Shift the linear system to a local origin to avoid subtracting large,
  // nearly equal world coordinates when directions diverge only slightly.
  const origin=rays[0].camera,A=Array.from({length:3},()=>[0,0,0]),b=[0,0,0]
  for(const {camera,u} of rays){
    const c=sub(camera,origin)
    for(let i=0;i<3;i++)for(let j=0;j<3;j++){
      const p=(i===j?1:0)-u[i]*u[j]
      A[i][j]+=p;b[i]+=p*c[j]
    }
  }
  const cols=[0,1,2].map(i=>solve3(A,[0,1,2].map(j=>i===j?1:0)))
  if(cols.some(x=>!x))return null
  const matrixNorm=Math.max(...A.map(row=>row.reduce((s,v)=>s+Math.abs(v),0)))
  const inverseNorm=Math.max(...[0,1,2].map(i=>cols.reduce((s,col)=>s+Math.abs(col[i]),0)))
  const condition=matrixNorm*inverseNorm
  if(!Number.isFinite(condition)||condition>maxCondition)return null
  const x=solve3(A,b)
  if(!x)return null
  const position=add(origin,x)
  return finite3(position)?{position,condition}:null
}
function residual(ray,p){
  const d=sub(p,ray.camera),along=dot(d,ray.u)
  const perpendicular=norm(sub(d,scale(ray.u,along)))
  const angle=Math.atan2(perpendicular,along)
  return {along,perpendicular,angle,rangeBias:ray.range-along,
    depthDisagreement:Math.hypot(perpendicular,ray.range-along)}
}
function consistent(r){
  return r.along>=.05&&r.along<=10&&r.perpendicular<=MAX_PERP&&r.angle<=MAX_ANGLE
}

// Independent support counts physical movement, not repeated timestamps,
// pure yaw rotation, or translation introduced only by graph corrections.
// Greedily choose deterministic, pairwise-separated representatives. Repeated
// captures are not extra votes; ALL of them still participate in validation.
function representativeGroups(rays){
  const key=r=>[...r.camera,...r.rawCamera,...r.u,r.range]
  const ordered=rays.slice().sort((a,b)=>{
    const x=key(a),y=key(b)
    for(let i=0;i<x.length;i++)if(x[i]!==y[i])return x[i]-y[i]
    return 0
  })
  const reps=[]
  for(const ray of ordered)if(reps.every(r=>dist(r.camera,ray.camera)>=MIN_SEPARATION-EPS&&
    dist(r.rawCamera,ray.rawCamera)>=MIN_SEPARATION-EPS))reps.push(ray)
  const groups=reps.map(r=>[r])
  for(const r of ordered)if(!reps.includes(r)){
    let best=0,error=Infinity
    for(let i=0;i<reps.length;i++){
      const v=Math.max(dist(reps[i].camera,r.camera),dist(reps[i].rawCamera,r.rawCamera))
      if(v<error){best=i;error=v}
    }
    groups[best].push(r)
  }
  return {reps,groups}
}

/**
 * views: up to 16 normal (not loop-return) structural captures,
 * {camera:[x,y,z],rawCamera:[x,y,z],yaw,local:[x,y,z]}.
 * reference: existing v0.26 landmark solution, never a ground-truth point.
 * null means insufficient/unsafe geometry or displacement, NOT "moved object".
 * A successful fit with biasSupported=false must not change the reference.
 * When true, position is a bounded candidate only; the caller must retain
 * all original depth/route/archive hard acceptance guards.
 */
export function triangulateLandmark(views,reference){
  if(!Array.isArray(views)||views.length<3||views.length>LIMIT||!finite3(reference))return null
  const rays=[]
  for(const view of views){
    if(!view||!finite3(view.camera)||!finite3(view.rawCamera)||!finite3(view.local)||
      !Number.isFinite(view.yaw)||Math.abs(view.yaw)>2*Math.PI+EPS)return null
    const range=norm(view.local)
    if(range<.05||range>10)return null
    const u=scale(yawPoint(view.local,view.yaw),1/range)
    if(!finite3(u)||Math.abs(norm(u)-1)>1e-8)return null
    rays.push({camera:view.camera,rawCamera:view.rawCamera,u,range})
  }
  const {reps,groups}=representativeGroups(rays),metric=span(reps)
  if(reps.length<3||metric.baseline<MIN_BASELINE||metric.rawBaseline<MIN_BASELINE||
    metric.parallax<MIN_PARALLAX)return null
  const fit=fitRays(reps,MIN_PARALLAX,2500)
  if(!fit)return null
  const {position,condition}=fit
  const shift=dist(position,reference)
  if(shift>MAX_SHIFT)return null
  const checks=rays.map(r=>residual(r,position))
  if(checks.some(r=>!consistent(r)||r.depthDisagreement>MAX_DEPTH_DISAGREEMENT))return null

  // Every independent representative is omitted in turn. Test the remaining
  // geometry AND predict the omitted group. A fit dominated by one baseline,
  // or by one lucky pair, is not a usable correction.
  let leaveOneOutMax=0,heldOutMax=0
  for(let i=0;i<reps.length;i++){
    const heldFit=fitRays(reps.filter((_,j)=>j!==i),MIN_HELD_OUT_PARALLAX,10000)
    if(!heldFit)return null
    const delta=dist(heldFit.position,position)
    if(delta>MAX_LOO_SHIFT)return null
    leaveOneOutMax=Math.max(leaveOneOutMax,delta)
    for(const r of groups[i]){
      const check=residual(r,heldFit.position)
      if(!consistent(check))return null
      heldOutMax=Math.max(heldOutMax,check.perpendicular)
    }
  }

  // A good directional intersection does not imply a depth bias. Require a
  // coherent signed axial disagreement in EVERY measured ray, with independent
  // representatives preventing duplicated frames from dominating the median.
  // Also confirm that the old landmark displacement agrees in sign; if it
  // already fits the bearings or disagrees for another reason, leave it alone.
  const medianRangeBias=median(reps.map(r=>residual(r,position).rangeBias))
  const sign=Math.sign(medianRangeBias),m=Math.abs(medianRangeBias)
  const rangeBiasSpread=Math.max(...checks.map(r=>Math.abs(r.rangeBias-medianRangeBias)))
  const referenceOffsets=rays.map(r=>dot(sub(reference,position),r.u))
  const medianReferenceOffset=median(reps.map(r=>dot(sub(reference,position),r.u)))
  const biasSupported=m>=MIN_BIAS&&rangeBiasSpread<=Math.min(.035,Math.max(.012,.45*m))&&
    checks.every(r=>r.rangeBias*sign>=.007)&&shift>=.008&&
    referenceOffsets.every(v=>v*sign>=.004)&&medianReferenceOffset*sign>=.008&&
    medianReferenceOffset*sign<=m+.015
  const maxPerpendicular=Math.max(...checks.map(r=>r.perpendicular))
  return Object.freeze({
    position:Object.freeze(position),viewCount:rays.length,independentViews:reps.length,
    baseline:metric.baseline,rawBaseline:metric.rawBaseline,parallaxDeg:metric.parallax*DEG,condition,
    perpendicularRmse:Math.sqrt(checks.reduce((s,r)=>s+r.perpendicular**2,0)/checks.length),
    maxPerpendicular,maxAngleDeg:Math.max(...checks.map(r=>r.angle))*DEG,leaveOneOutMax,heldOutMax,
    medianRangeBias,rangeBiasSpread,medianReferenceOffset,maxDepthDisagreement:Math.max(...checks.map(r=>r.depthDisagreement)),
    shift,biasSupported
  })
}
