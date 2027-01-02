// Session-local, visually corroborated rigid drift estimate. No absolute location,
// image or user approval is inferred. Stored references never change position
// just because the phone's raw pose changes.
import {yawPoint,yawPose} from './yaw-transform.mjs'
import {fitRigid,identityQuaternion,quaternionAngle,quaternionConjugate,quaternionProduct,
  quaternionStep,rigidEuler,rotatePoint,rotatePose,yawQuaternion} from './rigid-transform.mjs'
const distance=(a,b)=>Math.hypot(...a.map((v,i)=>v-b[i]))
const add=(a,b)=>a.map((v,i)=>v+b[i])
const subtract=(a,b)=>a.map((v,i)=>v-b[i])
const mean=rows=>[0,1,2].map(i=>rows.reduce((sum,row)=>sum+row[i],0)/rows.length)
const norm=a=>Math.hypot(...a)
const rad=degrees=>degrees*Math.PI/180
const zero=()=>Object.freeze([0,0,0])
const separation=.8,age=20000,window=1500
const matchRadius=.55,spanMin=1.2,residualLimit=.035,movedLimit=.09
const isRef=p=>p.label==='entrance'||p.label==='storefront'
const clean=p=>isRef(p)&&p.score>=.72&&!p.combined&&!p.duplicateStreet&&!p.visualMatch
const bothKinds=items=>new Set(items.map(a=>a.label)).size>=2
const diag=(offset,yaw,rotation,fusion,state,support,blocked=false,rejected=0,suspect=0)=>{
  const {pitch,roll}=rigidEuler(rotation)
  return Object.freeze({offset,yaw,pitch,roll,rotation,fusion,state,support,blocked,rejected,suspect})
}

// Labels inside one facade cannot form two votes.
function independent(points){
  return points.filter(p=>clean(p)&&!points.some(q=>q!==p&&isRef(q)&&distance(p.xyz,q.xyz)<separation))
}

// Best horizontal rigid rotation in the least-squares sense. Translation
// is estimated in all three axes. Evaluate residuals in full 3D, not on
// the horizontal projection alone, to reject incompatible heights/tilt.
function fit(pairs){
  const cs=mean(pairs.map(({p})=>p.xyz)),ct=mean(pairs.map(({a})=>a.xyz))
  let dot=0,cross=0,span=0
  for(const {a,p} of pairs){
    const [x,,z]=subtract(p.xyz,cs),[X,,Z]=subtract(a.xyz,ct)
    dot+=x*X+z*Z
    cross+=z*X-x*Z
    for(const q of pairs)span=Math.max(span,Math.min(
      Math.hypot(p.xyz[0]-q.p.xyz[0],p.xyz[2]-q.p.xyz[2]),
      Math.hypot(a.xyz[0]-q.a.xyz[0],a.xyz[2]-q.a.xyz[2])))
  }
  if(span<spanMin||Math.hypot(dot,cross)<spanMin*spanMin/4)return null
  const yaw=Math.atan2(cross,dot)
  if(Math.abs(yaw)>rad(8))return null
  return {yaw,offset:subtract(ct,yawPoint(cs,yaw))}
}

