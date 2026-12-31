import assert from 'node:assert/strict'
import {test} from 'node:test'
import {SemanticMap,semanticLayer,snapshotDepth,depthHints} from './semantic-map.mjs'
import {testCamera,measure,cameraPoint} from './motion.mjs'

const depth=(getDepthInMeters=()=>2)=>({width:192,height:144,getDepthInMeters})
const snap=(time,pose=testCamera(),info=depth())=>snapshotDepth({time,...pose},info)
const box=(label,u=.5,v=.5,score=.92,size=.2)=>({
  label,score,box:[u-size/2,v-size/2,size,size],depth:.99
})
const close=(a,b)=>assert.ok(Math.abs(a-b)<1e-5,a+' != '+b)
const same=(a,b)=>a.forEach((n,i)=>close(n,b[i]))
const project=(world,pose,label)=>box(label,...measure(world,pose).screen)

test('automatic layers are Turkish-labelled candidates, not saved landmarks',()=>{
  for(const label of ['person','bird','pedestrian','dog','cat'])assert.equal(semanticLayer(label),0)
  for(const label of ['car','traffic cone','trash can','chair','barrier','unknown'])assert.equal(semanticLayer(label),1)
  for(const label of ['Traffic_Light','Stop Sign','fire hydrant','hydrant','parking meter','bench','entrance']){
    assert.equal(semanticLayer(label),2)
  }
  const map=new SemanticMap()
  const fresh=map.ingest(snap(0),[box('person',.2),box('trash can'),box('traffic light',.8)],10)
  assert.deepEqual(fresh.map(p=>[p.number,p.layer,p.name,p.candidate]),[
    [25,0,'Yaya',false],[26,1,'Çöp kutusu',false],[27,2,'Trafik ışığı',true]
  ])
  for(const p of fresh){
    assert.ok(p.automatic)
    assert.ok(Object.isFrozen(p) && Object.isFrozen(p.xyz))
    for(const field of ['id','frame','image','box','depth','memo'])assert.ok(!(field in p))
  }
  fresh.length=0
  assert.equal(map.visible(10).length,3)
  assert.equal(JSON.stringify(map),'{}')
})

test('captured pose and axial depth are detached, including asymmetric frusta',()=>{
  const pose=testCamera({x:1.2,y:-.2,forward:.4,yaw:18,pitch:-11,roll:19,aspect:.71})
  pose.projection[8]=.12
  pose.projection[9]=-.07
  const uv=[.27,.66]
  let reads=0
  const info=depth(()=>{reads++;return 2.5})
  const token=snap(40,pose,info)
  assert.equal(reads,48*48)
  assert.deepEqual(Object.keys(token),['time'])
  const original={worldFromCamera:[...pose.worldFromCamera],projection:[...pose.projection]}
  pose.worldFromCamera.fill(NaN)
  pose.projection.fill(NaN)
  info.getDepthInMeters=()=>{throw Error('frame ended')}
  const [pin]=new SemanticMap().ingest(token,[box('bench',...uv)],240)
  same(measure(pin.xyz,original).screen,uv)
  close(cameraPoint(pin.xyz,original.worldFromCamera)[2],-2.5)
})

test('a fixed marker stays at its world point over translated, tilted and rotated views',()=>{
  const map=new SemanticMap()
  const world=[.1,.02,-2.5]
  for(let i=0;i<20;i++){
    const t=i*200
    const view=testCamera({x:.02*i,y:.01*i,forward:.01*i,yaw:-.6*i,pitch:3,roll:i})
    const d=-cameraPoint(world,view.worldFromCamera)[2]
    const [pin]=map.ingest(snap(t,view,depth(()=>d)),[project(world,view,'stop sign')],t+60)
    same(pin.xyz,world)
    assert.equal(pin.number,25)
    assert.equal(map.visible(t+100).length,1)
  }
})

