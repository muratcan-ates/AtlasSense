// Deterministic camera-free route: controlled radial depth error and known
// camera centers. Both modes consume the identical synthetic measurements.
import {LoopCorrection} from './loop-correction.mjs'
import {testCamera} from './motion.mjs'
import {yawPoint} from './yaw-transform.mjs'

const scene=[
  {label:'entrance',xyz:[-1.58,.87,-3.63],look:[2,15,25,35,4,4,4]},
  {label:'storefront',xyz:[-.51,1.78,-4.43],look:[3,55,65,75,4,4,4]},
  {label:'entrance',xyz:[.70,.99,-3.22],look:[2,180,190,200,4,4,4]},
  {label:'storefront',xyz:[1.85,1.62,-4.17],look:[3,240,250,260,4,4,4]}
]
const ramp=(i,a,b)=>Math.max(0,Math.min(1,(i-a)/(b-a)))
const dist=(a,b)=>Math.hypot(...a.map((x,i)=>x-b[i]))
const steps=[3,19,60,124,142,165,179,194]
export const multiviewSteps=steps.length
const trueLandmarks=[0,5.6].flatMap(x=>scene.map(p=>({...p,xyz:p.xyz.map((v,k)=>v+(k===0?x:0))})))
const shift=(i,start)=>-.55*ramp(i,start-6,start)+1.25*ramp(i,start+3,start+15)-.70*ramp(i,start+19,start+25)
function truth(i,mode){
  const alias=mode==='alias'?1.05*ramp(i,104,124):0
  const scan=mode==='bias'||mode==='conflict'?shift(i,0)+shift(i,48):0
  return [5.6*(ramp(i,20,48)-ramp(i,104,124)+ramp(i,152,177))+scan+alias,1.28,
    4.4*(ramp(i,67,90)-ramp(i,105,124))]
}
function landmarkError(landmarks,key){
  if(!landmarks?.length)return null
  return Math.sqrt(landmarks.reduce((sum,l)=>{
    const same=trueLandmarks.filter(p=>p.label===l.label)
      .sort((a,b)=>dist(a.xyz,l.observedPosition)-dist(b.xyz,l.observedPosition))
    return sum+dist(l[key],same[0].xyz)**2
  },0)/landmarks.length)
}
function route(mode,multiviewMap){
  const tracker=new LoopCorrection({uncertaintyMap:true,multiviewMap}),frames=[]
  for(let i=0;i<=steps.at(-1);i++){
    const time=i*250,camera=truth(i,mode)
    const yaw=mode==='rotation'?(i<20?i*1.7:i>=48&&i<=66?(i-48)*1.7:0):0
    const rawMatrix=testCamera({x:camera[0],y:camera[1],forward:-camera[2],yaw}).worldFromCamera
    const fixed=tracker.correctedPose({worldFromCamera:rawMatrix}).worldFromCamera
    const placeA=i<20||i>=140&&i<150,placeB=i>=48&&i<=66||i>=177
    const alias=mode==='alias'&&i>=140
    let points=placeA||placeB?scene.map((p,j)=>{
      const original=p.xyz.map((v,k)=>v+(k===0?(placeB?5.6:0)+(alias?1.05:0):0))
      const radial=mode==='alias'?0:.055
      const factor=1+radial/dist(original,camera)
      const sensed=original.map((v,k)=>camera[k]+factor*(v-camera[k]))
      // One broad box centre wanders sideways with viewpoint. It does not
      // become a new reference or a second independent bearing.
      if(mode==='conflict'&&j===1&&i<67)sensed[0]+=.045*Math.sin(i*Math.PI/6)
      const look=placeB?p.look.map((v,k)=>k>0&&k<4?(v+75)%360:v):p.look
      return {...p,look,score:.96,box:[.25,.25,.14,.16],
        xyz:yawPoint(sensed,tracker.status.yaw,tracker.status.offset),
        measurementQuality:{depth:Math.abs(sensed[2]-camera[2]),spread:.004,
          coverage:1,pixels:25,cellWidth:.065,cellHeight:.065}}
    }):[]
    points=points.concat(['traffic cone','trash can','person'].map((label,j)=>({
      label,score:.94,xyz:yawPoint([camera[0]+.3+j*.4+Math.sin(i*.12+j)*.8,.45,camera[2]-2.3],
        tracker.status.yaw,tracker.status.offset)})))
    tracker.update(points,time,null,fixed.slice(12,15),rawMatrix)
    if(steps.includes(i)){
      const graph=tracker.trajectory,fix=tracker.status
      const position=tracker.correctedPose({worldFromCamera:rawMatrix}).worldFromCamera.slice(12,15)
      frames.push({graph,fix,fixed:dist(position,camera),
        landmarkError:landmarkError(graph.landmarks,'position')})
    }
  }
  return frames
}
export function multiviewFrames(mode='bias'){
  if(!['bias','rotation','conflict','alias'].includes(mode))throw Error('Bilinmeyen rota')
  const baseline=route(mode,false),refined=route(mode,true)
  return baseline.map((old,i)=>({old,refined:refined[i]}))
}