// For a rigid yaw transform, relative anchor heights should not change.
// Look for a coherent height gradient across the horizontal geometry. Only
// trust the minor axis if its baseline is large enough to resolve a slope
// rather than amplify millimetre noise. The slope check cannot observe tilt
// around a line of references or reliably detect all small tilt errors.
function heightEvidence(pairs){
  const center=mean(pairs.map(({p})=>p.xyz))
  const dy=mean(pairs.map(({a,p})=>subtract(a.xyz,p.xyz)))[1]
  const centered=pairs.map(({a,p})=>[
    p.xyz[0]-center[0],p.xyz[2]-center[2],a.xyz[1]-p.xyz[1]-dy])
  let xx=0,zz=0,xz=0
  for(const [x,z] of centered){xx+=x*x;zz+=z*z;xz+=x*z}
  const theta=.5*Math.atan2(2*xz,xx-zz),c=Math.cos(theta),s=Math.sin(theta)
  const coords=centered.map(([x,z,y])=>[c*x+s*z,-s*x+c*z,y])
  const variances=[0,1].map(i=>coords.reduce((v,q)=>v+q[i]**2,0))
  const spreads=variances.map(v=>Math.sqrt(v/pairs.length))
  const slopes=variances.map((v,i)=>spreads[i]>=.12?coords.reduce((a,q)=>a+q[i]*q[2],0)/v:0)
  const predicted=coords.map(q=>slopes[0]*q[0]+slopes[1]*q[1])
  return {minor:Math.min(...spreads),tilted:Math.hypot(...slopes)>Math.tan(rad(1.5))&&
    Math.max(...predicted)-Math.min(...predicted)>.012}
}
const residual=(model,{a,p})=>distance(a.xyz,yawPoint(p.xyz,model.yaw,model.offset))
const eligibleInliers=(inliers,n)=>inliers.length>=3&&2*inliers.length>n&&bothKinds(inliers.map(p=>p.a))
function consensusFit(pairs){
  // A capped bank of 12 makes exhaustive pair hypotheses inexpensive and
  // deterministic. Refine and verify each plausible majority inlier set.
  // Never choose between two incompatible, equally defensible explanations.
  const hypotheses=[]
  const seen=new Set()
  for(let i=0;i<pairs.length;i++)for(let j=i+1;j<pairs.length;j++){
    const seed=fit([pairs[i],pairs[j]])
    if(!seed)continue
    let inliers=pairs.filter(p=>residual(seed,p)<=residualLimit)
    if(!eligibleInliers(inliers,pairs.length))continue
    let model=fit(inliers)
    if(!model)continue
    inliers=pairs.filter(p=>residual(model,p)<=residualLimit)
    if(!eligibleInliers(inliers,pairs.length))continue
    model=fit(inliers)
    if(!model||inliers.some(p=>residual(model,p)>residualLimit))continue
    // A yaw-only rigid fit must preserve relative anchor heights; a pitch
    // or roll error cannot be hidden by averaging the vertical residuals.
    const heights=inliers.map(({a,p})=>a.xyz[1]-p.xyz[1])
    if(Math.max(...heights)-Math.min(...heights)>.024||heightEvidence(inliers).tilted)continue
    // Near-borderline disagreements cannot reliably identify an outlier.
    if(pairs.some(p=>!inliers.includes(p)&&residual(model,p)<.06))continue
    if(heightEvidence(inliers).minor<.18&&pairs.some(q=>!inliers.includes(q)&&
        Math.abs(q.a.xyz[1]-q.p.xyz[1]-model.offset[1])>.7*residual(model,q)))continue
    // Verify the refined inlier set, not a convenient subset.
    if(pairs.some(p=>!inliers.includes(p)&&residual(model,p)<=residualLimit))continue
    const key=inliers.map(p=>pairs.indexOf(p)).join(',')
    if(seen.has(key))continue
    seen.add(key)
    hypotheses.push({...model,inliers,error:inliers.reduce((n,p)=>n+residual(model,p)**2,0)})
  }
  hypotheses.sort((a,b)=>b.inliers.length-a.inliers.length||a.error-b.error)
  const best=hypotheses[0]
  if(!best)return null
  // Compare model positions where the actual references lie. Rotation plus
  // translation about a distant origin can otherwise obscure disagreement.
  if(hypotheses.some(h=>Math.abs(h.yaw-best.yaw)>rad(.65)||
    pairs.some(({p})=>distance(yawPoint(p.xyz,h.yaw,h.offset),
      yawPoint(p.xyz,best.yaw,best.offset))>.065)))return null
  return best
}

