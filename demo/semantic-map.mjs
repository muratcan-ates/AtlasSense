import {LoopCorrection} from './loop-correction.mjs'
import {facadePoint} from './facade-center.mjs'
import {coneEvidence,faceError,updateConeView} from './cone-view.mjs'
import {partialBox,streetDuplicate,streetEvidence,streetLabel,supportsReturn,
  updateStreetView,visualChoice} from './street-view.mjs'
import {supported} from './depth-grid.mjs'
import {cameraPoint,screenPoint,setLandmarkEligibility} from './motion.mjs'
import {overlap} from './street-head.mjs'
import {classify,fromDetection} from './space.mjs'

const duration=[2000,8000,30000]
const maxAge=1200, capacity=20, firstNumber=25
const repeatWindow=1500, repeatRadius=.2, recoveryRadius=.1, separateRadius=.25
const streetObjects=new Set(['traffic cone','trash can','barrier'])
const stabilize=p=>p.layer===2||streetObjects.has(p.label)
const vehicles=new Set(['car','truck','bus','train','bicycle','motorcycle'])
const distance=(a,b)=>Math.hypot(a[0]-b[0],a[1]-b[1],a[2]-b[2])
const validTime=t=>Number.isFinite(t) && t>=0
const snapshots=new WeakMap()

function normalized(label){
  const key=typeof label==='string'?label.trim().toLowerCase().replace(/[_-]+/g,' ').replace(/\s+/g,' '):''
  if(key==='pedestrian'||key==='human')return 'person'
  if(key==='hydrant')return 'fire hydrant'
  return key
}

// Layer 2 here means a structural candidate. Only a separate, explicit user
// action can ever create a saved stop. No semantic marker has a palace ID.
export function semanticLayer(label){
  return classify(normalized(label),false,true)
}

// A hint only schedules depth reads. Even when it predicts the right tile,
// no old position, depth or label can turn into an observation.
export function depthHints(snapshot,points){
  const grid=snapshots.get(snapshot)
  if(!grid)return null
  // A box covering fewer than three cells may fit a 3x3 patch at one
  // subpixel alignment but miss it after a small pan. Keep a tile scheduled
  // for that case without displacing any currently undersampled detection.
  const missing=[],marginal=[]
  for(const point of points){
    if(streetLabel(normalized(point.label)) && partialBox(point.box))continue
    if(!patchAt(grid,point))missing.push(point)
    else if(point.box[2]*grid.width<3 || point.box[3]*grid.height<3)marginal.push(point)
  }
  const rank=(a,b)=>b.score-a.score
  const selected=missing.sort(rank).concat(marginal.sort(rank)).slice(0,4)
  if(!selected.length)return null
  const centers=selected.map(({u,v})=>[u,v])
  const targets=selected.map(point=>{
    const label=normalized(point.label)
    if(label!=='traffic cone' && !streetLabel(label))return null
    const xyz=worldPoint(grid,point)
    if(xyz)return {xyz}
    // Without depth only compensate for rotation. A direction has no
    // translation component, even if the next camera position changes.
    const {m,p}=grid
    const x=(2*point.u-1+p[8])/p[0],y=(1-2*point.v+p[9])/p[5]
    return {ray:[0,1,2].map(i=>x*m[i]+y*m[i+4]-m[i+8])}
  })
  return {time:snapshot.time,centers,targets}
}

function tileCenter(center,target,m,p){
  if(!target)return center
  const world=target.xyz??target.ray.map((v,i)=>v+m[12+i])
  return screenPoint(cameraPoint(world,m),p)??center
}

// Sample only when each cell can address a distinct depth pixel. Accept
// axis flips and quarter turns. Skip magnification, crops and unknown warps.
// getDepthInMeters expects view UVs and performs the transform itself.
function viewSize(info){
  let {width,height}=info
  const transform=info.normDepthBufferFromNormView
  if(transform!=null){
    const t=transform.matrix
    if(t?.length!==16 || !Array.from(t).every(Number.isFinite) ||
       t[3]!==0 || t[7]!==0 || t[15]!==1)return null
    const axis=(a,b,offset)=>Math.abs(a)===1 && b===0 && offset===(a<0?1:0)
    if(axis(t[4],t[0],t[12]) && axis(t[1],t[5],t[13])){
      [width,height]=[height,width]
    }else if(!axis(t[0],t[4],t[12]) || !axis(t[5],t[1],t[13]))return null
  }
  return [width,height]
}

function readGrid(info,p,width,height,x0=0,y0=0,cols=width,rows=height){
  const data=new Float32Array(cols*rows)
  let count=0
  for(let y=0;y<rows;y++)for(let x=0;x<cols;x++){
    const z=info.getDepthInMeters((x+x0+.5)/width,(y+y0+.5)/height)
    if(!Number.isFinite(z)||z<.3||z>5||Math.abs(p[14]-p[10]*z)>z)continue
    data[y*cols+x]=z
    count++
  }
  return {data,width,height,x0,y0,cols,rows,count}
}