const by=id=>document.getElementById(id)
const cm=v=>Number.isFinite(v)?(v*100).toLocaleString('tr-TR',{maximumFractionDigits:1})+' cm':'—'
const names={entrance:'Bina girişi',storefront:'Mağaza'}
const phases=['İlk gözlemler','A bölgesi arşivde','B bölgesi arşivde','Dönüş yolunda','A’ya dönüş','A’dan B’ye hareket','B’ye dönüş','Son ölçüm']
export const multiviewReason=r=>({
  'applied':'Çok görüşlü tahmin uygulandı',
  'insufficient-normal-views':'Yeterli ilk ziyaret ölçümü yok',
  'geometry-rejected':'Bağımsız görüş geometrisi yetersiz veya çelişkili',
  'no-coherent-bias':'Tutarlı derinlik yanlılığı kanıtı yok',
  'archive-bound':'Arşiv konum sınırı aşıldı',
  'factor-bound':'Derinlik ölçüm uyuşmazlığı sınırı aşıldı',
  'no-shift':'Uygulanabilir konum değişikliği yok',
  'raw-solved-disagreement':'Ham ve çözülmüş kamera geometrisi uyuşmadı',
  'view-span-limit':'İlk ziyaret ölçümleri çok uzun süreye yayıldı'
}[r]??'Çok görüşlü tahmin uygulanmadı')

// Top-down visual aid only. Align raw relative normal camera centers to the
// first solved pose. Direction is independent of the measured depth scale.
function drawRays(canvas,graph,landmark){
  if(!canvas.clientWidth)return
  const w=canvas.clientWidth,h=Math.min(290,Math.max(200,w*.68)),dpi=Math.min(2,window.devicePixelRatio||1)
  canvas.width=Math.round(w*dpi);canvas.height=Math.round(h*dpi)
  const ctx=canvas.getContext('2d');ctx.scale(dpi,dpi)
  if(!landmark)return
  const observations=(graph.landmarkObservations??[]).filter(f=>f.landmarkId===landmark.id&&f.kind==='normal')
  const anchor=graph.nodes[observations[0]?.node]
  if(!anchor)return
  const angle=anchor.yaw-anchor.rawYaw,offset=anchor.position.map((v,k)=>v-yawPoint(anchor.raw,angle)[k])
  const rays=observations.map(f=>{
    const node=graph.nodes[f.node],camera=yawPoint(node.raw,angle,offset)
    return {camera,measured:yawPoint(f.local,node.rawYaw+angle,camera)}
  })
  const depth=landmark.depthPosition??landmark.position,refined=landmark.position
  const points=rays.flatMap(r=>[r.camera,r.measured]).concat([depth,refined])
  const xmin=Math.min(...points.map(p=>p[0]))-.25,xmax=Math.max(...points.map(p=>p[0]))+.25
  const zmin=Math.min(...points.map(p=>p[2]))-.25,zmax=Math.max(...points.map(p=>p[2]))+.25
  const scale=Math.min((w-24)/(xmax-xmin),(h-24)/(zmax-zmin))
  const xy=p=>[w/2+(p[0]-(xmin+xmax)/2)*scale,h/2+(p[2]-(zmin+zmax)/2)*scale]
  const ring=(p,r,color)=>{
    const [x,y]=xy(p);ctx.strokeStyle=color;ctx.lineWidth=2;ctx.beginPath();ctx.arc(x,y,r,0,2*Math.PI);ctx.stroke()
  }
  for(const r of rays){
    ctx.lineWidth=1.5;ctx.strokeStyle='#a9cfff'
    ctx.beginPath();ctx.moveTo(...xy(r.camera));ctx.lineTo(...xy(r.measured));ctx.stroke()
    ring(r.camera,4,'#a9cfff')
  }
  ring(depth,7,'#ffca89')
  const [x,y]=xy(refined);ctx.fillStyle='#9ff4c9';ctx.fillRect(x-3,y-3,6,6)
}

