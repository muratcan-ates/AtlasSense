import {supported} from './depth-grid.mjs'
import {classify,fromDetection} from './space.mjs'

const duration=[2000,8000,30000]
const maxAge=1200, capacity=20, firstNumber=25
const repeatWindow=1500, repeatRadius=.2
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

// A hint only schedules depth reads. It cannot become a detection or
// contribute an old depth, label or camera pose to a subsequent capture.
export function depthHints(snapshot,points){
  const grid=snapshots.get(snapshot)
  if(!grid)return null
  const centers=points.filter(point=>!patchAt(grid,point))
    .sort((a,b)=>b.score-a.score).slice(0,4).map(({u,v})=>[u,v])
  return centers.length?{time:snapshot.time,centers}:null
}

// Only refine when each sample can address a distinct depth pixel. Accept
// axis flips and quarter turns. Skip magnification, crops and unknown warps.
// getDepthInMeters expects view UVs and performs the transform itself.
function fineSize(info){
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
  if(width<=48 && height<=48)return null
  return [Math.min(width,128),Math.min(height,128)]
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
    const width=Math.min(depthInfo.width,48),height=Math.min(depthInfo.height,48)
    if(width<3 || height<3)return null
    const base=readGrid(depthInfo,p,width,height)
    if(base.count<7)return null
    const tiles=[]
    if(hints && time>hints.time && time-hints.time<=1000){
      const size=fineSize(depthInfo)
      if(size)for(const [u,v] of hints.centers.slice(0,4)){
        const [w,h]=size
        const x=Math.max(0,Math.floor(u*w)-5),y=Math.max(0,Math.floor(v*h)-5)
        tiles.push(readGrid(depthInfo,p,w,h,x,y,Math.min(11,w-x),Math.min(11,h-y)))
      }
    }
    const token=Object.freeze({time})
    snapshots.set(token,{...base,m,p,tiles})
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

function worldPoint(grid,point){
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
  if(Math.abs(center-z)>tolerance || patch.filter(d=>Math.abs(d-z)<=tolerance).length<minimum)return null

  // WebXR depth is axial in metres. Invert the capture-time projection,
  // including asymmetric frusta, then transform along the captured -Z axis.
  const x=(2*u-1+p[8])*z/p[0], y=(1-2*v+p[9])*z/p[5]
  if(Math.abs(x)>10||Math.abs(y)>10)return null
  return Object.freeze([0,1,2].map(i=>m[12+i]+x*m[i]+y*m[4+i]-z*m[8+i]))
}

function observations(snapshot,detections){
  const result=[]
  const grid=snapshots.get(snapshot)
  for(const det of detections.slice(0,100)){
    const label=normalized(det?.label)
    if(!label||label.length>64||label==='n/a'||!(det.score>=.6))continue
    // Discard any monocular, frame-relative depth supplied by the detector.
    const point=fromDetection({label,score:det.score,box:det.box,depth:null},'xr',0,1)
    if(!point || typeof point.name!=='string')continue
    const xyz=worldPoint(grid,point)
    if(xyz)result.push({xyz,label,name:point.name,score:point.score,layer:semanticLayer(label)})
  }
  result.sort((a,b)=>b.score-a.score)
  return result.filter((a,i)=>!result.slice(0,i).some(b=>
    a.label===b.label && distance(a.xyz,b.xyz)<.1)).slice(0,capacity)
}

// Match by class and proximity in the local world, never array index. A match
// must be the unique nearest choice from both directions. Near ties do not
// refresh an old track or create a third identity between two neighbours.
function associate(points,tracks,time){
  const pairs=points.map(()=>[])
  const reverse=new Map()
  points.forEach((p,i)=>{
    if(p.layer===0)return // People/animals are never associated across images.
    for(const track of tracks){
      const prev=track.marker
      if(p.label!==prev.label)continue
      const gate=vehicles.has(p.label)?Math.min(1.8,.45+(time-prev.seen)*.002):p.layer===2?.45:.65
      const d=distance(prev.xyz,p.xyz)
      if(d>gate)continue
      const edge={i,track,d}
      pairs[i].push(edge)
      if(!reverse.has(track))reverse.set(track,[])
      reverse.get(track).push(edge)
    }
  })
  function nearest(edges){
    edges.sort((a,b)=>a.d-b.d)
    return edges.length>1 && edges[1].d-edges[0].d<.12 ? null : edges[0]
  }
  return pairs.map(edges=>{
    if(!edges.length)return undefined // genuinely new
    const best=nearest(edges)
    return best && nearest(reverse.get(best.track))===best ? best.track : null // ambiguous
  })
}

function observe(point,previous,number,time){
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
  // Storefronts have already passed the separate two-frame gate before
  // entering the map. The first displayed marker can be manually confirmed.
  const shop=point.label==='storefront'
  const repeated=shop || (layer===2 && !!previous && time-previous.marker.seen<=repeatWindow &&
    distance(xyz,previous.marker.xyz)<=repeatRadius && distance(xyz,previous.observed)<=repeatRadius)
  // A bad initial measurement must not lock an unconfirmed landmark forever.
  // Keep the old anchor only for small corrections. A larger change also
  // invalidates the pending user confirmation tied to that anchor.
  if(previous && (!shop || previous.marker.repeated) &&
     ((layer===2 && distance(xyz,previous.marker.xyz)<=repeatRadius) ||
      (layer===1 && distance(xyz,previous.marker.xyz)<.08))){
    xyz=previous.marker.xyz
  }
  const marker=Object.freeze({...point,number,xyz,layer,seen:time,automatic:true,candidate:layer===2,repeated})
  return {marker,origin,since,moving,observed}
}

// Keep an established marker in spatial memory during a gap, but revoke
// confirmation until a new pair of consecutive measurements arrives.
function disarmShop(track){
  const p=track.marker
  if(p.label!=='storefront' || !p.repeated)return track
  return {...track,marker:Object.freeze({...p,repeated:false})}
}

export class SemanticMap{
  #tracks=[]
  #shops=[]
  #pending=0
  #clock=-Infinity
  #last=-Infinity

  clear(){
    this.#tracks=[]
    this.#shops=[]
    this.#pending=0
    this.#clock=this.#last=-Infinity
  }

  get pendingStorefronts(){return this.#pending}

  interruptStorefronts(){
    if(!this.#shops.length)return false
    this.#shops=[]
    this.#pending=0
    this.#tracks=this.#tracks.map(disarmShop)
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
    this.#shops=shops.map(({label,xyz})=>({marker:{label,xyz,seen:time}}))
    return points.filter(p=>p.label!=='storefront'||verified.has(p))
  }

  #expire(now){
    if(!validTime(now)||now<this.#clock)return false
    this.#clock=now
    // A second capture may still be in flight for up to maxAge.
    if(now-this.#last>repeatWindow+maxAge)this.interruptStorefronts()
    this.#tracks=this.#tracks.filter(({marker:p})=>now-p.seen<duration[p.layer])
    return true
  }

  // All times are milliseconds on the XR clock. The caller must clear on
  // tracking reset and discard delayed callbacks from a previous session.
  ingest(snapshot,detections,now){
    if(!this.#expire(now)||!snapshots.has(snapshot)||!Array.isArray(detections)||
       snapshot.time<=this.#last || snapshot.time>now || now-snapshot.time>maxAge){
      this.interruptStorefronts()
      return []
    }
    const {time}=snapshot
    const points=this.#verified(observations(snapshot,detections),time)
    this.#last=time
    const prior=this.#tracks.filter(({marker:p})=>semanticLayer(p.label)!==0)
    const matches=associate(points,prior,time)
    const updates=[],fresh=[]
    for(const [i,point] of points.entries()){
      if(matches[i]===null)continue
      if(!matches[i])fresh.push(point)
      else updates.push(observe(point,matches[i],matches[i].marker.number,time))
    }
    // Give current observations priority over old, unseen ones. Marker
    // numbers are small, recyclable, session-local display slots only.
    const unseen=prior.filter(track=>!matches.includes(track)).map(disarmShop)
      .sort((a,b)=>b.marker.seen-a.marker.seen).slice(0,capacity-updates.length-fresh.length)
    const used=new Set([...unseen,...updates].map(t=>t.marker.number))
    let number=firstNumber
    for(const point of fresh){
      while(used.has(number))number++
      updates.push(observe(point,null,number++,time))
    }
    this.#tracks=[...updates,...unseen]
    this.#pending=this.#shops.length-updates.filter(t=>t.marker.label==='storefront').length
    return updates.map(t=>t.marker)
  }

  visible(now){
    if(!this.#expire(now))return []
    return this.#tracks.map(t=>t.marker).sort((a,b)=>a.number-b.number)
  }
}
