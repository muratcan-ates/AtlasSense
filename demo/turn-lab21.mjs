// Deterministic, camera-free replay of the production LandmarkCorrection.
// Synthetic ground truth is only used to generate measurements and score the
// camera pose. Neither reference identities nor motion labels go to the solver.
import {LandmarkCorrection} from './landmark-correction.mjs'
import {testCamera} from './motion.mjs'

export const turnSteps=24
const radians=deg=>deg*Math.PI/180
const degrees=rad=>rad*180/Math.PI
const rotate=([x,y,z],angle)=>[
  Math.cos(angle)*x+Math.sin(angle)*z,y,-Math.sin(angle)*x+Math.cos(angle)*z]
const add=(a,b)=>a.map((n,i)=>n+b[i])
const heading=m=>Math.atan2(m[8],m[10])
const error=(m1,m2)=>degrees(Math.atan2(Math.sin(heading(m1)-heading(m2)),Math.cos(heading(m1)-heading(m2))))
const refs=[
  ['A','Giriş','entrance',[-1.35,.1,-3.65]],
  ['B','Mağaza','storefront',[1.4,.1,-3.65]],
  ['C','Giriş','entrance',[-1.45,.25,-1.9]],
  ['D','Mağaza','storefront',[1.45,.2,-1.8]]
]
const movedBy=[.15,0,.20]
const moveStep=12

function scene(i,mode){
  const angle=radians(Math.max(0,Math.min(4,(i-4)*4/6))+Math.max(0,Math.min(1.8,(i-15)*.3)))
  const translation=[Math.max(0,Math.min(.07,(i-4)*.012)),.02,0]
  if(i<=4)translation[1]=0
  const moved=i>=moveStep
  const references=refs.slice(0,mode==='three'?3:4).map(([id,name,label,original])=>{
    const changed=id==='C'&&moved
    return {id,name,label,original:original.slice(),
      xyz:changed?add(original,movedBy):original.slice(),changed}
  })
  const truth={time:i*360,...testCamera({x:-.18+.36*i/(turnSteps-1),yaw:7*Math.sin(i/5)})}
  const matrix=truth.worldFromCamera.slice()
  for(const col of [0,4,8,12]){
    const v=rotate(matrix.slice(col,col+3),angle)
    matrix.splice(col,3,...(col===12?add(v,translation):v))
  }
  const measured={...truth,worldFromCamera:matrix}
  const points=references.map(({label,xyz})=>({label,xyz:add(rotate(xyz,angle),translation),score:.94}))
  // Match capture path: measurements enter already in the preceding
  // corrected map frame. The known reference identities are not forwarded.
  return {truth,measured,references,points}
}

export function turnFrames(mode='four'){
  if(!['four','three'].includes(mode))throw new Error('Unknown demo scene')
  const tracker=new LandmarkCorrection()
  return Array.from({length:turnSteps},(_,i)=>{
    const {truth,measured,references,points}=scene(i,mode)
    const before=tracker.status
    tracker.update(points.map(p=>({...p,xyz:add(rotate(p.xyz,before.yaw??0),before.offset)})),truth.time)
    const correction=tracker.status
    const corrected=tracker.correctedPose(measured)
    const rawError=error(measured.worldFromCamera,truth.worldFromCamera)
    const correctedError=error(corrected.worldFromCamera,truth.worldFromCamera)
    return {references,correction,truth,measured,corrected,rawError,correctedError}
  })
}

