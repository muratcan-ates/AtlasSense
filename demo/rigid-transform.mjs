// Right-handed WebXR world rotation: unit quaternions [x,y,z,w].
// Hamilton product a*b applies b first and then a. The translation in a
// rigid transform is expressed in the destination map's coordinate frame.
const clamp=(x,a,b)=>Math.max(a,Math.min(b,x))
const finite=(a,n)=>a?.length===n&&Array.from(a).every(Number.isFinite)
export const identityQuaternion=()=>Object.freeze([0,0,0,1])
export function normalizeQuaternion(q){
  if(!finite(q,4))return null
  const n=Math.hypot(...q)
  if(!(n>1e-12))return null
  const scale=(q[3]<0?-1:1)/n
  return q.map(x=>x*scale)
}
export const yawQuaternion=yaw=>[0,Math.sin(yaw/2),0,Math.cos(yaw/2)]
export const quaternionConjugate=([x,y,z,w])=>[-x,-y,-z,w]
export function quaternionProduct([x,y,z,w],[X,Y,Z,W]){
  return normalizeQuaternion([
    w*X+x*W+y*Z-z*Y,
    w*Y-x*Z+y*W+z*X,
    w*Z+x*Y-y*X+z*W,
    w*W-x*X-y*Y-z*Z
  ])
}
export function quaternionAngle(a,b=identityQuaternion()){
  const relative=quaternionProduct(a,quaternionConjugate(b))
  return 2*Math.atan2(Math.hypot(...relative.slice(0,3)),Math.abs(relative[3]))
}
export function quaternionStep(q,fraction){
  const half=Math.atan2(Math.hypot(...q.slice(0,3)),q[3])
  if(half<1e-12)return [0,0,0,1]
  const k=Math.sin(half*fraction)/Math.sin(half)
  return normalizeQuaternion([q[0]*k,q[1]*k,q[2]*k,Math.cos(half*fraction)])
}
export function rotatePoint([x,y,z],[qx,qy,qz,qw],offset=[0,0,0]){
  // q*p*q*: expand the two cross products without a matrix or allocation.
  const tx=2*(qy*z-qz*y),ty=2*(qz*x-qx*z),tz=2*(qx*y-qy*x)
  return [
    x+qw*tx+qy*tz-qz*ty+offset[0],
    y+qw*ty+qz*tx-qx*tz+offset[1],
    z+qw*tz+qx*ty-qy*tx+offset[2]
  ]
}
export function rotatePose(matrix,q,offset=[0,0,0]){
  const result=Array.from(matrix)
  for(const i of [0,4,8,12]){
    const p=rotatePoint([matrix[i],matrix[i+1],matrix[i+2]],q,i===12?offset:undefined)
    for(let j=0;j<3;j++)result[i+j]=p[j]
  }
  return result
}
// Decompose only for diagnostics: R = R_y(yaw) R_x(pitch) R_z(roll).
// The actual composition is always carried out with quaternions.
export function rigidEuler(q){
  const right=rotatePoint([1,0,0],q),up=rotatePoint([0,1,0],q),back=rotatePoint([0,0,1],q)
  return {yaw:Math.atan2(back[0],back[2]),pitch:Math.asin(clamp(-back[1],-1,1)),roll:Math.atan2(right[1],up[1])}
}

const mean=rows=>[0,1,2].map(i=>rows.reduce((n,p)=>n+p[i],0)/rows.length)
const sub=(a,b)=>a.map((x,i)=>x-b[i])
const cross=([x,y,z],[X,Y,Z])=>[y*Z-z*Y,z*X-x*Z,x*Y-y*X]
const norm=xs=>Math.hypot(...xs)

// A rotation around a line is unobservable from the points on that line.
// Require an actual spatial baseline and a triangle whose shortest altitude
// is large in both raw/current and reference geometry.
function conditioned(points,span,minHeight){
  let longest=0,height=0
  for(let i=0;i<points.length;i++)for(let j=i+1;j<points.length;j++){
    const a=sub(points[j],points[i]),length=norm(a)
    longest=Math.max(longest,length)
    for(let k=j+1;k<points.length;k++){
      const b=sub(points[k],points[i]),edge=Math.max(length,norm(b),norm(sub(points[k],points[j])))
      if(edge>0)height=Math.max(height,norm(cross(a,b))/edge)
    }
  }
  return longest>=span&&height>=minHeight
}

// Largest eigenvector of a real symmetric 4x4 matrix. Jacobi rotations
// are deterministic and avoid power-iteration ambiguity for planar triples.
function principal(matrix){
  const a=matrix.map(row=>row.slice()),v=Array.from({length:4},(_,i)=>Array.from({length:4},(_,j)=>Number(i===j)))
  for(let step=0;step<56;step++){
    let p=0,q=1
    for(let i=0;i<4;i++)for(let j=i+1;j<4;j++)if(Math.abs(a[i][j])>Math.abs(a[p][q])){p=i;q=j}
    if(Math.abs(a[p][q])<1e-13)break
    const angle=.5*Math.atan2(2*a[p][q],a[q][q]-a[p][p]),c=Math.cos(angle),s=Math.sin(angle)
    const app=a[p][p],apq=a[p][q],aqq=a[q][q]
    for(let k=0;k<4;k++)if(k!==p&&k!==q){
      const kp=a[k][p],kq=a[k][q]
      a[k][p]=a[p][k]=c*kp-s*kq
      a[k][q]=a[q][k]=s*kp+c*kq
    }
    a[p][p]=c*c*app-2*c*s*apq+s*s*aqq
    a[q][q]=s*s*app+2*c*s*apq+c*c*aqq
    a[p][q]=a[q][p]=0
    for(let k=0;k<4;k++){
      const kp=v[k][p],kq=v[k][q]
      v[k][p]=c*kp-s*kq
      v[k][q]=s*kp+c*kq
    }
  }
  let j=0
  for(let k=1;k<4;k++)if(a[k][k]>a[j][j])j=k
  const [w,x,y,z]=v.map(row=>row[j])
  return normalizeQuaternion([x,y,z,w])
}

// Horn absolute orientation: proper SO(3) (no reflections/scaling), least
// squares through centered corresponded points. The optional up vector adds
// one directional correspondence at small weight (m²), not another landmark
// vote. Its proposed transform must still pass the caller's visual residual.
export function fitRigid(source,target,{span=1.2,minHeight=.25,gravity=null}={}){
  if(source?.length!==target?.length||!(source.length>=3)||
    source.some(p=>!finite(p,3))||target.some(p=>!finite(p,3))||
    !conditioned(source,span,minHeight)||!conditioned(target,span,minHeight))return null
  const cs=mean(source),ct=mean(target)
  const S=Array.from({length:3},()=>[0,0,0])
  const add=(x,y,weight)=>{
    for(let i=0;i<3;i++)for(let j=0;j<3;j++)S[i][j]+=weight*x[i]*y[j]
  }
  for(let i=0;i<source.length;i++)add(sub(source[i],cs),sub(target[i],ct),1)
  if(gravity)add(gravity,[0,1,0],.10)
  const [[xx,xy,xz],[yx,yy,yz],[zx,zy,zz]]=S
  const rotation=principal([
    [xx+yy+zz,yz-zy,zx-xz,xy-yx],
    [yz-zy,xx-yy-zz,xy+yx,zx+xz],
    [zx-xz,xy+yx,-xx+yy-zz,yz+zy],
    [xy-yx,zx+xz,yz+zy,-xx-yy+zz]
  ])
  if(!rotation)return null
  return {rotation,offset:sub(ct,rotatePoint(cs,rotation))}
}