// A sample can only corroborate the capture to which it is attached. The
// hardware adapter checks gyro/acceleration validity and actual acquisition
// timing; this second check prevents an invalid or stale vector being reused.
function measuredUp(evidence,time){
  if(!evidence||evidence.up?.length!==3||!Array.from(evidence.up).every(Number.isFinite)||
    (evidence.time!==undefined&&(!Number.isFinite(evidence.time)||evidence.time>time||time-evidence.time>100))||
    (evidence.sensorTime!==undefined&&(!Number.isFinite(evidence.sensorTime)||evidence.sensorTime>time||time-evidence.sensorTime>100)))return null
  const n=norm(evidence.up)
  if(n<.85||n>1.15)return null
  return Array.from(evidence.up,v=>v/n)
}
const gravityError=up=>Math.atan2(Math.hypot(up[0],up[2]),up[1])
const gravityLimit=rad(1.25)
const modelPoint=(p,model)=>model.rotation?rotatePoint(p,model.rotation,model.offset):yawPoint(p,model.yaw,model.offset)
const fullResidual=(model,pair)=>distance(pair.a.xyz,modelPoint(pair.p.xyz,model))
function spatialFit(pairs,gravity=null){
  const fit=fitRigid(pairs.map(p=>p.p.xyz),pairs.map(p=>p.a.xyz),{gravity})
  return fit&&quaternionAngle(fit.rotation)<=rad(8)?fit:null
}
function spatialConsensus(pairs,up){
  // Hypotheses require three physically distinct references. Even a good
  // gravity observation must not manufacture consensus from two anchors
  // or allow an unobservable rotation around a nearly collinear baseline.
  const hypotheses=[],seen=new Set()
  for(let i=0;i<pairs.length;i++)for(let j=i+1;j<pairs.length;j++)for(let k=j+1;k<pairs.length;k++){
    const seed=spatialFit([pairs[i],pairs[j],pairs[k]])
    if(!seed)continue
    let inliers=pairs.filter(p=>fullResidual(seed,p)<=residualLimit)
    if(!eligibleInliers(inliers,pairs.length))continue
    let model=spatialFit(inliers)
    if(!model)continue
    inliers=pairs.filter(p=>fullResidual(model,p)<=residualLimit)
    if(!eligibleInliers(inliers,pairs.length))continue
    // Deduplicate independent seeds leading to the same correspondence set.
    const key=inliers.map(p=>pairs.indexOf(p)).join(',')
    if(seen.has(key))continue
    seen.add(key)
    model=spatialFit(inliers)
    if(!model||inliers.some(p=>fullResidual(model,p)>residualLimit)||
      pairs.some(p=>!inliers.includes(p)&&fullResidual(model,p)<.06))continue
    hypotheses.push({...model,inliers,error:inliers.reduce((n,p)=>n+fullResidual(model,p)**2,0)})
  }
  hypotheses.sort((a,b)=>b.inliers.length-a.inliers.length||a.error-b.error)
  const best=hypotheses[0]
  if(!best||hypotheses.some(h=>quaternionAngle(h.rotation,best.rotation)>rad(.65)||
    pairs.some(({p})=>distance(modelPoint(p.xyz,h),modelPoint(p.xyz,best))>.065)))return null
  // IMU must independently agree with the visually estimated prospective
  // gravity direction. A coherent but incompatible candidate is held.
  if(gravityError(rotatePoint(up,best.rotation))>gravityLimit)return null
  // Fuse the validated gravity direction at modest weight. Check the
  // *same* inlier identities and full 3D residuals after adding it.
  const fused=spatialFit(best.inliers,up)
  if(!fused||gravityError(rotatePoint(up,fused.rotation))>gravityLimit||
    best.inliers.some(p=>fullResidual(fused,p)>residualLimit)||
    pairs.some(p=>!best.inliers.includes(p)&&fullResidual(fused,p)<.06))return null
  return {...fused,inliers:best.inliers}
}
export class LandmarkCorrection{
  #offset=zero()
  #yaw=0
  #rotation=identityQuaternion()
  #fusion='visual'
  #status=diag(this.#offset,this.#yaw,this.#rotation,this.#fusion,'collecting',0)
  #bank=[]
  #learning=[]
  #candidate=null
  #time=-Infinity
  #wide=false
  #suspects=new Map()
  #quarantine=[]