test('invalid sensor geometry, detached buffers and unavailable depths fail closed',()=>{
  const pose=testCamera()
  for(const info of [null,{}, {...depth(),width:2}, {...depth(),transform:{matrix:pose.worldFromCamera}},
    {...depth(),projectionMatrix:pose.projection,transform:{matrix:testCamera({x:.1}).worldFromCamera}},
    ...[NaN,Infinity,.29,0,5.01].map(d=>depth(()=>d)),
    depth((u,v)=>{if(v>.8)throw Error('expired');return 3})]){
    assert.equal(snap(0,pose,info),null)
  }
  assert.equal(snap(NaN),null)
  assert.equal(snap(0,testCamera({x:Infinity})),null)
  const map=new SemanticMap()
  assert.deepEqual(map.ingest(null,[box('person')],0),[])
  assert.deepEqual(map.ingest({time:0},[box('person')],0),[])
})

test('occlusion, missing centre, small boxes, duplicates and weak detections',()=>{
  for(const read of [
    (u,v)=>u>.5&&u<.53&&v>.5&&v<.53?0:2,
    (u,v)=>u>.5&&u<.53&&v>.5&&v<.53?1:3,
    u=>u<.5?1:3,
    v=>v<.5?NaN:2
  ]){
    const token=snap(0,testCamera(),depth(read))
    assert.ok(token)
    assert.deepEqual(new SemanticMap().ingest(token,[box('car')],20),[])
  }
  const map=new SemanticMap()
  const result=map.ingest(snap(0),[
    null,{},box(''),box('N/A'),box('person',NaN),box('car',.01),box('car',.5,.5,.59),
    box('car',.5,.5,1.1),box('car',.5,.5,.9,.015),
    box('chair',.51,.51,.65),box('chair',.5,.5,.96)
  ],0)
  assert.equal(result.length,1)
  assert.equal(result[0].name,'Sandalye')
  assert.equal(result[0].score,.96)
})

test('a small background outlier does not displace the robust centre depth',()=>{
  const info=depth((u,v)=>u<.5 && v<.5 ? 4 : 2)
  const [pin]=new SemanticMap().ingest(snap(0,testCamera(),info),[box('chair')],0)
  same(pin.xyz,[0,0,-2])
})

test('same-class tracks associate independently of detector order, ambiguous matches stay unrefreshed',()=>{
  const map=new SemanticMap()
  const pair=[box('chair',.36),box('chair',.64)]
  const first=map.ingest(snap(0),pair,20)
  assert.equal(first.length,2)
  const second=map.ingest(snap(500),pair.slice().reverse(),600)
  assert.deepEqual(second.map(p=>p.number),[26,25])
  assert.deepEqual(map.ingest(snap(900),[box('chair')],900),[])
  assert.deepEqual(map.visible(900).map(p=>p.seen),[500,500])
  assert.deepEqual(map.visible(8500),[])
})

test('vehicle motion is inferred in the world frame only, even after several small displacements',()=>{
  const map=new SemanticMap()
  for(let i=0;i<6;i++){
    const t=i*200
    const pose=testCamera({x:i*.15})
    const pin=map.ingest(snap(t,pose),[project([0,0,-2],pose,'car')],t)[0]
    assert.equal(pin.layer,1)
  }
  for(let i=1;i<=4;i++){
    const t=1000+i*100
    const pose=testCamera({x:.75})
    const pin=map.ingest(snap(t,pose),[project([.12*i,0,-2],pose,'car')],t)[0]
    assert.equal(pin.layer,i===4?0:1)
    assert.equal(pin.number,25)
  }
  assert.deepEqual(map.visible(3400),[])
})

test('capture time determines expiry, unobserved people disappear on the next image',()=>{
  const map=new SemanticMap()
  const items=[box('person',.2),box('bicycle'),box('bench',.8)]
  map.ingest(snap(100),items,1300)
  assert.deepEqual(map.visible(2099).map(p=>p.layer),[0,1,2])
  assert.deepEqual(map.visible(2100).map(p=>p.layer),[1,2])
  assert.deepEqual(map.visible(8100).map(p=>p.layer),[2])
  assert.deepEqual(map.visible(30100),[])
  map.ingest(snap(30200),items,30200)
  map.ingest(snap(30300),[],30300)
  assert.deepEqual(map.visible(30300).map(p=>p.layer),[1,2])
})

