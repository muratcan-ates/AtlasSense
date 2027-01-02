// Bounded gravity-aligned pose graph for *one* research session.
// Nodes are measured camera poses (x,y,z,yaw). Adjacent nodes carry relative
// raw-XR odometry; independently confirmed landmark returns supply absolute
// map-frame pose factors. The first node of each continuous segment is fixed
// to remove gauge freedom. There is no image, GPS, persistent identity, full
// six-axis SLAM, or modification of the live object/manual-pin map here.
// Optional static landmark factors refine the historical poses and 3D landmark
// nodes together, conditional on corroborated map-frame pose factors.
import {yawPoint} from './yaw-transform.mjs'
import {triangulateLandmark} from './multiview-landmarks.mjs'

const LIMIT=120, CONSTRAINT_LIMIT=24, LANDMARK_LIMIT=64, OBSERVATION_LIMIT=512, rad=x=>x*Math.PI/180
const wrap=a=>Math.atan2(Math.sin(a),Math.cos(a))
const sub=(a,b)=>a.map((x,i)=>x-b[i])
const norm=a=>Math.hypot(...a)
const finite3=a=>Array.isArray(a)&&a.length===3&&a.every(Number.isFinite)&&norm(a)<=1e4
const frozen=a=>Object.freeze([...a])
const placeId=id=>Number.isSafeInteger(id)&&id>0||typeof id==='string'&&id.length>0&&id.length<=64

const zeros=()=>new Float64Array(16)
const zero4=()=>new Float64Array(4)
const copy4=a=>new Float64Array(a)
const ix=(i,j)=>i*4+j

// Relative raw-camera odometry residual and analytic Jacobians. The yaw
// convention is identical to yawPoint (+Y right-handed). Vertical motion is
// taken directly from raw XR; pitch/roll are intentionally absent.
function edgeResidual(e,a,b){
  const p=yawPoint(sub(b.slice(0,3),a.slice(0,3)),-a[3])
  return [p[0]-e.delta[0],p[1]-e.delta[1],p[2]-e.delta[2],wrap(b[3]-a[3]-e.yaw)]
}
function edgeJacobians(e,a,b){
  const p=yawPoint(sub(b.slice(0,3),a.slice(0,3)),-a[3])
  const c=Math.cos(a[3]),s=Math.sin(a[3])
  return [
    [-c,0,s,-p[2],0,-1,0,0,-s,0,-c,p[0],0,0,0,-1],
    [c,0,-s,0,0,1,0,0,s,0,c,0,0,0,0,1]
  ]
}
const unaryResidual=(p,c)=>[...sub(p.slice(0,3),c.position),wrap(p[3]-c.yaw)]
const edgeWeight=e=>1/Math.max(.2,e.dt/750)
const yawWeight=2.25, landmarkWeight=48
const observationWeight=8,priorWeight=1
// Relative solver weights, not a calibrated covariance model. Sigma is a
// bounded local measurement-quality proxy in metres. Huber limits influence,
// but a single excessive residual still rejects the entire solution.
const sigmaMin=.015,sigmaMax=.12,nominalSigma=.045
const validSigma=v=>Number.isFinite(v)&&v>=sigmaMin&&v<=sigmaMax
const baseObservationWeight=f=>observationWeight*Math.max(.2,Math.min(2.25,(nominalSigma/f.sigma)**2))
const huberLimit=f=>Math.max(.035,Math.min(.10,2*f.sigma))
const effectiveWeight=(joint,f,r)=>joint.uncertaintyAware?
  baseObservationWeight(f)*Math.min(1,huberLimit(f)/Math.max(norm(r),1e-12)):observationWeight
function measurementCost(joint,f,r){
  const d=norm(r)
  if(!joint.uncertaintyAware)return observationWeight*d**2
  const k=huberLimit(f)
  return baseObservationWeight(f)*(d<=k?d*d:2*k*d-k*k)
}
const labelOK=s=>s==='entrance'||s==='storefront'
const landmarkId=s=>typeof s==='string'&&s.length>0&&s.length<=96
const predicted=(state,local)=>yawPoint(local,state[3],state.slice(0,3))
const observationResidual=(states,f,landmarks)=>sub(predicted(states[f.node],f.local),landmarks[f.landmark])
function jointCost(states,joint){
  let cost=0
  for(const f of joint.factors){
    const r=observationResidual(states,f,joint.positions)
    cost+=measurementCost(joint,f,r)
  }
  for(let i=0;i<joint.defs.length;i++)
    cost+=priorWeight*norm(sub(joint.positions[i],joint.defs[i].observedPosition))**2
  return cost
}
const residualRMSE=(states,joint)=>Math.sqrt(joint.factors.reduce((n,f)=>
  n+norm(observationResidual(states,f,joint.positions))**2,0)/joint.factors.length)

