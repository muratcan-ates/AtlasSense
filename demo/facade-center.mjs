// A broad facade's centre is particularly sensitive to the projected extent
// of near-duplicate boxes. Work in the camera frame of this depth capture.
// Never read a previous depth frame or use confidence scores as probabilities.
import {cameraPoint,screenPoint} from './motion.mjs'
import {partialBox} from './street-view.mjs'

const dist=(a,b)=>Math.hypot(...a.map((x,i)=>x-b[i]))
const median=a=>a.sort((x,y)=>x-y)[Math.floor(a.length/2)]
const minimumWidth=1.2

// Inverse *axial* depth is linear in image coordinates for a planar surface.
// A small, uniform lattice suffices to estimate the plane inside both boxes.
// Return null if the depth is sparse, nonplanar or mixed across surfaces.
function plane(grid,box){
  const [l,t,w,h]=box
  const entries=[]
  const strideX=Math.max(1,Math.floor(w*grid.width/8))
  const strideY=Math.max(1,Math.floor(h*grid.height/8))
  let total=0
  for(let y=Math.ceil((t+.08*h)*grid.height-.5);y<grid.height&&(y+.5)/grid.height<t+.92*h;y+=strideY)
    for(let x=Math.ceil((l+.08*w)*grid.width-.5);x<grid.width&&(x+.5)/grid.width<l+.92*w;x+=strideX){
      const z=grid.data[(y-grid.y0)*grid.cols+x-grid.x0]
      total++
      if(Number.isFinite(z)&&z>.3&&z<=5)entries.push([(x+.5)/grid.width,(y+.5)/grid.height,z])
    }
  if(entries.length<25||entries.length<.85*total)return null
  const cx=l+w/2,cy=t+h/2
  const matrix=Array.from({length:3},()=>[0,0,0,0])
  for(const [u,v,z] of entries){
    const a=[1,(u-cx)/w,(v-cy)/h]
    for(let i=0;i<3;i++){
      for(let j=0;j<3;j++)matrix[i][j]+=a[i]*a[j]
      matrix[i][3]+=a[i]/z
    }
  }
  for(let i=0;i<3;i++){
    let k=i
    for(let j=i+1;j<3;j++)if(Math.abs(matrix[j][i])>Math.abs(matrix[k][i]))k=j
    if(Math.abs(matrix[k][i])<entries.length*.003)return null
    ;[matrix[k],matrix[i]]=[matrix[i],matrix[k]]
    const scale=matrix[i][i]
    for(let j=i;j<4;j++)matrix[i][j]/=scale
    for(let row=0;row<3;row++)if(row!==i){
      const mul=matrix[row][i]
      for(let j=i;j<4;j++)matrix[row][j]-=mul*matrix[i][j]
    }
  }
  const [a,b,c]=matrix.map(row=>row[3])
  const depth=(u,v)=>1/(a+b*(u-cx)/w+c*(v-cy)/h)
  const error=entries.map(([u,v,z])=>Math.abs(z-depth(u,v))).sort((x,y)=>x-y)
  // Reject even apparently well-fit models if a substantial minority of
  // valid pixels contradict them. This guards doors, recesses and occluders.
  if(!error.every(Number.isFinite) || error[Math.floor(.9*error.length)]>.035 ||
    error.at(-1)>.09)return null
  return depth
}