test('stale, replayed or out-of-order detector results cannot move marks',()=>{
  const map=new SemanticMap()
  const list=[box('person')]
  assert.deepEqual(map.ingest(snap(0),list,1201),[])
  assert.deepEqual(map.ingest(snap(1500),list,1499),[])
  const [first]=map.ingest(snap(1500),list,1500)
  for(const [t,now] of [[1499,1501],[1500,1502],[1501,1501],[1510,NaN]]){
    assert.deepEqual(map.ingest(snap(t),[box('chair')],now),[])
  }
  assert.deepEqual(map.visible(1600),[first])
  map.clear()
  assert.deepEqual(map.visible(0),[])
  assert.equal(map.ingest(snap(1),[box('chair')],1)[0].number,25)
})

test('bounded slots never spill into manual numbering or grow across frames',()=>{
  const map=new SemanticMap()
  for(let i=0;i<5;i++){
    const items=Array.from({length:25},(_,k)=>box('shape '+(i*25+k)))
    map.ingest(snap(i),items,i)
    const active=map.visible(i)
    assert.equal(active.length,20)
    assert.deepEqual(active.map(p=>p.number),Array.from({length:20},(_,k)=>25+k))
  }
})

test('a noisy initial landmark range can recover with two consistent measurements',()=>{
  const map=new SemanticMap()
  const at=(time,z)=>map.ingest(snap(time,testCamera(),depth(()=>z)),[box('stop sign')],time+20)[0]
  const first=at(0,2),second=at(250,2.35),third=at(500,2.37)
  assert.equal(first.number,second.number)
  assert.notEqual(first.xyz,second.xyz)
  assert.equal(second.repeated,false)
  assert.equal(third.xyz,second.xyz)
  assert.equal(third.repeated,true)
  close(third.xyz[2],-2.35)
  assert.equal(map.visible(530).length,1)
})

test('one shop capture occupies no slot, a second world-space match survives camera motion',()=>{
  const map=new SemanticMap()
  const world=[.1,0,-2],pose=testCamera({x:.5})
  const seen=box('storefront')
  const initial=map.ingest(snap(0),[seen,seen,box('entrance')],10)
  assert.deepEqual(initial.map(p=>[p.label,p.number]),[['entrance',25]])
  assert.equal(map.pendingStorefronts,1)
  assert.deepEqual(map.visible(20),initial)
  const [shop]=map.ingest(snap(250,pose),[project(world,pose,'storefront')],260)
  assert.equal(shop.label,'storefront')
  assert.equal(shop.number,26)
  assert.ok(shop.repeated && shop.candidate && Object.isFrozen(shop))
  same(shop.xyz,world)
  assert.equal(map.pendingStorefronts,0)
  assert.equal(map.visible(260).length,2)
})

test('shop evidence is lost on a miss, bad depth, replays, ambiguity or a capture gap',()=>{
  const shot=[box('storefront')]
  for(const interrupt of [
    map=>map.ingest(snap(100),[],100),
    map=>map.ingest(snap(100),[box('storefront',.5,.5,.59)],100),
    map=>map.ingest(snap(100),[box('storefront',.5,.5,.9,.01)],100),
    map=>map.ingest(null,shot,100),
    map=>map.ingest(snap(0),shot,100),
    map=>map.ingest(snap(100,testCamera(),depth(()=>2.25)),shot,100),
    map=>map.ingest(snap(100),[-.14,.14].map(x=>project([x,0,-2],testCamera(),'storefront')),100),
    map=>map.clear()
  ]){
    const map=new SemanticMap()
    assert.deepEqual(map.ingest(snap(0),shot,0),[])
    interrupt(map)
    assert.deepEqual(map.ingest(snap(300),shot,300),[])
    assert.equal(map.pendingStorefronts,1)
    assert.deepEqual(map.visible(300),[])
    assert.equal(map.ingest(snap(500),shot,500)[0].repeated,true)
  }
  const map=new SemanticMap()
  map.ingest(snap(0),shot,0)
  assert.deepEqual(map.ingest(snap(1501),shot,1501),[])
  // Capture gap, not the second inference's completion time, controls matching.
  assert.equal(map.ingest(snap(3001),shot,4201)[0].repeated,true)
})

