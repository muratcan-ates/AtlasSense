// Session-local, opt-in loop closure around the original short-horizon
// reference correction. A closure rebases the local estimator, NOT existing
// pins. New observations and inertial vectors must use the same map frame.
import {LandmarkCorrection} from './landmark-correction.mjs'
import {LoopClosure} from './loop-closure.mjs'
import {PoseGraph} from './pose-graph.mjs'
import {RouteGate} from './route-gate.mjs'
import {LandmarkObservations} from './landmark-observations.mjs'
import {identityQuaternion,quaternionAngle,quaternionProduct,rigidEuler,
  rotatePoint,rotatePose,yawQuaternion} from './rigid-transform.mjs'

const rad=x=>x*Math.PI/180
const finite3=a=>a?.length===3&&Array.from(a).every(Number.isFinite)
const norm=a=>Math.hypot(...a)
const sum=(a,b)=>a.map((v,i)=>v+b[i])
const identity=()=>({rotation:identityQuaternion(),offset:Object.freeze([0,0,0])})
const nonidentity=t=>t.offset.some(Boolean)||quaternionAngle(t.rotation)>1e-12
const hasTilt=q=>quaternionAngle(q,yawQuaternion(rigidEuler(q).yaw))>1e-9
const compose=(a,b)=>({rotation:Object.freeze(quaternionProduct(a.rotation,b.rotation)),
  offset:Object.freeze(sum(rotatePoint(b.offset,a.rotation),a.offset))})
const gravityError=up=>Math.atan2(Math.hypot(up[0],up[2]),up[1])
const totalLimit={offset:2.000001,angle:rad(20)+1e-9}
const inBudget=t=>finite3(t.offset)&&norm(t.offset)<=totalLimit.offset&&
  quaternionAngle(t.rotation)<=totalLimit.angle
const maxRetiredGuards=12

// Same capture-level validity and gravity bounds as LandmarkCorrection.
// The hardware-facing snapshot has already validated acquisition timing,
// but this adapter must also reject malformed/replayed vectors directly.
function measuredUp(evidence,time){
  if(!evidence||!finite3(evidence.up)||
    (evidence.time!==undefined&&(!Number.isFinite(evidence.time)||evidence.time>time||time-evidence.time>100))||
    (evidence.sensorTime!==undefined&&(!Number.isFinite(evidence.sensorTime)||evidence.sensorTime>time||time-evidence.sensorTime>100)))return null
  const n=norm(evidence.up)
  return n>=.85&&n<=1.15?Array.from(evidence.up,v=>v/n):null
}

export class LoopCorrection{
  #local=new LandmarkCorrection()
  #base=identity()
  #loop
  #graph=null
  #gate=null
  #joint=null
  #firstJointBatch=null
  #status
  #time=-Infinity
  #retired=[]
  #locked=false

