// Independent synthetic WebXR translation-drift fixture. Run from the root:
// node tests/xr_drift20.mjs /tmp/as20/base/demo
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {resolve} from 'node:path'
import {pathToFileURL} from 'node:url'
import * as current from '../demo/semantic-map.mjs'

const frames=80,periodMs=250,warmup=16
const scenarios=['steady','ramp','step','diagonal','recover','dropout','single','coincident',
  'moved','outlier','oneBadFrame','duplicates','partial','reset','expired','yaw','movingTogether']
const versions={current}
if(process.argv[2])versions.previous=await import(pathToFileURL(resolve(process.argv[2],'semantic-map.mjs')))

const d=(a,b)=>Math.hypot(...a.map((x,i)=>x-b[i]))
const norm=v=>Math.hypot(...v)
const cm=m=>Number((100*m).toFixed(3))
const zero=()=>[0,0,0]
const ramp=(x,start,end)=>Math.max(0,Math.min(1,(x-start)/(end-start)))
const pose=(time,t,angle)=>{
  const c=Math.cos(angle),s=Math.sin(angle)
  return {time,worldFromCamera:[c,0,s,0,0,1,0,0,-s,0,c,0,...t,1],
    projection:[1.54/1.65,0,0,0,0,1.54,0,0,0,0,-50.05/49.95,-1,0,0,-5/49.95,0]}
}
const project=(xyz,sample)=>{
  const {worldFromCamera:m,projection:p}=sample
  const [x,y,z]=xyz.map((a,i)=>a-m[12+i])
  const axial=-(x*m[8]+z*m[10])
  return [.5+p[0]*(x*m[0]+z*m[2])/(2*axial),.5-p[5]*y/(2*axial),axial]
}
const template={
  west:{label:'entrance',xyz:[-1.6,1.04,-3.9],width:.93,height:1.95},
  east:{label:'storefront',xyz:[1.55,1.35,-3.9],width:1.76,height:2.1},
  extra:{label:'entrance',xyz:[.18,1.04,-3.9],width:.85,height:1.8},
  probe:{label:'trash can',xyz:[-.1,.38,-2.8],width:.52,height:.74}
}
function fixture(scenario,split,i){
  const holdout=split==='alternate'
  const phase=holdout?1.32:0,shift=holdout?2:0
  const t=i*periodMs
  const trueT=[.38*Math.sin(i*.115+phase),1.27+.027*Math.sin(i*.25+phase),-.13+.12*Math.cos(i*.17+phase)]
  const trueYaw=.08*Math.sin(i*.128+phase)
  const real=pose(t,trueT,trueYaw)
  const start=warmup+shift,end=46+shift
  let bias=zero(),scale=ramp(i,start,end)*(holdout?.86:1)
  if(['ramp','reset','duplicates','single','coincident','partial','dropout','outlier','expired'].includes(scenario))
    bias=[(holdout?-.24:.27)*scale,0,0]
  if(scenario==='step' && i>=start)bias=[holdout?-.23:.23,.0,.0]
  if(scenario==='diagonal')bias=[(holdout?-.21:.24)*scale,(holdout?-.085:.1)*scale,-.18*scale]
  if(scenario==='recover'){
    scale*=1-ramp(i,50,75)
    bias=[(holdout?-.24:.27)*scale,0,-.1*scale]
  }
  if(scenario==='oneBadFrame' && i===40)bias=[.24,0,0]
  if(scenario==='reset' && i>=52)bias=[0,0,0]
  const jitter=[.004*Math.sin(i*1.2+phase),.002*Math.cos(i*1.7+phase),.004*Math.sin(i*1.4+phase)]
  const recorded=pose(t,trueT.map((v,j)=>v+bias[j]+jitter[j]),trueYaw+(scenario==='yaw'?.05*scale:0))
  const objects=['west','east','probe']
  if(scenario==='single')objects.splice(1,1)
  if(scenario==='outlier')objects.splice(2,0,'extra')
  const truth=objects.map(key=>{
    const obj=template[key],xyz=[...obj.xyz]
    if(scenario==='coincident' && key==='east'){xyz[0]=-1.4;xyz[1]=1.24}
    if((scenario==='moved'||scenario==='outlier') && key==='east' && i>=start)xyz[0]+=.3
    if(scenario==='movingTogether' && key!=='probe' && i>=start)xyz[0]+=.27*scale
    const missing=scenario==='dropout'&&key!=='probe'&&i>=37&&i<52 ||
      scenario==='expired'&&key!=='probe'&&i>=start&&i<112 ||
      scenario==='partial'&&key==='east'&&i>=start
    return {...obj,key,xyz,missing}
  })
  const detections=[],surfaces=[]
  function box(obj,shift=0,score=.9){
    const xyz=[...obj.xyz]
    xyz[0]+=shift+.004*Math.sin(i*1.41+obj.xyz[0]+phase)
    xyz[1]+=.004*Math.sin(i*1.31+obj.xyz[1]+phase)
    const [u,v,depth]=project(xyz,real)
    const w=real.projection[0]*obj.width/(2*depth),h=real.projection[5]*obj.height/(2*depth)
    assert.ok(u-w/2>.002 && v-h/2>.002 && u+w/2<.998 && v+h/2<.998)
    const b=[u-w/2,v-h/2,w,h]
    return {label:obj.label,score,box:b}
  }
  for(const obj of truth){
    if(obj.missing){
      if(scenario==='partial'){
        // Detector returns an edge-clipped label. No complete object centre
        // can be inferred from this decoy's image box.
        detections.push({label:obj.label,score:.94,box:[.82,.27,.18,.44]})
      }
      continue
    }
    const det=box(obj)
    detections.push(det)
    surfaces.push({box:det.box,z:obj.xyz[2]})
    if(scenario==='duplicates' && obj.key==='east' && i>=start && i<60){
      detections.push(box(obj,.15,i%2?.96:.84))
    }
  }
  if(i%2)detections.reverse()
  const {worldFromCamera:m,projection:p}=real
  const sensor={width:192,height:144,getDepthInMeters(u,v){
    const z=Math.max(-3.9,...surfaces.filter(({box:[l,t,w,h]})=>
      u>=l && v>=t && u<=l+w && v<=t+h).map(s=>s.z))
    return (m[14]-z)/(m[10]-(2*u-1)*m[2]/p[0])+.004*Math.sin(i*1.72+v*8+u*3+phase)
  }}
  // Frozen test reset includes a late result from before clear; replay
  // checks clear independently without assuming cross-generation tokens
  // in the pure map API. The asynchronous caller owns that fence.
  return {truth,recorded,sensor,trueT,bias,reset:scenario==='reset'&&i===52,detections}
}
const seq=(scenario,split)=>Array.from({length:scenario==='expired'?132:frames},(_,i)=>fixture(scenario,split,i))
const sequences=['development','alternate'].flatMap(split=>
  scenarios.map(scenario=>({split,scenario,sequence:seq(scenario,split)})))
