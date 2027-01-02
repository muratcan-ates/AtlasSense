// Deterministic replay of synthetic object centres, depth and reported WebXR
// poses. No camera pixels, detector, live sensor or learned model are involved.
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {resolve} from 'node:path'
import {pathToFileURL} from 'node:url'
import * as current from '../demo/semantic-map.mjs'

const frames=80,periodMs=250,warmup=16
const scenarios=['steady','yawPositive','yawNegative','jointRamp','jointStep','recover',
  'threeStable','movedNoBias','movedWithBias','threeOneMoved','twoMoved','dropout',
  'occludedOne','pitch','duplicates','allMoved','oneBadFrame','reset']
const rad=d=>d*Math.PI/180
const deg=r=>r*180/Math.PI
const distance=(a,b)=>Math.hypot(...a.map((x,i)=>x-b[i]))
const norm=v=>Math.hypot(...v)
const add=(a,b)=>a.map((v,i)=>v+b[i])
const rotate=(v,h)=>[Math.cos(h)*v[0]+Math.sin(h)*v[2],v[1],-Math.sin(h)*v[0]+Math.cos(h)*v[2]]
const ramp=(x,start,end)=>Math.max(0,Math.min(1,(x-start)/(end-start)))
const zero=()=>[0,0,0]
const round=x=>Number(x.toFixed(3))
const cm=m=>round(100*m)
const degree=x=>round(deg(x))
const angleDifference=(a,b)=>Math.atan2(Math.sin(a-b),Math.cos(a-b))