test('a prior shop remains in memory but a single later observation cannot move or rearm it',()=>{
  const map=new SemanticMap(),shot=[box('storefront')]
  map.ingest(snap(0),shot,0)
  const [shop]=map.ingest(snap(200),shot,200)
  assert.equal(shop.repeated,true)
  const shifted=time=>map.ingest(snap(time,testCamera({x:.3})),shot,time)
  assert.deepEqual(shifted(400),[])
  const [remembered]=map.visible(400)
  assert.equal(remembered.seen,200)
  assert.equal(remembered.xyz,shop.xyz)
  assert.equal(remembered.repeated,false)
  const [confirmed]=shifted(600)
  assert.equal(confirmed.repeated,true)
  same(confirmed.xyz,[.3,0,-2])
  map.ingest(null,shot,700)
  assert.equal(map.visible(700)[0].repeated,false)
  assert.deepEqual(shifted(800),[])
  assert.equal(map.visible(800)[0].seen,600)
  assert.deepEqual(map.visible(30600),[])
  assert.equal(map.pendingStorefronts,0)
})

test('detail reads respect native axes and never retry a bad coarse measurement',()=>{
  const hint={time:0,centers:[[.5,.5]]}
  const narrow=box('traffic cone',.5,.5,.96,.04)
  const pose={...testCamera(),time:250}
  function capture(matrix,read=()=>2){
    return snapshotDepth(pose,{width:48,height:120,getDepthInMeters:read,
      normDepthBufferFromNormView:{matrix}},hint)
  }
  const normal=[1,0,0,0, 0,1,0,0, 0,0,1,0, 0,0,0,1]
  const turned=[0,1,0,0, -1,0,0,0, 0,0,1,0, 1,0,0,1]
  const tall={...narrow,box:[.48,.44,.04,.12]}
  const locate=(token,det)=>new SemanticMap().ingest(token,[det],260)
  assert.equal(locate(capture(turned),tall).length,1)
  for(const transform of [normal,[.5,...normal.slice(1)],[],turned]){
    // One native dimension is always too coarse for a 4% square.
    assert.deepEqual(locate(capture(transform),narrow),[])
  }
  assert.deepEqual(locate(capture(normal),tall),[])
  assert.deepEqual(locate(capture(turned),{...tall,box:[.20,.44,.04,.12]}),[])
  let reads=0
  const noCenter=capture(turned,()=>++reads===24*48+25?0:2)
  assert.ok(reads>48*48)
  assert.deepEqual(locate(noCenter,box('bench')),[])
  reads=0
  assert.equal(capture(turned,()=>{
    if(++reads>48*48)throw Error('expired depth')
    return 2
  }),null)
})

test('rotated depth uses the narrow native axis before testing 3 × 3 support',()=>{
  const turned=[0,1,0,0, -1,0,0,0, 0,0,1,0, 1,0,0,1]
  const mirrored=[0,-1,0,0, 1,0,0,0, 0,0,1,0, 0,1,0,1]
  const invalid=[.5,0,0,0, 0,1,0,0, 0,0,1,0, .25,0,0,1]
  for(const matrix of [turned,mirrored]){
    const reads=new Set()
    let calls=0
    const sensor={width:64,height:36,normDepthBufferFromNormView:{matrix},getDepthInMeters(u,v){
      const col=Math.floor(64*(matrix[4]*v+matrix[12]))
      const row=Math.floor(36*(matrix[1]*u+matrix[13]))
      reads.add(row*64+col)
      calls++
      return 2
    }}
    const token=snap(0,testCamera(),sensor)
    assert.equal(calls,36*48)
    assert.equal(reads.size,calls)
    const map=new SemanticMap()
    const small={...box('entrance'),box:[.465,.44,.07,.12]}
    // At u=.5 the rightmost native centre is .54167, outside this box.
    assert.deepEqual(map.ingest(token,[small],0),[])
    const hint={time:0,centers:[[.5,.5]]}
    const next=snapshotDepth({...testCamera(),time:250},sensor,hint)
    assert.deepEqual(map.ingest(next,[small],250),[])
    const bad=snap(500,testCamera(),{...sensor,normDepthBufferFromNormView:{matrix:invalid}})
    assert.equal(bad,null)
    for(const t of [750,1000]){
      const [marker]=map.ingest(snap(t,testCamera(),sensor),[box('entrance')],t)
      assert.equal(marker.repeated,t===1000)
    }
    assert.deepEqual(map.ingest(snap(1250,testCamera(),sensor),[small],1250),[])
    assert.equal(map.visible(1250)[0].repeated,false)
  }
})