// A hash pins all input poses, truths, boxes and sample values at the base
// grid cells for reproducibility. No output or tracker state enters this.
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
assert.equal(fixtureSha,'fc8e5580b96bc7568cfaf502db31fbc2d0485b976678d955f6b89ed4df7cf12b')

function replay(api,sequence,scenario){
  const map=new api.SemanticMap()
  let hints=null,previousOffset=zero(),peakCorrection=0,steps=0,firstCorrection=null
  let probeCurrent=0,probeWithin12=0,probeNoPin=0,extraFrames=0,near12=0,supplied=0
  let freshProbeChanges=0,previousProbe=null,missingAnchorUpdates=0,unsafeRepeated=0,resetOffset=null
  let cleanCorrectionFrames=0,incorrectCorrectionFrames=0
  const poseErrors=[],biasedErrors=[],probeErrors=[],shownErrors=[],offsetDeltas=[],offsets=[]
  for(const [i,f] of sequence.entries()){
    const {truth,recorded,sensor,detections,trueT,bias,reset}=f
    if(reset){map.clear();hints=null;previousProbe=null;previousOffset=zero()}
    const before=map.correctedPose?.(recorded)??recorded
    if(reset)resetOffset=cm(d(before.worldFromCamera.slice(12,15),recorded.worldFromCamera.slice(12,15)))
    const token=api.snapshotDepth(recorded,sensor,hints)
    assert.ok(token)
    hints=api.depthHints(token,detections.map(d=>({...d,u:d.box[0]+d.box[2]/2,v:d.box[1]+d.box[3]/2})))
    const now=recorded.time+30
    const updates=map.ingest(token,detections,now)
    const pins=map.visible(now)
    const corrected=map.correctedPose?.(recorded)??recorded
    const measured=corrected.worldFromCamera.slice(12,15)
    const offset=measured.map((x,k)=>x-recorded.worldFromCamera[12+k])
    for(const j of [0,1,2,4,5,6,8,9,10])assert.equal(corrected.worldFromCamera[j],recorded.worldFromCamera[j])
    assert.equal(corrected.time,recorded.time)
    assert.deepEqual(corrected.projection,recorded.projection)
    assert.ok(offset.every(Number.isFinite))
    assert.equal(pins.length,new Set(pins.map(p=>p.number)).size)
    assert.equal(updates.length,pins.filter(p=>p.current).length)
    assert.ok(updates.every(p=>p.seen===recorded.time))
    if(reset)assert.equal(resetOffset,0)
    const change=d(previousOffset,offset)
    if(change>1e-6){steps++;if(firstCorrection===null)firstCorrection=i}
    peakCorrection=Math.max(peakCorrection,norm(offset))
    previousOffset=offset
    offsets.push(offset)
    if(i<warmup)continue
    poseErrors.push(d(measured,trueT))
    if(norm(bias)<=.005 && norm(offset)>.05)cleanCorrectionFrames++
    if(d(measured,trueT)-d(recorded.worldFromCamera.slice(12,15),trueT)>.05)incorrectCorrectionFrames++
    if(norm(bias)>.05)biasedErrors.push(d(measured,trueT))
    offsetDeltas.push(change)
    if(pins.length>truth.length)extraFrames++
    for(const t of truth){
      const hits=pins.filter(p=>p.label===t.label).sort((a,b)=>d(a.xyz,t.xyz)-d(b.xyz,t.xyz))
      if(t.missing){
        if(hits.some(p=>p.current&&d(p.xyz,t.xyz)<.12))missingAnchorUpdates++
        continue
      }
      supplied++
      if(hits.some(p=>p.current&&d(p.xyz,t.xyz)<=.12))near12++
      if(t.key!=='probe')continue
      const p=hits[0]
      // Unlike camera-pose error, this evaluates an object never allowed
      // to vote on correction. Missing and stale pins are reported separately.
      if(!p){probeNoPin++;continue}
      const error=d(p.xyz,t.xyz)
      shownErrors.push(error)
      if(p.current){
        probeCurrent++
        probeErrors.push(error)
        if(error<=.12)probeWithin12++
        if(previousProbe!==null&&p.number!==previousProbe)freshProbeChanges++
        previousProbe=p.number
      }
    }
    // Coincident labels are handled separately in matching. Pin eligibility
    // is never extended to an object missing in this current image.
    for(const p of pins)if(p.repeated && !p.current)unsafeRepeated++
  }
  const rms=a=>a.length?cm(Math.sqrt(a.reduce((x,y)=>x+y*y,0)/a.length)):null
  const output={frames:sequence.length,evaluatedFrames:sequence.length-warmup,
    poseRmseCm:rms(poseErrors),biasOnlyPoseRmseCm:rms(biasedErrors),
    peakCorrectionCm:cm(peakCorrection),correctionSteps:steps,firstCorrection,
    maxCorrectionStepCm:cm(Math.max(0,...offsetDeltas)),endCorrectionCm:offsets.at(-1).map(cm),
    probeRmseCm:rms(probeErrors),shownProbeRmseCm:rms(shownErrors),probeCurrent,probeWithin12,probeNoPin,
    allCurrentWithin12:near12,allSupplied:supplied,extraFrames,freshProbeChanges,missingAnchorUpdates,unsafeRepeated,
    resetOffsetCm:resetOffset,cleanCorrectionFrames,incorrectCorrectionFrames}
  if(scenario==='dropout')output.dropOffsetChangeCm=cm(Math.max(...offsets.slice(37,52).map(v=>d(offsets[36],v))))
  assert.equal(unsafeRepeated,0)
  assert.ok(peakCorrection<=.6001)
  assert.ok(Math.max(0,...offsetDeltas)<=.1501)
  if(scenario==='expired')output.afterRefExpiryOffsetChangeCm=cm(d(offsets[15],offsets.at(-1)))
  return output
}

