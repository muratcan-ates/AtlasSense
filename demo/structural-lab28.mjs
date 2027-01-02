// Camera-free demonstration: actual analytic RGB and depth frames use the
// same physical-feature bridge and isolated tracking bank as the live mode.
// The detector rectangles are synthetic. They and physical corners target
// different 3-D positions: their displacements are not comparable errors.
import {makeStructuralScene,sceneLength} from './structural-scene28.mjs'
import {snapshotDepth,structuralDepthPoint,structuralCapturePose} from './semantic-map.mjs'
import {structuralObservations} from './structural-evidence.mjs'
import {StructuralTracks} from './structural-tracks.mjs'
import {cameraPoint,screenPoint} from './motion.mjs'

export const structuralLabModes=Object.freeze(['shift','rotation','repeat','moved','missing'])
export const structuralLabSteps=sceneLength
const dist=(a,b)=>Math.hypot(...a.map((x,i)=>x-b[i]))
const names={entrance:'Bina girişi',storefront:'Mağaza'}
const reasons={
  'validated':'Çok görüşte tutarlı',
  'view-support':'Bağımsız görüşler bekleniyor',
  'parallax':'Paralaks yetersiz',
  'geometry':'Geometri uyuşmuyor',
  'conflict':'Ölçümler çelişiyor, güncellenmedi',
  'not-seen':'Bu adımda görülmedi'
}
function appendMeasure(bank,key,p,metric){
  const previous=bank.get(key)??[]
  for(const q of previous){
    metric=Math.max(metric??0,dist(p,q))
  }
  previous.push(p);bank.set(key,previous)
  return metric
}
function newReplay(mode){
  if(!structuralLabModes.includes(mode))throw new TypeError('Bilinmeyen fiziksel nokta senaryosu')
  return {mode,index:-1,tracker:new StructuralTracks(),centres:new Map(),features:new Map(),maxCentre:null,maxFeature:null}
}
function advance(state,index){
  // This function always advances consecutive frames; replay on back/seek.
  if(index!==state.index+1||index>=sceneLength)throw new RangeError('Geçersiz adım')
  const scene=makeStructuralScene(state.mode,index)
  if(scene.reset)state.tracker.clear()
  const snapshot=snapshotDepth(scene.sample,scene.depth),pose=structuralCapturePose(snapshot)
  const observations=structuralObservations(snapshot,scene.detections,scene.frame)
  const result=pose?state.tracker.update({time:scene.sample.time,pose,observations}):
    state.tracker.interrupt(scene.sample.time)
  for(const d of scene.detections){
    const [l,t,w,h]=d.box
    const p=structuralDepthPoint(snapshot,d.box,l+w/2,t+h/2)
    if(p)state.maxCentre=appendMeasure(state.centres,d.label,p,state.maxCentre)
  }
  for(const p of result.points)if(p.current)
    state.maxFeature=appendMeasure(state.features,p.id,p.observedXYZ,state.maxFeature)
  const current=result.points.filter(p=>p.current)
  state.index=index
  return {scene,observations,status:result.status,points:result.points,current,
    observed:observations.reduce((n,o)=>n+o.features.length,0),
    validated:current.filter(p=>p.validated).length,maxCentre:state.maxCentre,maxFeature:state.maxFeature}
}

// No state is shared between runs. Earlier synthetic image frames are
// discarded. Only the current RGB illustration is returned for the canvas.
export function replayStructuralScene(mode='shift',index=0){
  if(!Number.isInteger(index)||index<0||index>=sceneLength)throw new RangeError('Geçersiz adım')
  const state=newReplay(mode)
  let result
  for(let i=0;i<=index;i++)result=advance(state,i)
  return result
}