// Both horizontal ends must be supported by a real depth step from the
// front surface to a *farther* surface near the proposed object's extent.
// Missing depth, a closer occluder, and evidence on only one side do not
// count as an edge. Read three well-separated rows of the same depth grid.
function horizontalCenter(grid,box,outer,depth){
  const [l,t,w,h]=box,[left,,width]=outer,right=left+width
  const {width:gw,height:gh,data,cols,x0,y0}=grid
  const edges=[[],[]]
  for(const fraction of [.25,.5,.75]){
    const row=Math.floor((t+h*fraction)*gh),v=(row+.5)/gh
    const value=col=>{
      const z=data[(row-y0)*cols+col-x0]
      const fit=depth((col+.5)/gw,v)
      if(!Number.isFinite(z)||z<=.3||!Number.isFinite(fit)||fit<=.3)return 0
      if(Math.abs(z-fit)<=.05)return 1
      return z-fit>=.19?2:0
    }
    for(const [side,bound] of [left,right].entries()){
      const direction=side?1:-1
      const centre=Math.floor((l+w/2)*gw)
      if(value(centre)!==1)return null
      let col=centre
      while(col>=2&&col<gw-2&&value(col)===1)col+=direction
      if(col<2||col>=gw-2||value(col)!==2||value(col+direction)!==2)return null
      const at=(col+(side?0:1))/gw
      if(Math.abs(at-bound)>.15*width+1/gw)return null
      edges[side].push(at)
    }
  }
  if(edges.some(e=>Math.max(...e)-Math.min(...e)>1.1/gw))return null
  const lo=median(edges[0]),hi=median(edges[1])
  if(hi-lo<.75*width||hi-lo>1.25*width||lo>l+2/gw||hi<l+w-2/gw)return null
  return (lo+hi)/2
}

/**
 * Refine a pair of equally plausible broad storefront detections within the
 * intersection of their image boxes. A plane is accepted only with substantial
 * measured support. The returned position lies on a freshly observed surface;
 * an unbounded or unsupported fit cannot move a pin.
 * Returns null for the existing generic pair handler to continue.
 */
export function facadePoint(grid,a,b,worldPoint){
  if(a.label!=='storefront'||b.label!==a.label||partialBox(a.box)||partialBox(b.box))return null
  const [x,y,w,h]=a.box,[X,Y,W,H]=b.box
  const {p,m}=grid
  if(Math.min(w*2*a.z/p[0],W*2*b.z/p[0])<minimumWidth||
    Math.min(w,W)<.8*Math.max(w,W)||Math.min(h,H)<.8*Math.max(h,H))return null
  const l=Math.max(x,X),t=Math.max(y,Y),r=Math.min(x+w,X+W),bt=Math.min(y+h,Y+H)
  const box=[l,t,r-l,bt-t]
  if(box[2]<.7*Math.min(w,W)||box[3]<.7*Math.min(h,H))return null
  const fit=plane(grid,box)
  if(!fit)return null
  // Place the ray through the midpoint of the 3D candidate positions,
  // rather than the midpoint of their perspective-distorted box extents.
  const middle=a.xyz.map((v,i)=>(v+b.xyz[i])/2)
  const uv=screenPoint(cameraPoint(middle,m),p)
  if(!uv)return null
  const [mid,v]=uv
  const outer=[Math.min(x,X),Math.min(y,Y),Math.max(x+w,X+W)-Math.min(x,X),Math.max(y+h,Y+H)-Math.min(y,Y)]
  const physical=horizontalCenter(grid,box,outer,fit)
  // A verified edge centre has at most one coarse depth-cell of extra
  // horizontal uncertainty. If it cannot pass the same-frame checks,
  // retreat to the symmetric ray rather than discarding usable evidence.
  const rays=physical!==null && Math.abs(physical-mid)<.12*outer[2]?[physical,mid]:[mid]
  for(const u of rays){
    const measured=worldPoint(grid,{u,v,box})
    if(!measured)continue
    const z=fit(u,v),actual=-cameraPoint(measured,m)[2]
    if(!Number.isFinite(z)||z<.3||z>5||Math.abs(z-actual)>.035||
      Math.max(Math.abs(z-a.z),Math.abs(z-b.z))>.12)continue
    const xx=(2*u-1+p[8])*z/p[0],yy=(1-2*v+p[9])*z/p[5]
    const xyz=Object.freeze([0,1,2].map(i=>m[12+i]+xx*m[i]+yy*m[i+4]-z*m[i+8]))
    const radius=u===physical?Math.min(.30,.25+2*z/(p[0]*grid.width)):.25
    if(dist(xyz,a.xyz)>radius||dist(xyz,b.xyz)>radius)continue
    const {look,...item}=a
    return {...item,xyz,z,combined:true,facade:true}
  }
  return null
}
