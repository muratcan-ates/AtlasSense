// Frozen deterministic synthetic multi-view/depth replay through SemanticMap.
// The v0.26 fixture is extended with five preregistered independent-view stress cases.
// No real detector, camera, device IMU or field measurements.
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {resolve} from 'node:path'
import {pathToFileURL} from 'node:url'

const periodMs=250,firstReturn=140,secondReturn=177,ordinaryFrames=195,tail=6
const timeoutSecond=405,timeoutFrames=423
const scenarios=['dualDrift','dualStable','noisyDrift','dynamicObjects','singleReturn','singleAlias','conflictingReturns',
  'bothAliases','partialSecond','changedSecond','interruptBetween','lateBetween',
  'resetBetween','timeout','noDescriptors','mixedDepth','scoreMismatch','coherentBias',
  'multiViewBias','multiViewClean','rotationBias','multiViewWrongCenters','multiViewAlias']
const rad=d=>d*Math.PI/180
const deg=r=>r*180/Math.PI
const zero=()=>[0,0,0]
const add=(a,b)=>a.map((v,i)=>v+b[i])
const distance=(a,b)=>Math.hypot(...a.map((x,i)=>x-b[i]))
const round=x=>Number(x.toFixed(3))
const cm=m=>round(100*m)
const degree=x=>round(deg(x))
const angleDiff=(a,b)=>Math.atan2(Math.sin(a-b),Math.cos(a-b))
const rotate=(v,h)=>[Math.cos(h)*v[0]+Math.sin(h)*v[2],v[1],-Math.sin(h)*v[0]+Math.cos(h)*v[2]]
const ramp=(i,a,b)=>Math.max(0,Math.min(1,(i-a)/(b-a)))
function pose(time,t,h,pitch){
  const c=Math.cos(h),s=Math.sin(h),cp=Math.cos(pitch),sp=Math.sin(pitch)
  return {time,worldFromCamera:[c,0,-s,0,s*sp,cp,c*sp,0,s*cp,-sp,c*cp,0,...t,1],
    projection:[1.04,0,0,0,0,1.48,0,0,0,0,-50.05/49.95,-1,0,0,-5/49.95,0]}
}
function project(xyz,{worldFromCamera:m,projection:p}){
  const [x,y,z]=xyz.map((a,i)=>a-m[12+i])
  const ax=-(x*m[8]+y*m[9]+z*m[10])
  return [.5+p[0]*(x*m[0]+y*m[1]+z*m[2])/(2*ax),
    .5-p[5]*(x*m[4]+y*m[5]+z*m[6])/(2*ax),ax]
}
const template=[
  {key:'west',label:'entrance',xyz:[-1.58,.87,-3.63],width:.68,height:1.44,appearance:[2,15,25,35,4,4,4]},
  {key:'westStore',label:'storefront',xyz:[-.51,1.78,-4.43],width:.86,height:1.4,appearance:[3,55,65,75,4,4,4]},
  {key:'eastDoor',label:'entrance',xyz:[.7,.99,-3.22],width:.65,height:1.48,appearance:[2,180,190,200,4,4,4]},
  {key:'east',label:'storefront',xyz:[1.85,1.62,-4.17],width:.9,height:1.4,appearance:[3,240,250,260,4,4,4]},
  {key:'probe',label:'trash can',xyz:[.08,.36,-2.58],width:.48,height:.62,appearance:[1,120,125,130,4,4,4]}
]
const modHue=(appearance,offset)=>appearance.map((v,i)=>i>=1&&i<=3?(v+offset+360)%360:v)
function fixture(scenario,split,i){
  const alt=split==='alternate',phase=alt?1.61:.22,sign=alt?-1:1,time=i*periodMs
  const b=5.6*sign,reentry2=scenario==='timeout'?timeoutSecond:secondReturn
  // Learn A (0..19), B (48..66); then leave both and drift. Return A, then
  // travel to B. Every movement, including near aliases, is continuous.
  const x0=b*(ramp(i,20,48)-ramp(i,104,124))
  const z0=4.4*(ramp(i,67,90)-ramp(i,105,124))
  const leaveA=firstReturn+10, travelB=reentry2-25
  const xB=b*ramp(i,travelB,reentry2)
  const firstAlias=['singleAlias','conflictingReturns','bothAliases','multiViewAlias'].includes(scenario)
  const secondAlias=['bothAliases','multiViewAlias'].includes(scenario)
  const aliasShift=1.05*sign*(Number(firstAlias)*(ramp(i,104,124)-ramp(i,travelB,reentry2))+
    Number(secondAlias)*ramp(i,travelB,reentry2))
  const cameraBase=[x0+xB+aliasShift,0,z0]
  const translated=scenario.startsWith('multiView')
  const rotationOnly=scenario==='rotationBias'
  // Pre-return archives have 4.75 s of visibility. Stay put for learning
  // the first four captures, then translate laterally in measured ~45 cm
  // increments over each 750 ms observation interval. The return camera
  // comes back to the archive side. No pose estimate output sets this path.
  let viewShift=0
  if(translated){
    if(i<20)viewShift= -.9+1.8*ramp(i,3,15)-.9*ramp(i,15,20)
    else if(i>=42&&i<48)viewShift=-.9*ramp(i,42,48)
    else if(i>=48&&i<67)viewShift=-.9+1.8*ramp(i,51,63)-.9*ramp(i,63,67)
    else if(i>=124&&i<firstReturn)viewShift=-.9*ramp(i,124,firstReturn)
    else if(i>=firstReturn&&i<leaveA)viewShift=-.9
    else if(i>=leaveA&&i<travelB+5)viewShift=-.9*(1-ramp(i,leaveA,travelB+5))
    else if(i>=travelB+5&&i<reentry2)viewShift=-.9*ramp(i,travelB+5,reentry2)
    else if(i>=reentry2)viewShift=-.9
  }
  const trueT=rotationOnly?add(cameraBase,[0,1.28,0]):translated?
    add(cameraBase,[sign*viewShift,1.28,0]):
    add(cameraBase,[.11*Math.sin(i*.105+phase),1.28+.022*Math.cos(i*.17+phase),.10*Math.sin(i*.123+phase)])
  // Yaw can change a great deal without providing triangulation baseline.
  const trueYaw=rotationOnly?.14*Math.sin(i*.36+phase):.035*Math.sin(i*.113+phase)
  const truePitch=.012*Math.cos(i*.187+phase)
  const real=pose(time,trueT,trueYaw,truePitch)
  // Continuous frame drift introduced after both areas were learned, with
  // the identical transform across the two return visits.
  const drift=!['dualStable','singleAlias','conflictingReturns','bothAliases','multiViewAlias'].includes(scenario)
  const strength=drift?ramp(i,67,123):0
  const yawBias=rad((alt?-5.7:4.9)*strength)
  const translation=[(alt?-.78:.65)*strength,.045*strength,-.16*sign*strength]
  const jitter=[.0027*Math.sin(i*1.13+phase),.0019*Math.sin(i*1.49+phase),.0029*Math.cos(i*1.41+phase)]
  const recorded=pose(time,add(add(rotate(trueT,yawBias),translation),jitter),
    trueYaw+yawBias+.00048*Math.sin(i*1.64+phase),truePitch)
  const inA=i<20||i>=firstReturn&&i<leaveA
  const inB=i>=48&&i<=66||i>=reentry2
  const visible=inA||inB&&!(['singleReturn','singleAlias'].includes(scenario)&&i>=reentry2)
  const visit=inA?0:1,baseX=visit?b:0,isReturning=i>=firstReturn
  const shift=visit?(isReturning&&secondAlias?1.05*sign:0):(isReturning&&firstAlias?1.05*sign:0)
  // Motion/occlusion stress probes are deliberately never structural landmarks.
  // Add a person and cone only in this controlled test scene; keep the four
  // known structural references at independently measured depths.
  const moving=[{key:'cone',label:'traffic cone',xyz:[-.5,.25,-2.04],width:.24,height:.38},
    {key:'person',label:'person',xyz:[.03,.94,-2.75],width:.28,height:1.15}]
  const objects=scenario==='dynamicObjects'?[...template,...moving]:template
  const truth=objects.map(obj=>{
    const xyz=add(obj.xyz,[baseX+shift,0,0])
    if(visit&&isReturning&&scenario==='changedSecond'&&obj.key==='east'){
      xyz[0]+=.34;xyz[2]+=.13
    }
    if(scenario==='dynamicObjects'&&['trash can','traffic cone','person'].includes(obj.label)){
      const direction=obj.label==='trash can'?1:obj.label==='traffic cone'?-1:.5
      xyz[0]+=direction*(.13*Math.sin(i*.49+phase)+(isReturning?.18:0))
    }
    const appearance=obj.appearance?(visit?modHue(obj.appearance,75):obj.appearance.slice()):undefined
    return {...obj,xyz,appearance,missing:!visible||
      visit&&isReturning&&scenario==='partialSecond'&&obj.key==='east'}
  })
  const detections=[],surfaces=[]
  function box(obj,dx=0,score=.94){
    const xyz=[...obj.xyz]
    xyz[0]+=dx+.0022*Math.sin(i*1.29+obj.xyz[0]+phase)
    xyz[1]+=.0025*Math.cos(i*1.47+obj.xyz[1]+phase)
    const [u,v,z]=project(xyz,real)
    const w=real.projection[0]*obj.width/(2*z),h=real.projection[5]*obj.height/(2*z)
    assert.ok(u-w/2>.002&&v-h/2>.002&&u+w/2<.998&&v+h/2<.998,
      [scenario,split,i,obj.key,u,v,z].join('/'))
    return {label:obj.label,score,box:[u-w/2,v-h/2,w,h],
      ...(scenario==='noDescriptors'||!obj.appearance?{}:{streetAppearance:obj.appearance})}
  }
  for(const obj of truth){
    if(obj.missing)continue
    const poor=['westStore','east'].includes(obj.key)
    const mixed=scenario==='mixedDepth'&&poor
    const misleading=scenario==='scoreMismatch'&&poor
    // Two genuinely poorer-depth landmarks have visibly dispersed depth
    // patches; in scoreMismatch they nevertheless have high detector scores.
    // Other landmarks receive low scores, to explicitly test why detector
    // confidence is not metric uncertainty.
    const score=mixed?.77:scenario==='scoreMismatch'?(misleading?.98:.77):.94
    // An apparent centre is not always the same physical location on
    // a storefront. Shift alternate learned normal samples of two facades
    // horizontally in opposite directions, with fixed preregistered phase.
    // All other observations and the true physical object remain unchanged.
    const learnI=inA?i:i-48
    const centreError=scenario==='multiViewWrongCenters'&&poor&&!isReturning&&learnI>=4?
      (obj.key==='east'?-1:1)*.045*Math.sign(Math.sin((learnI-3)*Math.PI/5+phase)):0
    const det=box(obj,centreError,score);detections.push(det)
    // Later views challenge the initial depth estimate without changing the
    // physical reference. Fixed seed/phases; no observed output used here.
    const structural=['entrance','storefront'].includes(obj.label)
    const noisy=scenario==='noisyDrift'&&structural?
      (!isReturning?.018:.001)+.004*Math.sin(i*.89+obj.xyz[0]*2.1+phase):0
    const bias=mixed||misleading?(!isReturning?.037:.004):
      scenario==='coherentBias'&&structural?.042:
      ['multiViewBias','rotationBias','multiViewWrongCenters'].includes(scenario)&&structural?.064:0
    // Depth perturbations are axial metres, not ground truth translations.
    const spread=mixed||misleading?.033:0
    surfaces.push({box:det.box,z:obj.xyz[2]+noisy+bias,spread})
  }
  if(i%2)detections.reverse()
  const {worldFromCamera:m,projection:p}=real
  const sensor={width:192,height:144,getDepthInMeters(u,v){
    // Nearest parallel world-Z plane, axial depth. During the route the
    // supplied depth sees an ideal wall but no landmarks/detector output.
    if(!visible)return 4+.002*Math.cos(i*1.83+v*7+u*5+phase)
    const surface=surfaces.filter(({box:[l,t,w,h]})=>
      u>=l&&v>=t&&u<=l+w&&v<=t+h).sort((a,b)=>b.z-a.z)[0]
    const z=Math.max(-4.82,surface?.z??-4.82)
    const rayZ=(2*u-1)*m[2]/p[0]+(1-2*v)*m[6]/p[5]-m[10]
    return (z-m[14])/rayZ+.0028*Math.cos(i*1.83+v*7+u*5+phase)+
      (surface?.spread??0)*Math.sin(u*171+v*133+i*.37+phase)
  }}
  return {truth,real,recorded,sensor,trueT,trueYaw,yawBias,translation,detections,
    reset:scenario==='resetBetween'&&i===firstReturn+16,
    interrupt:scenario==='interruptBetween'&&i===firstReturn+16,
    late:scenario==='lateBetween'&&i===firstReturn+16}
}
const sequences=['development','alternate'].flatMap(split=>scenarios.map(scenario=>({
  split,scenario,sequence:Array.from({length:scenario==='timeout'?timeoutFrames:ordinaryFrames},
    (_,i)=>fixture(scenario,split,i))
})))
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
assert.equal(fixtureSha,'519d078c800e4b62fadc893c545f37e40bae49745a539f9ffd70ae83c6170d35')
const current=await import('../demo/semantic-map.mjs')
const versions={
  multiview:{api:current,options:{multiviewMap:true}},
  uncertainty:{api:current,options:{uncertaintyMap:true}},
  joint:{api:current,options:{jointMap:true}},
  disabled:{api:current,options:{}}
}
const baseline=process.argv.slice(2).find(x=>!x.startsWith('--'))
if(!baseline&&!process.argv.includes('--explore'))throw Error('Strict comparison requires the extracted v0.26 demo directory')
if(baseline){
  const api=await import(pathToFileURL(resolve(baseline,'semantic-map.mjs')))
  versions.previousUncertainty={api,options:{uncertaintyMap:true}}
  versions.previousJoint={api,options:{jointMap:true}}
  versions.previousOff={api,options:{}}
}
const yaw=m=>Math.atan2(m[8],m[10])
const rms=(a,convert)=>a.length?convert(Math.sqrt(a.reduce((x,y)=>x+y*y,0)/a.length)):null
function replay(api,options,sequence,scenario){
  const multiview=options.multiviewMap===true,uncertain=options.uncertaintyMap===true||multiview
  const joint=options.jointMap===true||uncertain,graph=options.poseGraph===true||joint
  const map=new api.SemanticMap(options)
  const cameraDigest=createHash('sha256')
  const reentry2=scenario==='timeout'?timeoutSecond:secondReturn
  let hints=null,previousToken=null,firstClosure=null,closureTotal=0,loopCount=0,maxPlaces=0,
    heldReturn=0,visibleProbeFrames=0,lastProbe=null,resetBefore=null,
    maxPoseShift=0,maxOffset=0,maxAngle=0,duplicateSlots=0,maxGraphNodes=0,maxGraphSegments=0
  const tailPosition=[],tailYaw=[],tailProbe=[],tailRawPosition=[],tailRawYaw=[],firstTailPosition=[]
  const states={},routeStates={},graphStates={},trace=[]
  const dynamicCaptures=Object.fromEntries(['traffic cone','trash can','person'].map(l=>[l,{detected:0,current:0}]))
  for(const [i,f] of sequence.entries()){
    const {truth,real,recorded,sensor,detections,reset,interrupt,late,trueT,trueYaw}=f
    if(reset){
      map.clear();hints=null;loopCount=0
      const before=map.correctedPose(recorded).worldFromCamera
      resetBefore={poseErrorCm:cm(distance(before.slice(12,15),recorded.worldFromCamera.slice(12,15))),
        yawDeg:degree(Math.abs(angleDiff(yaw(before),yaw(recorded.worldFromCamera)))),
        places:map.correction.loop?.places??0,closures:map.correction.loop?.closures??0}
      assert.deepEqual(resetBefore,{poseErrorCm:0,yawDeg:0,places:0,closures:0})
      if(graph)assert.equal(map.trajectory?.nodes?.length??0,0)
      if(joint)assert.equal(map.trajectory?.landmarks?.length??0,0)
    }
    let updates=[]
    if(interrupt){
      map.interrupt(recorded.time)
      hints=null
    }else if(late){
      assert.ok(previousToken)
      // Replay the prior capture at the next instant; SemanticMap's own
      // provenance and time gate must refuse this old callback.
      assert.deepEqual(map.ingest(previousToken,detections,recorded.time+30),[])
      hints=null
    }else{
      const token=api.snapshotDepth(recorded,sensor,hints)
      assert.ok(token,`snapshot ${scenario}/${i}`)
      hints=api.depthHints(token,detections.map(d=>({...d,u:d.box[0]+d.box[2]/2,v:d.box[1]+d.box[3]/2})))
      updates=map.ingest(token,detections,recorded.time+30)
      previousToken=token
    }
    const status=map.correction??{}
    const loop=status.loop
    const route=status.route
    const graphStatus=status.graph
    const pins=map.visible(recorded.time+30)
    for(const [label,count] of Object.entries(dynamicCaptures)){
      if(detections.some(p=>p.label===label))count.detected++
      if(pins.some(p=>p.current&&p.label===label))count.current++
    }
    const corrected=map.correctedPose(recorded)
    assert.equal(corrected.time,recorded.time)
    assert.deepEqual(corrected.projection,recorded.projection)
    assert.ok(corrected.worldFromCamera.every(Number.isFinite))
    cameraDigest.update(JSON.stringify([corrected.time,corrected.worldFromCamera]))
    assert.equal(pins.length,new Set(pins.map(p=>p.number)).size)
    assert.equal(updates.length,pins.filter(p=>p.current&&p.seen===recorded.time).length)
    assert.ok(updates.every(p=>p.seen===recorded.time))
    const raw=recorded.worldFromCamera,m=corrected.worldFromCamera
    const poseShift=distance(m.slice(12,15),raw.slice(12,15))
    maxPoseShift=Math.max(maxPoseShift,poseShift)
    maxOffset=Math.max(maxOffset,Math.hypot(...status.offset??zero()))
    maxAngle=Math.max(maxAngle,Math.abs(angleDiff(yaw(m),yaw(raw))))
    maxPlaces=Math.max(maxPlaces,loop?.places??0)
    maxGraphNodes=Math.max(maxGraphNodes,graphStatus?.nodes??0)
    maxGraphSegments=Math.max(maxGraphSegments,graphStatus?.segments??0)
    const next=loop?.closures??0
    if(next>loopCount){
      closureTotal+=next-loopCount
      if(firstClosure===null)firstClosure=i
    }
    loopCount=next
    if(i>=firstReturn){
      if(status.blocked||loop?.state==='candidate')heldReturn++
      if(loop)states[loop.state]=(states[loop.state]??0)+1
      if(route)routeStates[route.state]=(routeStates[route.state]??0)+1
      if(graphStatus)graphStates[graphStatus.state]=(graphStates[graphStatus.state]??0)+1
      const probe=truth.find(t=>t.key==='probe')
      const shown=pins.filter(p=>p.current&&p.label==='trash can')
      if(shown.length>1)duplicateSlots++
      if(shown.length){
        visibleProbeFrames++
        lastProbe=Math.min(...shown.map(p=>distance(p.xyz,probe.xyz)))
      }else lastProbe=null
      if(i>=firstReturn+4&&i<firstReturn+10)firstTailPosition.push(distance(m.slice(12,15),trueT))
      if(i>=sequence.length-tail){
        tailPosition.push(distance(m.slice(12,15),trueT))
        tailYaw.push(Math.abs(angleDiff(yaw(m),trueYaw)))
        tailRawPosition.push(distance(raw.slice(12,15),trueT))
        tailRawYaw.push(Math.abs(angleDiff(yaw(raw),trueYaw)))
        if(lastProbe!==null)tailProbe.push(lastProbe)
      }
    }
    if([19,48,66,95,firstReturn,firstReturn+1,firstReturn+2,firstReturn+3,firstReturn+9,
      reentry2,reentry2+1,reentry2+2,reentry2+3,sequence.length-1].includes(i))
      trace.push({frame:i,loop:loop?.state??null,places:loop?.places??0,closures:loop?.closures??0,
        ...(graph?{route:route?.state??null,graph:graphStatus?.state??null}:{}),
        ...(joint?{joint:graphStatus?.joint??null}:{}),
        currentPins:pins.filter(p=>p.current).length,poseCm:cm(distance(m.slice(12,15),trueT)),
        yawDeg:degree(Math.abs(angleDiff(yaw(m),trueYaw)))})
  }
  const trajectory=map.trajectory
  const path=trajectory?.nodes?.map(node=>{
    const index=node.time/periodMs
    assert.ok(Number.isInteger(index)&&sequence[index], 'graph node must come from a recorded capture')
    const known=sequence[index]
    return {time:node.time,segment:node.segment,
      rawCm:cm(distance(node.raw,known.trueT)),optimizedCm:cm(distance(node.position,known.trueT)),
      rawYawDeg:degree(Math.abs(angleDiff(node.rawYaw,known.trueYaw))),
      optimizedYawDeg:degree(Math.abs(angleDiff(node.yaw,known.trueYaw)))}
  })??[]
  // Match the original archived measurement, never the optimized position,
  // against the four fixed truth points per known learning region. This keeps
  // error metrics honest when a geometrically indistinguishable alias wins.
  const truths= [0,60].flatMap(i=>sequence[i].truth.filter(p=>['entrance','storefront'].includes(p.label))
    .map(p=>({label:p.label,xyz:p.xyz,key:p.key,region:i===0?'A':'B'})))
  const landmarkRows=(trajectory?.landmarks??[]).map(l=>{
    assert.ok(['entrance','storefront'].includes(l.label),'moving/mutable object leaked into graph')
    assert.ok(typeof l.id==='string'&&l.position?.length===3&&l.observedPosition?.length===3)
    assert.ok(l.position.every(Number.isFinite)&&l.observedPosition.every(Number.isFinite))
    assert.ok(l.observations>=2,'joint landmark has insufficient observations')
    const candidates=truths.filter(p=>p.label===l.label).sort((a,b)=>distance(l.observedPosition,a.xyz)-distance(l.observedPosition,b.xyz))
    const truth=candidates[0]
    return {id:l.id,label:l.label,truth:truth.region+':'+truth.key,
      observedCm:cm(distance(l.observedPosition,truth.xyz)),
      optimizedCm:cm(distance(l.position,truth.xyz)),observations:l.observations,
      ...(uncertain&&l.uncertainty?{uncertainty:l.uncertainty}:{}),
      ...(multiview?{beforeMultiviewCm:l.depthPosition?cm(distance(l.depthPosition,truth.xyz)):null,
        multiview:l.multiview??null}:{})}
  })
  assert.equal(landmarkRows.length,new Set(landmarkRows.map(l=>l.id)).size)
  const landmarkFactorRows=trajectory?.landmarkObservations??[]
  for(const observation of landmarkFactorRows){
    assert.ok(landmarkRows.some(l=>l.id===observation.landmarkId),'orphan joint factor')
    assert.ok(trajectory.nodes.some(n=>n.time===observation.time),'unmeasured factor time')
    if(multiview){
      assert.ok(['normal','candidate'].includes(observation.kind),'unproven or untagged factor')
      const camera=trajectory.nodes.find(n=>n.time===observation.time)
      const landmark=trajectory.landmarks.find(l=>l.id===observation.landmarkId)
      assert.ok(distance(landmark.position,add(camera.position,rotate(observation.local,camera.yaw)))<=.100000001,
        'multi-view update relaxed all-factor hard depth residual')
    }
    if(uncertain){
      assert.ok(Number.isFinite(observation.sigma)&&observation.sigma>=.015&&observation.sigma<=.12,
        'uncertainty factor without bounded measurement sigma in metres')
    }
  }
  if(uncertain&&landmarkRows.length){
    assert.equal(map.correction.graph.joint.uncertaintyAware,true)
    for(const row of landmarkRows){
      const u=row.uncertainty
      assert.ok(u&&Object.values(u).every(Number.isFinite),'non-finite or absent landmark uncertainty')
      assert.ok(u.confidence>=0&&u.confidence<=1&&u.estimatedSigma>0&&u.effectiveSupport>0)
    }
  }
  const qualityGroups=uncertain&&landmarkRows.length?Object.fromEntries([
    ['storefront',landmarkRows.filter(l=>l.label==='storefront')],
    ['entrance',landmarkRows.filter(l=>l.label==='entrance')]
  ].map(([name,group])=>{
    const ids=new Set(group.map(l=>l.id)),factors=landmarkFactorRows.filter(o=>ids.has(o.landmarkId))
    return [name,{landmarkRmsCm:rms(group.map(l=>l.optimizedCm),round),archiveRmsCm:rms(group.map(l=>l.observedCm),round),
      sigmaMeanCm:cm(factors.reduce((s,o)=>s+o.sigma,0)/factors.length),
      sigmaMinCm:cm(Math.min(...factors.map(o=>o.sigma))),sigmaMaxCm:cm(Math.max(...factors.map(o=>o.sigma))),
      evidenceIndexMean:round(group.reduce((s,l)=>s+l.uncertainty.confidence,0)/group.length)}]
  })):null
  const landmarkPositionDigest=createHash('sha256').update(JSON.stringify((trajectory?.landmarks??[])
    .map(l=>[l.id,multiview?(l.depthPosition??l.position):l.position]))).digest('hex')
  if(multiview&&landmarkRows.length){
    assert.equal(map.correction.graph.joint.multiviewAware,true)
    assert.ok(landmarkRows.every(l=>l.multiview&&Number.isFinite(l.beforeMultiviewCm)),
      'missing before/after conditional multiview evidence')
  }
  const factorDigest=createHash('sha256').update(JSON.stringify(landmarkFactorRows
    .map(f=>[f.time,f.landmarkId,f.local,f.sigma]))).digest('hex')
  const landmarkMetrics={beforeRefinePositionDigest:landmarkPositionDigest,factorDigest,landmarks:landmarkRows.length,factors:landmarkFactorRows.length,
    truthCoverage:new Set(landmarkRows.filter(l=>l.observedCm<50).map(l=>l.truth)).size,
    rawArchiveRmsCm:rms(landmarkRows.map(l=>l.observedCm),round),
    optimizedLandmarkRmsCm:rms(landmarkRows.map(l=>l.optimizedCm),round),
    maxOptimizedErrorCm:landmarkRows.length?Math.max(...landmarkRows.map(l=>l.optimizedCm)):null,
    byLandmark:landmarkRows,diagnostics:map.correction.graph?.joint??null,
    ...(multiview?{beforeMultiviewRmsCm:rms(landmarkRows.map(l=>l.beforeMultiviewCm).filter(Number.isFinite),round),
      multiviewRefined:landmarkRows.filter(l=>l.multiview?.applied===true).length,
      multiviewReasons:Object.fromEntries([...new Set(landmarkRows.map(l=>l.multiview?.reason).filter(Boolean))]
        .map(reason=>[reason,landmarkRows.filter(l=>l.multiview?.reason===reason).length])),
      normalObservations:landmarkFactorRows.filter(o=>o.kind==='normal').length,
      candidateObservations:landmarkFactorRows.filter(o=>o.kind==='candidate').length}:{}),
    ...(qualityGroups?{qualityGroups}:{})}
  const historical=path.filter(n=>firstClosure!==null&&n.time<=firstClosure*periodMs)
  const graphMetrics=graph?{
    cameraPoseDigest:createHash('sha256').update(JSON.stringify((trajectory?.nodes??[])
      .map(n=>[n.time,n.segment,n.position,n.yaw]))).digest('hex'),
    nodes:trajectory?.nodes?.length??0,edges:trajectory?.edges?.length??0,
    constraints:trajectory?.constraints?.length??0,closures:map.correction.graph?.closures??0,
    maxNodes:maxGraphNodes,maxSegments:maxGraphSegments,historyNodes:historical.length,
    historyRawRmsCm:rms(historical.map(n=>n.rawCm),round),
    historyOptimizedRmsCm:rms(historical.map(n=>n.optimizedCm),round),
    historyRawYawRmsDeg:rms(historical.map(n=>n.rawYawDeg),round),
    historyOptimizedYawRmsDeg:rms(historical.map(n=>n.optimizedYawDeg),round),
    historySeries:historical.map(n=>[n.time,n.segment,n.rawCm,n.optimizedCm]),
    routeStates,graphStates,
    // The complete keyframe set is used above for RMSE. Keep the checked-in
    // report compact; --full-path exports the detailed per-node error trace.
    path:process.argv.includes('--full-path')?path:historical.filter((_,i)=>i%10===0||i===historical.length-1)
  }:null
  return {cameraDigest:cameraDigest.digest('hex'),closures:closureTotal,firstClosureFrame:firstClosure,
    firstClosureAfterMs:firstClosure===null?null:(firstClosure-firstReturn)*periodMs,
    firstReturnPoseRmsCm:rms(firstTailPosition,cm),
    maxPlaces,heldReturn,tailPoseRmsCm:rms(tailPosition,cm),tailYawRmsDeg:rms(tailYaw,degree),
    tailProbeRmsCm:rms(tailProbe,cm),tailProbeFrames:tailProbe.length,
    rawTailPoseRmsCm:rms(tailRawPosition,cm),rawTailYawRmsDeg:rms(tailRawYaw,degree),
    maxPoseShiftCm:cm(maxPoseShift),maxOffsetCm:cm(maxOffset),maxYawDeg:degree(maxAngle),
    visibleProbeFrames,duplicateSlots,dynamicCaptures,resetBefore,states,trace,...(graph?{graph:graphMetrics}:{}),...(joint?{joint:landmarkMetrics}:{})}
}
const rows=[],runtimes={}
const only=process.argv.find(x=>x.startsWith('--only='))?.slice(7).split(',')
const selectedModes=process.argv.find(x=>x.startsWith('--modes='))?.slice(8).split(',')
if((only||selectedModes)&&!process.argv.includes('--explore'))throw Error('subset requires --explore')
if(selectedModes)for(const key of Object.keys(versions))if(!selectedModes.includes(key))delete versions[key]
for(const {split,scenario,sequence} of sequences.filter(r=>!only||only.includes(r.scenario))){
  const results={}
  for(const [name,{api,options}] of Object.entries(versions)){
    const start=performance.now()
    results[name]=replay(api,options,sequence,scenario)
    runtimes[name]=(runtimes[name]??0)+performance.now()-start
  }
  rows.push({split,scenario,...results})
}