// Read CPU depth synchronously while the matching image and XRView are valid.
// No camera pixels, live depth objects or frame handles survive the callback.
export function snapshotDepth(sample,depthInfo,hints=null){
  if(!validTime(sample?.time))return null
  const {time,worldFromCamera,projection}=sample
  try{
    if(!supported(worldFromCamera,projection,depthInfo))return null
    const m=Array.from(worldFromCamera),p=Array.from(projection)
    // Limit *both* sampling grids in view axes. Under a signed permutation,
    // centres spaced at least one native pixel apart cannot count a pixel twice.
    const size=viewSize(depthInfo)
    if(!size)return null
    const width=Math.min(size[0],48),height=Math.min(size[1],48)
    if(width<3 || height<3)return null
    const base=readGrid(depthInfo,p,width,height)
    if(base.count<7)return null
    const tiles=[]
    if(hints && time>hints.time && time-hints.time<=1000){
      if(size[0]>48 || size[1]>48)for(const [i,center] of hints.centers.slice(0,4).entries()){
        const [u,v]=tileCenter(center,hints.targets?.[i],m,p)
        const w=Math.min(size[0],128),h=Math.min(size[1],128)
        const x=Math.max(0,Math.floor(u*w)-5),y=Math.max(0,Math.floor(v*h)-5)
        tiles.push(readGrid(depthInfo,p,w,h,x,y,Math.min(11,w-x),Math.min(11,h-y)))
      }
    }
    const token=Object.freeze({time})
    // Bind sensor evidence to the same captured pose/depth, never borrow
    // a later IMU event after the asynchronous detector finishes.
    const supplied=sample.imu
    const up=supplied?.up
    const imu=up?.length===3&&Array.from(up).every(Number.isFinite)&&
      Math.abs(Math.hypot(...up)-1)<.01&&(supplied.time===undefined||supplied.time===time)&&
      (supplied.sensorTime===undefined||Number.isFinite(supplied.sensorTime)&&
        supplied.sensorTime<=time&&time-supplied.sensorTime<=100)?
      Object.freeze({up:Object.freeze(Array.from(up)),time}):supplied==null?null:Object.freeze({})
    snapshots.set(token,{...base,m,p,tiles,imu})
    return token
  }catch{
    // Even a partial read is unusable if the provider invalidates this frame.
    return null
  }
}

// Require a 3x3 to 5x5 patch inside both the current box and the sampled tile.
function patchAt({width,height,x0,y0,cols,rows},{box,u,v}){
  const [left,top,w,h]=box
  const col=Math.floor(u*width),row=Math.floor(v*height)
  const rx=Math.max(1,Math.min(2,Math.floor(w*width/4)))
  const ry=Math.max(1,Math.min(2,Math.floor(h*height/4)))
  if(col-rx<x0 || col+rx>=x0+cols || row-ry<y0 || row+ry>=y0+rows ||
     (col-rx+.5)/width<left || (col+rx+.5)/width>left+w ||
     (row-ry+.5)/height<top || (row+ry+.5)/height>top+h)return null
  return {col:col-x0,row:row-y0,rx,ry}
}

function worldPoint(grid,point,quality=null){
  const {m,p}=grid,{u,v}=point
  let region=grid,bounds=patchAt(grid,point)
  // Refinement only solves undersampling. Never retry missing, noisy or
  // contradictory depth on a different grid to obtain a positive result.
  if(!bounds){
    for(const tile of grid.tiles){
      bounds=patchAt(tile,point)
      if(bounds){region=tile;break}
    }
    if(!bounds)return null
  }
  const {col,row,rx,ry}=bounds,{data,cols}=region
  const center=data[row*cols+col]
  if(!center)return null
  const patch=[]
  for(let y=row-ry;y<=row+ry;y++)for(let x=col-rx;x<=col+rx;x++){
    const z=data[y*cols+x]
    if(z)patch.push(z)
  }
  const minimum=Math.ceil(.75*(rx*2+1)*(ry*2+1))
  if(patch.length<minimum)return null
  patch.sort((a,b)=>a-b)
  const z=patch[Math.floor(patch.length/2)]
  const tolerance=Math.max(.1,z*.05)
  const inliers=patch.filter(d=>Math.abs(d-z)<=tolerance)
  if(Math.abs(center-z)>tolerance || inliers.length<minimum)return null
  // Optional capture-only evidence: no detector depth/uncertainty metadata is
  // trusted. The patch's dispersion is not a calibrated sensor covariance.
  if(quality){
    const deviations=patch.map(d=>Math.abs(d-z)).sort((a,b)=>a-b)
    Object.assign(quality,{depth:z,spread:deviations[Math.floor(deviations.length/2)],
      coverage:inliers.length/((2*rx+1)*(2*ry+1)),pixels:inliers.length,
      cellWidth:2*z/(Math.abs(p[0])*region.width),cellHeight:2*z/(Math.abs(p[5])*region.height)})
  }

  // WebXR depth is axial in metres. Invert the capture-time projection,
  // including asymmetric frusta, then transform along the captured -Z axis.
  const x=(2*u-1+p[8])*z/p[0], y=(1-2*v+p[9])*z/p[5]
  if(Math.abs(x)>10||Math.abs(y)>10)return null
  return Object.freeze([0,1,2].map(i=>m[12+i]+x*m[i]+y*m[4+i]-z*m[8+i]))
}