// Each static 3D node is the weighted mean of the current camera predictions
// and a weak immutable archive prior. In uncertainty mode this is a Huber
// majorization step (IRLS), not an exact robust solve. The true objective is
// checked for monotonic decrease, and poses are optimized conditionally.
// This block-coordinate Gauss-Newton avoids a dense mobile Schur matrix.
function updateLandmarks(states,joint){
  const sums=joint.defs.map(l=>l.observedPosition.map(x=>x*priorWeight))
  const weights=joint.defs.map(()=>priorWeight)
  for(const f of joint.factors){
    const p=predicted(states[f.node],f.local)
    const w=effectiveWeight(joint,f,sub(p,joint.positions[f.landmark]))
    for(let k=0;k<3;k++)sums[f.landmark][k]+=w*p[k]
    weights[f.landmark]+=w
  }
  return sums.map((p,i)=>p.map(x=>x/weights[i]))
}

function objective(states,edges,constraints,joint=null){
  let cost=0
  for(const e of edges){
    const r=edgeResidual(e,states[e.from],states[e.to])
    cost+=edgeWeight(e)*(r[0]**2+r[1]**2+r[2]**2+yawWeight*r[3]**2)
  }
  for(const c of constraints){
    const r=unaryResidual(states[c.node],c)
    cost+=landmarkWeight*(r[0]**2+r[1]**2+r[2]**2+yawWeight*r[3]**2)
  }
  return joint?cost+jointCost(states,joint):cost
}

// A chain + unary factors yields a symmetric block-tridiagonal normal matrix
// (4x4 blocks). Block elimination costs O(nodes) instead of a dense O(n^3)
// solve, and a positive damping term makes the numerical factorization safe.
function factor4(a){
  const l=zeros()
  for(let i=0;i<4;i++)for(let j=0;j<=i;j++){
    let v=a[ix(i,j)]
    for(let k=0;k<j;k++)v-=l[ix(i,k)]*l[ix(j,k)]
    if(i===j){
      if(!Number.isFinite(v)||v<=1e-12)return null
      l[ix(i,j)]=Math.sqrt(v)
    }else l[ix(i,j)]=v/l[ix(j,j)]
  }
  return l
}
function solve4(l,v){
  const x=copy4(v)
  for(let i=0;i<4;i++){
    for(let j=0;j<i;j++)x[i]-=l[ix(i,j)]*x[j]
    x[i]/=l[ix(i,i)]
  }
  for(let i=3;i>=0;i--){
    for(let j=i+1;j<4;j++)x[i]-=l[ix(j,i)]*x[j]
    x[i]/=l[ix(i,i)]
  }
  return x
}
function solveChain(diag,upper,rhs){
  const n=diag.length,transformed=[],values=[]
  for(let i=0;i<n;i++){
    const l=factor4(diag[i])
    if(!l)return null
    const d=solve4(l,rhs[i])
    if(!d.every(Number.isFinite))return null
    values.push(d)
    if(i===n-1)break
    const u=upper[i],b=zeros()
    for(let c=0;c<4;c++){
      const x=solve4(l,[u[c],u[4+c],u[8+c],u[12+c]])
      for(let r=0;r<4;r++)b[ix(r,c)]=x[r]
    }
    transformed.push(b)
    for(let r=0;r<4;r++){
      for(let k=0;k<4;k++)rhs[i+1][r]-=u[ix(k,r)]*d[k]
      for(let c=0;c<4;c++)for(let k=0;k<4;k++)diag[i+1][ix(r,c)]-=u[ix(k,r)]*b[ix(k,c)]
    }
  }
  for(let i=n-2;i>=0;i--)for(let r=0;r<4;r++)
    for(let c=0;c<4;c++)values[i][r]-=transformed[i][ix(r,c)]*values[i+1][c]
  return values
}

