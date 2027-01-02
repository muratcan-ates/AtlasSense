// Deterministic, camera-free replay through the production correction core.
import {LandmarkCorrection} from './landmark-correction.mjs'
import {rotatePoint,quaternionProduct,quaternionAngle,yawQuaternion} from './rigid-transform.mjs'
const rad=d=>d*Math.PI/180, deg=r=>r*180/Math.PI
const identity=yawQuaternion(0)
const axis=(i,a)=>{
  const q=[0,0,0,Math.cos(a/2)]
  q[i]=Math.sin(a/2)
  return q
}
const scene=[
  {label:'entrance',xyz:[-1.4,.3,-3.6]},
  {label:'storefront',xyz:[1.4,.9,-3.6]},
  {label:'entrance',xyz:[-1.35,1.0,-1.95]},
  {label:'storefront',xyz:[1.4,.45,-1.95]}
]
export const tiltSteps=24
export function tiltFrames(mode='valid'){
  if(!['valid','missing','conflict'].includes(mode))throw Error('Bilinmeyen deney')
  const tracker=new LandmarkCorrection()
  return Array.from({length:tiltSteps},(_,i)=>{
    const t=i*350,progress=Math.max(0,Math.min(1,(i-4)/12))
    const q=quaternionProduct(yawQuaternion(rad(2.8*progress)),quaternionProduct(
      axis(0,rad(3.5*progress)),axis(2,rad(-2.4*progress))))
    const bias=[.07*progress,.035*progress,-.05*progress]
    const moved=i>=17
    const refs=scene.map((p,j)=>({...p,score:.95,xyz:rotatePoint(
      moved&&j===2?p.xyz.map((x,k)=>x+[.23,0,.14][k]):p.xyz,q,bias)}))
    const status=tracker.status
    const corrected=refs.map(p=>({...p,xyz:rotatePoint(p.xyz,status.rotation??yawQuaternion(status.yaw),status.offset)}))
    const up=mode==='conflict'&&i>4?rotatePoint([0,1,0],axis(0,rad(-4))):rotatePoint([0,1,0],q)
    const evidence=mode==='missing'?null:{time:t,up}
    tracker.update(corrected,t,evidence)
    const fix=tracker.status
    return {raw:deg(quaternionAngle(q,identity)),fixed:deg(quaternionAngle(
      quaternionProduct(fix.rotation??yawQuaternion(fix.yaw),q),identity)),fix,moved}
  })
}
const by=id=>document.getElementById(id)
const degrees=v=>(Math.round(v*10)/10).toLocaleString('tr-TR',{minimumFractionDigits:1,maximumFractionDigits:1})+'°'
export function bindTiltLab(){
  const panel=by('tilt22'),mode=by('tiltMode'),prev=by('tiltPrev'),next=by('tiltNext')
  let i=0,frames=null
  function render(index){
    frames??=tiltFrames(mode.value)
    i=index
    const {raw,fixed,fix,moved}=frames[i]
    const label=fix.fusion==='imu'?(fix.state==='corrected'?'Yerçekimi ve görsel referanslar uyumlu.':'Yerçekimi ölçümü var, referans doğrulaması bekleniyor.'):
      fix.fusion==='imu-conflict'?'Sensör ve görsel ölçümler uyuşmadı.':
      fix.fusion==='imu-waiting'?'Güvenilir sensör ölçümü bekleniyor.':'Görsel referanslar kullanılıyor.'
    by('tiltStatus').textContent='Adım '+(i+1)+' / '+tiltSteps+'. '+label+
      (fix.blocked?' Yeni konum ölçümü bekletiliyor.':'')+(moved?' C girişi deneyde yer değiştirdi.':'')
    by('tiltRaw').textContent=degrees(raw)
    by('tiltFixed').textContent=degrees(fixed)
    by('tiltRawBar').style.width=Math.min(100,raw*10)+'%'
    by('tiltFixedBar').style.width=Math.min(100,fixed*10)+'%'
    for(const [id,key] of [['tiltYaw','yaw'],['tiltPitch','pitch'],['tiltRoll','roll']])
      by(id).textContent=degrees(deg(fix[key]??0))
    by('tiltSupport').textContent=fix.support
    by('tiltRejected').textContent=fix.rejected??0
    prev.disabled=i===0
    next.textContent=i===tiltSteps-1?'Başa dön':'Sonraki adım'
  }
  next.onclick=()=>render((i+1)%tiltSteps)
  prev.onclick=()=>{if(i>0){render(i-1);if(i===0)next.focus({preventScroll:true})}}
  mode.onchange=()=>{frames=null;render(0)}
  panel.ontoggle=()=>{if(panel.open){frames=null;render(0)}else frames=null}
  return {reset(hidden){panel.open=false;panel.hidden=hidden;frames=null;mode.value='valid'}}
}