// Independent structural-feature measurements. Deliberately use only the
// synchronous base grid (never a previous frame, or a detector depth). A
// corner at a depth discontinuity is not a reliable physical 3D anchor.
export function structuralCapturePose(snapshot){
  const grid=snapshots.get(snapshot)
  return grid?Object.freeze(grid.m.slice()):null
}
export function structuralDepthPoint(snapshot,box,u,v){
  const grid=snapshots.get(snapshot)
  if(!grid||!Array.isArray(box)||box.length!==4||!box.every(Number.isFinite)||
    !Number.isFinite(u)||!Number.isFinite(v)||partialBox(box))return null
  const [l,t,w,h]=box,{width,height,data,p,m}=grid
  if(l<0||t<0||w<=0||h<=0||l+w>1||t+h>1||u<l||u>l+w||v<t||v>t+h)return null
  const col=Math.floor(u*width),row=Math.floor(v*height)
  if(col<1||row<1||col>=width-1||row>=height-1||
    (col-.5)/width<l||(col+1.5)/width>l+w||
    (row-.5)/height<t||(row+1.5)/height>t+h)return null
  const center=data[row*width+col]
  if(!center)return null
  const values=[]
  for(let y=row-1;y<=row+1;y++)for(let x=col-1;x<=col+1;x++){
    const z=data[y*width+x]
    if(z)values.push(z)
  }
  // All but one depth cell must be valid; even one conflicting valid
  // depth rejects the feature. No attempt is made to fill occlusions.
  if(values.length<8||Math.max(...values)-Math.min(...values)>.06)return null
  values.sort((a,b)=>a-b)
  const z=values[Math.floor(values.length/2)]
  const x=(2*u-1+p[8])*z/p[0],y=(1-2*v+p[9])*z/p[5]
  if(![x,y,z].every(Number.isFinite)||Math.abs(x)>10||Math.abs(y)>10)return null
  return Object.freeze([0,1,2].map(i=>m[12+i]+x*m[i]+y*m[i+4]-z*m[i+8]))
}

// Two detector crops can disagree by more than the generic 10 cm
// radius. Require image AND world agreement before merging neighbouring
// cones. Nearly coincident boxes can also sample different depth surfaces.
function duplicate(a,b,m){
  if(a.label!==b.label)return false
  const d=distance(a.xyz,b.xyz)
  if(d<.1)return true
  if(streetLabel(a.label))return streetDuplicate(a,b,d)
  if(a.label!=='traffic cone')return false
  const iou=overlap(a.box,b.box)
  return (d<separateRadius && iou>=.25) || (iou>=.7 && sameRay(a.xyz,b.xyz,m))
}

// Two credible crops, no uniquely anchored winner. Read fresh depth at
// the centre of their combined extent, only inside the common area.
// Never interpolate two world coordinates or borrow a previous depth.
function sharedPoint(grid,a,b){
  if(distance(a.xyz,b.xyz)<.1 || Math.abs(a.score-b.score)>.1)return a
  if(a.label==='storefront'){
    const facade=facadePoint(grid,a,b,worldPoint)
    if(facade)return facade
  }
  const [x,y,w,h]=a.box,[l,t,bw,bh]=b.box
  const u=(Math.min(x,l)+Math.max(x+w,l+bw))/2
  const v=(Math.min(y,t)+Math.max(y+h,t+bh))/2
  const left=Math.max(x,l),top=Math.max(y,t)
  const box=[left,top,Math.min(x+w,l+bw)-left,Math.min(y+h,t+bh)-top]
  const xyz=worldPoint(grid,{box,u,v})
  // A thin overlap can lose depth support for a frame. The winning
  // original observation is still usable, but it is not independent.
  const {look,...rest}=a
  const item={...rest,combined:true}
  if(!xyz || distance(a.xyz,xyz)>.25 || distance(b.xyz,xyz)>.25)return item
  const z=-cameraPoint(xyz,grid.m)[2]
  if(Math.max(Math.abs(a.z-z),Math.abs(b.z-z))>.08)return item
  return {...item,xyz,z}
}

// Prefer a measurement consistent with an existing anchor over a higher
// scoring duplicate. Do not feed a discarded box into association or neighbour
// evidence. Keep the detector's score order for unrelated objects.
function uniqueMeasurements(result,prior,grid){
  const {m}=grid
  const owner=new Map()
  for(const p of result){
    if(p.label!=='traffic cone' && !streetLabel(p.label))continue
    const close=prior.filter(t=>t.marker.label===p.label && distance(p.xyz,t.marker.xyz)<=recoveryRadius)
    if(close.length===1)owner.set(p,close[0])
  }
  result.sort((a,b)=>Number(owner.has(b))-Number(owner.has(a)) || b.score-a.score)
  const kept=new Set(),pairs=new Map(),duplicateStreet=new Set()
  let merged=0,mergedStreet=0
  for(const [index,p] of result.entries()){
    // Preserve two already-localised objects when their boxes start to overlap.
    const street=streetLabel(p.label)
    // The older 10 cm rule includes even a suppressed link in a chain.
    // The wider overlap test must only compare against actual survivors.
    const redundant=result.slice(0,index).find(q=>{
      if(p.label!==q.label)return false
      if(owner.has(p) && owner.has(q) && owner.get(p)!==owner.get(q))return false
      if(!kept.has(q)){
        if(p.label==='traffic cone')return false
        if(street)return distance(p.xyz,q.xyz)<.1
      }
      return duplicate(p,q,m)
    })
    if(redundant){
      if(p.label==='traffic cone')merged++
      if(street){
        mergedStreet++
        if(kept.has(redundant))duplicateStreet.add(redundant)
        if(kept.has(redundant))pairs.set(redundant,pairs.has(redundant)?null:p)
      }
    }else kept.add(p)
  }
  const points=[...kept].sort((a,b)=>b.score-a.score).slice(0,capacity).map(p=>{
    if(duplicateStreet.has(p))p.duplicateStreet=true
    const echo=pairs.get(p)
    if(!echo)return p
    // A combined measurement from an earlier capture cannot, by itself,
    // prove that either of its original candidates was better.
    if(owner.get(p)!==owner.get(echo) && !owner.get(p)?.combined)return p
    return sharedPoint(grid,p,echo)
  })
  return {points,merged,mergedStreet}
}