function step(states,edges,constraints,start,end,joint=null){
  const n=end-start,diag=Array.from({length:n},zeros),upper=Array.from({length:n-1},zeros)
  const rhs=Array.from({length:n},zero4),index=i=>i-start-1
  function accumulate(i,j,r,w,a,b){
    // Fixed first node of segment has no unknown and no block.
    const x=index(i),y=index(j),activeA=x>=0,activeB=y>=0
    for(let row=0;row<4;row++){
      const weight=w*(row===3?yawWeight:1)
      for(let k=0;k<4;k++){
        if(activeA)rhs[x][k]-=weight*a[ix(row,k)]*r[row]
        if(activeB)rhs[y][k]-=weight*b[ix(row,k)]*r[row]
        for(let l=0;l<4;l++){
          if(activeA)diag[x][ix(k,l)]+=weight*a[ix(row,k)]*a[ix(row,l)]
          if(activeB)diag[y][ix(k,l)]+=weight*b[ix(row,k)]*b[ix(row,l)]
          if(activeA&&activeB)upper[x][ix(k,l)]+=weight*a[ix(row,k)]*b[ix(row,l)]
        }
      }
    }
  }
  for(const e of edges){
    const a=states[e.from],b=states[e.to]
    const [ja,jb]=edgeJacobians(e,a,b)
    accumulate(e.from,e.to,edgeResidual(e,a,b),edgeWeight(e),ja,jb)
  }
  for(const c of constraints){
    const i=index(c.node)
    if(i<0)continue
    const r=unaryResidual(states[c.node],c)
    for(let k=0;k<4;k++){
      const w=landmarkWeight*(k===3?yawWeight:1)
      diag[i][ix(k,k)]+=w
      rhs[i][k]-=w*r[k]
    }
  }
  if(joint)for(const f of joint.factors){
    const i=index(f.node)
    if(i<0)continue
    const v=yawPoint(f.local,states[f.node][3]),r=observationResidual(states,f,joint.positions)
    // d R_y(theta)q / d theta = [v.z,0,-v.x].
    const j=[1,0,0,v[2],0,1,0,0,0,0,1,-v[0]],w=effectiveWeight(joint,f,r)
    for(let row=0;row<3;row++)for(let k=0;k<4;k++){
      rhs[i][k]-=w*j[ix(row,k)]*r[row]
      for(let l=0;l<4;l++)diag[i][ix(k,l)]+=w*j[ix(row,k)]*j[ix(row,l)]
    }
  }
  for(const d of diag)for(let i=0;i<4;i++)d[ix(i,i)]+=1e-5
  return solveChain(diag,upper,rhs)
}

function optimize(nodes,edges,constraints,start,end){
  let states=nodes.map(n=>[...n.position,n.yaw])
  const initialCost=objective(states,edges,constraints)
  let cost=initialCost
  if(!Number.isFinite(cost))return null
  for(let iter=0;iter<10;iter++){
    const delta=step(states,edges,constraints,start,end)
    if(!delta||delta.some(v=>!v.every(Number.isFinite)))return null
    const magnitude=Math.max(...delta.map(v=>Math.hypot(...v)))
    if(magnitude<1e-7)break
    let accepted=false
    // Monotone line search for the nonlinear yaw/translation coupling.
    for(const scale of [1,.5,.25,.125,.0625]){
      const next=states.slice()
      for(let i=start+1;i<=end;i++)next[i]=states[i].map((v,k)=>
        k===3?wrap(v+scale*delta[i-start-1][k]):v+scale*delta[i-start-1][k])
      const nc=objective(next,edges,constraints)
      if(Number.isFinite(nc)&&nc<=cost+1e-12){
        states=next;cost=nc;accepted=true;break
      }
    }
    if(!accepted)break
  }
  // Landmark factors are soft but may not be an excuse to split an
  // inconsistent route. Reject the entire transaction rather than editing
  // any connected historical node when targets or relative edges disagree.
  for(const c of constraints){
    const r=unaryResidual(states[c.node],c)
    if(norm(r.slice(0,3))>.08||Math.abs(r[3])>rad(1.5))return null
  }
  for(const e of edges){
    const r=edgeResidual(e,states[e.from],states[e.to]),scale=Math.max(1,e.dt/750)
    if(norm(r.slice(0,3))>.25*scale||Math.abs(r[3])>rad(6)*scale)return null
  }
  for(let i=start;i<=end;i++){
    const p=states[i],n=nodes[i]
    if(!p.every(Number.isFinite)||norm(sub(p.slice(0,3),n.observedPosition))>2.000001||
      Math.abs(wrap(p[3]-n.observedYaw))>rad(20)+1e-9)return null
  }
  if(cost>initialCost+1e-9)return null
  return {states,cost,initialCost}
}


