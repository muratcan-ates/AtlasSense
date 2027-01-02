// Experimental short-lived RGB evidence for a physical point on a structural
// surface. The detector is deliberately independent of a detector box centre.
// Bounded work, conservative ambiguity rejection, no image/patch persistence.
// No descriptor is a landmark identity or evidence of depth on its own.

const maxSide=640,maxFeatures=8,maxCandidates=64
const radius=8,minExtent=24
const scanOffsets=[-3,-1,1,3]
const sampleOffsets=[-6,-3,0,3,6]

// Forty-eight fixed, pooled intensity comparisons on a 5 by 5 stencil.
// Keep only a signed ternary symbol, not pixel/colour values or a crop.
// Wide comparisons are less affected by a one-pixel localization difference.
const pairs=[]
for(let i=0;i<5;i++){
  const a=5*i
  pairs.push([a,a+2],[a+2,a+4],[a,a+4])
  pairs.push([i,i+10],[i+10,i+20],[i,i+20])
}
pairs.push([0,24],[4,20],[0,12],[12,24],[4,12],[12,20],[6,18],[8,16])
pairs.push([1,13],[3,11],[5,17],[9,17],[7,15],[7,19],[1,23],[3,21],[5,19],[9,15])

export function validStructuralDescriptor(a){
  if(!Array.isArray(a)||a.length!==48)return false
  let active=0
  for(let i=0;i<48;i++){
    const x=a[i]
    if(x!==-1&&x!==0&&x!==1)return false
    if(x)active++
  }
  return active>=12
}

// Distance is not a probability. A zero distance is not proof of identity.
// Null (missing/malformed evidence) must never be treated as a match.
export function structuralFeatureDistance(a,b){
  if(!validStructuralDescriptor(a)||!validStructuralDescriptor(b))return null
  let difference=0
  for(let i=0;i<48;i++)difference+=Math.abs(a[i]-b[i])
  return difference/96
}

function cornerScore(gray,x,y){
  let xx=0,xy=0,yy=0
  for(const dy of scanOffsets)for(const dx of scanOffsets){
    const gx=gray(x+dx+1,y+dy)-gray(x+dx-1,y+dy)
    const gy=gray(x+dx,y+dy+1)-gray(x+dx,y+dy-1)
    if(!Number.isFinite(gx)||!Number.isFinite(gy))return 0
    xx+=gx*gx;xy+=gx*gy;yy+=gy*gy
  }
  const sum=xx+yy,delta=Math.hypot(xx-yy,2*xy)
  const lo=(sum-delta)/32,hi=(sum+delta)/32
  // A single long straight edge fails the two-direction structure tensor.
  return lo>=140&&lo>=.16*hi?lo:0
}

function descriptor(gray,x,y){
  const levels=[]
  for(const dy of sampleOffsets)for(const dx of sampleOffsets){
    let value=0
    for(let j=-1;j<=1;j++)for(let i=-1;i<=1;i++){
      const v=gray(x+dx+i,y+dy+j)
      if(!Number.isFinite(v))return null
      value+=v/9
    }
    levels.push(value)
  }
  const contrast=Math.max(...levels)-Math.min(...levels)
  if(contrast<32)return null
  const tolerance=Math.max(5,.13*contrast)
  const d=pairs.map(([a,b])=>{
    const difference=levels[a]-levels[b]
    return difference>tolerance?1:difference< -tolerance?-1:0
  })
  if(d.filter(Boolean).length<12)return null
  return Object.freeze(d)
}

const distanceSq=(a,b)=>(a.x-b.x)**2+(a.y-b.y)**2
const order=(a,b)=>b.score-a.score||a.y-b.y||a.x-b.x