const by=id=>document.getElementById(id)
const svg=tag=>document.createElementNS('http://www.w3.org/2000/svg',tag)
const angle=deg=>{
  const value=Math.round(deg*10)||0
  return (value>0?'+':value<0?'−':'')+(Math.abs(value)/10).toLocaleString('tr-TR',{minimumFractionDigits:1,maximumFractionDigits:1})+'°'
}
const stepLabel=i=>'Adım '+(i+1)+' / '+turnSteps
const sx=x=>160+60*x, sy=z=>280+60*z
function pin(ref){
  const glyph=svg('g'),dot=svg('rect'),label=svg('text')
  glyph.classList.add('turnRef')
  if(ref.changed)glyph.classList.add('shifted')
  dot.setAttribute('x',-13);dot.setAttribute('y',-13);dot.setAttribute('width',26);dot.setAttribute('height',26);dot.setAttribute('rx',5)
  label.setAttribute('y',6);label.textContent=ref.id
  glyph.setAttribute('transform','translate('+sx(ref.xyz[0])+' '+sy(ref.xyz[2])+')')
  glyph.append(dot,label)
  if(ref.changed){
    const old=svg('g'),outline=svg('rect'),vector=svg('line')
    outline.setAttribute('x',sx(ref.original[0])-13);outline.setAttribute('y',sy(ref.original[2])-13)
    outline.setAttribute('width',26);outline.setAttribute('height',26);outline.setAttribute('rx',5)
    vector.setAttribute('x1',sx(ref.original[0]));vector.setAttribute('y1',sy(ref.original[2]))
    vector.setAttribute('x2',sx(ref.xyz[0]));vector.setAttribute('y2',sy(ref.xyz[2]))
    old.classList.add('turnPrevious');old.append(vector,outline,glyph)
    return old
  }
  return glyph
}
function refRow(ref){
  const li=document.createElement('li'),name=document.createElement('strong'),state=document.createElement('span')
  name.textContent=ref.id+' · '+ref.name
  state.textContent=ref.changed?'25 cm yer değiştirdi':'Sabit'
  if(ref.changed)li.className='shifted'
  li.append(name,state)
  return li
}
function summary(frame,i){
  const {state,blocked,support,rejected=0,suspect=0,yaw=0}=frame.correction
  const text={
    collecting:'Başlangıç referans ölçümleri toplanıyor.',
    waiting:'Yeni ortak ölçüm bekleniyor.',
    corrected:Math.abs(yaw)>.001?'Ortak ölçümlerle yön düzeltildi.':'Referans ölçümleri uyuşuyor.',
    conflict:'Referanslar uyuşmadı. Yeni düzeltme yapılmadı.'
  }[state]??'Yeterli referans doğrulaması bekleniyor.'
  return stepLabel(i)+'. '+text+' Eşleşen destek: '+support+
    '. '+(blocked?'Yeni konum ölçümü bekletiliyor. ':'')+
    (suspect?'Şüpheli referans: '+suspect+'. ':'')+
    'Karantinaya alınan: '+rejected+'.'
}
function place(id,pose){
  const m=pose.worldFromCamera
  by(id).setAttribute('transform','translate('+sx(m[12])+' '+sy(m[14])+') rotate('+(-degrees(heading(m)))+')')
}

export function bindTurnLab(){
  const panel=by('turn21'),mode=by('turnMode'),slider=by('turnStep'),prev=by('turnPrev'),next=by('turnNext')
  let frames,index=0
  function render(i){
    if(!panel.open||panel.hidden)return
    frames??=turnFrames(mode.value)
    const frame=frames[i]
    index=i
    slider.value=i+1
    slider.setAttribute('aria-valuetext',stepLabel(i))
    by('turnValue').textContent=stepLabel(i)
    prev.disabled=i===0
    next.textContent=i===frames.length-1?'Başa dön':'Sonraki adım'
    by('turnPins').replaceChildren(...frame.references.map(pin))
    by('turnRefList').replaceChildren(...frame.references.map(refRow))
    place('turnDevice',frame.truth)
    place('turnRawHeading',frame.measured)
    place('turnFixedHeading',frame.corrected)
    by('turnBefore').textContent=angle(frame.rawError)
    by('turnAfter').textContent=angle(frame.correctedError)
    by('turnOffset').textContent=angle(degrees(frame.correction.yaw??0))
    by('turnSupport').textContent=frame.correction.support
    by('turnRejected').textContent=frame.correction.rejected??0
    // Angular plot uses an independent enlarged scale, not a claim that the
    // top-view map itself is at a larger angle. Same scale for both errors.
    const gx=deg=>160+105*Math.max(-8,Math.min(8,deg))/8
    by('turnRawDot').setAttribute('transform','translate('+gx(frame.rawError)+' 40)')
    by('turnFixedDot').setAttribute('transform','translate('+gx(frame.correctedError)+' 75)')
    by('turnRawBar').setAttribute('x2',gx(frame.rawError))
    by('turnFixedBar').setAttribute('x2',gx(frame.correctedError))
    const spoken=document.createElement('span')
    spoken.className='driftSrOnly'
    spoken.textContent=' Ham açı hatası '+angle(frame.rawError)+'. Düzeltmeden sonra '+angle(frame.correctedError)+'.'
    by('turnStatus').replaceChildren(summary(frame,i),spoken)
  }
  mode.onchange=()=>{frames=null;render(0)}
  next.onclick=()=>render((index+1)%turnSteps)
  prev.onclick=()=>{
    if(!index)return
    render(index-1)
    if(!index)next.focus({preventScroll:true})
  }
  slider.oninput=()=>render(Number(slider.value)-1)
  panel.ontoggle=()=>{
    if(panel.open)render(0)
    else frames=null
  }
  return {reset(hidden){
    panel.open=false
    panel.hidden=hidden
    frames=null
    mode.value='four'
  }}
}
