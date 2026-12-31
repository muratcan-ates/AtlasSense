// Geometry only. Run from the repository root:
// node tests/xr_street19.mjs [trusted-v0.18-demo-directory]
import assert from 'node:assert/strict'
import {resolve} from 'node:path'
import {pathToFileURL} from 'node:url'
import {cameraPoint,measure,testCamera} from '../demo/motion.mjs'
import {suppress} from '../demo/street-head.mjs'
import {fromDetection} from '../demo/space.mjs'
import * as current from '../demo/semantic-map.mjs'

const versions={current}
if(process.argv[2])versions.previous=await import(pathToFileURL(resolve(process.argv[2],'semantic-map.mjs')))
const specs={
  bin:{label:'trash can',width:.54,height:.88,offset:.14,gap:.60},
  door:{label:'entrance',width:.96,height:1.98,offset:.18,gap:1.05},
  shop:{label:'storefront',width:2.10,height:2.30,offset:.23,gap:2.36}
}
const frames=40,periodMs=250,tolerance=.12
const scenarios=Object.keys(specs).flatMap(key=>['cold','warm','return','pair'].map(kind=>[key,kind]))
scenarios.push(['bin','move'],['shop','mixed'])
const distance=(a,b)=>Math.hypot(...a.map((v,i)=>v-b[i]))
const cm=x=>Number((100*x).toFixed(2))

function frame(key,kind,i){
  const config={x:.58*Math.sin(i*.15),forward:.14*Math.sin(i*.32),yaw:-8*Math.sin(i*.15),
    y:1.28+.04*Math.cos(i*.29),aspect:1.38}
  const view=testCamera(config)
  const recorded={...testCamera({...config,x:config.x+.009*Math.sin(i*1.21),
    yaw:config.yaw+.17*Math.cos(i*1.56)}),time:i*periodMs}
  const truth=[],detections=[]
  function add(type,x,missing=false){
    const {label,width,height,offset}=specs[type]
    const xyz=[x,kind==='mixed' && type==='door'?1.15:height/2,-3.5]
    truth.push({label,xyz,missing})
    if(missing)return
    const bias=kind==='return' && (i===24 || i===25) ? .075 : 0
    const dx=bias+.007*Math.sin(i*1.63+truth.length)
    const dy=.006*Math.cos(i*1.31+truth.length)
    function box(shift,score){
      const point=[x+dx+shift,xyz[1]+dy,xyz[2]]
      const [u,v]=measure(point,view).screen
      const z=-cameraPoint(point,view.worldFromCamera)[2]
      const w=width*view.projection[0]/(2*z),h=height*view.projection[5]/(2*z)
      assert.ok(u-w/2>0 && v-h/2>0 && u+w/2<1 && v+h/2<1)
      detections.push({label,box:[u-w/2,v-h/2,w,h],score})
    }
    box(0,.88)
    if((kind==='cold' || kind==='warm' && i>=5) && i<26){
      box(offset+.006*Math.cos(i*1.5),i%3===0 ? .84 : .95)
    }
  }
  if(kind==='pair'){
    const gap=specs[key].gap
    add(key,-gap/2,i>=13 && i<20)
    if(i>=4)add(key,gap/2)
  }else if(kind==='mixed'){
    add('shop',0)
    add('door',0,i>=13 && i<20)
    add('bin',-1.47)
  }else add(key,kind==='move' && i>=20 ? .36 : 0,kind==='return' && i>=8 && i<24)
  if(i%2)detections.reverse()
  // Intersect each camera ray with the world plane z = -3.5 m, then
  // perturb its axial range. The sensor sees a continuous surface.
  const m=view.worldFromCamera,p=view.projection
  const sensor={width:192,height:144,getDepthInMeters(u){
    return (3.5+m[14])/(m[10]-(2*u-1)*m[2]/p[0])+.009*Math.sin(i*2+u*6)
  }}
  return {truth,detections,recorded,sensor}
}