// Pixel-center coordinates in the supplied full RGB frame. All search
// centres and their descriptor support are strictly inside the full box.
// Samples are compared only within this frame; none of the RGB is retained.
export function describeStructuralFeatures(image,box){
  if(!image||!Array.isArray(box)||box.length!==4||
    ![box[0],box[1],box[2],box[3]].every(Number.isFinite))return Object.freeze([])
  const {data,width,height}=image
  if(!Number.isInteger(width)||!Number.isInteger(height)||width<minExtent||height<minExtent||
    width>maxSide||height>maxSide||!(data instanceof Uint8ClampedArray||data instanceof Uint8Array)||
    data.length!==4*width*height)return Object.freeze([])
  const [l,t,w,h]=box
  if(l<=.002||t<=.002||l+w>=.998||t+h>=.998||w*width<minExtent||h*height<minExtent)return Object.freeze([])
  const x0=Math.ceil(l*width),y0=Math.ceil(t*height)
  const x1=Math.floor((l+w)*width)-1,y1=Math.floor((t+h)*height)-1
  const minX=x0+radius,maxX=x1-radius,minY=y0+radius,maxY=y1-radius
  if(maxX<=minX||maxY<=minY)return Object.freeze([])
  const cw=x1-x0+1,ch=y1-y0+1
  // A compact grayscale scratch region is allocated only for this call.
  // Mark non-opaque pixels invalid. Never alter the caller's pixel buffer.
  const grayData=new Int16Array(cw*ch)
  try{
    for(let y=y0;y<=y1;y++)for(let x=x0;x<=x1;x++){
      const i=4*(y*width+x)
      grayData[(y-y0)*cw+x-x0]=data[i+3]<235?-1:(77*data[i]+150*data[i+1]+29*data[i+2]+128)>>8
    }
    const gray=(x,y)=>{
      if(x<x0||x>x1||y<y0||y>y1)return NaN
      const v=grayData[(y-y0)*cw+x-x0]
      return v<0?NaN:v
    }
    const coarse=[]
    // At most about 12k tensor evaluations per detection. The lattice origin
    // is in image space, not relative to the current detection's box edges.
    const step=Math.max(1,Math.ceil(Math.sqrt((maxX-minX+1)*(maxY-minY+1)/12000)))
    for(let y=Math.ceil(minY/step)*step;y<=maxY;y+=step)
      for(let x=Math.ceil(minX/step)*step;x<=maxX;x+=step){
        const score=cornerScore(gray,x,y)
        if(score)coarse.push({x,y,score})
      }
    coarse.sort(order)
    const candidates=[],seeds=[]
    // Keep all well-separated usable candidates (up to the strict work
    // limit), including those that will be rejected as lookalikes below.
    // Dense patches beyond the limit abstain rather than losing rivals.
    for(const point of coarse){
      if(seeds.some(p=>distanceSq(p,point)<100)||candidates.some(p=>distanceSq(p,point)<100))continue
      if(seeds.length>=maxCandidates)return Object.freeze([])
      seeds.push(point)
      let best=point
      for(let y=Math.max(minY,point.y-step);y<=Math.min(maxY,point.y+step);y++)
        for(let x=Math.max(minX,point.x-step);x<=Math.min(maxX,point.x+step);x++){
          const p={x,y,score:cornerScore(gray,x,y)}
          if(order(p,best)<0)best=p
        }
      if(candidates.some(p=>distanceSq(p,best)<100))continue
      candidates.push(best)
    }
    const described=[]
    for(const p of candidates){
      // A peak against the search boundary may be the cropped shoulder of
      // a corner outside the searchable area, with a misleading descriptor.
      if(p.x-minX<2||maxX-p.x<2||p.y-minY<2||maxY-p.y<2)continue
      const d=descriptor(gray,p.x,p.y)
      if(d)described.push({...p,descriptor:d})
    }
    // Similar patches in this same detection are ambiguous. Reject both, not
    // just the weaker corner. Matching later also requires geometry and
    // bidirectionally separated alternatives (in the temporal tracker).
    const distinct=described.filter((p,i)=>!described.some((q,j)=>
      j!==i&&structuralFeatureDistance(p.descriptor,q.descriptor)<.10))
    return Object.freeze(distinct.sort(order).slice(0,maxFeatures).map(p=>Object.freeze({
      u:(p.x+.5)/width,v:(p.y+.5)/height,descriptor:p.descriptor,
      quality:Math.min(1,p.score/1800)
    })))
  }finally{grayData.fill(0)}
}