test('a few agreeing raw positions release an initially biased anchor without inventing a point',()=>{
  for(const label of ['entrance','traffic cone','trash can','barrier','storefront']){
    const map=new SemanticMap()
    const observations=[.135,.12,0,-.01,.01,0]
    const pins=[]
    for(const [i,x] of observations.entries()){
      const time=i*250
      const [marker]=map.ingest(snap(time,testCamera({x})),[box(label)],time)
      if(marker)pins.push(marker)
    }
    assert.equal(new Set(pins.map(p=>p.number)).size,1)
    assert.ok(Math.abs(pins.at(-1).xyz[0])<.02,label)
    for(const p of pins)assert.ok(observations.includes(p.xyz[0]))
    assert.equal(pins.at(-1).repeated,pins.at(-1).layer===2)
  }
})

test('one jump cannot refresh or duplicate a settled object, two matching readings can move it',()=>{
  for(const label of ['entrance','traffic cone','trash can']){
    const map=new SemanticMap()
    const at=(t,z=2,x=0)=>map.ingest(snap(t,testCamera({x}),depth(()=>z)),[box(label)],t)
    at(0)
    const [stable]=at(250)
    assert.deepEqual(at(500,2.34),[])
    assert.equal(map.pendingRelocations,1)
    const [old]=map.visible(500)
    assert.equal(old.current,false)
    assert.equal(old.repeated,false)
    assert.equal(old.seen,250)
    assert.equal(old.xyz,stable.xyz)
    const [recovered]=at(750)
    assert.equal(recovered.repeated,false)
    assert.equal(recovered.current,true)
    assert.equal(recovered.number,stable.number)
    assert.deepEqual(recovered.xyz,stable.xyz)
    assert.equal(map.pendingRelocations,0)
    at(1000)
    // Outside the ordinary association radius, but still on the same ray.
    assert.deepEqual(at(1250,3.05),[])
    assert.equal(map.visible(1250).length,1)
    at(1500)
    at(1750)
    assert.deepEqual(at(2000,2,.33),[])
    const [relocated]=at(2250,2,.35)
    assert.equal(relocated.number,stable.number)
    assert.notEqual(relocated.xyz,stable.xyz)
    assert.equal(map.visible(2250).length,1)
    same(relocated.xyz,[.35,0,-2])
    assert.equal(relocated.repeated,label==='entrance')
  }
})

test('no evidence bridges a gap or cross-class match, nearby simultaneous objects stay independent',()=>{
  for(const pause of ['empty','invalid','camera','timeout','class']){
    const map=new SemanticMap()
    const frame=(t,z=2,label='entrance')=>map.ingest(snap(t,testCamera(),depth(()=>z)),[box(label)],t)
    frame(0)
    frame(250)
    frame(500,2.3)
    if(pause==='empty')map.ingest(snap(750),[],750)
    if(pause==='invalid')map.ingest(null,[],750)
    if(pause==='camera')map.interrupt()
    if(pause==='class')frame(750,2.3,'bench')
    const t=pause==='timeout'?2100:1000
    assert.deepEqual(frame(t,2.31),[],pause)
    assert.equal(map.pendingRelocations,1)
    assert.equal(frame(t+250,2.31)[0].repeated,true)
  }
  const map=new SemanticMap()
  for(const time of [0,250])map.ingest(snap(time),[box('entrance')],time)
  const points=map.ingest(snap(500),[box('entrance'),box('entrance',.85)],500)
  assert.equal(points.length,2)
  assert.equal(points[0].repeated,true)
  assert.equal(points[1].repeated,false)
})

