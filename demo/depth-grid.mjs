import {validPose} from './motion.mjs'

const ttl=2000, capacity=4096, displayLimit=384
const voxelMeters=.125
const nearZero=n=>Math.abs(n)<1e-6
const sameMatrix=(a,b)=>a?.length===16 && b.every((n,i)=>Number.isFinite(a[i]) && nearZero(a[i]-n))

// A single aligned WebXR view with an ordinary, possibly asymmetric frustum.
// A different depth-sensor pose needs separate calibration. Older implementations
// that expose neither geometry member use the aligned view.
export function supported(m,p,depth){
  if(!validPose(m,p) || Math.hypot(m[12],m[13],m[14])>10000 ||
     ![1,2,3,4,6,7,12,13,15].every(i=>nearZero(p[i])) ||
     !nearZero(p[11]+1) || p[10]>-1 || p[14]>=0)return false
  if(typeof depth?.getDepthInMeters!=='function' ||
     ![depth.width,depth.height].every(n=>Number.isInteger(n) && n>0))return false
  const {transform,projectionMatrix}=depth
  return (transform===undefined && projectionMatrix===undefined) ||
    (sameMatrix(transform?.matrix,m) && sameMatrix(projectionMatrix,p))
}

// WebXR Depth Sensing §3.2 and §4. getDepthInMeters applies the buffer transform
// internally. Its input is normalized view UV from top left, and depth is axial.
// Read synchronously while the XRFrame is valid. Stage the batch locally so an
// exception halfway through sampling cannot confirm any previous observations.
function sample(m,p,depth){
  const batch=new Map()
  const width=Math.min(depth.width,20), height=Math.min(depth.height,15)
  for(let row=0;row<height;row++)for(let col=0;col<width;col++){
    const u=(col+.5)/width, v=(row+.5)/height
    const d=depth.getDepthInMeters(u,v)
    if(!Number.isFinite(d) || d<.3 || d>5 || Math.abs(p[14]-p[10]*d)>d)continue
    // Invert the first two rows of the projection, with clip W = -Z = d.
    const x=(2*u-1+p[8])*d/p[0], y=(1-2*v+p[9])*d/p[5]
    if(Math.abs(x)>10 || Math.abs(y)>10)continue
    const world=[
      m[12]+m[0]*x+m[4]*y-m[8]*d,
      m[13]+m[1]*x+m[5]*y-m[9]*d,
      m[14]+m[2]*x+m[6]*y-m[10]*d
    ]
    const key=world.map(n=>Math.round(n/voxelMeters)).join(',')
    if(!batch.has(key))batch.set(key,world)
  }
  return batch
}

// Both maps are ordered by last observation. Keep a bounded visible subset so
// the render loop need not scan all voxels. Clear whenever XR tracking resets.
export class DepthGrid{
  #cells=new Map()
  #visible=new Map()
  #clock=-Infinity
  #lastCapture=-Infinity

  clear(){
    this.#cells.clear()
    this.#visible.clear()
    this.#clock=this.#lastCapture=-Infinity
  }

  #expire(time){
    this.#clock=time
    for(const [key,cell] of this.#cells){
      if(time-cell.time<ttl)break
      this.#cells.delete(key)
      this.#visible.delete(key)
    }
  }

  integrate(time,worldFromCamera,projection,depthInfo){
    if(!Number.isFinite(time) || time<0 || time<this.#clock || time<=this.#lastCapture)return false
    this.#expire(time)
    let batch
    try{
      if(!supported(worldFromCamera,projection,depthInfo))return false
      batch=sample(worldFromCamera,projection,depthInfo)
    }catch{
      // Depth can be unavailable for this frame even in a tracked session.
      return false
    }
    if(!batch.size)return false
    this.#lastCapture=time
    for(const [key,world] of batch){
      const prior=this.#cells.get(key)
      const hits=Math.min((prior?.hits??0)+1,8)
      if(prior){
        for(let i=0;i<3;i++)world[i]=prior.at[i]+(world[i]-prior.at[i])/hits
        this.#cells.delete(key)
        this.#visible.delete(key)
        this.#visible.set(key,Object.freeze(world))
        if(this.#visible.size>displayLimit)this.#visible.delete(this.#visible.keys().next().value)
      }
      this.#cells.set(key,{time,hits,at:world})
      if(this.#cells.size>capacity){
        const oldest=this.#cells.keys().next().value
        this.#cells.delete(oldest)
        this.#visible.delete(oldest)
      }
    }
    return true
  }

  *surface(time){
    if(!Number.isFinite(time) || time<0 || time<this.#clock)return
    this.#expire(time)
    yield* this.#visible.values()
  }
}
