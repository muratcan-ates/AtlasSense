// Class-specific, deliberately coarse summaries of three areas. The last
// area pools both sides to tolerate a horizontal change in viewpoint.
// The top samples the lid, lintel or fascia. No text or image is retained.
const layouts=new Map([
  ['trash can',{kind:1,minW:12,minH:14,zones:[
    [.17,.06,.83,.24],[.31,.32,.69,.81],[.15,.32,.29,.81]]}],
  ['entrance',{kind:2,minW:12,minH:16,zones:[
    [.14,.06,.86,.22],[.32,.28,.68,.77],[.07,.26,.24,.79]]}],
  ['storefront',{kind:3,minW:16,minH:12,zones:[
    [.10,.07,.90,.32],[.29,.37,.71,.72],[.09,.36,.25,.78]]}]
])
const unknown=360

export function streetRegion(label,w,h){
  const layout=layouts.get(label)
  return !!layout && w>=layout.minW && h>=layout.minH
}

// Return the circular mean only for a substantial, coherent patch of
// colour. Use the median brightness separately, even on unpainted surfaces.
function zone(data,stride,x,y,w,h,[left,top,right,bottom],sides){
  const cols=Math.min(sides?4:8,Math.floor(w*(right-left)))
  const rows=Math.min(6,Math.floor(h*(bottom-top)))
  const levels=[]
  let sin=0,cos=0,count=0
  for(let j=0;j<rows;j++){
    const v=Math.floor(y+h*(top+(bottom-top)*(j+.5)/rows))
    for(let i=0;i<(sides?2*cols:cols);i++){
      const t=left+(right-left)*((i%cols)+.5)/cols
      const u=Math.floor(x+w*(i<cols?t:1-t))
      const pos=4*(v*stride+u)
      if(data[pos+3]<235)continue
      const r=data[pos],g=data[pos+1],b=data[pos+2]
      const hi=Math.max(r,g,b),c=hi-Math.min(r,g,b)
      levels.push(hi)
      if(hi<48 || c<Math.max(24,.28*hi))continue
      const angle=(hi===r?(g-b)/c:hi===g?(b-r)/c+2:(r-g)/c+4)*Math.PI/3
      sin+=Math.sin(angle)
      cos+=Math.cos(angle)
      count++
    }
  }
  if(levels.length<.9*cols*rows*(sides?2:1))return null
  const hue=count>=.40*levels.length && Math.hypot(sin,cos)>=.89*count?
    Math.round(Math.atan2(sin,cos)*180/Math.PI+360)%360:unknown
  return {hue,level:levels.sort((a,b)=>a-b)[Math.floor(levels.length/2)]}
}

// Seven small integers. The three relative brightnesses use third-stop
// increments, centred on the median region to suppress global exposure.
export function describeStreet(label,data,stride,x,y,w,h){
  if(!streetRegion(label,w,h))return null
  const {kind,zones}=layouts.get(label)
  const values=zones.map((bounds,i)=>zone(data,stride,x,y,w,h,bounds,i===2))
  if(values.some(v=>!v) || values.every(v=>v.level<48))return null
  const levels=values.map(v=>Math.max(12,v.level))
  const middle=levels.slice().sort((a,b)=>a-b)[1]
  const tones=levels.map(n=>Math.min(8,Math.max(0,4+Math.round(3*Math.log2(n/middle)))))
  const result=[kind,...values.map(v=>v.hue),...tones]
  return validStreetAppearance(label,result)?Object.freeze(result):null
}

function contrast(a){
  return Math.max(a[4],a[5],a[6])-Math.min(a[4],a[5],a[6])
}

export function validStreetAppearance(label,a){
  const layout=layouts.get(label)
  if(!layout || !Array.isArray(a) || a.length!==7 || a[0]!==layout.kind)return false
  let painted=0
  for(let i=1;i<7;i++){
    if(!Number.isInteger(a[i]) || a[i]<0 || a[i]>(i<=3?unknown:8))return false
    if(i<=3 && a[i]!==unknown)painted++
  }
  return painted>=2 || contrast(a)>=(painted?3:4)
}

// Range 0..1, not a probability. Do not resolve on a single contradictory
// patch. Require a shared basis for comparison when one hue is unavailable.
export function streetDistance(label,a,b){
  if(!validStreetAppearance(label,a)||!validStreetAppearance(label,b))return null
  const hues=[],tones=[]
  let missing=false
  for(let i=1;i<=3;i++){
    tones.push(Math.abs(a[i+3]-b[i+3]))
    if(a[i]===unknown||b[i]===unknown){
      if(a[i]!==b[i])missing=true
      continue
    }
    const d=Math.abs(a[i]-b[i])
    hues.push(Math.min(d,360-d))
  }
  if(hues.length<2 && (missing || Math.min(contrast(a),contrast(b))<(hues.length?3:4)))return null
  hues.sort((x,y)=>y-x)
  tones.sort((x,y)=>y-x)
  const paint=Math.min((hues[0]??0)/50,(hues[1]??0)>=20?1:.45)
  const light=Math.min(.2*tones[0]-.1,tones[1]>=2?1:.45)
  return Math.max(paint,light)
}
