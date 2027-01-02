// Camera-free synthetic route. Uses the same correction wrapper as live AR;
// neither an image detector nor real device motion is involved.
import {LoopCorrection} from './loop-correction.mjs'
import {rotatePoint,yawQuaternion} from './rigid-transform.mjs'
const rad=d=>d*Math.PI/180
const scene=[
  {label:'entrance',xyz:[-1.4,.3,-3.6],look:[2,5,20,25,3,6,4]},
  {label:'storefront',xyz:[1.4,.9,-3.6],look:[3,20,45,70,6,2,4]},
  {label:'entrance',xyz:[-1.35,1.0,-1.95],look:[2,150,175,190,5,2,4]},
  {label:'storefront',xyz:[1.4,.45,-1.95],look:[3,205,230,250,2,5,4]}
]
const times=[0,350,700,1050,1400,...Array.from({length:21},(_,i)=>2400+1000*i),23400,23750,24100,24450,24800,25150]
export const returnStep=26,loopSteps=times.length
const distance=(a,b)=>Math.hypot(...a.map((v,i)=>v-b[i]))
export function loopFrames(mode='same'){
  if(!['same','changed','similar','alias'].includes(mode))throw Error('Bilinmeyen deney')
  const tracker=new LoopCorrection({enabled:true})
  return times.map((time,i)=>{
    const away=i>=5&&i<returnStep
    const returning=i>=returnStep
    const travel=away?Math.sin(Math.PI*(i-4)/(returnStep-4)):0
    // Adversarial alias: a second, indistinguishable arrangement nearby
    // with no phone drift. Its true translation is known only to the lab.
    const alias=mode==='alias'&&returning?1.05:0
    const camera=[travel*5+alias,0,travel*2]
    const progress=Math.max(0,Math.min(1,(i-4)/(returnStep-4)))
    const bias=mode==='alias'?[0,0,0]:[.94*progress,.06*progress,.31*progress]
    const yaw=mode==='alias'?0:rad(6*progress)
    const raw=p=>rotatePoint(p,yawQuaternion(yaw),bias)
    const correct=p=>rotatePoint(p,tracker.status.rotation,tracker.status.offset)
    const rawCamera=raw(camera)
    const points=away?[]:scene.map((p,j)=>{
      const original=p.xyz.map((v,k)=>v+(k===0?alias:0))
      const candidate=returning&&mode==='changed'&&j===2?
        original.map((v,k)=>v+[.43,0,-.2][k]):original
      const look=returning&&mode==='similar'?p.look.map((v,k)=>k>0&&k<4?(v+75)%360:v):p.look
      return {...p,look,score:.96,xyz:correct(raw(candidate))}
    })
    const result=tracker.update(points,time,null,correct(rawCamera))
    const fix=tracker.status
    const fixed=correct(rawCamera)
    return {time,away,returning,raw:distance(rawCamera,camera),
      fixed:distance(fixed,camera),fix,hold:result.hold}
  })
}
const by=id=>document.getElementById(id)
const centimeters=v=>Math.round(v*100).toLocaleString('tr-TR')+' cm'
export function bindLoopLab(){
  const panel=by('loop23'),mode=by('loopMode'),prev=by('loopPrev'),next=by('loopNext')
  let i=0,frames=null
  function render(index){
    frames??=loopFrames(mode.value)
    i=index
    const {time,away,returning,raw,fixed,fix,hold}=frames[i]
    const loop=fix.loop
    const phase=away?'Başka bölgede':returning?'Dönüş':'İlk ziyaret'
    const labels={
      learning:'Referanslar öğreniliyor',tracking:'Bölge belleğe alındı',away:'Önceki bölge bellekte',
      candidate:'Eşleşme doğrulanıyor',accepted:'Eski bölgeyle eşleşti',
      conflict:'Eşleşme belirsiz, birleştirme yapılmadı'
    }
    const state=mode.value==='alias'&&loop.closures?'Yanlış eşleşme: bu yapay deneyde başka sokak olduğu biliniyor':labels[loop.state]??'Yeni ölçüm bekleniyor'
    by('loopStatus').textContent='Adım '+(i+1)+' / '+loopSteps+' · '+phase+' · '+(time/1000).toLocaleString('tr-TR')+' sn. '+state+'.'+(hold?' Yeni konumlar bekletiliyor.':'')
    by('loopRaw').textContent=centimeters(raw)
    by('loopFixed').textContent=centimeters(fixed)
    by('loopRawBar').style.width=Math.min(100,raw*65)+'%'
    by('loopFixedBar').style.width=Math.min(100,fixed*65)+'%'
    by('loopPlaces').textContent=loop.places
    by('loopSupport').textContent=loop.support
    by('loopAccepted').textContent=loop.closures
    by('loopConflicts').textContent=loop.conflicts
    prev.disabled=i===0
    next.textContent=i===loopSteps-1?'Başa dön':'Sonraki adım'
  }
  next.onclick=()=>render((i+1)%loopSteps)
  prev.onclick=()=>{if(i>0){render(i-1);if(i===0)next.focus({preventScroll:true})}}
  by('loopReturn').onclick=()=>render(returnStep)
  mode.onchange=()=>{frames=null;render(0)}
  panel.ontoggle=()=>{if(panel.open){frames=null;render(0)}else frames=null}
  return {reset(hidden){panel.open=false;panel.hidden=hidden;frames=null;mode.value='same'}}
}
