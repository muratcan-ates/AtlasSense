// Deterministic camera-free route, actual joint estimator, moving distractors.
import {LoopCorrection} from './loop-correction.mjs'
import {testCamera} from './motion.mjs'
import {rotatePoint,rotatePose,yawQuaternion} from './rigid-transform.mjs'
import {drawTrajectory} from './graph-lab24.mjs'
const scene=[
  {label:'entrance',xyz:[-1.58,.87,-3.63],look:[2,15,25,35,4,4,4]},
  {label:'storefront',xyz:[-.51,1.78,-4.43],look:[3,55,65,75,4,4,4]},
  {label:'entrance',xyz:[.70,.99,-3.22],look:[2,180,190,200,4,4,4]},
  {label:'storefront',xyz:[1.85,1.62,-4.17],look:[3,240,250,260,4,4,4]}
]
const ramp=(i,a,b)=>Math.max(0,Math.min(1,(i-a)/(b-a)))
const distance=(a,b)=>Math.hypot(...a.map((x,i)=>x-b[i]))
const steps=[3,19,60,124,142,165,179,194]
export const jointSteps=steps.length
const truth=(i,mode)=>{
  const shift=1.05*(Number(mode==='single'||mode==='alias')*(ramp(i,104,124)-ramp(i,152,177))+
    Number(mode==='alias')*ramp(i,152,177))
  return [5.6*(ramp(i,20,48)-ramp(i,104,124)+ramp(i,152,177))+shift,1.28,
    4.4*(ramp(i,67,90)-ramp(i,105,124))]
}
const pathError=(nodes,mode,key)=>nodes.length?
  Math.sqrt(nodes.reduce((v,n)=>v+distance(n[key],truth(n.time/250,mode))**2,0)/nodes.length):0
const trueLandmarks=[0,5.6].flatMap(x=>scene.map(p=>({...p,xyz:p.xyz.map((v,k)=>v+(k===0?x:0))})))
function landmarkError(landmarks,key){
  if(!landmarks?.length)return null
  return Math.sqrt(landmarks.reduce((sum,l)=>{
    const same=trueLandmarks.filter(p=>p.label===l.label).sort((a,b)=>distance(a.xyz,l.observedPosition)-distance(b.xyz,l.observedPosition))
    return sum+distance(l[key],same[0].xyz)**2
  },0)/landmarks.length)
}
export function jointFrames(mode='same',{uncertaintyMap=false}={}){
  if(!['same','single','changed','alias','mixed','saturated'].includes(mode))throw Error('Bilinmeyen rota')
  const tracker=new LoopCorrection({jointMap:true,uncertaintyMap}),frames=[]
  for(let i=0;i<=steps.at(-1);i++){
    const time=i*250,camera=truth(i,mode),drift=['same','changed','mixed','saturated'].includes(mode)?ramp(i,67,123):0
    const q=yawQuaternion(4.9*Math.PI/180*drift),bias=[.65*drift,.045*drift,-.16*drift]
    const rawMatrix=rotatePose(testCamera({x:camera[0],y:camera[1],forward:-camera[2]}).worldFromCamera,q,bias)
    const fixed=tracker.correctedPose({worldFromCamera:rawMatrix}).worldFromCamera
    const measure=p=>rotatePoint(rotatePoint(p,q,bias),tracker.status.rotation,tracker.status.offset)
    const a=i<20||i>=140&&i<150,b=i>=48&&i<=66||i>=177&&mode!=='single'
    const alias=a&&i>=140&&['single','alias'].includes(mode)||b&&i>=177&&mode==='alias'
    let points=a||b?scene.map((p,j)=>{
      const original=p.xyz.map((v,k)=>v+(k===0?(b?5.6:0)+(alias?1.05:0):0))
      if(mode==='changed'&&b&&i>=177&&j===2)original[0]+=.34
      const noisy=mode==='same'?original.map((v,k)=>v+
        (i<67&&k===2?.018:0)+.003*Math.sin(i*.8+j*1.6+k)):original
      const weak=mode==='mixed'&&(j===1||j===2)&&(i>=140||i%2===0)
      const saturated=mode==='saturated'&&i>=140
      const mixed=mode==='mixed'?original.map((v,k)=>v+(k===2?(weak?.039:0):0)+.004*Math.sin(i*.8+j*1.6+k)):noisy
      // Artificial metadata for this camera-free lab; production derives it
      // synchronously from the captured depth patch, not from a detector.
      const depth=Math.abs(mixed[2]-camera[2])
      const quality={depth,spread:saturated?.085:weak?.035:.003,coverage:weak||saturated?.8:1,pixels:weak||saturated?20:25,
        cellWidth:weak||saturated?.12:.06,cellHeight:weak||saturated?.12:.06}
      const look=b?p.look.map((v,k)=>k>0&&k<4?(v+75)%360:v):p.look
      return {...p,look,score:weak||saturated?.77:.96,xyz:measure(mixed),
        ...(uncertaintyMap?{measurementQuality:Object.freeze(quality)}:{})}
    }):[]
    points=points.concat(['traffic cone','trash can','person'].map((label,j)=>({
      label,score:.94,xyz:measure([camera[0]+.3+j*.4+Math.sin(i*.12+j)*.8,.45,-2.3+camera[2]])})))
    tracker.update(points,time,null,fixed.slice(12,15),rawMatrix)
    if(steps.includes(i)){
      const graph=tracker.trajectory,fix=tracker.status
      const position=tracker.correctedPose({worldFromCamera:rawMatrix}).worldFromCamera.slice(12,15)
      frames.push({time,graph,fix,raw:distance(rawMatrix.slice(12,15),camera),fixed:distance(position,camera),
        pathRaw:pathError(graph.nodes,mode,'raw'),pathFixed:pathError(graph.nodes,mode,'position'),
        landmarkRaw:landmarkError(graph.landmarks,'observedPosition'),landmarkFixed:landmarkError(graph.landmarks,'position')})
    }
  }
  return frames
}

