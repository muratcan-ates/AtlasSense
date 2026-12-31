// Deterministic paired replay. See xr-cones17.md for units and interpretation.
// node tests/xr_cones17.mjs [path-to-trusted-v0.16-demo-directory] [--holdout]
import assert from 'node:assert/strict'
import {resolve} from 'node:path'
import {pathToFileURL} from 'node:url'
import {cameraPoint,measure,testCamera} from '../demo/motion.mjs'
import {imageResults} from '../demo/live-pipeline.mjs'
import * as current from '../demo/semantic-map.mjs'

const args=process.argv.slice(2)
const holdout=args.includes('--holdout')
const baseline=args.filter(arg=>arg!=='--holdout')
assert.ok(baseline.length<2)
const versions={current}
if(baseline.length)versions.previous=await import(pathToFileURL(resolve(baseline[0],'semantic-map.mjs')))

const frames=72,periodMs=250,tolerance=.12
const distance=(a,b)=>Math.hypot(...a.map((x,i)=>x-b[i]))
const rmsCm=list=>list.length?Number((100*Math.sqrt(list.reduce((s,x)=>s+x*x,0)/list.length)).toFixed(2)):null
const scenes=['steady','doubleBox','gapSpike','doubleSpike','pair','latePair','realMove',
  'tightPair','lateTight','postGapBias','repeatedClutter','longSpike','narrowDoubleBox','realRangeMove']

// The second run changes trajectory, timing, sensor errors and range. The
// sensor models a constant axial depth patch per target, not a rendered cone.
function capture(scene,i){
  const time=i*periodMs
  const t=holdout?i*1.17+13:i
  const options={x:.39*Math.sin(.12*t),forward:.18*Math.cos(.11*t),y:.04*Math.sin(.21*t),
    yaw:6*Math.cos(.16*t),pitch:-12+3*Math.sin(.18*t),roll:4*Math.sin(.09*t),aspect:.85}
  const view=testCamera(options)
  const sample={time,...testCamera({...options,x:options.x+.014*Math.sin(t*1.7),
    yaw:options.yaw+.23*Math.cos(t*1.4),pitch:options.pitch+.22*Math.sin(t*1.3)})}
  const event=i-(holdout?27:18)
  const z=holdout?-2.91:-2.55
  const gap=scene==='gapSpike' && event>=-7 && event<0
  const spike=(scene==='gapSpike' && event===0) || (scene==='doubleSpike' && [0,1].includes(event)) ||
    (scene==='longSpike' && event>=0 && event<5)
  const pair=['pair','latePair','tightPair','lateTight'].includes(scene)
  const separation=['tightPair','lateTight'].includes(scene) ? .26 : holdout ? .41 : .36
  const x=pair?-separation/2:scene==='realMove' && event>=0 ? .35 : 0
  const truth=[[x,-.81,z]]
  // A genuine relocation along the same ray is initially ambiguous.
  if(scene==='realRangeMove' && event>=0)truth[0]=[0,-.81*(1-.87/z),z-.87]
  if(pair && (!['latePair','lateTight'].includes(scene)||event>=0))truth.push([x+separation,-.81,z])
  const hits=[]
  const targets=truth.map((xyz,j)=>{
    const [u,v]=measure(xyz,view).screen
    const depth=-cameraPoint(xyz,view.worldFromCamera)[2]
    // Both doubled boxes are below the .35 NMS cut (IoU 1/3 and .297).
    const doubled=scene==='doubleBox'||scene==='narrowDoubleBox'
    const width=doubled ? (scene==='doubleBox' ? .26 : .24) : .30
    const w=width*view.projection[0]/(2*depth),h=.55*view.projection[5]/(2*depth)
    const left=u-w/2+.0035*Math.sin(1.6*t+j),top=v-h/2+.003*Math.sin(1.8*t+j)
    const miss=gap || (['steady','pair','postGapBias'].includes(scene) && j===truth.length-1 && [4,5].includes(i%18))
    if(!miss){
      hits.push({label:'traffic cone',score:.93,box:[left,top,w,h]})
      // The extra box is a detector error. It has no separate physical target.
      if((doubled && (i===0||i%19===2)) ||
         (scene==='repeatedClutter' && event>=0 && event<3)){
        const offset=doubled ? .13 : .4
        hits.push({label:'traffic cone',score:.82,box:[left+w*offset/width,top,w,h]})
      }
    }
    const bias=scene==='postGapBias' && i%18===6 ? .125 : 0
    return {u,depth:depth+.025*Math.sin(2.07*t+j)+(spike ? .87 : bias)}
  })
  for(const {box:[x,y,w,h]} of hits)assert.ok(x>0 && y>0 && x+w<1 && y+h<1)
  if(i%2)hits.reverse()
  const sensor={width:160,height:120,getDepthInMeters(u){
    const j=Number(targets.length===2 && u>(targets[0].u+targets[1].u)/2)
    return targets[j].depth
  }}
  return {sample,sensor,hits,truth}
}