function observations(grid,detections,prior,recentShops,uncertaintyAware=false){
  const result=[]
  const clipped=[]
  for(const det of detections.slice(0,100)){
    const label=normalized(det?.label)
    if(!label||label.length>64||label==='n/a'||!(det.score>=.6))continue
    // Discard any monocular, frame-relative depth supplied by the detector.
    const point=fromDetection({label,score:det.score,box:det.box,depth:null},'xr',0,1)
    if(!point || typeof point.name!=='string')continue
    if(streetLabel(label) && partialBox(point.box)){clipped.push(point.name);continue}
    const quality=uncertaintyAware&&(label==='entrance'||label==='storefront')?{}:null
    const xyz=worldPoint(grid,point,quality)
    if(!xyz)continue
    const item={xyz,label,name:point.name,score:point.score,box:point.box,layer:semanticLayer(label)}
    if(quality)item.measurementQuality=Object.freeze(quality)
    if(label==='traffic cone'){
      const z=-cameraPoint(xyz,grid.m)[2]
      // Approximate transverse dimensions. Never used to estimate depth.
      item.size=[2*point.box[2]*z/grid.p[0],2*point.box[3]*z/grid.p[5]]
      coneEvidence(item,grid.m,det.coneAppearance)
    }else if(streetLabel(label)){
      item.z=-cameraPoint(xyz,grid.m)[2]
      streetEvidence(item,det.streetAppearance)
    }
    result.push(item)
  }
  // A storefront can lack a display slot until capture two. Let its last
  // raw position rank duplicate crops, never prove a second observation.
  const anchors=prior.concat(recentShops.filter(s=>!prior.some(t=>t.marker.label==='storefront' &&
    distance(t.marker.xyz,s.marker.xyz)<=repeatRadius)))
  return {...uniqueMeasurements(result,anchors,grid),clipped}
}

// Match by class and proximity in the local world, never array index. Both
// directions must choose the same pair. A tie needs independent appearance
// support. An unresolved tie neither updates a pin nor creates a third one.
function associate(points,tracks,time,conflicts){
  const pairs=points.map(()=>[])
  const reverse=new Map()
  points.forEach((p,i)=>{
    if(p.layer===0)return // People/animals are never associated across images.
    for(const track of tracks){
      const prev=track.marker
      if(p.label!==prev.label)continue
      const gate=vehicles.has(p.label)?Math.min(1.8,.45+(time-prev.seen)*.002):p.layer===2?.45:.65
      const d=faceError(p,track.view?.fit)??distance(prev.xyz,p.xyz)
      if(d>gate)continue
      const edge={i,track,d}
      pairs[i].push(edge)
      if(!reverse.has(track))reverse.set(track,[])
      reverse.get(track).push(edge)
    }
  })
  function nearest(edges){
    edges.sort((a,b)=>a.d-b.d)
    if(edges.length<2 || edges[1].d-edges[0].d>=.12)return edges[0]
    if(!conflicts)return null
    const tied=edges.filter(e=>e.d-edges[0].d<.12)
    const choice=visualChoice(tied,points,time)
    if(choice)choice.visual=true
    return choice
  }
  return pairs.map(edges=>{
    if(!edges.length)return undefined // genuinely new
    const best=nearest(edges)
    if(!best)return null
    const owner=nearest(reverse.get(best.track))
    if(owner===best){
      if(best.visual)points[best.i].visualMatch=true
      return best.track
    }
    // A single existing track may have a clear owner plus a second,
    // spatially separate observation. Never split a tie or a multi-track case.
    if(conflicts && owner && !owner.visual && edges.length===1)conflicts.set(best.i,owner)
    return null
  })
}

