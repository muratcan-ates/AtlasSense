// Two deterministic paths around synthetic traffic cones, no RGB input.
// node tests/xr_orbit18.mjs [trusted-v0.17-demo-directory] [--holdout]
import assert from 'node:assert/strict'
import {resolve} from 'node:path'
import {pathToFileURL} from 'node:url'
import {cameraPoint,measure,testCamera} from '../demo/motion.mjs'
import {imageResults} from '../demo/live-pipeline.mjs'
import * as current from '../demo/semantic-map.mjs'

const args=process.argv.slice(2)
const holdout=args.includes('--holdout')
const paths=args.filter(x=>x!=='--holdout')
assert.ok(paths.length<=1)
const versions={current}
if(paths.length)versions.previous=await import(pathToFileURL(resolve(paths[0],'semantic-map.mjs')))

const frames=96,periodMs=250,tolerance=.15
const scenes=['still','turnOnly','centerDepth','orbit','large','gap','oppositeGap','reverse','pair','closePair','move']
const distance=(a,b)=>Math.hypot(...a.map((v,i)=>v-b[i]))
const cm=x=>Number((100*x).toFixed(2))
const rms=values=>values.length?cm(Math.sqrt(values.reduce((s,e)=>s+e*e,0)/values.length)):null
const deg=180/Math.PI

function frame(scene,i){
  const t=holdout?i*1.21+17:i
  const [base,top,height]=['large','oppositeGap'].includes(scene)?[.40,.06,.75]:[.32,.04,.56]
  const still=['still','turnOnly'].includes(scene)
  const arc=scene==='reverse'?2*Math.min(i,frames-1-i):scene==='oppositeGap'?1.7*i:i
  const angle=(holdout?17:0)+(still?0:(holdout?-1:1)*360*arc/(frames-1))
  const radius=holdout?2.77+(still?0:.18*Math.sin(.083*t)):2.35
  const altitude=holdout?1.38+(still?0:.045*Math.cos(.09*t)):1.25
  const phase=angle/deg
  const y=altitude-height/2
  const config={x:radius*Math.sin(phase),y,forward:-radius*Math.cos(phase),
    yaw:-angle+(scene==='turnOnly'?11*Math.sin(.23*t):0),
    pitch:-deg*Math.atan2(y,radius),roll:still?0:2*Math.sin(.14*t),aspect:.84}
  const view=testCamera(config)
  const recorded={...testCamera({...config,
    x:config.x+.008*Math.cos(1.73*t),yaw:config.yaw+.16*Math.sin(1.15*t),
    pitch:config.pitch+.12*Math.cos(1.43*t)}),time:i*periodMs}
  const camera=[config.x,y,-config.forward]
  const gapAt=holdout?43:32
  const gapLength=scene==='gap'?18:scene==='oppositeGap'?27:0
  const gap=i>=gapAt && i<gapAt+gapLength
  const move=scene==='move' && i>=(holdout?51:44)
  const pair=scene==='pair'||scene==='closePair'
  const separation=scene==='pair'?.58:.40
  const truth=pair?[[-separation/2,0,0],[separation/2,0,0]]:[[move ? .4 : 0,0,0]]
  const targets=truth.map((xyz,j)=>{
    const [u,v]=measure(xyz,view).screen
    const z=-cameraPoint(xyz,view.worldFromCamera)[2]
    const w=base*view.projection[0]/(2*z),h=height*view.projection[5]/(2*z)
    const box=[u-w/2+.002*Math.cos(1.9*t+j),v-h/2+.002*Math.sin(1.37*t+j),w,h]
    assert.ok(box[0]>0 && box[1]>0 && box[0]+w<1 && box[1]+h<1)
    // Intersect the ray from the midpoint of the axis towards the camera
    // with a tapered side wall. At fraction f along the ray, the radius is
    // (base+top)/4 - f*y*(base-top)/(2*height). Dimensions are diameters.
    const d=Math.hypot(camera[0]-xyz[0],camera[2]-xyz[2])
    const f=scene==='centerDepth'?0:((base+top)/4)/(d+y*(base-top)/(2*height))
    const depth=z*(1-f)+.012*Math.sin(2*t+j)
    return {u,z,w,depth,box,j}
  })
  // Withhold the rear detection during strong overlap, including from the
  // sensor approximation. Otherwise separate the two patches in image X.
  const visible=gap?[]:targets.slice().sort((a,b)=>a.u-b.u)
  if(pair && visible[1].u-visible[0].u<.4*(visible[0].w+visible[1].w)){
    visible.splice(visible[0].z>visible[1].z?0:1,1)
  }
  const sensor={width:192,height:144,getDepthInMeters(u){
    if(!visible.length)return 4.8
    const right=visible.length===2 && u>(visible[0].u+visible[1].u)/2
    return visible[Number(right)].depth
  }}
  const detections=visible.map(({box,j})=>({box,label:'traffic cone',score:(i+j)%2 ? .92 : .87}))
  if(i%2)detections.reverse()
  return {recorded,sensor,detections,truth,supplied:visible.map(p=>p.j)}
}