// At 2 m a 9% square is supported by the coarse depth grid, yet narrow
// enough to leave a visible gap between the simulated neighbours.
function rowAt(map,time,xs,{label='traffic cone',pose=testCamera(),width=.09}={}){
  const detections=xs.map(x=>box(label,...measure([x,0,-2],pose).screen,.9,width))
  return map.ingest(snap(time,pose),detections,time)
}

test('a distinct nearby object joins only after a second disjoint pair under motion and reordering',()=>{
  for(const label of ['entrance','traffic cone','trash can','barrier']){
    const map=new SemanticMap()
    for(const t of [0,200])rowAt(map,t,[0],{label})
    const [a]=rowAt(map,400,[.36,0],{label,pose:testCamera({x:-.15})})
    assert.equal(a.number,25)
    assert.equal(map.pendingNeighbors,1)
    assert.equal(map.visible(400).length,1)
    const [first,second]=rowAt(map,600,[0,.37],{label,pose:testCamera({x:.2})})
    assert.deepEqual([first.number,second.number],[25,26])
    assert.equal(map.pendingNeighbors,0)
    assert.equal(second.repeated,false)
    same(second.xyz,[.37,0,-2])
    assert.ok(!('box' in second))
    const [next,old]=rowAt(map,800,[.35,0],{label})
    assert.deepEqual([next.number,old.number],[26,25])
    assert.equal(next.repeated,label==='entrance')
  }
})

test('a nearby storefront must pass the shop gate without double-counting pending positions',()=>{
  const map=new SemanticMap()
  const scan=(t,xs)=>rowAt(map,t,xs,{label:'storefront'})
  scan(0,[0]);scan(250,[0])
  for(const t of [500,750]){
    assert.equal(scan(t,[0,.38]).length,1)
    assert.equal(map.pendingStorefronts,t===500?1:0)
    assert.equal(map.pendingNeighbors,t===750?1:0)
  }
  const result=scan(1000,[0,.38])
  assert.equal(result.length,2)
  assert.ok(result.every(p=>p.repeated))
  assert.equal(map.pendingStorefronts,0)
})

test('overlap, ambiguous tracks, tight duplicates and a nonstationary neighbour cannot split a track',()=>{
  for(const scenario of ['overlap','small','tie','drift','competing']){
    const map=new SemanticMap()
    const xs=scenario==='competing'?[0,.7]:[0]
    for(const t of [0,200])rowAt(map,t,xs)
    for(const t of [400,600,800,1000]){
      const extra=scenario==='small'?.23:scenario==='drift'?(t%400?.31:.5):.35
      const boxes=scenario==='tie'?[-.2,.2]:[...xs,extra]
      rowAt(map,t,boxes,{width:scenario==='overlap'?.2:.075})
      assert.equal(map.visible(t).length,xs.length,scenario)
      if(scenario==='tie')assert.equal(map.visible(t)[0].seen,200)
    }
  }
})

test('an interruption, miss or expiry removes all nearby-object evidence',()=>{
  for(const action of ['empty','camera','replay','reset','delay','malformed']){
    const map=new SemanticMap()
    for(const t of [0,200])rowAt(map,t,[0])
    rowAt(map,400,[0,.36])
    assert.equal(map.pendingNeighbors,1)
    if(action==='reset'){
      map.clear()
      assert.equal(map.pendingNeighbors,0)
      assert.deepEqual(map.visible(400),[])
      continue
    }
    if(action==='empty')rowAt(map,600,[0])
    if(action==='camera')map.interrupt(600)
    if(action==='replay')rowAt(map,400,[0,.36])
    if(action==='malformed')map.ingest(snap(600),null,600)
    if(action!=='delay')assert.equal(map.pendingNeighbors,0,action)
    const t=action==='delay'?2000:800
    assert.equal(rowAt(map,t,[0,.36]).length,1,action)
    assert.equal(map.visible(t).length,1,action)
  }
})