function draw(canvas,r){
  const {scene,current,observations}=r,{frame,sample}=scene
  canvas.width=frame.width;canvas.height=frame.height
  const ctx=canvas.getContext('2d')
  ctx.putImageData(new ImageData(frame.data,frame.width,frame.height),0,0)
  const xy=([u,v])=>[u*frame.width,v*frame.height]
  // Detector rectangles and centres: these are not physical feature points.
  for(const det of scene.detections){
    const [x,y,w,h]=det.box,[a,b]=xy([x,y]),[c,d]=xy([w,h]),[u,v]=xy([x+w/2,y+h/2])
    ctx.strokeStyle='#582a0b';ctx.lineWidth=5;ctx.setLineDash([9,5]);ctx.strokeRect(a,b,c,d)
    ctx.strokeStyle='#ffcf83';ctx.lineWidth=2;ctx.strokeRect(a,b,c,d);ctx.setLineDash([])
    for(const [colour,width] of [['#582a0b',5],['#ffcf83',2]]){
      ctx.strokeStyle=colour;ctx.lineWidth=width;ctx.beginPath()
      ctx.moveTo(u-8,v);ctx.lineTo(u+8,v);ctx.moveTo(u,v-8);ctx.lineTo(u,v+8);ctx.stroke()
    }
  }
  // Draw each currently depth-measured image feature even if association
  // was withheld. The additional green square requires a current track
  // that has passed the independent-view geometric validation.
  for(const o of observations)for(const p of o.features){
    const [x,y]=xy([p.u,p.v])
    ctx.beginPath();ctx.arc(x,y,5,0,2*Math.PI)
    ctx.strokeStyle='#102e67';ctx.lineWidth=5;ctx.stroke()
    ctx.strokeStyle='#8ad7ff';ctx.lineWidth=2.5;ctx.stroke()
  }
  for(const p of current){
    if(!p.validated)continue
    const uv=screenPoint(cameraPoint(p.observedXYZ,sample.worldFromCamera),sample.projection)
    if(!uv)continue
    const [x,y]=xy(uv)
    ctx.strokeStyle='#103f2a';ctx.lineWidth=5;ctx.strokeRect(x-6,y-6,12,12)
    ctx.strokeStyle='#b7ffde';ctx.lineWidth=2.5;ctx.strokeRect(x-6,y-6,12,12)
  }
}
const by=id=>document.getElementById(id)
const cm=value=>Number.isFinite(value)?(value*100).toLocaleString('tr-TR',{maximumFractionDigits:1})+' cm':'—'
const meters=value=>value.toLocaleString('tr-TR',{minimumFractionDigits:2,maximumFractionDigits:2})

export function bindStructuralLab(){
  const panel=by('structural28'),mode=by('structuralMode'),prev=by('structuralPrev'),next=by('structuralNext')
  let i=0,state=null
  function render(index){
    if(!state||state.mode!==mode.value||state.index>=index)state=newReplay(mode.value)
    let r
    for(let j=state.index+1;j<=index;j++)r=advance(state,j)
    i=index
    const msg=r.scene.interrupt?'Derinlik yok; iz bankası sıfırlandı.':
      mode.value==='rotation'?'Telefon yalnız dönüyor; bağımsız kamera merkezi oluşmuyor.':
      mode.value==='repeat'?'Tekrarlanan desenler tekil nokta olduğunu göstermez.':
      mode.value==='moved'&&i>=5?'Yapay mağaza fiziksel olarak yer değiştirdi; eski bir noktanın kimliği garanti edilmez.':
      'Görüntü ve derinlikten fiziksel nokta adayları izleniyor.'
    by('structuralStatus').textContent='Adım '+(i+1)+' / '+sceneLength+' · '+msg
    for(const [id,value] of Object.entries({
      structuralObserved:r.observed,structuralCurrent:r.current.length,
      structuralValidated:r.validated,structuralHeld:r.status.held,
      structuralCentreShift:cm(r.maxCentre),structuralFeatureShift:cm(r.maxFeature)
    }))by(id).textContent=value
    const list=by('structuralList')
    list.replaceChildren(...r.points.map(p=>{
      const li=document.createElement('li')
      li.textContent=names[p.label]+' · İz '+p.id+' · '+(!p.current?'Güncel değil · ':'')+
        (reasons[p.reason]??p.reason)+' · '+p.views+' bağımsız görüntü · XYZ '+
        p.xyz.map(meters).join(', ')+' m'
      return li
    }))
    if(!r.points.length){
      const li=document.createElement('li');li.textContent='Henüz iz bulunmuyor.';list.append(li)
    }
    draw(by('structuralPlot'),r)
    prev.disabled=i===0
    next.textContent=i===sceneLength-1?'Başa dön':'Sonraki adım'
  }
  prev.onclick=()=>{if(i>0){render(i-1);if(!i)next.focus({preventScroll:true})}}
  next.onclick=()=>render((i+1)%sceneLength)
  by('structuralLast').onclick=()=>render(sceneLength-1)
  mode.onchange=()=>{state=null;render(0)}
  panel.ontoggle=()=>{
    if(panel.open){state=null;render(0)}
    else state=null
  }
  return {reset(hidden){panel.open=false;panel.hidden=hidden;state=null;mode.value='shift'}}
}