function replay(api,sequence){
  const map=new api.SemanticMap(),last=[],owner=new Map(),initial=[],previousPoint=[]
  let hints=null,supplied=0,currentMatches=0,missingFrames=0,extraFrames=0,wrongFrames=0
  let pairFrames=0,bothCurrent=0,idChanges=0,slotSwaps=0
  let returns=0,immediateReturns=0,remembered=0,absent=0,axisUpdates=0
  const errors=[],steps=[],returnsError=[]
  for(const [k,f] of sequence.entries()){
    const snap=api.snapshotDepth(f.recorded,f.sensor,hints)
    assert.ok(snap)
    hints=api.depthHints(snap,imageResults(f.detections,1))
    const now=f.recorded.time+30
    const updates=map.ingest(snap,f.detections,now)
    const pins=map.visible(now)
    assert.equal(new Set(pins.map(p=>p.number)).size,pins.length)
    assert.ok(pins.every(p=>p.label==='traffic cone' && p.layer===1 && !p.candidate))
    assert.equal(updates.length,pins.filter(p=>p.current).length)
    assert.ok(updates.every(p=>p.seen===f.recorded.time))
    assert.ok(updates.length<=f.detections.length)
    assert.ok(pins.every(p=>!p.visualMatch && !('coneAppearance' in p)))
    axisUpdates+=updates.filter(p=>p.axisEstimate).length
    // Scoring balls are disjoint. No truth coordinates enter the tracker.
    if(f.truth.length===2)assert.ok(distance(...f.truth)>2*tolerance)
    const hit=f.truth.map(point=>pins.filter(p=>distance(p.xyz,point)<=tolerance)
      .sort((a,b)=>distance(a.xyz,point)-distance(b.xyz,point))[0])
    const matched=hit.filter(Boolean).length
    if(matched<f.truth.length)missingFrames++
    if(matched<pins.length)wrongFrames++
    if(pins.length>f.truth.length)extraFrames++
    if(f.supplied.length===2){
      pairFrames++
      if(hit.every(p=>p?.current))bothCurrent++
    }
    for(const [j,xyz] of f.truth.entries()){
      const p=hit[j]
      const seen=f.supplied.includes(j)
      if(seen){
        supplied++
        if(p?.current)currentMatches++
        if(k && !sequence[k-1].supplied.includes(j)){
          returns++
          if(p?.current && p.number===last[j])immediateReturns++
        }
      }else{
        absent++
        if(p && !p.current)remembered++
      }
      if(p){
        if(last[j]!=null && p.number!==last[j])idChanges++
        if(owner.has(p.number) && owner.get(p.number)!==j)slotSwaps++
        last[j]=p.number
        owner.set(p.number,j)
      }
      if(k===0)initial[j]=p?.number
      // Include stale and out-of-gate results. Following the initial display
      // slot also penalises a one-frame delay after a physical relocation.
      const original=pins.find(m=>m.number===initial[j])
      if(original){
        errors.push(distance(original.xyz,xyz))
        if(seen && k && !sequence[k-1].supplied.includes(j))returnsError.push(errors.at(-1))
        if(previousPoint[j] && distance(sequence[k-1].truth[j],xyz)===0){
          steps.push(distance(previousPoint[j],original.xyz))
        }
      }
      previousPoint[j]=original?.xyz
    }
  }
  return {supplied,currentMatches,missingFrames,extraFrames,wrongFrames,pairFrames,bothCurrent,
    idChanges,slotSwaps,returns,immediateReturns,absent,remembered,
    axisUpdates,samples:errors.length,rmseCm:rms(errors),stepRmsCm:rms(steps),returnRmseCm:rms(returnsError)}
}

const results={}
for(const scene of scenes){
  const sequence=Array.from({length:frames},(_,i)=>frame(scene,i))
  if(['pair','closePair'].includes(scene)){
    assert.ok(sequence.some(f=>f.supplied.join(',')==='0,1'))
    assert.ok(sequence.some(f=>f.supplied.join(',')==='1,0'))
    assert.ok(sequence.some(f=>f.supplied.length===1))
  }
  const row=results[scene]={}
  for(const [name,api] of Object.entries(versions))row[name]=replay(api,sequence)
  const r=row.current
  // Do not reward an empty map, stale-only continuity or coordinate errors
  // hidden behind a change of slot number.
  assert.equal(r.samples,r.supplied+r.absent,scene)
  assert.equal(r.extraFrames+r.idChanges+r.slotSwaps,0,scene)
  assert.equal(r.remembered,r.absent,scene)
  assert.ok(r.currentMatches>=r.supplied-2 && r.missingFrames<=1,scene)
  assert.equal(r.bothCurrent,r.pairFrames,scene)
  if(['still','turnOnly'].includes(scene))assert.equal(r.axisUpdates,0,scene)
  else if(scene==='centerDepth')assert.ok(r.rmseCm<=3,scene)
  else if(scene==='move')assert.ok(r.rmseCm<=9,scene)
  else assert.ok(r.axisUpdates>0 && r.rmseCm<6,scene)
}
const keys=['supplied','currentMatches','missingFrames','extraFrames','wrongFrames','pairFrames','bothCurrent',
  'idChanges','slotSwaps','returns','immediateReturns','absent','remembered','axisUpdates','samples']
const totals={}
for(const name of Object.keys(versions)){
  totals[name]=Object.fromEntries(keys.map(k=>[k,scenes.reduce((n,s)=>n+results[s][name][k],0)]))
}
console.log(JSON.stringify({variant:holdout?'holdout':'development',frames,periodMs,tolerance,
  totalFrames:frames*scenes.length,totals,results},null,2))