function replay({SemanticMap,snapshotDepth,depthHints},sequence){
  const map=new SemanticMap(),lastIds=[],lastCentres=[],lastOwners=new Map()
  const errors=[],steps=[],firstErrors=[]
  let hints=null,extraFrames=0,missingFrames=0,wrongFrames=0,switches=0,reusedAcrossTargets=0
  let pairFrames=0,collapsedPairs=0,bothCurrent=0,currentHits=0,targetsSupplied=0,targetFrames=0
  for(const {sample,sensor,hits,truth} of sequence){
    const frame=snapshotDepth(sample,sensor,hints)
    assert.ok(frame)
    hints=depthHints(frame,imageResults(hits,1))
    const now=sample.time+35
    const updates=map.ingest(frame,hits,now)
    const visible=map.visible(now)
    assert.equal(new Set(visible.map(p=>p.number)).size,visible.length)
    assert.deepEqual(visible.filter(p=>p.current).map(p=>p.number).sort(),updates.map(p=>p.number).sort())
    assert.ok(visible.every(p=>p.layer===1 && p.label==='traffic cone' && !p.candidate))
    if(!hits.length)assert.equal(updates.length,0)
    if(visible.length>truth.length)extraFrames++
    // Truth balls are disjoint, so choosing the closest in each ball gives
    // one-to-one matches. Each remaining marker counts as unmatched.
    if(truth.length===2)assert.ok(distance(...truth)>2*tolerance)
    const matches=truth.map(xyz=>visible.filter(p=>distance(xyz,p.xyz)<=tolerance)
      .sort((a,b)=>distance(a.xyz,xyz)-distance(b.xyz,xyz))[0])
    const n=matches.filter(Boolean).length
    if(n<truth.length)missingFrames++
    if(n<visible.length)wrongFrames++
    if(truth.length===2 && hits.length===2){
      pairFrames++
      if(visible.length<2)collapsedPairs++
      if(matches.every(p=>p?.current))bothCurrent++
    }
    currentHits+=matches.filter(p=>p?.current).length
    targetsSupplied+=Math.min(hits.length,truth.length)
    targetFrames+=truth.length
    // Follow the first assigned slot even when outside the scoring radius.
    // This includes transient bad anchors, unlike the matched RMSE.
    const first=visible.find(p=>p.number===25)
    if(first)firstErrors.push(distance(first.xyz,truth[0]))
    for(const [j,p] of matches.entries()){
      if(!p){lastCentres[j]=null;continue}
      if(lastIds[j]!=null && lastIds[j]!==p.number)switches++
      if(lastOwners.has(p.number) && lastOwners.get(p.number)!==j)reusedAcrossTargets++
      lastOwners.set(p.number,j)
      if(lastCentres[j])steps.push(distance(p.xyz,lastCentres[j]))
      lastIds[j]=p.number
      lastCentres[j]=p.xyz
      errors.push(distance(p.xyz,truth[j]))
    }
  }
  return {extraFrames,missingFrames,wrongFrames,switches,reusedAcrossTargets,
    pairFrames,collapsedPairs,bothCurrent,currentHits,targetsSupplied,matched:errors.length,targetFrames,
    matchedRmseCm:rmsCm(errors),stepRmsCm:rmsCm(steps),slot25Frames:firstErrors.length,slot25RmseCm:rmsCm(firstErrors)}
}

const results={}
for(const scene of scenes){
  const sequence=Array.from({length:frames},(_,i)=>capture(scene,i))
  const row=results[scene]={}
  for(const [key,api] of Object.entries(versions))row[key]=replay(api,sequence)
  const r=row.current
  // Require actual updates too. Keeping only a stale marker, dropping both
  // objects or merging them is not a successful duplicate suppression.
  assert.equal(r.switches+r.reusedAcrossTargets,0,scene)
  assert.ok(r.extraFrames<=(scene==='repeatedClutter'?33:0),scene)
  const grace={latePair:1,lateTight:2,realMove:1,realRangeMove:1}[scene]??0
  const outliers={gapSpike:1,doubleSpike:2,longSpike:5}[scene]??0
  assert.ok(r.missingFrames<=grace,scene)
  assert.ok(r.currentHits>=r.targetsSupplied-grace-outliers,scene)
  assert.ok(r.bothCurrent>=r.pairFrames-grace,scene)
  assert.ok(r.matchedRmseCm!==null && r.matchedRmseCm<=3,scene)
  if(scene==='postGapBias')assert.ok(r.slot25RmseCm<=3)
}
const counts=['extraFrames','missingFrames','wrongFrames','switches','reusedAcrossTargets',
  'pairFrames','collapsedPairs','bothCurrent','currentHits','targetsSupplied','matched','targetFrames']
const totals={}
for(const name of Object.keys(versions)){
  totals[name]=Object.fromEntries(counts.map(k=>[k,scenes.reduce((n,s)=>n+results[s][name][k],0)]))
}
console.log(JSON.stringify({variant:holdout?'holdout':'development',frames,periodMs,tolerance,
  totalFrames:frames*scenes.length,totals,results},null,2))