  get status(){return this.#status}
  clear(){
    this.#offset=zero()
    this.#yaw=0
    this.#rotation=identityQuaternion()
    this.#fusion='visual'
    this.#status=diag(this.#offset,this.#yaw,this.#rotation,this.#fusion,'collecting',0)
    this.#bank=[]
    this.#learning=[]
    this.#candidate=null
    this.#time=-Infinity
    this.#wide=false
    this.#suspects.clear()
    this.#quarantine=[]
  }
  #publish(state,support,hold=false,changed=false){
    this.#status=diag(this.#offset,this.#yaw,this.#rotation,this.#fusion,state,support,hold,this.#quarantine.length,this.#suspects.size)
    return {hold,changed}
  }
  interrupt(){
    this.#candidate=null
    this.#learning=[]
    this.#fusion=this.#hasTilt()?'imu-waiting':'visual'
    // An interruption breaks consecutive evidence, not existing exclusions.
    for(const bad of this.#suspects.values())bad.count=0
    this.#publish(this.#wide||bothKinds(this.#bank)?'waiting':'collecting',0,this.#hasTilt())
  }
  #hasTilt(){return quaternionAngle(this.#rotation,yawQuaternion(this.#yaw))>1e-9}
  correctedPose(pose){
    if(!pose?.worldFromCamera||(!this.#offset.some(Boolean)&&!this.#yaw&&!this.#hasTilt()))return pose
    if(this.#hasTilt())return {...pose,worldFromCamera:rotatePose(pose.worldFromCamera,this.#rotation,this.#offset)}
    if(this.#yaw)return {...pose,worldFromCamera:yawPose(pose.worldFromCamera,this.#yaw,this.#offset)}
    const matrix=Array.from(pose.worldFromCamera)
    for(let i=0;i<3;i++)matrix[i+12]+=this.#offset[i]
    return {...pose,worldFromCamera:matrix}
  }

  // A quarantined/suspect anchor cannot automatically approve a new stop
  // at either its previous or newly measured location. Restrict the guard
  // to its own label and don't mask a closer, independently banked anchor.
  #badDistance(bad,p){
    return bad.a.label===p.label?Math.min(...[bad.a.xyz,bad.where,bad.expected]
      .filter(Boolean).map(x=>distance(x,p.xyz))):Infinity
  }
  #badRecords(){return [...this.#suspects.values(),...this.#quarantine]}
  isExcluded(p){
    if(!p||!isRef(p))return false
    const nearest=Math.min(Infinity,...this.#badRecords().map(b=>this.#badDistance(b,p)))
    return nearest<=.20&&!this.#bank.some(a=>!this.#suspects.has(a)&&a.label===p.label&&distance(a.xyz,p.xyz)<nearest)
  }

  #learn(points,time){
    const next=[]
    for(const p of points){
      if(this.#bank.some(a=>distance(a.xyz,p.xyz)<separation)||
        this.#badRecords().some(b=>this.#badDistance(b,p)<=matchRadius)||
        (this.#bank.length+this.#quarantine.length>=11&&this.#bank.length&&this.#bank.every(a=>a.label===p.label)))continue
      const eligible=this.#learning.filter(a=>a.label===p.label&&time-a.last<=window&&
        a.samples.every(s=>distance(s.xyz,p.xyz)<=.06))
      const prev=eligible.length===1?eligible[0]:null
      const samples=[...(prev?.samples??[]),{xyz:p.xyz,time}].slice(-8)
      if(samples.length>=4&&time-samples[0].time>=750&&this.#bank.length+this.#quarantine.length<12){
        // Retain a measured position nearest the short-history mean.
        const center=mean(samples.map(s=>s.xyz))
        const xyz=samples.reduce((a,b)=>distance(a.xyz,center)<=distance(b.xyz,center)?a:b).xyz
        this.#bank.push({label:p.label,xyz,seen:time})
      }else next.push({label:p.label,samples,last:time})
    }
    this.#learning=next
    if(this.#bank.length>=3)this.#wide=true
  }

  #markOutliers(proposals,model,time,lastTime,deltaYaw,deltaOffset,proofYaw,proofOffset,deltaRotation=null,proofRotation=null){
    for(const {a,p} of proposals){
      // A full consensus including the reference supports its recovery.
      if(model.inliers.some(q=>q.a===a)){this.#suspects.delete(a);continue}
      const prior=this.#suspects.get(a),expected=modelPoint(p.xyz,model)
      const moved=distance(a.xyz,expected)>=movedLimit
      const refs=model.inliers.map(q=>q.a),shared=prior?refs.filter(q=>prior.refs.includes(q)):[]
      const corroborated=prior?.last===lastTime&&shared.length>=3&&bothKinds(shared)&&
        distance(prior.expected,expected)<=.12&&Boolean(prior.proofRotation)===Boolean(proofRotation)&&
        (proofRotation?quaternionAngle(prior.proofRotation,proofRotation)<=rad(1):Math.abs(prior.proofYaw-proofYaw)<=rad(1))&&
        distance(prior.proofOffset,proofOffset)<=.075
      const count=moved?((corroborated?prior.count:0)+1):0
      const record={a,count,last:time,expected,refs,proofYaw,proofOffset,proofRotation,
        where:deltaRotation?rotatePoint(p.xyz,deltaRotation,deltaOffset):yawPoint(p.xyz,deltaYaw,deltaOffset)}
      if(count>=3){
        this.#quarantine.push(record)
        this.#suspects.delete(a)
        this.#bank=this.#bank.filter(b=>b!==a)
      }else this.#suspects.set(a,record)
    }
  }

  #refreshQuarantine(points,deltaYaw,deltaOffset,deltaRotation=null){
    // Keep the location guard with a moved point only while association is
    // still unique. If it disappears or moves too far, don't invent identity.
    const choices=this.#quarantine.map(b=>points.filter(p=>this.#badDistance(b,p)<=matchRadius&&
      !this.#bank.some(a=>a.label===p.label&&distance(a.xyz,p.xyz)<=matchRadius)))
    for(const [i,b] of this.#quarantine.entries()){
      const row=choices[i]
      if(row.length!==1||choices.filter(q=>q.includes(row[0])).length!==1)continue
      b.where=deltaRotation?rotatePoint(row[0].xyz,deltaRotation,deltaOffset):yawPoint(row[0].xyz,deltaYaw,deltaOffset)
    }
  }

  // Input positions already include the previous correction. Hold means a
  // measurement conflicts and must not publish a new map location.
  update(points,time,evidence=null){
    if(!Number.isFinite(time)||time<0||time<=this.#time)return {hold:true,changed:false}
    if(time-this.#time>window)this.interrupt()
    const lastTime=this.#time
    this.#time=time
    const up=measuredUp(evidence,time),full=Boolean(up)
    if((evidence!=null&&!full)||(!full&&this.#hasTilt())){
      // Keep the last confirmed transform, but never infer a new one from
      // stale/missing inertial evidence after applying a tilt correction.
      this.#candidate=null
      this.#learning=[]
      this.#fusion=evidence!=null?'imu-conflict':'imu-waiting'
      return this.#publish(evidence!=null?'conflict':'waiting',0,true)
    }
    this.#fusion=full?'imu':'visual'
    const currentUp=full?rotatePoint(up,this.#rotation):null
    this.#bank=this.#bank.filter(a=>{
      if(time-Math.max(a.seen,this.#suspects.get(a)?.last??-Infinity)<age)return true
      this.#suspects.delete(a)
      return false
    })
    const current=independent(points)
    if(!this.#wide&&!bothKinds(this.#bank)){
      if(full&&gravityError(currentUp)>gravityLimit){
        this.#candidate=null
        this.#learning=[]
        this.#fusion='imu-waiting'
        return this.#publish('waiting',0,true)
      }
      this.#learn(current,time)
      return this.#publish('collecting',0)
    }

    // Unique bidirectional matching. In 2-reference mode retain the original
    // tighter gate. Wider three-reference fit can accommodate modest yaw.
    const proposals=[],radius=this.#wide?matchRadius:.4
    for(const a of this.#bank){
      const choices=current.filter(p=>a.label===p.label&&distance(a.xyz,p.xyz)<=radius)
      if(choices.length!==1)continue
      const p=choices[0]
      if(this.#bank.filter(b=>b.label===p.label&&distance(b.xyz,p.xyz)<=radius).length!==1)continue
      // A quarantined anchor excludes a nearby competing interpretation.
      if(this.#quarantine.some(b=>this.#badDistance(b,p)<distance(a.xyz,p.xyz)))continue
      proposals.push({a,p,delta:subtract(a.xyz,p.xyz)})
    }
    const required=this.#wide||full?3:2,large=proposals.some(({delta})=>norm(delta)>.075)
    if(proposals.length<required||!bothKinds(proposals.map(p=>p.a))){
      this.#candidate=null
      if((this.#wide||full)&&(this.#bank.length<3||!bothKinds(this.#bank))&&
          proposals.every(({delta})=>norm(delta)<=residualLimit)&&
          (!this.#bank.length||proposals.length===this.#bank.length)&&(!full||gravityError(currentUp)<=gravityLimit))
        this.#learn(current,time)
      else this.#learning=[]
      this.#refreshQuarantine(current,0,zero())
      const unpaired=this.#wide&&points.some(p=>isRef(p)&&!proposals.some(q=>q.p===p)&&
        this.#bank.some(a=>a.label===p.label&&distance(a.xyz,p.xyz)<=.95))
      if(full)this.#fusion='imu-waiting'
      return this.#publish('waiting',proposals.length,large||unpaired||full&&gravityError(currentUp)>gravityLimit)
    }

    let model=null
    if(full)model=spatialConsensus(proposals,currentUp)
    else if(this.#wide)model=consensusFit(proposals)
    else {
      // v0.20 compatibility: exactly two different reference types can
      // still corroborate translation, never yaw.
      const shifts=proposals.map(({delta})=>delta)
      if(shifts.every(a=>shifts.every(b=>distance(a,b)<=.028)))
        model={yaw:0,offset:mean(shifts),inliers:proposals}
    }
    const fail=()=>{
      this.#candidate=null
      this.#learning=[]
      if(full)this.#fusion='imu-conflict'
      return this.#publish('conflict',0,true)
    }
    if(!model){
      // Allow more references to be learned from an unchanged, consistent
      // healthy bank even when its current triangles are too narrow.
      if(full&&gravityError(currentUp)<=gravityLimit&&proposals.length===this.#bank.length&&
         proposals.every(({delta})=>norm(delta)<=residualLimit)){
        this.#candidate=null
        this.#learn(current,time)
        this.#fusion='imu-waiting'
        return this.#publish('waiting',proposals.length,true)
      }
      return fail()
    }
    const absoluteRotation=full?quaternionProduct(model.rotation,this.#rotation):null
    const absoluteYaw=full?rigidEuler(absoluteRotation).yaw:this.#yaw+model.yaw
    const absoluteOffset=full?add(rotatePoint(this.#offset,model.rotation),model.offset):
      add(yawPoint(this.#offset,model.yaw),model.offset)
    const offsetDelta=subtract(absoluteOffset,this.#offset),magnitude=norm(offsetDelta)
    const angle=full?quaternionAngle(model.rotation):Math.abs(model.yaw)
    if((full?quaternionAngle(absoluteRotation):Math.abs(absoluteYaw))>rad(10)||norm(absoluteOffset)>.600001||magnitude>.35||
      model.inliers.some(({p})=>distance(p.xyz,modelPoint(p.xyz,model))>(this.#wide||full?matchRadius:.35)))return fail()

    // When almost all requested correction is vertical and the scene has
    // little perpendicular baseline, pitch about a horizontal axis can
    // masquerade as vertical translation. Hold this ambiguous component
    // instead of pushing map coordinates in a poorly observed direction.
    if(!full&&this.#wide&&heightEvidence(model.inliers).minor<.35&&Math.abs(model.yaw)<rad(.65)&&
      Math.abs(offsetDelta[1])>Math.max(.02,2*Math.hypot(offsetDelta[0],offsetDelta[2])))return fail()
    const support=model.inliers.length
    const keep=(state,hold,changed=false,deltaYaw=0,deltaOffset=zero(),deltaRotation=null)=>{
      // Refresh inliers and retain geometry-backed disagreement even if
      // no pose adjustment is required. Rejected identities are session-local.
      for(const {a} of model.inliers)a.seen=time
      this.#refreshQuarantine(current,deltaYaw,deltaOffset,deltaRotation)
      this.#markOutliers(proposals,model,time,lastTime,deltaYaw,deltaOffset,absoluteYaw,absoluteOffset,deltaRotation,absoluteRotation)
      return this.#publish(state,support,hold,changed)
    }

    // Avoid endlessly refreshing the map due to millimetre-scale jitter.
    // Retain the previous translation deadband for the legacy 2-anchor path.
    if(magnitude<(this.#wide?.025:.035)&&angle<rad(.2)){
      this.#candidate=null
      const result=keep('corrected',false)
      this.#learn(current,time)
      return result
    }

    const matched=model.inliers.map(p=>p.a),prior=this.#candidate
    this.#candidate={offset:absoluteOffset,yaw:absoluteYaw,rotation:absoluteRotation,time,refs:matched}
    this.#learning=[]
    const repeated=prior?matched.filter(a=>prior.refs.includes(a)):[]
    // Two separate captures must agree on the same absolute rigid transform,
    // with at least the required number of the same inlier identities.
    if(!prior||time-prior.time>window||distance(prior.offset,absoluteOffset)>.075||
       Boolean(prior.rotation)!==full||
       (full?quaternionAngle(prior.rotation,absoluteRotation)>rad(1):Math.abs(prior.yaw-absoluteYaw)>rad(1))||
       repeated.length<required||!bothKinds(repeated))
      return keep('waiting',true)
    // A zero component imposes no limit.
    const fraction=Math.min(1,magnitude?(.15/magnitude):1,angle?rad(3)/angle:1)
    const oldOffset=this.#offset,oldYaw=this.#yaw,oldRotation=this.#rotation
    this.#offset=Object.freeze(add(oldOffset,offsetDelta.map(n=>n*fraction)))
    if(full){
      const deltaRotation=quaternionStep(model.rotation,fraction)
      this.#rotation=Object.freeze(quaternionProduct(deltaRotation,oldRotation))
      this.#yaw=rigidEuler(this.#rotation).yaw
      const deltaOffset=subtract(this.#offset,rotatePoint(oldOffset,deltaRotation))
      return keep(fraction<1?'waiting':'corrected',fraction<1,true,0,deltaOffset,deltaRotation)
    }
    this.#yaw=oldYaw+model.yaw*fraction
    this.#rotation=Object.freeze(yawQuaternion(this.#yaw))
    const deltaYaw=this.#yaw-oldYaw,deltaOffset=subtract(this.#offset,yawPoint(oldOffset,deltaYaw))
    return keep(fraction<1?'waiting':'corrected',fraction<1,true,deltaYaw,deltaOffset)
  }
}