export function bindMultiviewLab(){
  const panel=by('multiview27'),mode=by('multiviewMode'),prev=by('multiviewPrev'),next=by('multiviewNext')
  const pick=by('multiviewReference')
  let i=0,frames=null
  function drawSelected(){
    const graph=frames?.[i]?.refined.graph
    if(!graph)return
    const landmark=graph.landmarks?.find(l=>l.id===pick.value)
    drawRays(by('multiviewPlot'),graph,landmark)
    const m=landmark?.multiview
    by('multiviewSelected').textContent=landmark?names[landmark.label]+' · '+multiviewReason(m?.reason)+
      ' · '+(m?.normalViews??0)+' ilk ziyaret ölçümü'+(m?.independentViews?' · '+m.independentViews+' bağımsız merkez':'')+
      (Number.isFinite(m?.baseline)?' · Taban açıklığı '+cm(m.baseline):'')+
      (Number.isFinite(m?.parallaxDeg)?' · Paralaks '+m.parallaxDeg.toFixed(1)+'°':''):'Henüz ortak çözüm yok.'
  }
  function render(index){
    frames??=multiviewFrames(mode.value);i=index
    const {old,refined:w}=frames[i],diag=w.fix.graph.joint?.multiview
    const status=mode.value==='alias'&&w.fix.graph.closures?'Yanlış eşleşme: görüş ışınları bölge kimliğini doğrulamaz.':
      diag?.refinedLandmarks?'Bazı sabit referansların geçmiş konumu ışın kesişimiyle değiştirildi. Telefon konumu aynı kaldı.':
      w.fix.graph.closures?'Çok görüşlü değişiklik uygulanmadı; derinlik çözümü korundu.':
      w.fix.route.state==='pending'?'İlk bölge aday; ikinci bağımsız bölge bekleniyor.':'Ölçümler toplanıyor.'
    by('multiviewStatus').textContent='Adım '+(i+1)+' / '+multiviewSteps+' · '+phases[i]+'. '+status
    for(const [id,value] of Object.entries({
      multiviewRefOld:cm(old.landmarkError),multiviewRefNew:cm(w.landmarkError),
      multiviewCameraOld:cm(old.fixed),multiviewCameraNew:cm(w.fixed),
      multiviewAcceptedOld:old.fix.graph.closures,multiviewAcceptedNew:w.fix.graph.closures,
      multiviewSupported:diag?.geometricallySupported??0,
      multiviewApplied:diag?.refinedLandmarks??0,multiviewShift:cm(diag?.meanAppliedShift)
    }))by(id).textContent=value
    const landmarks=w.graph.landmarks??[],previous=pick.value
    pick.replaceChildren(...landmarks.map(l=>{
      const option=document.createElement('option');option.value=l.id
      option.textContent=names[l.label]+' '+l.id;return option
    }))
    pick.disabled=!landmarks.length
    if(landmarks.some(l=>l.id===previous))pick.value=previous
    else if(landmarks.length)pick.value=(landmarks.find(l=>l.multiview?.applied)??landmarks[0]).id
    by('multiviewList').replaceChildren(...landmarks.map(l=>{
      const li=document.createElement('li')
      li.textContent=names[l.label]+' '+l.id+' · '+multiviewReason(l.multiview?.reason)+
        ' · Konum '+l.position.map(v=>v.toFixed(2)).join(', ')+' m'+
        ' · Değişim '+cm(l.multiview?.appliedShift)
      return li
    }))
    drawSelected()
    prev.disabled=i===0;next.textContent=i===multiviewSteps-1?'Başa dön':'Sonraki adım'
  }
  next.onclick=()=>render((i+1)%multiviewSteps)
  prev.onclick=()=>{if(i>0){render(i-1);if(!i)next.focus({preventScroll:true})}}
  by('multiviewReturn').onclick=()=>render(4)
  mode.onchange=()=>{frames=null;pick.replaceChildren();render(0)}
  pick.onchange=()=>drawSelected()
  panel.ontoggle=()=>{if(panel.open){frames=null;render(0)}else frames=null}
  new ResizeObserver(()=>{if(panel.open&&frames)drawSelected()}).observe(by('multiviewPlotWrap'))
  return {reset(hidden){panel.open=false;panel.hidden=hidden;frames=null;mode.value='bias'}}
}