// Build a transaction-local factor set. Old committed observations cannot be
// rewritten, nor can an unobserved camera time or a disconnected segment vote.
function buildJoint(input,nodes,segment,oldDefs,oldFactors,targets){
  if(!input||!Array.isArray(input.landmarks)||!Array.isArray(input.observations)||
      input.landmarks.length>LANDMARK_LIMIT||input.observations.length>OBSERVATION_LIMIT)return null
  const uncertaintyAware=input.uncertaintyAware===true
  const multiviewAware=input.multiviewAware===true
  if(multiviewAware&&!uncertaintyAware)return null
  // A committed segment may not silently change the weighting model or
  // retrofit/remove uncertainty on observations already accepted.
  if(oldFactors.some(f=>f.segment===segment&&validSigma(f.sigma)!==uncertaintyAware))return null
  // Capture provenance is part of the immutable measurement ledger. A
  // verified return is a depth factor, never an independent parallax view.
  if(oldFactors.some(f=>f.segment===segment&&Object.hasOwn(f,'kind')!==multiviewAware))return null
  const returnTimes=new Set(targets.map(c=>c.time))
  if(multiviewAware)for(const f of oldFactors)if(f.segment===segment&&f.kind==='candidate')returnTimes.add(f.time)
  const defs=new Map(oldDefs.map(l=>[l.id,l]))
  const factors=new Map(oldFactors.map(f=>[JSON.stringify([f.time,f.landmarkId]),f]))
  const supplied=new Set(),times=new Map(nodes.filter(n=>n.segment===segment).map(n=>[n.time,n.id]))
  for(const l of input.landmarks){
    if(!l||!landmarkId(l.id)||!labelOK(l.label)||!finite3(l.xyz)||supplied.has(l.id))return null
    supplied.add(l.id)
    const old=defs.get(l.id)
    if(old){
      if(old.segment!==segment||old.label!==l.label||norm(sub(old.observedPosition,l.xyz))>1e-8)return null
    }else defs.set(l.id,Object.freeze({id:l.id,label:l.label,segment,
      observedPosition:frozen(l.xyz),position:frozen(l.xyz)}))
  }
  for(const f of input.observations){
    if(!f||!Number.isFinite(f.time)||!times.has(f.time)||!landmarkId(f.landmarkId)||
      defs.get(f.landmarkId)?.segment!==segment||!finite3(f.local)||norm(f.local)>10||
      uncertaintyAware&&!validSigma(f.sigma)||
      multiviewAware&&f.kind!==(returnTimes.has(f.time)?'candidate':'normal'))return null
    const key=JSON.stringify([f.time,f.landmarkId]),old=factors.get(key)
    if(old){
      if(norm(sub(old.local,f.local))>1e-8||uncertaintyAware&&old.sigma!==f.sigma||
        multiviewAware&&old.kind!==f.kind)return null
    }else factors.set(key,Object.freeze({time:f.time,node:times.get(f.time),
      landmarkId:f.landmarkId,local:frozen(f.local),segment,
      ...(uncertaintyAware?{sigma:f.sigma}:{}),...(multiviewAware?{kind:f.kind}:{})}))
  }
  if(defs.size>LANDMARK_LIMIT||factors.size>OBSERVATION_LIMIT)return null
  const current=[...defs.values()].filter(l=>l.segment===segment)
  if(current.length<4||new Set(current.map(l=>l.label)).size!==2)return null
  const ids=new Map(current.map((l,i)=>[l.id,i]))
  const observations=[...factors.values()]
  const currentFactors=observations.filter(f=>f.segment===segment)
    .map(f=>({...f,landmark:ids.get(f.landmarkId)}))
  const counts=current.map(()=>0)
  for(const f of currentFactors)counts[f.landmark]++
  if(counts.some(n=>n<2))return null
  // Both accepted return poses must contain independently measured depth
  // factors; historical observations alone do not validate a new closure.
  for(const c of targets){
    const here=currentFactors.filter(f=>f.node===c.node)
    if(here.length<4||new Set(here.map(f=>current[f.landmark].label)).size!==2)return null
  }
  return {defs:current,factors:currentFactors,positions:current.map(l=>Array.from(multiviewAware&&l.depthPosition?l.depthPosition:l.position)),
    allDefs:[...defs.values()],allFactors:observations,counts,segment,uncertaintyAware,multiviewAware}
}

