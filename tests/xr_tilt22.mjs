// Deterministic synthetic semantic-map replay: true rigid camera trajectory,
// boxes and ray/plane depth in a fixed scene, injected *world-frame* drift.
// Inertial evidence is already timestamped/calibrated raw-world "up" input,
// NOT actual DeviceMotion events or real camera/IMU measurements.
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {resolve} from 'node:path'
import {pathToFileURL} from 'node:url'
import * as current from '../demo/semantic-map.mjs'

const frames=80,periodMs=250,warmup=16
const scenarios=['steady','pitch','roll','yaw','jointRamp','jointStep','recover','threeStable',
  'movedNoBias','movedWithBias','threeOneMoved','twoMoved','referenceDropout','occludedOne',
  'imuDropout','imuUnavailable','imuConflict','imuNoisy','nearCollinear',
  'allMovedYaw','allMovedTilt','duplicates','oneBadFrame','reset']
const rad=d=>d*Math.PI/180
const deg=r=>r*180/Math.PI
const distance=(a,b)=>Math.hypot(...a.map((x,i)=>x-b[i]))
const norm=v=>Math.hypot(...v)
const add=(a,b)=>a.map((v,i)=>v+b[i])
const unit=v=>v.map(x=>x/norm(v))
const ramp=(x,start,end)=>Math.max(0,Math.min(1,(x-start)/(end-start)))
const zero=()=>[0,0,0]
const round=x=>Number(x.toFixed(3))
const cm=m=>round(100*m)
const degree=x=>round(deg(x))
const clamp=x=>Math.max(-1,Math.min(1,x))
const basis=[[1,0,0],[0,1,0],[0,0,1]]