function replay(api,sequence){
  const map=new api.SemanticMap(),last=[]
  let extraFrames=0,extraCurrentFrames=0,unmatchedFrames=0,observations=0,correctCurrent=0
  let slotChanges=0,hidden=0,remembered=0,returns=0,recovered=0,both=0,suppliedPairs=0
  let hints=null
  const errors=[]
  for(const [i,f] of sequence.entries()){
    const {truth,detections,recorded,sensor}=f
    const snap=api.snapshotDepth(recorded,sensor,hints)
    assert.ok(snap)
    hints=api.depthHints(snap,detections.map((d,k)=>fromDetection(d,'live',k,1)))
    const now=recorded.time+30
    const updates=map.ingest(snap,detections,now)
    const pins=map.visible(now)
    assert.equal(new Set(pins.map(p=>p.number)).size,pins.length)
    assert.equal(updates.length,pins.filter(p=>p.current).length)
    assert.ok(updates.every(p=>p.seen===recorded.time && !p.visualMatch))
    for(const p of pins){
      assert.equal(p.layer,p.label==='trash can'?1:2)
      if(!p.current || p.layer===1)assert.equal(p.repeated,false)
    }
    const supplied=truth.filter(t=>!t.missing).length
    if(pins.length>truth.length)extraFrames++
    if(updates.length>supplied)extraCurrentFrames++
    // Disjoint same-class scoring regions. Prefer fresh measurements to
    // remembered ones so a stale-only pin is never credited as current.
    let matched=0,correct=0
    for(const [j,t] of truth.entries()){
      assert.ok(truth.every(q=>q===t || q.label!==t.label || distance(q.xyz,t.xyz)>2*tolerance))
      const d=p=>distance(p.xyz,t.xyz)
      const p=pins.filter(p=>p.label===t.label && d(p)<=tolerance)
        .sort((a,b)=>Number(b.current)-Number(a.current) || d(a)-d(b))[0]
      if(t.missing){
        hidden++
        if(p && !p.current && p.number===last[j])remembered++
      }else{
        observations++
        if(p?.current){correct++;correctCurrent++;errors.push(d(p))}
        if(sequence[i-1]?.truth[j]?.missing){
          returns++
          if(p?.current && p.number===last[j])recovered++
        }
      }
      if(p){
        matched++
        if(last[j]!=null && p.number!==last[j])slotChanges++
        last[j]=p.number
      }
    }
    if(matched<pins.length)unmatchedFrames++
    if(supplied===2 && truth.length===2){
      suppliedPairs++
      if(correct===2)both++
    }
  }
  return {observations,correctCurrent,extraFrames,extraCurrentFrames,unmatchedFrames,slotChanges,
    hidden,remembered,returns,recovered,suppliedPairs,both,
    matchedRmseCm:errors.length?cm(Math.sqrt(errors.reduce((s,e)=>s+e*e,0)/errors.length)):null}
}

const sequences=scenarios.map(([key,kind])=>({
  scene:key+'-'+kind,sequence:Array.from({length:frames},(_,i)=>frame(key,kind,i))
}))
function smallerDuplicate(d){
  if(d.score===.88)return d
  const [x,y,w,h]=d.box
  return {...d,box:[x+.225*w,y+.225*h,w*.55,h*.55]}
}
function compare(filtered,small=false,wrongFirst=false){
  const results={}
  for(const {scene,sequence:raw} of sequences){
    // Also feed the exact same inputs through the standard same-label NMS.
    // This control prevents attributing injected duplicate rates to the detector.
    if(small && !/-(cold|warm)$/.test(scene))continue
    const sequence=raw.map((f,i)=>{
      // Additional stress check, added after inspecting the first experiment.
      // Change only the first score of the offset crop in cold starts.
      const inputs=f.detections.map(d=>wrongFirst && i===0 && d.score===.84?{...d,score:.95}:d)
      const boxes=small?inputs.map(smallerDuplicate):inputs
      const detections=filtered?suppress(boxes):boxes
      if(small)assert.equal(detections.length,f.detections.length)
      return {...f,detections}
    })
    const row=results[scene]={}
    for(const [name,api] of Object.entries(versions))row[name]=replay(api,sequence)
  }
  const totals={}
  for(const name of Object.keys(versions)){
    const rows=Object.values(results).map(row=>row[name])
    totals[name]=Object.fromEntries(Object.keys(rows[0]).filter(k=>k!=='matchedRmseCm')
      .map(k=>[k,rows.reduce((n,row)=>n+row[k],0)]))
  }
  return {totalFrames:frames*Object.keys(results).length,totals,results}
}
const injected=compare(false),afterSuppression=compare(true),smallDuplicate=compare(true,true)
const wrongFirst={injected:compare(false,false,true),afterSuppression:compare(true,false,true),
  smallDuplicate:compare(true,true,true)}
// Enforce both coverage and precision. Retaining old pins, discarding all
// ambiguous boxes, or merging neighbours must not pass this check.
for(const run of [injected,afterSuppression,smallDuplicate,...Object.values(wrongFirst)]){
  const result=run.totals.current
  assert.equal(result.extraFrames+result.extraCurrentFrames+result.slotChanges,0)
  const lowIoU=run===smallDuplicate || run===wrongFirst.smallDuplicate
  assert.equal(result.observations,lowIoU?240:672)
  const direct=run===injected || run===wrongFirst.injected
  assert.ok(result.correctCurrent>=(lowIoU?238:direct?646:528))
  if(lowIoU)continue
  assert.equal(result.remembered,76)
  assert.ok(result.recovered>=5)
  assert.ok(result.both>=84)
  assert.ok(run.results['bin-move'].current.correctCurrent>=39)
  assert.ok(run.results['shop-mixed'].current.correctCurrent>=112)
}
console.log(JSON.stringify({frames,periodMs,tolerance,injected,afterSuppression,smallDuplicate,wrongFirst},null,2))