// Conditional local evidence diagnostics, not world-coordinate covariance or
// identity certainty. A shared pose bias or a visually identical false place
// can yield small residuals and a high index; none authorizes navigation.
// Support is capped when computing spread, because camera errors and
// correlated depth errors do not disappear as repeated captures accumulate.
function evidenceDiagnostics(states,joint){
  const groups=joint.defs.map(()=>({n:0,sigma2:0,r2:0,w:0,w2:0}))
  let sumSigma=0,sumW=0,sumWR2=0,downweightedObservations=0,robustDownweightedObservations=0
  for(const f of joint.factors){
    const r=observationResidual(states,f,joint.positions),d=norm(r),w=effectiveWeight(joint,f,r)
    const g=groups[f.landmark]
    g.n++;g.sigma2+=f.sigma*f.sigma;g.r2+=d*d;g.w+=w;g.w2+=w*w
    sumSigma+=f.sigma;sumW+=w;sumWR2+=w*d*d
    if(w<observationWeight-1e-9)downweightedObservations++
    if(d>huberLimit(f))robustDownweightedObservations++
  }
  const perLandmark=groups.map(g=>{
    const measurementSigma=Math.sqrt(g.sigma2/g.n),residualRMSE=Math.sqrt(g.r2/g.n)
    const effectiveSupport=Math.min(g.n,g.w*g.w/g.w2)
    const estimatedSigma=Math.hypot(sigmaMin,measurementSigma/Math.sqrt(Math.max(1,Math.min(3,effectiveSupport))),residualRMSE)
    const confidence=Math.min(1,effectiveSupport/4)/(1+estimatedSigma/nominalSigma)
    return Object.freeze({measurementSigma,residualRMSE,estimatedSigma,effectiveSupport,confidence})
  })
  const summary=Object.freeze({uncertaintyAware:true,meanSigma:sumSigma/joint.factors.length,
    weightedResidualRMSE:Math.sqrt(sumWR2/sumW),downweightedObservations,robustDownweightedObservations,
    minLandmarkEvidence:Math.min(...perLandmark.map(e=>e.confidence))})
  return {perLandmark,summary}
}

// A separate camera-conditional estimate, never a new graph factor. Return
// poses have already borrowed information from the learned archive and are
// intentionally excluded from the triangulation fit. They still constrain
// the admissible final position through the original maximum depth residual.
// The initial, measured, and optimized camera states and depth-fit seed all
// stay untouched, so these bearing estimates cannot feed back into a later
// closure, create apparent camera motion, or masquerade as a second identity
// check. Depth-fit cost and displayed-position cost are reported separately.
function conditionalMultiview(nodes,states,edges,constraints,joint,depthCost){
  const depthPositions=joint.positions
  const positions=depthPositions.slice()
  const diagnostics=[]
  let supported=0,biasSupported=0,refined=0,sumShift=0,maxShift=0
  for(let i=0;i<joint.defs.length;i++){
    const factors=joint.factors.filter(f=>f.landmark===i)
    const normal=factors.filter(f=>f.kind==='normal').sort((a,b)=>a.time-b.time)
    const normalViews=normal.length,viewSpanMs=normalViews?normal.at(-1).time-normal[0].time:0
    let maxRawPoseDisagreement=0,maxRawYawDisagreementDeg=0
    let hint=null,reason='geometry-rejected'
    if(normalViews<3)reason='insufficient-normal-views'
    else if(viewSpanMs>8000)reason='view-span-limit'
    else{
      // Preserve the *raw short-pass relative* baselines and bearings under
      // one rigid transform, rather than using the depth-conditioned camera
      // baseline (which can already have absorbed a common range bias).
      // The earliest fitted normal node anchors this local frame; it is not
      // absolute ground truth. If the raw trajectory and depth-fitted camera
      // solution disagree beyond a small fixed bound, withhold refinement.
      const anchor=normal[0].node,anchorState=states[anchor],anchorNode=nodes[anchor]
      const dyaw=wrap(anchorState[3]-anchorNode.rawYaw)
      const views=normal.map(f=>{
        const n=nodes[f.node],s=states[f.node]
        const camera=yawPoint(sub(n.raw,anchorNode.raw),dyaw,anchorState.slice(0,3))
        const yaw=wrap(n.rawYaw+dyaw)
        maxRawPoseDisagreement=Math.max(maxRawPoseDisagreement,norm(sub(camera,s.slice(0,3))))
        maxRawYawDisagreementDeg=Math.max(maxRawYawDisagreementDeg,Math.abs(wrap(yaw-s[3]))*180/Math.PI)
        return {camera,rawCamera:n.raw,yaw,local:f.local,sigma:f.sigma}
      })
      if(maxRawPoseDisagreement>.06||maxRawYawDisagreementDeg>1)reason='raw-solved-disagreement'
      else hint=triangulateLandmark(views,depthPositions[i])
    }
    let record={normalViews,viewSpanMs,maxRawPoseDisagreement,maxRawYawDisagreementDeg,applied:false,reason,appliedShift:0}
    if(hint){
      supported++
      const {position:triangulatedPosition,...evidence}=hint
      record={...record,...evidence,triangulatedPosition:frozen(triangulatedPosition),reason:'no-coherent-bias'}
      if(hint.biasSupported){
        biasSupported++
        // Keep a fixed fraction of the depth-supported estimate and allow
        // at most 6 cm per closure (not a bound on absolute position error).
        const delta=sub(triangulatedPosition,depthPositions[i]),d=norm(delta)
        const alpha=d>0?Math.min(2/3,.06/d):0
        const proposal=depthPositions[i].map((v,k)=>v+alpha*delta[k]),shift=norm(sub(proposal,depthPositions[i]))
        if(!finite3(proposal)||shift<1e-5)record.reason='no-shift'
        else if(norm(sub(proposal,joint.defs[i].observedPosition))>.35)record.reason='archive-bound'
        else if(factors.some(f=>norm(sub(predicted(states[f.node],f.local),proposal))>.10))record.reason='factor-bound'
        else{
          positions[i]=proposal;refined++;sumShift+=shift;maxShift=Math.max(maxShift,shift)
          record={...record,applied:true,reason:'applied',appliedShift:shift}
        }
      }
    }
    diagnostics.push(Object.freeze(record))
  }
  const finalJoint={...joint,positions}
  return {finalJoint,depthPositions,diagnostics,summary:Object.freeze({
    consideredLandmarks:joint.defs.length,geometricallySupported:supported,biasSupportedLandmarks:biasSupported,
    refinedLandmarks:refined,meanAppliedShift:refined?sumShift/refined:0,maxAppliedShift:maxShift,
    depthCost,refinedDepthCost:objective(states,edges,constraints,finalJoint),
    depthResidualRMSE:residualRMSE(states,joint),refinedResidualRMSE:residualRMSE(states,finalJoint)
  })}
}