// Deliberately independent from estimator quaternion helpers. R=Rz Ry Rx,
// using right-handed rotations and column-major WebXR world-from-camera.
function rotate(v,[pitch,yaw,roll]){
  const [a,b,c]=v
  const x=a,y=Math.cos(pitch)*b-Math.sin(pitch)*c,z=Math.sin(pitch)*b+Math.cos(pitch)*c
  const X=Math.cos(yaw)*x+Math.sin(yaw)*z,Y=y,Z=-Math.sin(yaw)*x+Math.cos(yaw)*z
  return [Math.cos(roll)*X-Math.sin(roll)*Y,Math.sin(roll)*X+Math.cos(roll)*Y,Z]
}
function pose(time,t,angles){
  return {time,worldFromCamera:[...basis.flatMap(v=>[...rotate(v,angles),0]),...t,1],
    projection:[1.04,0,0,0,0,1.48,0,0,0,0,-50.05/49.95,-1,0,0,-5/49.95,0]}
}
function combine(raw,angles,translation){
  const m=raw.worldFromCamera
  return {time:raw.time,projection:raw.projection,
    worldFromCamera:[...basis.flatMap((_,j)=>[...rotate(m.slice(j*4,j*4+3),angles),0]),
      ...add(rotate(m.slice(12,15),angles),translation),1]}
}
function project(xyz,sample){
  const {worldFromCamera:m,projection:p}=sample
  const [x,y,z]=xyz.map((a,i)=>a-m[12+i])
  const ax=-(x*m[8]+y*m[9]+z*m[10])
  return [.5+p[0]*(x*m[0]+y*m[1]+z*m[2])/(2*ax),
    .5-p[5]*(x*m[4]+y*m[5]+z*m[6])/(2*ax),ax]
}
const template=[
  {key:'west',label:'entrance',xyz:[-1.58,.87,-3.63],width:.68,height:1.44},
  {key:'midWest',label:'storefront',xyz:[-.51,1.78,-4.43],width:.86,height:1.4},
  {key:'midEast',label:'entrance',xyz:[.7,.99,-3.22],width:.65,height:1.48},
  {key:'east',label:'storefront',xyz:[1.85,1.62,-4.17],width:.9,height:1.4},
  {key:'probe',label:'trash can',xyz:[.08,.36,-2.58],width:.48,height:.62}
]
function fixture(scenario,split,i){
  const alt=split==='alternate',phase=alt?1.73:.21,delay=alt?3:0,sign=alt?-1:1
  const start=warmup+delay,end=46+delay,time=i*periodMs
  const trueT=[.26*Math.sin(i*.121+phase),1.28+.035*Math.cos(i*.17+phase),-.11+.14*Math.sin(i*.161+phase)]
  const trueAngles=[.033*Math.cos(i*.187+phase),.072*Math.sin(i*.113+phase),.018*Math.sin(i*.131+phase)]
  const real=pose(time,trueT,trueAngles)
  let scale=ramp(i,start,end)
  if(scenario==='jointStep')scale=Number(i>=start)
  if(scenario==='recover')scale*=1-ramp(i,52,76)
  if(scenario==='reset'&&i>=58)scale=0
  let angles=zero(),translation=zero()
  const pitch=alt?-3.2:3.55,roll=alt?2.75:-3.1,yaw=alt?-2.7:3.0
  if(scenario==='pitch')angles=[rad(pitch*scale),0,0]
  if(scenario==='roll')angles=[0,0,rad(roll*scale)]
  if(scenario==='yaw')angles=[0,rad(yaw*scale),0]
  if(['jointRamp','jointStep','recover','threeStable','movedWithBias','referenceDropout','occludedOne',
      'imuDropout','imuUnavailable','imuConflict','imuNoisy','nearCollinear','duplicates','reset'].includes(scenario)){
    angles=[rad(pitch*scale),rad(yaw*scale),rad(roll*scale)]
    translation=[-.071*sign*scale,.036*scale,.084*scale]
  }
  if(scenario==='oneBadFrame'&&i===39){
    angles=[rad(2.9*sign),rad(-2.6*sign),rad(-2.2*sign)]
    translation=[.058*sign,.018,.064]
  }
  const jitter=[.0031*Math.sin(i*1.13+phase),.0026*Math.sin(i*1.49+phase),.0039*Math.cos(i*1.41+phase)]
  const jitterAngle=[.0004*Math.sin(i*1.77+phase),.00055*Math.cos(i*1.61+phase),.00045*Math.sin(i*1.37+phase)]
  const rawAngles=add(angles,jitterAngle)
  const recorded=combine(real,rawAngles,add(translation,jitter))
  // A trustworthy calibrated accelerometer direction follows the raw world
  // rotation, including pose jitter. Gyroscope quality/permission decisions
  // are represented by missing evidence, not simulated raw sensor events.
  const trueUp=rotate([0,1,0],rawAngles)
  const noise=scenario==='imuNoisy'?.019:.0028
  let up=unit(add(trueUp,[noise*Math.sin(i*1.17+phase),noise*Math.cos(i*.81+phase),
    noise*Math.cos(i*1.39+phase)]))
  if(scenario==='imuConflict'&&i>=start)
    up=rotate(up,[rad(7*sign),0,rad(-5.5*sign)])
  const imuMissing=scenario==='imuUnavailable'||(scenario==='imuDropout'&&i>=35&&i<57)
  if(!imuMissing)recorded.imu={up,time}
  const three=['threeStable','threeOneMoved','nearCollinear'].includes(scenario)
  const truth=template.filter(({key})=>!(three&&key==='east')).map(obj=>{
    let xyz=[...obj.xyz],moved=false
    // These three points occupy a nearly straight horizontal line, so a
    // full unconstrained orientation is ill-conditioned from vision alone.
    if(scenario==='nearCollinear'&&obj.key!=='probe')
      xyz=[xyz[0],1.25+(obj.key==='midWest'?.007:0),-3.85+(obj.key==='midWest'?.008:0)]
    const single=['movedNoBias','movedWithBias','threeOneMoved'].includes(scenario)
    if(i>=start&&single&&obj.key===(three?'midEast':'east')){
      xyz[0]+=.24*sign;xyz[2]-=.074;moved=true
    }
    if(i>=start&&scenario==='twoMoved'&&['west','east'].includes(obj.key)){
      xyz[0]+=.25*sign;xyz[2]-=.065;moved=true
    }
    if(obj.key!=='probe'&&scale>0&&scenario==='allMovedYaw'){
      xyz=add(rotate(xyz,[0,rad(3*sign*scale),0]),[.13*sign*scale,0,-.05*scale]);moved=true
    }
    if(obj.key!=='probe'&&scale>0&&scenario==='allMovedTilt'){
      xyz=add(rotate(xyz,[rad(3.6*sign*scale),0,rad(-2.6*sign*scale)]),
        [.055*sign*scale,.035*scale,.055*scale]);moved=true
    }
    const missing=(scenario==='referenceDropout'&&['west','east'].includes(obj.key)&&i>=35&&i<53)||
      (scenario==='occludedOne'&&obj.key==='east'&&i>=35&&i<53)
    return {...obj,xyz,moved,missing}
  })
  const detections=[],surfaces=[]
  function box(obj,dx=0,score=.94){
    const xyz=[...obj.xyz]
    xyz[0]+=dx+.0027*Math.sin(i*1.29+obj.xyz[0]+phase)
    xyz[1]+=.0034*Math.cos(i*1.47+obj.xyz[1]+phase)
    const [u,v,z]=project(xyz,real)
    const w=real.projection[0]*obj.width/(2*z),h=real.projection[5]*obj.height/(2*z)
    assert.ok(u-w/2>.002&&v-h/2>.002&&u+w/2<.998&&v+h/2<.998,
      [scenario,split,i,obj.key,u,v,z].join('/'))
    return {label:obj.label,score,box:[u-w/2,v-h/2,w,h]}
  }
  for(const obj of truth){
    if(obj.missing)continue
    const det=box(obj);detections.push(det)
    surfaces.push({box:det.box,z:obj.xyz[2]})
    if(scenario==='duplicates'&&obj.key==='east'&&i>=start&&i<62)
      detections.push(box(obj,.13*sign,i%2?.96:.84))
  }
  if(i%2)detections.reverse()
  const {worldFromCamera:m,projection:p}=real
  const sensor={width:192,height:144,getDepthInMeters(u,v){
    // Exact ray/parallel world-Z plane intersection, depth along optical
    // axis, plus bounded deterministic millimetre noise. Occlusion is
    // idealised; all surfaces remain camera-visible inside supplied boxes.
    const z=Math.max(-4.82,...surfaces.filter(({box:[l,t,w,h]})=>
      u>=l&&v>=t&&u<=l+w&&v<=t+h).map(s=>s.z))
    const rayZ=(2*u-1)*m[2]/p[0]+(1-2*v)*m[6]/p[5]-m[10]
    return (z-m[14])/rayZ+.0038*Math.cos(i*1.83+v*7+u*5+phase)
  }}
  return {truth,real,recorded,sensor,trueT,trueAngles,angles,translation,trueUp,
    reset:scenario==='reset'&&i===58,detections}
}
const sequences=['development','alternate'].flatMap(split=>scenarios.map(scenario=>({
  split,scenario,sequence:Array.from({length:frames},(_,i)=>fixture(scenario,split,i))
})))
// Hash all synthetic inputs, ground truth, IMU and base-depth lattice before
// evaluation. Higher-resolution tiles are generated by the identical ray
// function; the fixture is independent of either estimator's geometry code.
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
assert.equal(fixtureSha,'05b0cfb6fd98667395c34ffa8321263cfb564f5bd6dc2552f5febc512ebf49d2')
const versions={current}
const baseline=process.argv.slice(2).find(x=>!x.startsWith('--'))
if(baseline)versions.previous=await import(pathToFileURL(resolve(baseline,'semantic-map.mjs')))
if(process.argv.includes('--previous-only')){assert.ok(versions.previous);delete versions.current}