if(!process.argv.includes('--explore')){
  for(const row of rows){
    const {scenario,multiview:a,uncertainty:u,joint:j,disabled:d,previousUncertainty:v,previousJoint:p,previousOff:o}=row
    assert.deepEqual(u,v,`uncertainty opt-out differs from v0.26: ${row.split}/${scenario}`)
    assert.equal(a.closures,u.closures,`closure changes under conditional landmark refinement ${row.split}/${scenario}`)
    assert.equal(a.tailPoseRmsCm,u.tailPoseRmsCm,`camera error changed in post-refinement ${row.split}/${scenario}`)
    assert.equal(a.tailYawRmsDeg,u.tailYawRmsDeg)
    assert.equal(a.cameraDigest,u.cameraDigest,'every per-capture live camera matrix must match')
    assert.equal(a.graph.cameraPoseDigest,u.graph.cameraPoseDigest,'every stored historical camera pose must match')
    assert.equal(a.joint.beforeRefinePositionDigest,u.joint.beforeRefinePositionDigest,'depth-only landmark position changed from v0.26')
    assert.equal(a.joint.factorDigest,u.joint.factorDigest,'underlying capture factor contents changed')
    assert.equal(a.joint.normalObservations+a.joint.candidateObservations,a.joint.factors)
    if(a.joint.landmarks){
      assert.equal(a.joint.multiviewRefined,a.joint.diagnostics.multiview.refinedLandmarks)
      assert.ok(a.joint.diagnostics.multiview.maxAppliedShift<=.060000001)
      for(const l of a.joint.byLandmark){
        if(l.multiview.applied){
          assert.ok(l.multiview.independentViews>=3&&l.multiview.baseline>=.35&&l.multiview.rawBaseline>=.35&&l.multiview.parallaxDeg>=5)
          assert.equal(l.multiview.biasSupported,true)
        }else assert.equal(l.beforeMultiviewCm,l.optimizedCm)
      }
      if(scenario==='multiViewWrongCenters')assert.ok(a.joint.byLandmark.filter(l=>l.label==='storefront')
        .every(l=>!l.multiview.applied),'conflicting storefront bearings were refined')
    }
    assert.deepEqual(a.graph.historySeries,u.graph.historySeries,`historical camera poses changed ${row.split}/${scenario}`)
    if(p)assert.deepEqual(j,p,`joint opt-out differs from v0.26: ${row.split}/${scenario}`)
    if(o)assert.deepEqual(d,o,`full opt-out differs from v0.26: ${row.split}/${scenario}`)
    assert.ok(a.maxPlaces<=12&&a.graph.maxNodes<=120)
    assert.ok(a.maxOffsetCm<=200.1&&a.maxYawDeg<=20.1)
    assert.equal(a.duplicateSlots,0)
    assert.ok(a.joint.landmarks<=64&&a.joint.factors<=512)
    // Strict mode should not silently publish a graph without landmarks
    // on an accepted dual-region joint closure.
    if(a.closures){
      assert.ok(a.joint.landmarks>=4&&a.joint.factors>=2*a.joint.landmarks)
      assert.ok(a.joint.truthCoverage>=4)
      assert.ok(a.graph.constraints>=2)
      assert.equal(a.graph.closures,a.closures)
    }
    if(['dualDrift','dualStable','noisyDrift','dynamicObjects'].includes(scenario)){
      assert.equal(a.closures,1,`joint positive did not close ${row.split}/${scenario}`)
      assert.ok(a.tailPoseRmsCm<8&&a.tailYawRmsDeg<2)
      assert.ok(a.joint.truthCoverage===8&&a.joint.landmarks===8)
      assert.ok(a.joint.optimizedLandmarkRmsCm<8)
      assert.ok(a.firstClosureFrame>=secondReturn+2)
      assert.ok(a.joint.diagnostics.cost<=a.joint.diagnostics.initialCost+1e-9)
      assert.ok(a.joint.diagnostics.residualRMSE<=.10)
      if(scenario==='dynamicObjects'){
        for(const count of Object.values(a.dynamicCaptures))assert.ok(count.detected>0&&count.current>0)
      }
    }else if(['mixedDepth','scoreMismatch','coherentBias'].includes(scenario)){
      assert.equal(a.closures,1,`known dual return held ${row.split}/${scenario}`)
      assert.ok(a.tailPoseRmsCm<8&&a.joint.truthCoverage===8&&a.joint.landmarks===8)
      // Score alone must not reverse the measured depth-quality distinction.
      if(scenario!=='coherentBias'){
        const {storefront,entrance}=a.joint.qualityGroups
        assert.ok(storefront.sigmaMeanCm>entrance.sigmaMeanCm,'heterogeneous depth did not increase heuristic scale')
      }
    }else if(['multiViewBias','multiViewClean','rotationBias'].includes(scenario)){
      assert.equal(a.closures,1,`known dual return held ${row.split}/${scenario}`)
      assert.ok(a.tailPoseRmsCm<8&&a.joint.truthCoverage===8&&a.joint.landmarks===8)
      if(scenario==='rotationBias')assert.equal(a.joint.multiviewRefined,0,'rotation alone qualified as triangulation')
      if(scenario==='multiViewClean')assert.equal(a.joint.multiviewRefined,0,'clean bearings were shifted without a systematic bias')
    }else if(!['bothAliases','multiViewAlias','multiViewWrongCenters','mixedDepth','scoreMismatch','coherentBias'].includes(scenario)){
      assert.equal(a.closures,0,`false joint closure ${row.split}/${scenario}`)
      assert.equal(a.graph.closures,0)
      assert.equal(a.joint.landmarks,0)
    }
    if(scenario==='singleAlias') assert.ok(a.firstReturnPoseRmsCm<3&&a.tailPoseRmsCm<3)
    if(['bothAliases','multiViewAlias'].includes(scenario)&&a.closures) assert.ok(a.tailPoseRmsCm>80)
    if(['interruptBetween','lateBetween'].includes(scenario))assert.ok(a.graph.maxSegments>=2)
    if(scenario==='timeout')assert.ok(a.graph.maxNodes===120)
  }
}
const byScenario={}
function commonHistory(a,b){
  if(!a?.closures||!b?.closures)return null
  const other=new Map(b.graph.historySeries.map(v=>[v[0]+':'+v[1],v]))
  const pairs=a.graph.historySeries.map(v=>[v,other.get(v[0]+':'+v[1])]).filter(p=>p[1])
  assert.ok(pairs.length)
  assert.ok(pairs.every(([x,y])=>x[2]===y[2]),'same timestamp has different raw truth error')
  return {commonNodes:pairs.length,rawCm:rms(pairs.map(([x])=>x[2]),round),
    multiviewRmsCm:rms(pairs.map(([x])=>x[3]),round),uncertainty26RmsCm:rms(pairs.map(([,y])=>y[3]),round)}
}
for(const scenario of scenarios){
  const set=rows.filter(r=>r.scenario===scenario)
  if(!set.length)continue
  byScenario[scenario]=Object.fromEntries(Object.keys(versions).map(name=>{
    const results=set.map(r=>r[name])
    return [name,{closures:results.reduce((s,r)=>s+r.closures,0),
      meanTailPoseRmsCm:round(results.reduce((s,r)=>s+r.tailPoseRmsCm,0)/results.length),
      meanTailYawRmsDeg:round(results.reduce((s,r)=>s+r.tailYawRmsDeg,0)/results.length),
      ...(['multiview','joint','uncertainty','previousUncertainty','previousJoint'].includes(name)?{
        graphHistoryRmsCm:results.map(r=>({raw:r.graph.historyRawRmsCm,optimized:r.graph.historyOptimizedRmsCm}))
      }:{}),
      ...(['multiview','joint','uncertainty','previousUncertainty','previousJoint'].includes(name)?{landmarks:results.map(r=>({correspondences:r.joint.landmarks,truthCoverage:r.joint.truthCoverage,
        observations:r.joint.factors,rawArchiveRmsCm:r.joint.rawArchiveRmsCm,jointRmsCm:r.joint.optimizedLandmarkRmsCm,
        ...(name==='multiview'?{refined:r.joint.multiviewRefined,preRefineRmsCm:r.joint.beforeMultiviewRmsCm}:{} )}))}:{}),
      firstClosureAfterMs:results.map(r=>r.firstClosureAfterMs),
      tailProbeFrames:results.reduce((s,r)=>s+r.tailProbeFrames,0)}]
  }))
}
const selected=sequences.filter(r=>!only||only.includes(r.scenario))
const frameCount=selected.reduce((s,r)=>s+r.sequence.length,0)
const ingestCalls=selected.reduce((s,r)=>s+r.sequence.filter(f=>!f.interrupt).length,0)
const report={fixtureSha,baseline:'7136041d3f63e6e5c427c860ac7f78d9fbe4c22c',
  benchmark:'Synthetic SemanticMap, no real-world or device accuracy claim.',
  ordinaryFrames,timeoutFrames,periodMs,firstReturnFrame:firstReturn,secondReturnFrame:secondReturn,
  timeoutSecondFrame:timeoutSecond,tailFrames:tail,
  routes:rows.length,counts:{routes:rows.length,captures:frameCount,modes:Object.keys(versions).length,
    replayedFrames:frameCount*Object.keys(versions).length,ingestCalls:ingestCalls*Object.keys(versions).length},
  strictMode:!process.argv.includes('--explore'),
  parityCompared:baseline&&!process.argv.includes('--explore')?['uncertainty','joint','disabled']:[],
  runtimeHostMs:Object.fromEntries(Object.entries(runtimes).map(([k,v])=>[k,Math.round(v)])),
  byScenario,rows:rows.map(({split,scenario,...results})=>({split,scenario,
    commonHistory:commonHistory(results.multiview,results.previousUncertainty??results.uncertainty),
    ...Object.fromEntries(Object.entries(results).filter(([name])=>process.argv.includes('--explore')||['multiview','uncertainty'].includes(name)).map(([name,r])=>{
      const {trace,...metrics}=r
      if(metrics.graph&&!process.argv.includes('--full-path')){
        const {historySeries,...rest}=metrics.graph;metrics.graph=rest
      }
      return [name,process.argv.includes('--full-path')?r:metrics]
    }))}))}
// One JSON line per route keeps a large machine-produced artifact compact,
// while the aggregate section remains immediately readable.
const {rows:routeReports,byScenario:scenarioReports,...aggregate}=report
console.log(JSON.stringify(aggregate,null,2).slice(0,-2)+',\n  "byScenario": {\n'+
  Object.entries(scenarioReports).map(([name,result])=>'    '+JSON.stringify(name)+': '+JSON.stringify(result)).join(',\n')+
  '\n  },\n  "rows": [\n'+routeReports.map(row=>'    '+JSON.stringify(row)).join(',\n')+'\n  ]\n}')
