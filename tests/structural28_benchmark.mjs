// Actual RGB corner detector, synchronized depth bridge and tracker.
// Offline: node tests/structural28_benchmark.mjs
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {makeStructuralScene,sceneTruthAt,sceneCenterAt,sceneLength,structuralSceneModes} from '../demo/structural-scene28.mjs'
import {snapshotDepth} from '../demo/semantic-map.mjs'
import {structuralObservations} from '../demo/structural-evidence.mjs'
import {StructuralTracks} from '../demo/structural-tracks.mjs'
const distance=(a,b)=>Math.hypot(...a.map((v,i)=>v-b[i]))
const rmse=a=>a.length?Math.sqrt(a.reduce((s,v)=>s+v*v,0)/a.length):null
const cm=v=>v===null?null:+(v*100).toFixed(3)
const fixture=createHash('sha256'),rows=[]
function replay(mode,split){
  const tracker=new StructuralTracks()
  const first=new Map(),everValidated=new Set(),centerError=[],trueFeatureError=[],anchorDrift=[],depthObservationError=[]
  const confirmedCountByFrame=[],newIDs=[],heldByFrame=[],staleByFrame=[]
  let frames=0,observations=0,features=0,confirmed=0,largeError=0,displacedConfirmed=0,occludedConfirmed=0,negativeConfirmed=0
  let resetEmpty=0,missingEmpty=0,oldIDsAfterReset=0,initialValidated=0,idsAtReset=new Set()
  const beforeMove=new Set()
  for(let index=0;index<sceneLength;index++){
    const scene=makeStructuralScene(mode,index,split)
    const {sample,depth,frame,detections}=scene
    fixture.update(JSON.stringify([mode,split,index,sample,detections,scene.truth,scene.motifs,scene.reset,scene.interrupt]))
    fixture.update(frame.data)
    if(depth)fixture.update(JSON.stringify(Array.from({length:48*48},(_,i)=>depth.getDepthInMeters((i%48+.5)/48,(Math.floor(i/48)+.5)/48))))
    else fixture.update('missing-depth')
    if(scene.reset){
      idsAtReset=new Set(tracker.points.map(p=>p.id))
      tracker.clear()
      assert.equal(tracker.points.length,0)
      resetEmpty++
    }
    const token=snapshotDepth(sample,depth),obs=structuralObservations(token,detections,frame)
    const out=token?tracker.update({time:sample.time,pose:sample.worldFromCamera,observations:obs}):tracker.interrupt(sample.time)
    const supplied=obs.flatMap(o=>o.features.map(f=>({...f,label:o.label})))
    frames++;observations+=obs.length;features+=supplied.length
    if(!token){assert.equal(out.points.length,0);missingEmpty++}
    for(const d of detections){
      // BOX CENTER'S own localization error; not directly comparable to
      // individual texture points' position accuracy.
      const [u,v,w,h]=d.box
      centerError.push(distance(sceneTruthAt(scene,u+w/2,v+h/2),sceneCenterAt(scene,d.label)))
    }
    const before=first.size
    let currentConfirmed=0
    for(const p of out.points.filter(p=>p.current)){
      const candidates=supplied.filter(f=>f.label===p.label&&distance(f.xyz,p.observedXYZ)<1e-8)
      assert.ok(candidates.length>=1,'Current ID needs observation evidence in this frame')
      const f=candidates[0],truth=sceneTruthAt(scene,f.u,f.v)
      if(!first.has(p.id))first.set(p.id,{truth,index,label:p.label})
      assert.equal(first.get(p.id).label,p.label)
      if(mode==='reset'&&index>=6&&idsAtReset.has(p.id))oldIDsAfterReset++
      if(mode==='moved'&&p.label==='storefront'&&index<5)beforeMove.add(p.id)
      if(!p.validated)continue
      assert.ok(p.views>=3)
      const absolute=distance(p.xyz,truth),drift=distance(first.get(p.id).truth,truth)
      trueFeatureError.push(absolute);anchorDrift.push(drift);depthObservationError.push(distance(f.xyz,truth))
      confirmed++;currentConfirmed++;everValidated.add(p.id)
      if(absolute>.10||drift>.075)largeError++
      if(mode==='moved'&&index>=5&&p.label==='storefront'&&beforeMove.has(p.id))displacedConfirmed++
      if(mode==='occlusion'&&(index===5||index===6)&&p.label==='storefront')occludedConfirmed++
      if(['repeat','rotation','duplicate'].includes(mode))negativeConfirmed++
      assert.ok(index>=2,'Validation requires three different views')
    }
    if(index===4)initialValidated=everValidated.size
    confirmedCountByFrame.push(currentConfirmed);newIDs.push(first.size-before);heldByFrame.push(out.status.held)
    staleByFrame.push(out.points.filter(p=>p.validated&&!p.current).length)
    assert.equal(out.points.length,new Set(out.points.map(p=>p.id)).size)
  }
  const result={split,mode,frames,observations,features,ids:first.size,everValidated:everValidated.size,
    confirmed,confirmedFrames:confirmedCountByFrame.filter(Boolean).length,initialValidated,
    peakConfirmed:Math.max(...confirmedCountByFrame),lastConfirmed:confirmedCountByFrame.at(-1),
    boxCenterRMSEcm:cm(rmse(centerError)),featureRMSEcm:cm(rmse(trueFeatureError)),
    rawDepthRMSEcm:cm(rmse(depthObservationError)),correspondenceRMSEcm:cm(rmse(anchorDrift)),
    largeError,displacedConfirmed,occludedConfirmed,negativeConfirmed,resetEmpty,missingEmpty,oldIDsAfterReset,
    confirmedCountByFrame,newIDs,heldByFrame,staleByFrame}
  assert.equal(negativeConfirmed,0,JSON.stringify(result))
  assert.equal(oldIDsAfterReset,0,JSON.stringify(result))
  assert.equal(occludedConfirmed,0,JSON.stringify(result))
  assert.equal(displacedConfirmed,0,JSON.stringify(result))
  return {...result,_raw:{centerError,trueFeatureError,anchorDrift,depthObservationError}}
}
for(const split of ['development','alternate'])for(const mode of structuralSceneModes)rows.push(replay(mode,split))
const fixtureSha=fixture.digest('hex')
assert.equal(fixtureSha,'51e30153f404dd166c04bb9818e7ec61f59cd9d66ccf9af6b253b6ad34c91d00')
const modes=structuralSceneModes.map(mode=>{
  const rs=rows.filter(r=>r.mode===mode)
  const sum=key=>rs.reduce((s,r)=>s+r[key],0)
  const combined=k=>rs.flatMap(r=>r._raw[k])
  return {mode,routes:rs.length,frames:sum('frames'),observations:sum('observations'),features:sum('features'),
    ids:sum('ids'),everValidated:sum('everValidated'),confirmed:sum('confirmed'),
    confirmedFrames:sum('confirmedFrames'),boxCenterRMSEcm:cm(rmse(combined('centerError'))),
    featureRMSEcm:cm(rmse(combined('trueFeatureError'))),rawDepthRMSEcm:cm(rmse(combined('depthObservationError'))),
    correspondenceRMSEcm:cm(rmse(combined('anchorDrift'))),largeError:sum('largeError'),
    displacedConfirmed:sum('displacedConfirmed'),occludedConfirmed:sum('occludedConfirmed'),
    negativeConfirmed:sum('negativeConfirmed'),resetEmpty:sum('resetEmpty'),missingEmpty:sum('missingEmpty'),
    oldIDsAfterReset:sum('oldIDsAfterReset'),held:rs.flatMap(r=>r.heldByFrame).reduce((s,v)=>s+v,0),
    finalConfirmed:rs.map(r=>r.lastConfirmed)}
})
console.log(JSON.stringify({schema:1,fixtureSha,routeCount:rows.length,totalFrames:rows.reduce((s,r)=>s+r.frames,0),
  warning:'Analytic planar corner motifs; individual texture point and semantic centres are different quantities; no real phone, detector model, physical identity or navigation validation.',
  metric:'Confirmed current estimate vs ground-truth ray-plane intersection at its actual RGB localization. Correspondence drift is that intersection vs first observation for same ID. largeError=absolute>10cm or drift>7.5cm on any confirmed-current outcome; arbitrary diagnostic thresholds, not safety conditions.',
  modes,rows:rows.map(({_raw,...r})=>r)},null,2))