// Choose a measured 3D point, never an interpolated point in free space.
// Limit churn of the confirmation button, whose identity follows the anchor.
// Any replacement must still agree with the latest pair of raw observations.
function robustAnchor(samples,anchor,combined=false){
  if(samples.length<3)return anchor
  const loss=p=>samples.reduce((sum,s)=>sum+distance(p,s.xyz),0)
  const original=loss(anchor)
  let best=anchor,cost=original
  for(const {xyz} of samples){
    if(distance(xyz,samples.at(-1).xyz)>repeatRadius ||
       distance(xyz,samples.at(-2).xyz)>repeatRadius)continue
    const next=loss(xyz)
    if(next<cost){best=xyz;cost=next}
  }
  // A shared point never has a confirmation button. Select the measured
  // medoid even if the initial bias is smaller than the normal dead band.
  if(combined)return best===anchor?anchor:Object.freeze([...best])
  // Hysteresis: require a material drop in total residual as well as 4 cm
  // displacement. Small changes in which sample wins need not move the button.
  // Copy the winning point so a correction back to an earlier measurement
  // can never resurrect a stale button bound to that old array identity.
  return cost<.75*original && distance(best,anchor)>.04?Object.freeze([...best]):anchor
}

// A sudden range jump can exceed the association gate and produce a phantom
// second object. Only delay a new detection if an unmatched recent track of
// that class lies on nearly the same camera ray. Cones have an additional
// test for sustained changes in apparent size below.
function sameRay(a,b,m){
  const u=a.map((x,i)=>x-m[12+i]),v=b.map((x,i)=>x-m[12+i])
  return u.reduce((s,x,i)=>s+x*v[i],0)>Math.cos(4*Math.PI/180)*Math.hypot(...u)*Math.hypot(...v)
}

// A repeated depth behind a cone need not be another object. For a large
// displacement on the same ray, require a unique match, a plausible change
// in apparent scale and two fresh measurements. Compare the physical size
// proxies with the old one projected from the CURRENT camera. A change in
// phone distance or focal length alone must not count as a relocation.
function scaledReturn(point,track,m){
  const oldZ=-cameraPoint(track.marker.xyz,m)[2],z=-cameraPoint(point.xyz,m)[2]
  if(!track.settled || oldZ<=0 || Math.max(oldZ,z)<1.18*Math.min(oldZ,z) ||
     distance(point.xyz,track.marker.xyz)>1.5)return false
  return point.size.every((n,i)=>{
    const prev=track.size[i]
    if(Math.max(n,prev)>1.15*Math.min(n,prev))return false
    const scale=(n/z)/(prev/oldZ)
    return z>oldZ?scale<.92:scale>1.08
  })
}

// Only unmatched cones participate. Null means ambiguous. No two candidates
// can claim the same slot, including when one is too large to be plausible.
function rangeReturns(points,prior,matches,m){
  const owners=new Map(),claims=new Map()
  const unmatched=prior.filter(t=>t.marker.label==='traffic cone' && !matches.includes(t))
  if(!unmatched.length)return owners
  for(const [i,p] of points.entries()){
    if(matches[i]!==undefined || p.label!=='traffic cone' || p.newNeighbor)continue
    const rays=unmatched.filter(t=>sameRay(t.marker.xyz,p.xyz,m))
    if(!rays.length)continue
    for(const t of rays)claims.set(t,(claims.get(t)??0)+1)
    owners.set(i,rays.length===1?rays[0]:null)
  }
  for(const [i,t] of owners){
    if(t && (claims.get(t)>1 || !scaledReturn(points[i],t,m)))owners.set(i,null)
  }
  return owners
}

function disjoint([x,y,w,h],[a,b,c,d]){
  return x+w<=a || a+c<=x || y+h<=b || b+d<=y
}

// Two objects of one class may be closer than the ordinary association
// radius. For cones the outer edges of the boxes may just overlap.
// Require two consecutive, separately measured pairs before allowing
// a new display slot. A prediction alone cannot draw or rearm a landmark.
function separateNeighbors(points,matches,conflicts,previous,time,m){
  const pending=[]
  if(!conflicts.size)return pending
  const checks=associate(points,previous,time)
  for(const [i,{i:owner,track,d}] of conflicts){
    const p=points[i],prior=track.marker
    if(!stabilize(p) || matches[owner]!==track || !prior.current ||
       time-prior.seen>repeatWindow || d>repeatRadius ||
       distance(points[owner].xyz,track.observed)>repeatRadius ||
       distance(p.xyz,prior.xyz)<=repeatRadius)continue
    if(points.some(q=>q!==p && q.label===p.label &&
       ((p.label==='traffic cone'?overlap(p.box,q.box)>.12:!disjoint(p.box,q.box)) ||
        distance(p.xyz,q.xyz)<separateRadius ||
        sameRay(p.xyz,q.xyz,m))))continue
    const evidence=checks[i]
    // A recycled slot cannot qualify. Evidence is valid only on the very
    // next capture and only if its owner was refreshed in the previous one.
    if(evidence && evidence.owner===prior.number && evidence.marker.seen===prior.seen &&
       distance(p.xyz,evidence.marker.xyz)<=recoveryRadius){
      p.newNeighbor=true
      matches[i]=undefined // admit a separate object, never steal an old track
    }else{
      pending.push({owner:prior.number,marker:{label:p.label,xyz:p.xyz,seen:time}})
    }
  }
  return pending
}

function recoverable(point,previous,time){
  const recent=time-previous.steadyAt<=repeatWindow
  const cone=point.label==='traffic cone' && previous.settled
  if(!recent && !cone && !supportsReturn(point,previous,time))return false
  // Long gaps use the smaller 10 cm radius. The other street classes also
  // require two matching looks to retain their measured anchor after a gap.
  const limit=cone && recent?repeatRadius:recoveryRadius
  return distance(point.xyz,previous.marker.xyz)<=limit &&
    distance(point.xyz,previous.observed)<=limit
}