// Relative rotation R_m R_n^T, column-major 3x3 (independent evaluator).
const block=m=>[m[0],m[1],m[2],m[4],m[5],m[6],m[8],m[9],m[10]]
function relative(m,n){
  return Array.from({length:9},(_,j)=>{
    const row=j%3,col=Math.floor(j/3)
    return [0,1,2].reduce((s,k)=>s+m[k*3+row]*n[k*3+col],0)
  })
}
const orientation=m=>Math.acos(clamp((m[0]+m[4]+m[8]-1)/2))
function rotationVector(m){
  const angle=orientation(m)
  if(angle<1e-7)return [0,0,0]
  const scale=angle/(2*Math.sin(angle))
  return [scale*(m[5]-m[7]),scale*(m[6]-m[2]),scale*(m[1]-m[3])]
}
const identity=block(pose(0,zero(),zero()).worldFromCamera)
const rms=(a,convert)=>a.length?convert(Math.sqrt(a.reduce((x,y)=>x+y*y,0)/a.length)):null
function replay(api,sequence,scenario){
  const map=new api.SemanticMap()
  const initial=sequence[0].truth
  let hints=null,prevRotation=identity,prevPin=null,firstCorrection=null,firstRejected=null
  let probeCurrent=0,probeWithin12=0,probeNoPin=0,probeChanges=0,extraFrames=0
  let stationaryRefCurrent=0,stationaryRefWithin12=0,stationaryRefSupplied=0,missingCurrent=0,unsafeRepeated=0
  let correctionFrames=0,falseCorrectionFrames=0,worsePoseFrames=0,worseOrientationFrames=0
  let blockedFrames=0,rejectedFrames=0,maxRejected=0,maxSuspect=0,falseRejectedFrames=0
  let flaggedTrueFrames=0,flaggedWrongFrames=0,flaggedCurrentFrames=0
  let imuEvidenceFrames=0,maxAngle=0,maxStep=0,maxOffset=0,maxOffsetStep=0,resetBefore=null
  let lastOffset=zero()
  const errors=[[],[],[]],posErrors=[],orientationErrors=[],rawOrientationErrors=[],rawPosErrors=[],probeErrors=[],shownProbeErrors=[]
  const gravityErrors=[],turnSeries=[],translationSeries=[]
  for(const [i,f] of sequence.entries()){
    const {truth,real,recorded,sensor,detections,reset,trueT,angles}=f
    if(reset){map.clear();hints=null;prevPin=null;prevRotation=identity;lastOffset=zero()}
    const before=map.correctedPose?.(recorded)??recorded
    if(reset)resetBefore={
      angleDeg:degree(orientation(relative(block(before.worldFromCamera),block(recorded.worldFromCamera)))),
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
    const raw=recorded.worldFromCamera,m=corrected.worldFromCamera,truthRotation=block(real.worldFromCamera)
    const applied=relative(block(m),block(raw)),angle=orientation(applied)
    const offset=status.offset??zero()
    assert.equal(corrected.time,recorded.time)
    assert.deepEqual(corrected.projection,recorded.projection)
    assert.ok(m.every(Number.isFinite))
    assert.equal(pins.length,new Set(pins.map(p=>p.number)).size)
    assert.equal(updates.length,pins.filter(p=>p.current).length)
    assert.ok(updates.every(p=>p.seen===recorded.time))
    if(reset)assert.deepEqual(resetBefore,{angleDeg:0,translationCm:0,rejected:0})
    maxAngle=Math.max(maxAngle,angle)
    maxStep=Math.max(maxStep,orientation(relative(applied,prevRotation)))
    maxOffset=Math.max(maxOffset,norm(offset))
    maxOffsetStep=Math.max(maxOffsetStep,distance(offset,lastOffset))
    if(angle>=rad(.5)&&firstCorrection===null)firstCorrection=i
    prevRotation=applied;lastOffset=[...offset]
    turnSeries.push(applied);translationSeries.push([...offset])
    if(i<warmup)continue
    const error=relative(block(m),truthRotation),rawError=relative(block(raw),truthRotation),v=rotationVector(error)
    errors.forEach((arr,j)=>arr.push(v[j]))
    const pErr=distance(m.slice(12,15),trueT),oErr=orientation(error)
    posErrors.push(pErr);orientationErrors.push(oErr)
    rawOrientationErrors.push(orientation(rawError));rawPosErrors.push(distance(raw.slice(12,15),trueT))
    if(recorded.imu){
      imuEvidenceFrames++
      const up=recorded.imu.up
      gravityErrors.push(Math.acos(clamp(applied[1]*up[0]+applied[4]*up[1]+applied[7]*up[2])))
    }
    if(angle>=rad(.5))correctionFrames++
    if(norm(angles)<.0001&&angle>rad(.5))falseCorrectionFrames++
    if(pErr-distance(raw.slice(12,15),trueT)>.05)worsePoseFrames++
    if(oErr-orientation(rawError)>rad(.5))worseOrientationFrames++
    if(status.blocked)blockedFrames++
    const rejected=status.rejected??0,suspect=status.suspect??0
    if(rejected>0){
      rejectedFrames++
      if(firstRejected===null)firstRejected=i
      if(!truth.some(p=>p.moved))falseRejectedFrames++
    }
    maxRejected=Math.max(maxRejected,rejected);maxSuspect=Math.max(maxSuspect,suspect)
    if(pins.length>truth.length)extraFrames++
    let flaggedTrue=false,flaggedWrong=false,flaggedCurrent=false
    for(const pin of pins.filter(p=>p.referenceChanged)){
      const candidates=initial.filter(t=>t.key!=='probe'&&t.label===pin.label&&distance(t.xyz,pin.xyz)<.18)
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
        const err=distance(p.xyz,t.xyz);shownProbeErrors.push(err)
        if(p.current){
          probeCurrent++;probeErrors.push(err)
          if(err<=.12)probeWithin12++
          if(prevPin!==null&&prevPin!==p.number)probeChanges++
          prevPin=p.number
        }
      }else if(!t.moved){
        stationaryRefSupplied++
        if(p?.current&&distance(p.xyz,t.xyz)<.45){
          stationaryRefCurrent++
          if(distance(p.xyz,t.xyz)<=.12)stationaryRefWithin12++
        }
      }
    }
    for(const pin of pins)if(pin.repeated&&!pin.current)unsafeRepeated++
  }
  const range=scenario==='imuDropout'?[35,57]:['referenceDropout','occludedOne'].includes(scenario)?[35,53]:null
  const dropChange=range?degree(Math.max(...turnSeries.slice(...range).map(v=>
    orientation(relative(v,turnSeries[range[0]-1]))))):null
  const dropTranslationChange=range?cm(Math.max(...translationSeries.slice(...range).map(v=>
    distance(v,translationSeries[range[0]-1])))):null
  assert.equal(unsafeRepeated,0)
  assert.equal(flaggedCurrentFrames,0)
  return {frames:sequence.length,evaluatedFrames:sequence.length-warmup,
    orientationRmseDeg:rms(orientationErrors,degree),axisErrorRmseDeg:errors.map(a=>rms(a,degree)),
    rawOrientationRmseDeg:rms(rawOrientationErrors,degree),poseRmseCm:rms(posErrors,cm),
    rawPoseRmseCm:rms(rawPosErrors,cm),gravityResidualRmseDeg:rms(gravityErrors,degree),imuEvidenceFrames,
    maxCorrectionDeg:degree(maxAngle),maxCorrectionStepDeg:degree(maxStep),
    maxAbsoluteTranslationCm:cm(maxOffset),maxTranslationStepCm:cm(maxOffsetStep),firstCorrection,correctionFrames,
    probeRmseCm:rms(probeErrors,cm),shownProbeRmseCm:rms(shownProbeErrors,cm),
    probeCurrent,probeWithin12,probeNoPin,probeChanges,extraFrames,
    stationaryRefCurrent,stationaryRefWithin12,stationaryRefSupplied,missingCurrent,unsafeRepeated,
    blockedFrames,rejectedFrames,maxRejected,maxSuspect,falseRejectedFrames,firstRejected,
    flaggedTrueFrames,flaggedWrongFrames,flaggedCurrentFrames,
    falseCorrectionFrames,worsePoseFrames,worseOrientationFrames,dropChangeDeg:dropChange,
    dropTranslationChangeCm:dropTranslationChange,resetBefore}
}
const results={}
for(const {split,scenario,sequence} of sequences){
  const row=(results[split]??={})[scenario]={}
  for(const [version,api] of Object.entries(versions))row[version]=replay(api,sequence,scenario)
}
console.log(JSON.stringify({fixtureSha,periodMs,warmup,results},null,2))
// Broad bounds frozen with fixtures before inspecting new algorithm outputs.
// Weak, conflicting, or absent evidence is deliberately evaluated separately.
if(versions.current&&!process.argv.includes('--report-only'))for(const rows of Object.values(results)){
  const get=name=>rows[name].current
  for(const row of Object.values(rows)){
    const x=row.current
    assert.ok(x.maxCorrectionDeg<=10.01)
    assert.ok(x.maxCorrectionStepDeg<=3.01)
    assert.ok(x.maxAbsoluteTranslationCm<=60.01)
    assert.ok(x.maxTranslationStepCm<=15.01)
    assert.equal(x.flaggedWrongFrames,0)
    assert.equal(x.falseRejectedFrames,0)
  }
  for(const name of ['pitch','roll','yaw','jointRamp','jointStep','recover','threeStable','occludedOne',
    'movedWithBias','duplicates','reset']){
    assert.ok(get(name).orientationRmseDeg<1.4,name)
    assert.ok(get(name).poseRmseCm<9,name)
    assert.ok(get(name).probeWithin12>=42,name)
  }
  for(const name of ['steady','threeOneMoved','twoMoved','oneBadFrame']){
    assert.ok(get(name).maxCorrectionDeg<.8,name)
    assert.equal(get(name).maxRejected,0,name)
  }
  for(const name of ['movedNoBias','movedWithBias']){
    assert.equal(get(name).maxRejected,1,name)
    assert.ok(get(name).flaggedTrueFrames>=35,name)
  }
  assert.equal(get('referenceDropout').dropChangeDeg,0)
  assert.equal(get('referenceDropout').dropTranslationChangeCm,0)
  assert.deepEqual(get('reset').resetBefore,{angleDeg:0,translationCm:0,rejected:0})
}