  constructor({enabled=false,poseGraph=false,jointMap=false,uncertaintyMap=false,multiviewMap=false}={}){
    const jointEnabled=jointMap===true||uncertaintyMap===true||multiviewMap===true
    // Legacy mode delegates exactly; no archive, longer correction budget,
    // or altered status contract for earlier clients.
    this.#loop=enabled===true||poseGraph===true||jointEnabled?new LoopClosure():null
    if(poseGraph===true||jointEnabled){this.#graph=new PoseGraph();this.#gate=new RouteGate()}
    if(jointEnabled)this.#joint=new LandmarkObservations({uncertaintyAware:uncertaintyMap===true,multiviewAware:multiviewMap===true})
    if(this.#loop)this.#publish()
  }

  #total(){
    const {rotation,offset}=this.#local.status
    return nonidentity(this.#base)?compose({rotation,offset},this.#base):{rotation,offset}
  }

  #publish(extra={}){
    const local=this.#local.status,{offset,rotation}=this.#total()
    const {yaw,pitch,roll}=rigidEuler(rotation)
    const rejected=this.#retired.reduce((n,r)=>n+r.status.rejected,local.rejected)
    const suspect=this.#retired.reduce((n,r)=>n+r.status.suspect,local.suspect)
    this.#status=Object.freeze({...local,offset,rotation,yaw,pitch,roll,
      rejected,suspect,loop:this.#loop.status,...(this.#graph?{graph:this.#graph.status,route:this.#gate.status}:{}),
      ...(this.#joint?{landmarkEvidence:this.#joint.status}:{}),...extra})
  }

  get status(){return this.#loop?this.#status:this.#local.status}

  get trajectory(){return this.#graph?.snapshot()??null}

  correctedPose(pose){
    if(!this.#loop||!nonidentity(this.#base))return this.#local.correctedPose(pose)
    if(!pose?.worldFromCamera)return pose
    return this.#local.correctedPose({...pose,
      worldFromCamera:rotatePose(pose.worldFromCamera,this.#base.rotation,this.#base.offset)})
  }

  // Old changed-reference records remain conservative exclusion guards even
  // when their estimator has been rebased. They never vote for a correction
  // again. Bound their lifetimes to this session and their storage to 12.
  isExcluded(point){
    return this.#local.isExcluded(point)||this.#retired.some(r=>r.isExcluded(point))
  }

  clear(){
    this.#local.clear()
    this.#base=identity()
    this.#retired=[]
    this.#locked=false
    this.#time=-Infinity
    this.#graph?.clear()
    this.#gate?.clear()
    this.#joint?.clear()
    this.#firstJointBatch=null
    if(this.#loop){
      this.#loop.clear()
      this.#publish()
    }
  }

  interrupt(){
    this.#local.interrupt()
    this.#graph?.interrupt()
    this.#gate?.interrupt()
    this.#joint?.interrupt()
    this.#firstJointBatch=null
    if(this.#loop){
      this.#loop.interrupt()
      const tilt=hasTilt(this.#total().rotation)||hasTilt(this.#local.status.rotation)
      this.#publish({...((tilt||this.#locked)?{
        blocked:true,state:this.#locked?'conflict':'waiting',
        ...(tilt?{fusion:'imu-waiting'}:{})}:{} )})
    }
  }

  #discardJointVote(){
    this.#firstJointBatch=null
    this.#joint?.interrupt()
  }

  #retire(){
    if(this.#local.status.rejected||this.#local.status.suspect){
      this.#local.interrupt()
      this.#retired.push(this.#local)
    }
    this.#local=new LandmarkCorrection()
  }

  update(points,time,evidence=null,camera=null,rawMatrix=null){
    if(!this.#loop)return this.#local.update(points,time,evidence)
    if(!Number.isFinite(time)||time<0||time<=this.#time){
      this.interrupt()
      return {hold:true,changed:false}
    }
    if(time-this.#time>1500)this.interrupt()
    this.#time=time

    const prior=this.#total(),up=measuredUp(evidence,time)
    if((evidence!=null&&!up)||(!up&&(hasTilt(prior.rotation)||hasTilt(this.#local.status.rotation)))){
      // Rebasing a prior pitch/roll into the outer correction must not
      // accidentally reset the requirement for fresh gravity evidence.
      this.interrupt()
      this.#publish({state:evidence!=null?'conflict':'waiting',blocked:true,support:0,
        fusion:evidence!=null?'imu-conflict':'imu-waiting'})
      return {hold:true,changed:false}
    }
    const gravityOK=!up||gravityError(rotatePoint(up,prior.rotation))<=rad(1.25)
    let graphYaw,graphSegment
    if(this.#graph){
      // Use the captured RAW XR matrix for odometry, not successive corrected
      // poses (a correction jump is not physical movement).
      const raw=rawMatrix?.length===16&&Array.from(rawMatrix).every(Number.isFinite)?Array.from(rawMatrix):null
      const corrected=raw?rotatePose(raw,prior.rotation,prior.offset):null
      const yaw=m=>Math.hypot(m[8],m[10])>=.1?Math.atan2(m[8],m[10]):NaN
      graphYaw=corrected?yaw(corrected):NaN
      const rawYaw=raw?yaw(raw):NaN
      if(!raw||!finite3(camera)||!Number.isFinite(graphYaw)||!Number.isFinite(rawYaw)||
         norm(camera.map((v,i)=>v-corrected[12+i]))>.005){
        this.interrupt()
        this.#publish({state:'waiting',blocked:true,support:0})
        return {hold:true,changed:false}
      }
      const continuous=this.#gate.observe(time,raw.slice(12,15))
      if(!continuous&&this.#gate.status.reason!=='expired')this.#graph.interrupt()
      this.#graph.observe({time,raw:raw.slice(12,15),rawYaw,position:camera,yaw:graphYaw})
      graphSegment=this.#graph.status.segments-1
      if(!continuous){
        this.#discardJointVote()
        this.#loop.interrupt()
        this.#local.interrupt()
        this.#publish({state:'waiting',blocked:true,support:0})
        return {hold:true,changed:false}
      }
      if(!gravityOK&&this.#gate.pending){this.#gate.interrupt();this.#discardJointVote()}
    }
    const safePoints=points.filter(p=>!this.isExcluded(p))
    const disputed=points.length!==safePoints.length
    // Loop closure is deliberately yaw + translation only. An unresolved
    // gravity discrepancy cannot be cured by that fit, and any changed
    // reference disables closure/learning for this capture.
    if(!gravityOK)this.#loop.interrupt()
    else {
      // Keep an excluded reference in the observed structural count, but
      // strip its appearance so it cannot disappear as a convenient outlier.
      // Returning near an older keyframe with a disputed identity therefore
      // holds the map instead of silently bypassing recognition.
      const observed=disputed?points.map(p=>this.isExcluded(p)?{...p,look:null}:p):safePoints
      const match=this.#loop.match(observed,time,camera)
      if(match.proposal){
        const p=match.proposal
        const valid=Number.isFinite(p.yaw)&&Math.abs(p.yaw)<=totalLimit.angle&&
          finite3(p.offset)&&norm(p.offset)<=totalLimit.offset&&p.support>=4
        let prospective=valid?compose({rotation:yawQuaternion(p.yaw),offset:p.offset},prior):null
        // Verify that archived identities do not overlap a known changed
        // reference, and reserve space to preserve current exclusion guards.
        const knownChanged=!Array.isArray(p.anchors)||p.anchors.length!==p.support||
          p.anchors.some(a=>!finite3(a?.xyz)||!['entrance','storefront'].includes(a.label)||this.isExcluded(a))
        const canRetire=this.#retired.length<maxRetiredGuards&&
          (!(this.#local.status.rejected||this.#local.status.suspect)||this.#retired.length<maxRetiredGuards-1)
        if(!prospective||!inBudget(prospective)||knownChanged||!canRetire){
          this.#loop.reject(p)
          this.#gate?.reject()
          this.#discardJointVote()
          this.#local.interrupt()
          this.#publish({state:'conflict',blocked:true,support:0})
          return {hold:true,changed:false}
        }
        let verifiedPlaces
        if(this.#graph){
          const alreadyPending=this.#gate.pending
          const review=this.#gate.review(p,camera,graphYaw)
          // Joint observations describe the raw physical depth hit relative to
          // the current yaw-aligned camera. They are not old projected pins.
          // Do not mix an existing tilt correction into this four-DOF graph.
          const batch=this.#joint&&!hasTilt(prior.rotation)?
            this.#joint.candidate(p,safePoints,time,camera,graphYaw,graphSegment):null
          const fail=()=>{
            this.#loop.reject(p)
            this.#gate.reject()
            this.#discardJointVote()
            this.#local.interrupt()
            this.#publish({state:'conflict',blocked:true,support:0})
            return {hold:true,changed:false}
          }
          if(this.#joint&&!batch)return fail()
          if(review.state==='pending'&&(alreadyPending||this.#graph.pin(time))){
            if(this.#joint&&!alreadyPending)this.#firstJointBatch=batch
            this.#loop.defer(p)
            this.#local.interrupt()
            this.#publish({state:'waiting',support:p.support,blocked:true,fusion:up?'imu':'visual'})
            return {hold:true,changed:false}
          }
          if(review.state!=='ready'||!this.#graph.pin(time))return fail()
          if(this.#joint){
            const batches=[this.#firstJointBatch,batch]
            const bundle=batches.every(Boolean)?this.#joint.bundle(batches,graphSegment):null
            // Every independently matched structural point of both returns
            // must participate. Do not optimize a convenient subset.
            if(!bundle||bundle.landmarks.some(l=>this.isExcluded({label:l.label,xyz:l.xyz}))||
              !batches.every(b=>b.observations.every(o=>bundle.observations.some(v=>
                v.time===o.time&&v.landmarkId===o.landmarkId))))return fail()
            const token=this.#graph.prepare(review.constraints,bundle)
            const target=review.constraints.at(-1),latest=token?.latestPose
            if(!latest||!finite3(latest.position)||!Number.isFinite(latest.yaw))return fail()
            const delta=latest.yaw-target.yaw,dyaw=Math.atan2(Math.sin(delta),Math.cos(delta))
            const shift=norm(latest.position.map((v,i)=>v-target.position[i]))
            if(shift>.08||Math.abs(dyaw)>rad(1.5))return fail()
            const r=yawQuaternion(dyaw)
            const offset=latest.position.map((v,i)=>v-rotatePoint(target.position,r)[i])
            const refined=compose({rotation:r,offset},prospective)
            // No small correction may evade the previous absolute limits.
            if(!inBudget(refined)||hasTilt(refined.rotation))return fail()
            if(!this.#joint.commitPair(batches)||!this.#graph.commit(token))return fail()
            // Keep the legacy live deadband for negligible endpoint noise.
            if(p.yaw||p.offset.some(Boolean)||shift>=.025||Math.abs(dyaw)>=rad(.2))
              prospective=refined
            this.#firstJointBatch=null
          }else if(!this.#graph.close(review.constraints))return fail()
          verifiedPlaces=review.constraints.map(c=>c.placeId)
        }
        if(!this.#loop.accept(p,verifiedPlaces)){
          this.#local.interrupt()
          this.#publish({state:'conflict',blocked:true,support:0})
          return {hold:true,changed:false}
        }
        this.#gate?.accept()
        this.#retire()
        this.#base=prospective
        this.#locked=false
        this.#publish({state:'corrected',support:p.support,blocked:false,fusion:up?'imu':'visual'})
        const changed=quaternionAngle(prior.rotation,prospective.rotation)>1e-10||
          prior.offset.some((n,i)=>Math.abs(n-prospective.offset[i])>1e-10)
        return {hold:false,changed,closedLoop:p}
      }
      if(match.hold){
        if(this.#loop.status.state==='conflict'&&this.#gate?.pending){this.#gate.reject();this.#discardJointVote()}
        this.#local.interrupt()
        this.#publish({state:this.#loop.status.state==='conflict'?'conflict':'waiting',
          support:this.#loop.status.support,blocked:true,fusion:up?'imu':'visual'})
        return {hold:true,changed:false}
      }
    }
    if(this.#gate?.pending){
      // Both region estimates must share the exact same correction frame.
      // No new semantic identities or learning while a first vote is pending.
      this.#local.interrupt()
      this.#publish({state:'waiting',blocked:true,support:0})
      return {hold:true,changed:false}
    }
    if(this.#locked){
      this.#publish({state:'conflict',blocked:true,support:0})
      return {hold:true,changed:false}
    }

    // T = L o B. The incoming inertial vector is in raw XR world space,
    // whereas the inner estimator begins from B's corrected frame.
    const baseEvidence=up?{...evidence,up:rotatePoint(up,this.#base.rotation)}:null
    // Retired exclusions do not vote again; the active estimator still
    // receives its own suspect points so its existing recovery logic works.
    const localPoints=points.filter(p=>!this.#retired.some(r=>r.isExcluded(p)))
    const result=this.#local.update(localPoints,time,baseEvidence)
    if(result.changed&&!inBudget(this.#total())){
      // The inner estimator may have just reached its own valid .6 m/10°
      // limit but crossed the total session budget. Do not publish that
      // step, or teach the newly misaligned frame. Preserve the last good
      // transform and fail closed until a verified closure or session reset.
      // A normal closure always reserves one final guard slot for this
      // emergency freeze. A full guard bank cannot unlock until clear().
      this.#retire()
      this.#base=prior
      this.#locked=true
      this.#loop.interrupt()
      this.#publish({state:'conflict',blocked:true,support:0})
      return {hold:true,changed:false}
    }
    if(!result.hold&&!result.changed&&gravityOK&&!disputed){
      // A reference may have become suspect during the just-completed
      // update. Never archive a frame containing such a changed identity.
      if(points.every(p=>!this.isExcluded(p))){
        const learned=this.#loop.learn(safePoints,time,camera)
        if(learned&&this.#graph&&this.#graph.pin(time)&&this.#graph.markPlace(learned.placeId,time)){
          const archived=this.#gate.archive(learned.placeId,time)
          if(archived&&this.#joint)this.#joint.register(learned,graphSegment)
        }
        if(this.#joint&&!hasTilt(prior.rotation)){
          const batch=this.#joint.observe(safePoints,time,camera,graphYaw,graphSegment)
          if(batch&&this.#graph.pin(time))this.#joint.commit(batch)
        }
      }else this.#loop.interrupt()
    }
    this.#publish()
    return result
  }
}