function observe(point,previous,number,time,relocation=false){
  let {layer,xyz}=point
  let origin=previous?.origin??xyz
  let since=previous?.since??time
  let moving=previous?.moving??-Infinity
  if(previous && vehicles.has(point.label)){
    // Look for displacement over a short window rather than image motion.
    if(time-since>1500){origin=xyz;since=time}
    else if(distance(origin,xyz)>.4){moving=time;origin=xyz;since=time}
    if(time-moving<duration[0])layer=0
  }
  const observed=xyz
  const shop=point.label==='storefront'
  const prior=previous?.marker
  const consistent=prior?.current && time-prior.seen<=repeatWindow &&
    distance(xyz,prior.xyz)<=repeatRadius && distance(xyz,previous.observed)<=repeatRadius
  // A tie or a depth read shared by two uncertain crops can keep a
  // display slot. Wait for independent observations before approval.
  const repeated=layer===2 && !point.visualMatch && !prior?.visualMatch &&
    !point.combined && !previous?.combined && !point.sharedShop && !previous?.uncertain &&
    Boolean(shop || consistent || relocation)
  const stable=stabilize(point)
  const settled=stable && Boolean(previous?.settled || repeated || consistent)
  let samples=[]
  if(stable){
    if(consistent){
      // A broad, validated planar duplicate benefits from a longer robust
      // centre window. Exclude unrelated crops and substantial movement.
      const broad=point.facade===true
      samples=previous.samples.filter(s=>time-s.time<=(broad?4000:repeatWindow)&&
        (!broad || s.facade && distance(xyz,s.xyz)<=.14)).slice(broad?-15:-4)
    }
    samples.push({xyz,time,facade:point.facade===true})
    if(point.visualMatch && streetLabel(point.label)){
      // A tie-breaker can retain an identity, but must not pull a pin
      // towards the midpoint or enter the robust position sample window.
      xyz=Object.freeze([...prior.xyz])
      samples=[]
    }else if(previous?.combined && !point.combined){
      // An independent measurement supersedes the provisional position.
      samples=[{xyz,time}]
    }else if(consistent)xyz=robustAnchor(samples,prior.xyz,point.combined)
    else if(prior && !prior.current && recoverable(point,previous,time)){
      // A brief dropout need not move the display pin. Start a fresh sample
      // history and a fresh button identity. Confirmation still needs another
      // consecutive raw measurement, never this old display position alone.
      xyz=Object.freeze([...prior.xyz])
    }
  }else if(layer===1 && prior && distance(xyz,prior.xyz)<.08){
    xyz=prior.xyz
  }
  const priorView=relocation?null:previous?.view
  const view=point.label==='traffic cone'?updateConeView(point,priorView,time):
    streetLabel(point.label)?updateStreetView(point,priorView,time):null
  if(view?.fit)xyz=view.fit.center
  else if(prior?.axisEstimate)xyz=observed
  const steadyAt=stable && (consistent || repeated)?time:previous?.steadyAt??-Infinity
  // Box coordinates are used only to compare observations of this capture.
  const {label,name,score}=point
  const marker=Object.freeze({label,name,score,number,xyz,layer,seen:time,automatic:true,current:true,
    candidate:layer===2,repeated,...(view?.fit?{axisEstimate:true}:{}),
    ...(view?.pendingView?{pendingView:true}:{}),
    ...(point.combined?{competing:true}:{}),
    ...(point.visualMatch?{visualMatch:true}:{})})
  if(repeated)setLandmarkEligibility(marker,true)
  // A newly separated neighbour may be displayed in this frame. Require
  // another consistent update before it can persist through a miss. Shops
  // already require an extra capture in the storefront gate.
  const provisional=Boolean((point.newNeighbor||previous?.provisional) && !shop && !consistent)
  return {marker,origin,since,moving,observed,samples,settled,steadyAt,provisional,
    size:point.size,view,combined:point.combined}
}

// A missed detection keeps spatial memory, never confirmation evidence.
function remembered(track){
  const p=track.marker
  if(!p.current || !p.layer)return track
  const {visualMatch,...last}=p
  const view=track.view?.fit?{...track.view,corrections:[]}:track.view
  return {...track,view,samples:[],marker:Object.freeze({...last,current:false,repeated:false})}
}

export class SemanticMap{
  #tracks=[]
  #drift
  #shops=[]
  #pending=0
  #merged=0
  #mergedStreet=0
  #clipped=[]
  #jumps=[]
  #neighbors=[]
  #clock=-Infinity
  #last=-Infinity

  #uncertaintyAware=false

  constructor({loopClosure=false,poseGraph=false,jointMap=false,uncertaintyMap=false,multiviewMap=false}={}){
    this.#uncertaintyAware=uncertaintyMap===true||multiviewMap===true
    this.#drift=new LoopCorrection({enabled:loopClosure===true,poseGraph:poseGraph===true,jointMap:jointMap===true,uncertaintyMap:this.#uncertaintyAware,multiviewMap:multiviewMap===true})
  }