// Positive yaw follows the right-hand rule around +Y. Camera looks down -Z.
// Pitch is a right-hand rotation around the camera's local X axis.
function pose(time,t,h,pitch){
  const c=Math.cos(h),s=Math.sin(h),cp=Math.cos(pitch),sp=Math.sin(pitch)
  return {time,worldFromCamera:[c,0,-s,0,s*sp,cp,c*sp,0,s*cp,-sp,c*cp,0,...t,1],
    projection:[1.08,0,0,0,0,1.54,0,0,0,0,-50.05/49.95,-1,0,0,-5/49.95,0]}
}
function project(xyz,sample){
  const {worldFromCamera:m,projection:p}=sample
  const [x,y,z]=xyz.map((a,i)=>a-m[12+i])
  const ax=-(x*m[8]+y*m[9]+z*m[10])
  return [.5+p[0]*(x*m[0]+y*m[1]+z*m[2])/(2*ax),
    .5-p[5]*(x*m[4]+y*m[5]+z*m[6])/(2*ax),ax]
}
const template=[
  {key:'west',label:'entrance',xyz:[-1.65,1.07,-3.68],width:.66,height:1.5},
  {key:'midWest',label:'storefront',xyz:[-.52,1.28,-4.12],width:.86,height:1.48},
  {key:'midEast',label:'entrance',xyz:[.64,1.05,-3.72],width:.64,height:1.5},
  {key:'east',label:'storefront',xyz:[1.73,1.38,-4.18],width:.86,height:1.42},
  {key:'probe',label:'trash can',xyz:[.08,.39,-2.66],width:.48,height:.64}
]
function fixture(scenario,split,i){
  const alt=split==='alternate',phase=alt?1.47:0,phaseDelay=alt?3:0
  const start=warmup+phaseDelay,end=46+phaseDelay
  const sign=alt?-1:1
  const time=i*periodMs
  const trueT=[.32*Math.sin(i*.126+phase),1.29+.022*Math.cos(i*.19+phase),-.1+.12*Math.sin(i*.174+phase)]
  const trueYaw=.08*Math.sin(i*.114+phase)
  const truePitch=.024*Math.cos(i*.197+phase)
  const real=pose(time,trueT,trueYaw,truePitch)
  let yawBias=0,pitchBias=0,translation=zero()
  let scale=ramp(i,start,end)
  if(scenario==='jointStep')scale=Number(i>=start)
  if(scenario==='recover')scale*=1-ramp(i,52,76)
  if(scenario==='reset'&&i>=58)scale=0
  if(['yawPositive','yawNegative','jointRamp','jointStep','recover','threeStable','movedWithBias',
    'dropout','occludedOne','duplicates','reset'].includes(scenario)){
    const yawMagnitude=alt?2.65:3.2
    yawBias=rad(yawMagnitude*scale*(scenario==='yawPositive'?1:scenario==='yawNegative'?-1:sign))
  }
  if(['jointRamp','jointStep','recover','movedWithBias','dropout','occludedOne','duplicates','reset'].includes(scenario))
    translation=[-.085*sign*scale,.035*scale,.105*scale]
  if(scenario==='pitch')pitchBias=rad((alt?-3.1:2.85)*scale)
  if(scenario==='oneBadFrame'&&i===39){
    yawBias=rad(3.6*sign)
    translation=[.075*sign,.022,.07]
  }
  const jitter=[.0038*Math.sin(i*1.12+phase),.0021*Math.sin(i*1.49+phase),.0036*Math.cos(i*1.38+phase)]
  // Model a rigid drift of the reported local map frame, not a movement of
  // the real phone. Tilt is intentionally injected as a distinct error.
  const recorded=pose(time,add(add(rotate(trueT,yawBias),translation),jitter),
    trueYaw+yawBias+.00065*Math.sin(i*1.64+phase),truePitch+pitchBias)
  const three=scenario==='threeStable'||scenario==='threeOneMoved'
  const truth=template.filter(({key})=>!(three&&key==='east')).map(obj=>{
    let xyz=[...obj.xyz]
    let moved=false
    const single=scenario==='movedNoBias'||scenario==='movedWithBias'||scenario==='threeOneMoved'
    if(i>=start&&single&&obj.key===(three?'midEast':'east')){
      xyz[0]+=.25*sign
      xyz[2]-=.065
      moved=true
    }
    if(scenario==='twoMoved'&&i>=start&&['west','east'].includes(obj.key)){
      xyz[0]+=.23*sign
      xyz[2]-=.085
      moved=true
    }
    if(scenario==='allMoved'&&obj.key!=='probe'&&scale>0){
      xyz=add(rotate(xyz,rad(3*sign*scale)),[.14*sign*scale,0,-.04*scale])
      moved=true
    }
    const missing=scenario==='dropout'&&['west','east'].includes(obj.key)&&i>=35&&i<53||
      scenario==='occludedOne'&&obj.key==='east'&&i>=35&&i<53
    return {...obj,xyz,moved,missing}
  })
  const detections=[],surfaces=[]
  function box(obj,dx=0,score=.94){
    const xyz=[...obj.xyz]
    xyz[0]+=dx+.003*Math.sin(i*1.31+obj.xyz[0]+phase)
    xyz[1]+=.003*Math.cos(i*1.49+obj.xyz[1]+phase)
    const [u,v,z]=project(xyz,real)
    const w=real.projection[0]*obj.width/(2*z),h=real.projection[5]*obj.height/(2*z)
    assert.ok(u-w/2>.002&&v-h/2>.002&&u+w/2<.998&&v+h/2<.998,
      [scenario,split,i,obj.key,u,v,z].join('/'))
    return {label:obj.label,score,box:[u-w/2,v-h/2,w,h]}
  }
  for(const obj of truth){
    if(obj.missing)continue
    const det=box(obj)
    detections.push(det)
    surfaces.push({box:det.box,z:obj.xyz[2]})
    if(scenario==='duplicates'&&obj.key==='east'&&i>=start&&i<62)
      detections.push(box(obj,.13*sign,i%2?.96:.84))
  }
  if(i%2)detections.reverse()
  const {worldFromCamera:m,projection:p}=real
  const sensor={width:192,height:144,getDepthInMeters(u,v){
    // Parallel world-Z planes under axis-depth rays. Nearest visible
    // box region wins. Occlusion is deliberately idealised.
    const z=Math.max(-4.48,...surfaces.filter(({box:[l,t,w,h]})=>
      u>=l&&v>=t&&u<=l+w&&v<=t+h).map(s=>s.z))
    const rayZ=(2*u-1)*m[2]/p[0]+(1-2*v)*m[6]/p[5]-m[10]
    return (z-m[14])/rayZ+.0035*Math.cos(i*1.81+v*7+u*5+phase)
  }}
  return {truth,real,recorded,sensor,trueT,trueYaw,truePitch,yawBias,pitchBias,translation,
    reset:scenario==='reset'&&i===58,detections}
}
const sequences=['development','alternate'].flatMap(split=>scenarios.map(scenario=>({
  split,scenario,sequence:Array.from({length:frames},(_,i)=>fixture(scenario,split,i))
})))
// Freeze every pose, truth, detection and base depth sample before comparing
// tracker output. Runtime tile measurements use the same analytic ray function.
const digest=createHash('sha256')
for(const {split,scenario,sequence} of sequences){
  digest.update(JSON.stringify([split,scenario]))
  for(const {sensor,...f} of sequence){
    digest.update(JSON.stringify(f))
    digest.update(JSON.stringify(Array.from({length:48*48},(_,i)=>
      sensor.getDepthInMeters((i%48+.5)/48,(Math.floor(i/48)+.5)/48))))
  }
}
const fixtureSha=digest.digest('hex')
if(process.argv.includes('--fixture')){console.log(fixtureSha);process.exit(0)}
assert.equal(fixtureSha,'43a647eed579dd8fdee42999c6fd26d3e8be107096285e0f3deaa17512969859')
const versions={current}
const baseline=process.argv.slice(2).find(x=>!x.startsWith('--'))
if(baseline)versions.previous=await import(pathToFileURL(resolve(baseline,'semantic-map.mjs')))
if(process.argv.includes('--previous-only')){assert.ok(versions.previous);delete versions.current}