const results={}
for(const {split,scenario,sequence} of sequences){
  const splitResults=results[split]??={}
  const row=splitResults[scenario]={}
  for(const [version,api] of Object.entries(versions))row[version]=replay(api,sequence,scenario)
}
// Broad invariants for the two deterministic phase variants. Cases with
// ambiguous geometry may keep old positions stale without gaining precision.
for(const split of Object.values(results)){
  const get=name=>split[name].current
  // The algorithm cannot establish a translation correction from a single
  // physical reference, an overlapping facade/door, or one bad frame.
  for(const name of ['steady','single','coincident','moved','oneBadFrame','expired','yaw']){
    assert.equal(get(name).peakCorrectionCm,0,name)
  }
  for(const name of ['ramp','step','diagonal','recover','dropout','reset']){
    const improved=get(name)
    assert.ok(improved.probeWithin12>=50,name)
    assert.ok(improved.poseRmseCm<6,name)
    assert.ok(improved.extraFrames===0,name)
  }
  assert.equal(get('dropout').dropOffsetChangeCm,0)
  assert.equal(get('reset').resetOffsetCm,0)
  // Keep the indistinguishable all-landmarks-move case in the report even
  // if a future source of independent evidence improves its result.
}
console.log(JSON.stringify({fixtureSha,periodMs,warmup,results},null,2))