  #revoke(){
    for(const {marker} of this.#tracks)if(marker.repeated)setLandmarkEligibility(marker,false)
  }

  clear(){
    this.#revoke()
    this.#drift.clear()
    this.#tracks=[]
    this.#jumps=[]
    this.#neighbors=[]
    this.#shops=[]
    this.#pending=0
    this.#merged=this.#mergedStreet=0
    this.#clipped=[]
    this.#clock=this.#last=-Infinity
  }

  get correction(){return this.#drift.status}

  correctedPose(pose){return this.#drift.correctedPose(pose)}

  get trajectory(){return this.#drift.trajectory}

  // Optimized structural reference memory is separate from live obstacles.
  get landmarkMap(){
    return Object.freeze((this.#drift.trajectory?.landmarks??[]).map(l=>Object.freeze({...l,
      uncertain:this.#drift.isExcluded({label:l.label,xyz:l.observedPosition})||
        this.#drift.isExcluded({label:l.label,xyz:l.position})||
        Boolean(l.depthPosition&&this.#drift.isExcluded({label:l.label,xyz:l.depthPosition}))})))
  }

  get mergedCones(){return this.#merged}

  get mergedStreetObjects(){return this.#mergedStreet}

  get partialObjects(){return this.#clipped.slice()}

  get pendingStorefronts(){return this.#pending}

  get pendingRelocations(){return this.#jumps.length}

  get pendingNeighbors(){return this.#neighbors.length}

  interrupt(time){
    // A camera miss has a capture timestamp even without a depth snapshot.
    // Refuse late callbacks from that capture or any earlier one.
    if(validTime(time))this.#last=Math.max(this.#last,time)
    this.#merged=this.#mergedStreet=0
    this.#clipped=[]
    this.#drift.interrupt()
    const changed=this.#shops.length || this.#jumps.length || this.#neighbors.length ||
      this.#tracks.some(t=>t.marker.current && t.marker.layer)
    if(!changed)return false
    this.#revoke()
    this.#shops=[]
    this.#jumps=[]
    this.#neighbors=[]
    this.#pending=0
    this.#tracks=this.#tracks.filter(t=>!t.provisional).map(remembered)
    return true
  }

  // Match only against the preceding analysed frame. Do not use a stale
  // display marker as evidence, or let a single box claim a display slot.
  #verified(points,time){
    const shops=points.filter(p=>p.label==='storefront')
    const recent=time-this.#last<=repeatWindow?this.#shops:[]
    const matches=associate(shops,recent,time)
    const verified=new Set(shops.filter((p,i)=>matches[i] &&
      distance(p.xyz,matches[i].marker.xyz)<=repeatRadius))
    for(const [i,shop] of shops.entries())shop.sharedShop=matches[i]?.combined
    this.#shops=shops.map(({label,xyz,combined})=>({combined,marker:{label,xyz,seen:time}}))
    return points.filter(p=>p.label!=='storefront'||verified.has(p))
  }

  #expire(now){
    if(!validTime(now)||now<this.#clock)return false
    this.#clock=now
    // A second capture may still be in flight for up to maxAge.
    if(now-this.#last>repeatWindow+maxAge)this.interrupt()
    this.#tracks=this.#tracks.filter(({marker:p,provisional})=>
      provisional?now-p.seen<=maxAge:now-p.seen<duration[p.layer])
    return true
  }

  // All times are milliseconds on the XR clock. The caller must clear on
  // tracking reset and discard delayed callbacks from a previous session.
  ingest(snapshot,detections,now){
    if(!this.#expire(now)||!snapshots.has(snapshot)||!Array.isArray(detections)||
       snapshot.time<=this.#last || snapshot.time>now || now-snapshot.time>maxAge){
      this.interrupt(snapshots.has(snapshot) && validTime(now) && snapshot.time<=now?snapshot.time:undefined)
      return []
    }
    const {time}=snapshot
    let stored=this.#tracks.filter(({marker:p})=>semanticLayer(p.label)!==0)
    const exclude=point=>this.#drift.isExcluded(point)
    // Rejected reference observations never steer duplicate pairing or
    // relocalisation. Their last known markers remain as uncertain memory.
    const usable=()=>stored.filter(t=>!exclude(t.marker))
    const raw=snapshots.get(snapshot)
    const correctedGrid=()=>({...raw,m:this.correctedPose({worldFromCamera:raw.m}).worldFromCamera})
    let grid=correctedGrid()
    let recentShops=time-this.#last<=repeatWindow?this.#shops:[]
    let measurements=observations(grid,detections,usable(),recentShops,this.#uncertaintyAware)
    const correction=this.#drift.update(measurements.points,time,raw.imu,grid.m.slice(12,15),raw.m)
    if(correction.closedLoop && correction.changed){
      // Previously projected points from the drifted leg are not a verified
      // trajectory graph. Drop automatic display slots and stale evidence;
      // rebuild only from current captures in the corrected frame. Manual
      // pins and user-approved palace names belong to their separate owner.
      this.#revoke()
      this.#tracks=[]
      this.#shops=[]
      this.#jumps=[]
      this.#neighbors=[]
      this.#pending=0
      stored=[]
      recentShops=[]
    }
    if(correction.changed){
      grid=correctedGrid()
      measurements=observations(grid,detections,usable(),recentShops,this.#uncertaintyAware)
    }
    const prior=usable()
    const excluded=stored.filter(t=>exclude(t.marker)&&!t.provisional).map(t=>{
      const {visualMatch,...previous}=t.marker
      return {...t,uncertain:true,samples:[],
        marker:Object.freeze({...previous,current:false,repeated:false,referenceChanged:true})}
    })
    measurements={...measurements,points:measurements.points.filter(p=>!exclude(p))}
    if(correction.hold){
      // Do not refresh, train or create identities during a disputed shift.
      this.#last=time
      this.#revoke()
      const retained=measurements.points.filter(p=>p.layer!==0&&!p.combined&&!p.duplicateStreet)
      const local=[]
      this.#tracks=prior.filter(t=>!t.provisional).map(t=>{
        const p=t.marker
        // Retain only fresh measurements on independently settled pins.
        // A disputed shift cannot create another slot or rearm approval.
        const choices=retained.filter(q=>q.label===p.label&&distance(q.xyz,p.xyz)<=.035)
        if(!t.settled||choices.length!==1||prior.filter(b=>b.marker.label===p.label&&
          distance(b.marker.xyz,choices[0].xyz)<=.035).length!==1)return remembered(t)
        const {visualMatch,...last}=p
        const marker=Object.freeze({...last,seen:time,current:true,repeated:false,referenceUncertain:true,score:choices[0].score})
        local.push(marker)
        return {...t,marker,uncertain:true,samples:[]}
      })
      this.#tracks.push(...excluded)
      this.#shops=[]
      this.#jumps=[]
      this.#neighbors=[]
      this.#pending=0
      this.#merged=measurements.merged
      this.#mergedStreet=measurements.mergedStreet
      this.#clipped=measurements.clipped
      return local
    }
    this.#merged=measurements.merged
    this.#mergedStreet=measurements.mergedStreet
    this.#clipped=measurements.clipped
    const points=this.#verified(measurements.points,time)
    const jumps=time-this.#last<=repeatWindow?this.#jumps:[]
    this.#last=time
    this.#revoke()
    this.#jumps=[]
    const conflicts=new Map()
    const matches=associate(points,prior,time,conflicts)
    const {m}=grid
    this.#neighbors=separateNeighbors(points,matches,conflicts,this.#neighbors,time,m)
    const returns=rangeReturns(points,prior,matches,m)
    const checks=associate(points,jumps.filter(p=>!p.ambiguous),time)
    const updates=[],fresh=[],refreshed=new Set()
    for(const [i,point] of points.entries()){
      const track=returns.get(i)??matches[i]
      if(track===null)continue
      if(returns.get(i)===null){
        // Pending only. This conflicting depth cannot prove a later move,
        // refresh the last sighting or extend the original marker's lifetime.
        this.#jumps.push({ambiguous:true})
        continue
      }
      // Shop updates already require consecutive measurements in #verified.
      let relocated=false
      if(stabilize(point) && point.label!=='storefront'){
        // A lone inconsistent return cannot move a fitted center, even
        // if a bad surface happens to be close to that center.
        const fit=track?.view?.fit
        const suspect=track?track.settled && (fit?faceError(point,fit)===null:
          distance(point.xyz,track.marker.xyz)>repeatRadius):
          point.label!=='traffic cone' && prior.some(t=>t.settled && t.marker.label===point.label &&
            time-t.marker.seen<=repeatWindow && !matches.includes(t) && sameRay(t.marker.xyz,point.xyz,m))
        if(suspect){
          const evidence=checks[i]
          const ranged=returns.has(i)
          if(!evidence || evidence.ranged!==ranged || evidence.anchor!==track?.marker.xyz ||
             distance(evidence.marker.xyz,point.xyz)>repeatRadius){
            this.#jumps.push({ranged,anchor:track?.marker.xyz,marker:{label:point.label,xyz:point.xyz,seen:time}})
            continue
          }
          relocated=!!track
        }
      }
      if(!track)fresh.push(point)
      else{
        updates.push(observe(point,track,track.marker.number,time,relocated))
        refreshed.add(track)
      }
    }
    // Give current observations priority over old, unseen ones. Marker
    // numbers are small, recyclable, session-local display slots only.
    const unseen=[...prior.filter(track=>!track.provisional && !refreshed.has(track)).map(remembered),
      ...excluded].sort((a,b)=>b.marker.seen-a.marker.seen).slice(0,capacity-updates.length-fresh.length)
    const used=new Set([...unseen,...updates].map(t=>t.marker.number))
    let number=firstNumber
    for(const point of fresh){
      while(used.has(number))number++
      updates.push(observe(point,null,number++,time))
    }
    this.#tracks=[...updates,...unseen]
    // A storefront awaiting a second disjoint pair has already cleared
    // the ordinary shop gate. Count each pending measurement just once.
    this.#pending=this.#shops.length-updates.filter(t=>t.marker.label==='storefront').length-
      this.#neighbors.filter(t=>t.marker.label==='storefront').length
    return updates.map(t=>t.marker)
  }

  visible(now){
    if(!this.#expire(now))return []
    return this.#tracks.map(t=>t.marker).sort((a,b)=>a.number-b.number)
  }
}