function optimizeJoint(nodes,edges,constraints,start,end,joint){
  let states=nodes.map(n=>[...n.position,n.yaw])
  const initialCost=objective(states,edges,constraints,joint),initialResidualRMSE=residualRMSE(states,joint)
  if(!Number.isFinite(initialCost)||!Number.isFinite(initialResidualRMSE))return null
  let cost=initialCost
  for(let iter=0;iter<30;iter++){
    const previous=cost
    const positions=updateLandmarks(states,joint)
    const updated={...joint,positions}
    const c=objective(states,edges,constraints,updated)
    if(!Number.isFinite(c)||c>cost+1e-9)return null
    joint=updated;cost=c
    const delta=step(states,edges,constraints,start,end,joint)
    if(!delta||delta.some(v=>!v.every(Number.isFinite)))return null
    const magnitude=Math.max(...delta.map(v=>Math.hypot(...v)))
    if(magnitude<1e-7)break
    let accepted=false
    for(const scale of [1,.5,.25,.125,.0625]){
      const next=states.slice()
      for(let i=start+1;i<=end;i++)next[i]=states[i].map((v,k)=>
        k===3?wrap(v+scale*delta[i-start-1][k]):v+scale*delta[i-start-1][k])
      const nc=objective(next,edges,constraints,joint)
      if(Number.isFinite(nc)&&nc<=cost+1e-12){
        states=next;cost=nc;accepted=true;break
      }
    }
    if(!accepted||previous-cost<1e-9)break
  }
  // Last conditional point update for the final camera solution.
  joint={...joint,positions:updateLandmarks(states,joint)}
  cost=objective(states,edges,constraints,joint)
  // The original v0.24 acceptance guards still apply to joint estimates.
  for(const c of constraints){
    const r=unaryResidual(states[c.node],c)
    if(norm(r.slice(0,3))>.08||Math.abs(r[3])>rad(1.5))return null
  }
  for(const e of edges){
    const r=edgeResidual(e,states[e.from],states[e.to]),scale=Math.max(1,e.dt/750)
    if(norm(r.slice(0,3))>.25*scale||Math.abs(r[3])>rad(6)*scale)return null
  }
  for(let i=start;i<=end;i++){
    const p=states[i],n=nodes[i]
    if(!p.every(Number.isFinite)||norm(sub(p.slice(0,3),n.observedPosition))>2.000001||
      Math.abs(wrap(p[3]-n.observedYaw))>rad(20)+1e-9)return null
  }
  // Never discard a disagreeing factor to manufacture consensus. One
  // excessive residual or moved static node rejects the whole transaction.
  if(joint.positions.some((p,i)=>!finite3(p)||norm(sub(p,joint.defs[i].observedPosition))>.35))return null
  if(joint.factors.some(f=>norm(observationResidual(states,f,joint.positions))>.10))return null
  if(!Number.isFinite(cost)||cost>initialCost+1e-9)return null
  const multiview=joint.multiviewAware?conditionalMultiview(nodes,states,edges,constraints,joint,cost):null
  if(multiview)joint=multiview.finalJoint
  const evidence=joint.uncertaintyAware?evidenceDiagnostics(states,joint):null
  const refined=new Map(joint.defs.map((l,i)=>[l.id,Object.freeze({...l,position:frozen(joint.positions[i]),
    observations:joint.counts[i],...(evidence?{uncertainty:evidence.perLandmark[i]}:{}),
    ...(multiview?{depthPosition:frozen(multiview.depthPositions[i]),multiview:multiview.diagnostics[i]}:{})})]))
  const landmarks=joint.allDefs.map(l=>refined.get(l.id)??l)
  const diagnostics=Object.freeze({segment:joint.segment,landmarks:landmarks.length,
    observations:joint.allFactors.length,initialCost,cost,initialResidualRMSE,residualRMSE:residualRMSE(states,joint),
    ...(evidence?evidence.summary:{}),...(multiview?{multiviewAware:true,multiview:multiview.summary}:{})})
  return {states,cost,initialCost,joint:{landmarks,observations:joint.allFactors,diagnostics}}
}

