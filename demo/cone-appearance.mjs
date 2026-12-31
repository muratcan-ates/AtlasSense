import {describeStreet,streetRegion} from './street-appearance.mjs'

// Short-lived cone evidence for one WebXR session. Only a circular paint hue,
// four top-to-bottom light-band fractions and one dark-base fraction survive.
// The six integers contain no coordinates, crop or track identifier.
export function validAppearance(a){
  if(!Array.isArray(a)||a.length!==6)return false
  for(let i=0;i<6;i++){
    if(!Number.isInteger(a[i])||a[i]<0||a[i]>(i===0?359:4))return false
  }
  return true
}

// This is a distance, not a probability. A small distance is not sufficient
// to distinguish neighbouring cones of the same design. Null is no evidence.
export function appearanceDistance(a,b){
  if(!validAppearance(a)||!validAppearance(b))return null
  const d=Math.abs(a[0]-b[0])
  const paint=Math.max(0,Math.min(d,360-d)-5)/20
  let bands=0
  for(let i=1;i<=4;i++)bands+=Math.abs(a[i]-b[i])
  // Allow one quantisation step for noise in both the stripes and the base.
  const pattern=.16*Math.max(0,bands-1)+.09*Math.max(0,Math.abs(a[5]-b[5])-1)
  return Math.min(1,Math.max(paint,pattern))
}

function eligible(item,width,height){
  if(!Number.isFinite(item?.score)||item.score<.6||item.score>1||
    !Array.isArray(item.box)||item.box.length!==4)return false
  const [x,y,w,h]=item.box
  if(![x,y,w,h].every(Number.isFinite)||x<0||y<0||x+w>1||y+h>1)return false
  const dx=w*width,dy=h*height
  if(item.label!=='traffic cone')return streetRegion(item.label,dx,dy)
  return dx>=8 && dy>=16 && dx>=.18*dy && dx<=1.35*dy
}

function hue(r,g,b,hi,c){
  const angle=hi===r?(g-b)/c:hi===g?(b-r)/c+2:(r-g)/c+4
  return Math.round(60*angle+360)%360
}

// Sample a central strip. Use the dominant paint colour for relative
// brightness so a shadow need not be mistaken for a black base.
function describe(data,stride,x,y,w,h){
  const cols=Math.min(9,Math.floor(w*.42)),rows=Math.min(6,Math.floor(h*.18))
  const paint=[],neutral=[[],[],[],[],[]]
  const n=cols*rows
  let opaque=0
  for(let i=0;i<5;i++){
    for(let j=0;j<rows;j++){
      const t=(j+.5)/rows
      const v=Math.floor(y+h*(i===4 ? .84+.14*t : .10+(i+t)*.18))
      for(let k=0;k<cols;k++){
        const u=Math.floor(x+w*(.29+(k+.5)/cols*.42))
        const offset=(v*stride+u)*4
        if(data[offset+3]<235)continue
        opaque++
        const r=data[offset],g=data[offset+1],b=data[offset+2]
        const hi=Math.max(r,g,b),c=hi-Math.min(r,g,b)
        if(c<=.25*hi || hi<50)neutral[i].push(hi)
        if(i<4 && hi>=65 && c>=.4*hi)paint.push({h:hue(r,g,b,hi,c),i,hi})
      }
    }
  }
  if(opaque<4.5*n || paint.length<n)return null
  // Find a circular mean, then reject mixed or incoherent colours.
  let sin=0,cos=0
  for(const {h} of paint){
    sin+=Math.sin(h*Math.PI/180)
    cos+=Math.cos(h*Math.PI/180)
  }
  const mean=Math.atan2(sin,cos)*180/Math.PI
  const levels=[],counts=[0,0,0,0]
  let sum=0
  for(const {h,i,hi} of paint){
    const delta=(h-mean+540)%360-180
    if(Math.abs(delta)>20)continue
    sum+=delta
    levels.push(hi)
    counts[i]++
  }
  if(levels.length<Math.max(n,paint.length*.75) || counts.filter(c=>c>=.25*n).length<2)return null
  const color=Math.round(mean+sum/levels.length+360)%360
  const brightness=levels.sort((a,b)=>a-b)[Math.floor(levels.length/2)]
  const bands=neutral.map((samples,i)=>{
    const count=samples.filter(v=>i===4?v<=.4*brightness:v>=Math.max(65,.68*brightness)).length
    return Math.round(4*count/n)
  })
  return Object.freeze([color,...bands])
}

// One synchronous read shared by cones and eligible street detections.
// The XR reader provides a 2D canvas with both axes bounded at 640 px.
// Readback failure, missing pixels or weak colour all defer to geometry.
export function withConeAppearance(canvas,items){
  if(!Array.isArray(items))return items
  const result=items.slice(0,100).map(item=>{
    if(item?.coneAppearance===undefined && item?.streetAppearance===undefined)return item
    const copy={...item}
    delete copy.coneAppearance
    delete copy.streetAppearance
    return copy
  })
  let data
  try{
    const {width,height}=canvas
    if(![width,height].every(n=>Number.isInteger(n)&&n>0&&n<=640))return result
    const cones=[],street=[]
    let left=width,top=height,right=0,bottom=0
    for(const [index,item] of result.entries()){
      if(!eligible(item,width,height))continue
      const [x,y,w,h]=item.box.map((v,i)=>v*(i%2?height:width))
      const list=item.label==='traffic cone'?cones:street
      list.push({x,y,w,h,index})
      if(cones.length===20)break
    }
    // Preserve the existing cone budget even for mixed detector results.
    const regions=cones.concat(street).slice(0,20)
    if(!regions.length)return result
    for(const {x,y,w,h} of regions){
      left=Math.min(left,Math.floor(x))
      top=Math.min(top,Math.floor(y))
      right=Math.max(right,Math.min(width,Math.ceil(x+w)))
      bottom=Math.max(bottom,Math.min(height,Math.ceil(y+h)))
    }
    const stride=right-left
    data=canvas.getContext('2d').getImageData(left,top,stride,bottom-top).data
    if(!(data instanceof Uint8ClampedArray)||data.length!==4*stride*(bottom-top))return result
    for(const {x,y,w,h,index} of regions){
      const item=result[index]
      if(item.label==='traffic cone'){
        const coneAppearance=describe(data,stride,x-left,y-top,w,h)
        if(coneAppearance)result[index]={...item,coneAppearance}
      }else{
        const streetAppearance=describeStreet(item.label,data,stride,x-left,y-top,w,h)
        if(streetAppearance)result[index]={...item,streetAppearance}
      }
    }
  }catch{/* The map still has the original detections. */}
  finally{if(data instanceof Uint8ClampedArray)data.fill(0)}
  return result
}