const yaw=m=>Math.atan2(m[8],m[10])
const pitch=m=>Math.asin(Math.max(-1,Math.min(1,-m[9])))
function orientation(m,n){
  const trace=[0,1,2,4,5,6,8,9,10].reduce((acc,j)=>acc+m[j]*n[j],0)
  return Math.acos(Math.max(-1,Math.min(1,(trace-1)/2)))
}
const rms=(a,convert)=>a.length?convert(Math.sqrt(a.reduce((x,y)=>x+y*y,0)/a.length)):null
function replay(api,sequence,scenario){
  const map=new api.SemanticMap()
  let hints=null,prevApplied=0,prevPin=null,firstTurn=null,firstRejected=null
  let probeCurrent=0,probeWithin12=0,probeNoPin=0,probeChanges=0,extraFrames=0
  let referenceCurrent=0,referenceWithin12=0,referenceSupplied=0,missingCurrent=0,unsafeRepeated=0
  let correctionFrames=0,falseYawFrames=0,worsePoseFrames=0,worseOrientationFrames=0
  let blockedFrames=0,rejectedFrames=0,maxRejected=0,maxSuspect=0,falseRejectedFrames=0
  let flaggedTrueFrames=0,flaggedWrongFrames=0,flaggedCurrentFrames=0
  let maxYaw=0,maxStep=0,maxOffset=0,resetBefore=null,dropChange=null,dropTranslationChange=null
  const yawErrors=[],posErrors=[],orientationErrors=[],pitchErrors=[],probeErrors=[],shownProbeErrors=[]
  const turnSeries=[],translationSeries=[]
  for(const [i,f] of sequence.entries()){
    const {truth,real,recorded,sensor,detections,reset,trueT,trueYaw,truePitch,yawBias}=f
    if(reset){map.clear();hints=null;prevPin=null;prevApplied=0}
    const before=map.correctedPose?.(recorded)??recorded
    if(reset)resetBefore={
      angleDeg:degree(orientation(before.worldFromCamera,recorded.worldFromCamera)),
      translationCm:cm(distance(before.worldFromCamera.slice(12,15),recorded.worldFromCamera.slice(12,15))),
      rejected:map.correction?.rejected??0
    }
    const token=api.snapshotDepth(recorded,sensor,hints)
    assert.ok(token)
    hints=api.depthHints(token,detections.map(d=>({...d,u:d.box[0]+d.box[2]/2,v:d.box[1]+d.box[3]/2})))
    const now=recorded.time+30
    const updates=map.ingest(token,detections,now),pins=map.visible(now)
    const status=map.correction??{}
    const corrected=map.correctedPose?.(recorded)??recorded
    const raw=recorded.worldFromCamera,m=corrected.worldFromCamera
    const applied=angleDifference(yaw(m),yaw(raw))
    const offset=status.offset??zero()
    assert.equal(corrected.time,recorded.time)
    assert.deepEqual(corrected.projection,recorded.projection)
    assert.ok(m.every(Number.isFinite))
    assert.equal(pins.length,new Set(pins.map(p=>p.number)).size)
    assert.equal(updates.length,pins.filter(p=>p.current).length)
    assert.ok(updates.every(p=>p.seen===recorded.time))
    if(reset)assert.deepEqual(resetBefore,{angleDeg:0,translationCm:0,rejected:0})
    maxYaw=Math.max(maxYaw,Math.abs(applied))
    maxStep=Math.max(maxStep,Math.abs(angleDifference(applied,prevApplied)))
    maxOffset=Math.max(maxOffset,norm(offset))
    if(Math.abs(applied)>=rad(.5)&&firstTurn===null)firstTurn=i
    prevApplied=applied
    turnSeries.push(applied);translationSeries.push([...offset])
    if(i<warmup)continue
    const yErr=Math.abs(angleDifference(yaw(m),trueYaw))
    const rawYawErr=Math.abs(angleDifference(yaw(raw),trueYaw))
    const pErr=distance(m.slice(12,15),trueT)
    const oErr=orientation(m,real.worldFromCamera)
    yawErrors.push(yErr);posErrors.push(pErr);orientationErrors.push(oErr)
    pitchErrors.push(Math.abs(angleDifference(pitch(m),truePitch)))
    if(Math.abs(applied)>=rad(.5))correctionFrames++
    if(Math.abs(yawBias)<.0001&&Math.abs(applied)>rad(.5))falseYawFrames++
    if(pErr-distance(raw.slice(12,15),trueT)>.05)worsePoseFrames++
    if(yErr-rawYawErr>rad(.5))worseOrientationFrames++
    if(status.blocked)blockedFrames++
    const rejected=status.rejected??0,suspect=status.suspect??0
    if(rejected>0){
      rejectedFrames++
      if(firstRejected===null)firstRejected=i
      if(!truth.some(p=>p.moved))falseRejectedFrames++
    }
    maxRejected=Math.max(maxRejected,rejected)
    maxSuspect=Math.max(maxSuspect,suspect)
    if(pins.length>truth.length)extraFrames++
    let flaggedTrue=false,flaggedWrong=false,flaggedCurrent=false
    // A quarantined reference should be flagged at its last trusted position,
    // not shown as current or approved. Distinguish true from wrong identities.
    for(const pin of pins.filter(p=>p.referenceChanged)){
      const candidates=template.filter(t=>t.key!=='probe'&&t.label===pin.label&&
        distance(t.xyz,pin.xyz)<.18)
      if(candidates.length===1&&truth.some(t=>t.key===candidates[0].key&&t.moved))flaggedTrue=true
      else flaggedWrong=true
      if(pin.current||pin.repeated)flaggedCurrent=true
    }
    if(flaggedTrue)flaggedTrueFrames++
    if(flaggedWrong)flaggedWrongFrames++
    if(flaggedCurrent)flaggedCurrentFrames++
    for(const t of truth){
      const hits=pins.filter(p=>p.label===t.label).sort((a,b)=>distance(a.xyz,t.xyz)-distance(b.xyz,t.xyz))
      const p=hits[0]
      if(t.missing){
        if(hits.some(p=>p.current&&distance(p.xyz,t.xyz)<.12))missingCurrent++
        continue
      }
      if(t.key==='probe'){
        if(!p){probeNoPin++;continue}
        const error=distance(p.xyz,t.xyz)
        shownProbeErrors.push(error)
        if(p.current){
          probeCurrent++;probeErrors.push(error)
          if(error<=.12)probeWithin12++
          if(prevPin!==null&&prevPin!==p.number)probeChanges++
          prevPin=p.number
        }
      }else if(!t.moved){
        referenceSupplied++
        if(p?.current&&distance(p.xyz,t.xyz)<.45){
          referenceCurrent++
          if(distance(p.xyz,t.xyz)<=.12)referenceWithin12++
        }
      }
    }
    for(const p of pins)if(p.repeated&&!p.current)unsafeRepeated++
  }
  if(scenario==='dropout'||scenario==='occludedOne'){
    dropChange=degree(Math.max(...turnSeries.slice(35,53).map(v=>Math.abs(angleDifference(v,turnSeries[34])))))
    dropTranslationChange=cm(Math.max(...translationSeries.slice(35,53).map(v=>distance(v,translationSeries[34]))))
  }
  assert.equal(unsafeRepeated,0)
  assert.equal(flaggedCurrentFrames,0)
  return {frames:sequence.length,evaluatedFrames:sequence.length-warmup,
    yawRmseDeg:rms(yawErrors,degree),orientationRmseDeg:rms(orientationErrors,degree),
    pitchRmseDeg:rms(pitchErrors,degree),poseRmseCm:rms(posErrors,cm),
    maxCorrectionDeg:degree(maxYaw),maxCorrectionStepDeg:degree(maxStep),
    maxAbsoluteTranslationCm:cm(maxOffset),firstTurn,correctionFrames,
    probeRmseCm:rms(probeErrors,cm),shownProbeRmseCm:rms(shownProbeErrors,cm),
    probeCurrent,probeWithin12,probeNoPin,probeChanges,extraFrames,
    stationaryRefCurrent:referenceCurrent,stationaryRefWithin12:referenceWithin12,
    stationaryRefSupplied:referenceSupplied,missingCurrent,unsafeRepeated,
    blockedFrames,rejectedFrames,maxRejected,maxSuspect,falseRejectedFrames,firstRejected,
    flaggedTrueFrames,flaggedWrongFrames,flaggedCurrentFrames,
    falseYawFrames,worsePoseFrames,worseOrientationFrames,dropChangeDeg:dropChange,
    dropTranslationChangeCm:dropTranslationChange,resetBefore}
}
const results={}
for(const {split,scenario,sequence} of sequences){
  const row=(results[split]??={})[scenario]={}
  for(const [version,api] of Object.entries(versions))row[version]=replay(api,sequence,scenario)
}
// Broad, scenario-independent acceptance bounds. Do not make the exact
// decimals a pass criterion: these are idealised trajectories, not field
// accuracy requirements. Keep the fundamentally ambiguous cases reported.
if(versions.current)for(const rows of Object.values(results)){
  const get=name=>rows[name].current
  for(const row of Object.values(rows)){
    const x=row.current
    assert.ok(x.maxCorrectionDeg<=10.001)
    assert.ok(x.maxCorrectionStepDeg<=3.001)
    assert.ok(x.maxAbsoluteTranslationCm<=60.001)
    assert.equal(x.flaggedWrongFrames,0)
    assert.equal(x.falseRejectedFrames,0)
    assert.equal(x.extraFrames,0)
  }
  for(const name of ['yawPositive','yawNegative','jointRamp','jointStep','recover',
    'threeStable','occludedOne','movedWithBias','duplicates','reset']){
    assert.ok(get(name).yawRmseDeg<.85,name)
    assert.ok(get(name).poseRmseCm<6,name)
    assert.ok(get(name).probeWithin12>=50,name)
  }
  for(const name of ['steady','threeOneMoved','twoMoved','oneBadFrame']){
    assert.ok(get(name).maxCorrectionDeg<.6,name)
    assert.equal(get(name).maxRejected,0,name)
  }
  for(const name of ['movedNoBias','movedWithBias']){
    assert.equal(get(name).maxRejected,1,name)
    assert.ok(get(name).flaggedTrueFrames>=40,name)
    assert.ok(get(name).probeWithin12>=50,name)
  }
  for(const name of ['threeOneMoved','twoMoved'])assert.ok(get(name).blockedFrames>=40,name)
  assert.equal(get('dropout').dropChangeDeg,0)
  assert.equal(get('dropout').dropTranslationChangeCm,0)
  assert.deepEqual(get('reset').resetBefore,{angleDeg:0,translationCm:0,rejected:0})
}
console.log(JSON.stringify({fixtureSha,periodMs,warmup,results},null,2))