export class PoseGraph{
  #nodes=[]
  #edges=[]
  #constraints=[]
  #latest=null
  #lastTime=-Infinity
  #segment=-1
  #closures=0
  #cost=null
  #initialCost=null
  #state='learning'
  #pending=null
  #full=false
  #landmarks=[]
  #landmarkObservations=[]
  #jointStatus=null

  get status(){return Object.freeze({state:this.#state,nodes:this.#nodes.length,
    edges:this.#edges.length,segments:this.#nodes.length?this.#segment+1:0,
    closures:this.#closures,constraints:this.#constraints.length,cost:this.#cost,initialCost:this.#initialCost,
    ...(this.#jointStatus?{joint:this.#jointStatus}:{})})}
  snapshot(){
    return Object.freeze({
      nodes:Object.freeze(this.#nodes.map(n=>Object.freeze({...n}))),
      edges:Object.freeze(this.#edges.slice()),
      constraints:Object.freeze(this.#constraints.slice()),
      ...(this.#jointStatus?{landmarks:Object.freeze(this.#landmarks.slice()),
        landmarkObservations:Object.freeze(this.#landmarkObservations.slice())}:{})
    })
  }
  clear(){
    this.#nodes=[];this.#edges=[];this.#constraints=[];this.#latest=null
    this.#lastTime=-Infinity;this.#segment=-1;this.#closures=0;this.#cost=this.#initialCost=null
    this.#state='learning';this.#pending=null;this.#full=false
    this.#landmarks=[];this.#landmarkObservations=[];this.#jointStatus=null
  }
  interrupt(){
    this.#latest=null;this.#pending=null
    this.#state=this.#full?'full':this.#nodes.length?'interrupted':'learning'
  }
  observe(sample){
    this.#pending=null
    if(!sample||!Number.isFinite(sample.time)||sample.time<0||sample.time<=this.#lastTime||
      !finite3(sample.raw)||!finite3(sample.position)||!Number.isFinite(sample.rawYaw)||!Number.isFinite(sample.yaw)){
      this.interrupt();return false
    }
    const {time,raw,rawYaw,position,yaw}=sample
    const dt=time-this.#lastTime
    // An unobserved gap or implausible inter-capture position jump starts a
    // new segment, anchored independently. Never invent a reconnecting edge.
    const discontinuous=!this.#latest||dt>1500||norm(sub(raw,this.#latest.raw))>.35+.004*dt
    this.#lastTime=time
    this.#latest={time,raw:frozen(raw),rawYaw:wrap(rawYaw),position:frozen(position),yaw:wrap(yaw),
      segment:discontinuous?this.#segment+1:this.#segment}
    if(this.#full){this.#state='full';return false}
    const prior=this.#nodes.at(-1)
    if(discontinuous||!prior||time-prior.time>=750||norm(sub(raw,prior.raw))>=.35||
      Math.abs(wrap(rawYaw-prior.rawYaw))>=rad(6))return this.pin(time)
    // Keep accepted diagnostics visible until a later closure or interruption.
    if(this.#state!=='optimized')this.#state='tracking'
    return true
  }
  pin(time){
    const latest=this.#latest
    if(!Number.isFinite(time)||!latest||time!==latest.time)return false
    const prior=this.#nodes.at(-1)
    if(prior?.time===time)return true
    this.#pending=null
    if(this.#nodes.length>=LIMIT){this.#full=true;this.#state='full';return false}
    const id=this.#nodes.length
    const n={...latest,id,observedPosition:latest.position,observedYaw:latest.yaw}
    this.#nodes.push(n)
    if(prior?.segment===n.segment){
      const delta=yawPoint(sub(n.raw,prior.raw),-prior.rawYaw)
      this.#edges.push(Object.freeze({from:prior.id,to:id,delta:frozen(delta),
        yaw:wrap(n.rawYaw-prior.rawYaw),dt:n.time-prior.time}))
    }
    this.#segment=n.segment
    if(this.#state!=='optimized')this.#state='tracking'
    return true
  }
  // This label refers to the capture where the archive was learned. It is
  // scene metadata, not a loop constraint or a persistent physical identity.
  markPlace(id,time){
    if(!placeId(id)||!this.pin(time))return false
    const n=this.#nodes.at(-1)
    if(n.placeId!==undefined&&n.placeId!==id)return false
    // An archive ID is assigned once; revisits are constraints, not relabels.
    if(this.#nodes.some(p=>p!==n&&p.placeId===id))return false
    this.#pending=null
    n.placeId=id
    return true
  }
  prepare(targets,joint=null){
    this.#pending=null
    const failure=()=>{this.#state=this.#full?'full':'conflict';return null}
    if(!Array.isArray(targets)||targets.length<2||targets.length>4||
      this.#constraints.length+targets.length>CONSTRAINT_LIMIT||this.#full||!this.#latest)return failure()
    const ordered=[...targets].sort((a,b)=>(a?.time??Infinity)-(b?.time??Infinity))
    if(ordered.at(-1)?.time!==this.#latest.time)return failure()
    const next=[]
    for(const c of ordered){
      if(!c||!Number.isFinite(c.time)||!finite3(c.position)||!Number.isFinite(c.yaw)||!placeId(c.placeId)||
        next.some(p=>p.placeId===c.placeId||Math.abs(p.time-c.time)<250)||this.#constraints.some(p=>p.time===c.time))return failure()
      const n=this.#nodes.find(p=>p.time===c.time)
      if(!n||n.segment!==this.#segment||norm(sub(n.position,c.position))>2.000001||
        Math.abs(wrap(n.yaw-c.yaw))>rad(20)+1e-9)return failure()
      // Live route corroboration includes the archive learning capture.
      // Retain this topology in the snapshot without pretending that the
      // accepted absolute pose factor is a jointly optimized landmark node.
      const archived=c.archivedAt===undefined?null:this.#nodes.find(p=>p.time===c.archivedAt&&p.placeId===c.placeId)
      if(c.archivedAt!==undefined&&(!archived||archived.time>=c.time))return failure()
      next.push(Object.freeze({node:n.id,time:c.time,position:frozen(c.position),yaw:wrap(c.yaw),placeId:c.placeId,
        ...(archived?{archivedAt:archived.time,archivedNode:archived.id}:{})}))
    }
    const start=this.#nodes.findIndex(n=>n.segment===this.#segment),end=this.#nodes.length-1
    if(next.some(c=>c.node<=start)||end<=start)return failure()
    const all=[...this.#constraints,...next],constraints=all.filter(c=>c.node>=start&&c.node<=end)
    const edges=this.#edges.filter(e=>e.from>=start&&e.to<=end)
    let solved
    if(joint!==null){
      const factors=buildJoint(joint,this.#nodes,this.#segment,this.#landmarks,this.#landmarkObservations,next)
      if(!factors)return failure()
      solved=optimizeJoint(this.#nodes,edges,constraints,start,end,factors)
    }else{
      // Do not move cameras under already-committed landmarks in this
      // segment without the corresponding joint factors.
      if(this.#landmarks.some(l=>l.segment===this.#segment))return failure()
      solved=optimize(this.#nodes,edges,constraints,start,end)
    }
    if(!solved)return failure()
    const token=Object.freeze({cost:solved.cost,initialCost:solved.initialCost,
      ...(solved.joint?{joint:solved.joint.diagnostics,latestPose:Object.freeze({
        position:frozen(solved.states[end].slice(0,3)),yaw:solved.states[end][3]})}: {})})
    this.#pending={token,solved,all,start,end}
    return token
  }
  commit(token){
    const p=this.#pending
    if(!p||p.token!==token)return false
    this.#pending=null
    for(let i=p.start+1;i<=p.end;i++){
      const state=p.solved.states[i]
      const n=this.#nodes[i]
      n.position=frozen(state.slice(0,3));n.yaw=state[3]
    }
    this.#constraints=p.all;this.#closures++;this.#cost=p.solved.cost;this.#initialCost=p.solved.initialCost
    if(p.solved.joint){
      this.#landmarks=p.solved.joint.landmarks
      this.#landmarkObservations=p.solved.joint.observations
      this.#jointStatus=p.solved.joint.diagnostics
    }
    this.#state='optimized'
    return true
  }
  close(targets,joint=null){
    const token=this.prepare(targets,joint)
    return token!==null&&this.commit(token)
  }
}