const by=id=>document.getElementById(id)
const cm=v=>v===null?'—':(v*100).toLocaleString('tr-TR',{maximumFractionDigits:1})+' cm'
const phases=['İlk gözlemler','A bölgesi arşivde','B bölgesi arşivde','Dönüş yolunda','A’ya dönüş','A’dan B’ye hareket','B’ye dönüş','Son ölçüm']
const names={entrance:'Bina girişi',storefront:'Mağaza'}
export function bindJointLab(){
  const panel=by('joint25'),mode=by('jointMode'),prev=by('jointPrev'),next=by('jointNext')
  let i=0,frames=null
  function render(index){
    frames??=jointFrames(mode.value);i=index
    const {graph,fix,raw,fixed,pathRaw,pathFixed,landmarkRaw,landmarkFixed}=frames[i]
    const state=mode.value==='alias'&&fix.graph.closures?'Yanlış eşleşme: iki kopya bölge ayırt edilemedi':
      fix.route.state==='pending'?'İlk bölge aday; ikinci bağımsız bölge bekleniyor':
      fix.route.state==='accepted'?'İki bölge doğrulandı; kamera ve sabit nesneler birlikte iyileştirildi':
      fix.route.state==='conflict'?'Referanslar uyuşmadı; ortak düzeltme uygulanmadı':
      'Ölçümler toplanıyor; ortak düzeltme henüz yok'
    by('jointStatus').textContent='Adım '+(i+1)+' / '+jointSteps+' · '+phases[i]+'. '+state+'.'
    const refs=graph.landmarks??[]
    for(const [id,v] of Object.entries({jointRaw:cm(raw),jointFixed:cm(fixed),jointPathRaw:cm(pathRaw),
      jointPathFixed:cm(pathFixed),jointRefRaw:cm(landmarkRaw),jointRefFixed:cm(landmarkFixed),
      jointRefs:refs.length,jointFactors:fix.graph.joint?.observations??0,jointAccepted:fix.graph.closures,
      jointDynamic:refs.filter(l=>!Object.hasOwn(names,l.label)).length}))by(id).textContent=v
    by('jointList').replaceChildren(...refs.map(l=>{
      const li=document.createElement('li')
      li.textContent=names[l.label]+' · '+l.position.map(v=>v.toFixed(2)).join(', ')+' m · '+l.observations+' ölçüm'
      return li
    }))
    drawTrajectory(by('jointPlot'),graph)
    prev.disabled=i===0;next.textContent=i===jointSteps-1?'Başa dön':'Sonraki adım'
  }
  next.onclick=()=>render((i+1)%jointSteps)
  prev.onclick=()=>{if(i>0){render(i-1);if(!i)next.focus({preventScroll:true})}}
  by('jointReturn').onclick=()=>render(4)
  mode.onchange=()=>{frames=null;render(0)}
  panel.ontoggle=()=>{if(panel.open){frames=null;render(0)}else frames=null}
  new ResizeObserver(()=>{if(panel.open&&frames)drawTrajectory(by('jointPlot'),frames[i].graph)}).observe(by('jointPlotWrap'))
  return {reset(hidden){panel.open=false;panel.hidden=hidden;frames=null;mode.value='same'}}
}