test('brief occlusion holds a measured position, never a stale confirmation or permanent bias',()=>{
  for(const label of ['entrance','traffic cone','trash can']){
    const map=new SemanticMap()
    const scan=(t,...xs)=>rowAt(map,t,xs,{label})
    scan(0,0)
    const [settled]=scan(250,0)
    scan(500)
    const [back]=scan(750,.075)
    assert.equal(back.number,settled.number)
    assert.equal(back.current,true)
    assert.equal(back.repeated,false)
    assert.equal(back.seen,750)
    assert.notEqual(back.xyz,settled.xyz)
    assert.deepEqual(back.xyz,settled.xyz)
    assert.ok(Object.isFrozen(back.xyz))
    assert.equal(scan(1000,.075)[0].repeated,label==='entrance')
    same(scan(1250,.075)[0].xyz,[.075,0,-2])
  }
})

test('recovery needs a recently confirmed position and cannot inherit approval through raw disagreement',()=>{
  for(const mode of ['initial','long','disagree','large']){
    const map=new SemanticMap()
    const scan=(t,...xs)=>rowAt(map,t,xs,{label:'entrance'})
    scan(0,0)
    if(mode!=='initial')scan(200,0)
    scan(400)
    const x=mode==='large'?.14:.085
    const [pin]=scan(mode==='long'?1701:600,x)
    assert.equal(pin.repeated,false)
    if(mode==='disagree'){
      // Both raw positions fit the anchor, but the pair is over 20 cm apart.
      same(pin.xyz,[0,0,-2])
      const [next]=scan(800,-.15)
      assert.equal(next.repeated,false)
      same(next.xyz,[-.15,0,-2])
    }else same(pin.xyz,[x,0,-2])
  }
})

test('late results captured before a camera interruption or malformed analysis cannot reenter the map',()=>{
  for(const action of ['miss','malformed']){
    const map=new SemanticMap()
    rowAt(map,0,[0])
    rowAt(map,250,[0])
    if(action==='miss')map.interrupt(750)
    else map.ingest(snap(750),{},800)
    for(const time of [500,750]){
      assert.deepEqual(map.ingest(snap(time),[box('bench')],900),[])
      assert.deepEqual(map.visible(900).map(p=>[p.label,p.seen,p.current]),[['traffic cone',250,false]])
    }
    assert.equal(rowAt(map,1000,[0])[0].number,25)
    map.clear()
    assert.equal(rowAt(map,0,[0])[0].seen,0)
  }
})

test('a twice-seen nearby detection needs a third observation to survive as a remembered marker',()=>{
  for(const label of ['traffic cone','entrance','trash can','barrier']){
    for(const action of ['miss','camera','expiry','confirmed']){
      const map=new SemanticMap()
      const scan=(t,xs)=>rowAt(map,t,xs,{label})
      scan(0,[0])
      scan(250,[0,.36])
      const pair=scan(500,[0,.36])
      assert.deepEqual(pair.map(p=>p.number),[25,26])
      assert.equal(pair[1].repeated,false)
      if(action==='confirmed'){
        scan(750,[0,.36])
        scan(1000,[0])
        assert.deepEqual(map.visible(1000).map(p=>[p.number,p.current]),[[25,true],[26,false]])
        continue
      }
      if(action==='miss')scan(750,[0])
      if(action==='camera')map.interrupt(750)
      const now=action==='expiry'?1701:750
      assert.deepEqual(map.visible(now).map(p=>p.number),[25])
      scan(now+100,[0])
      assert.deepEqual(scan(now+200,[0,.36]).map(p=>p.number),[25])
    }
  }
})

test('all four hints prefer boxes that cannot fit coarse depth before better scored borderline boxes',()=>{
  const points=[{u:24.5/48,v:.5,score:.99,box:[24.5/48-.026,.45,.052,.1]}]
  for(const u of [.1,.2,.7,.8])points.push({u,v:.5,score:.7,box:[u-.015,.45,.03,.1]})
  assert.deepEqual(depthHints(snap(0),points).centers,points.slice(1).map(p=>[p.u,.5]))
  assert.deepEqual(depthHints(snap(0),points.slice(0,2)).centers,[[.1,.5],[24.5/48,.5]])
})
