// Deterministic camera-free route through production correction and graph.
import {LoopCorrection} from './loop-correction.mjs'
import {testCamera} from './motion.mjs'
import {rotatePoint,rotatePose,yawQuaternion} from './rigid-transform.mjs'
const scene=[
  {label:'entrance',xyz:[-1.58,.87,-3.63],look:[2,15,25,35,4,4,4]},
  {label:'storefront',xyz:[-.51,1.78,-4.43],look:[3,55,65,75,4,4,4]},
  {label:'entrance',xyz:[.70,.99,-3.22],look:[2,180,190,200,4,4,4]},
  {label:'storefront',xyz:[1.85,1.62,-4.17],look:[3,240,250,260,4,4,4]}
]
const ramp=(i,a,b)=>Math.max(0,Math.min(1,(i-a)/(b-a)))
const distance=(a,b)=>Math.hypot(...a.map((x,i)=>x-b[i]))
const steps=[3,19,60,124,142,165,179,194]
export const graphSteps=steps.length
function truth(i,mode){
  const shift=1.05*(Number(mode!=='same')*(ramp(i,104,124)-ramp(i,152,177))+
    Number(mode==='alias')*ramp(i,152,177))
  return [5.6*(ramp(i,20,48)-ramp(i,104,124)+ramp(i,152,177))+shift,
    1.28,4.4*(ramp(i,67,90)-ramp(i,105,124))]
}
function pathError(nodes,mode,key){
  return nodes.length?Math.sqrt(nodes.reduce((v,n)=>v+distance(n[key],truth(n.time/250,mode))**2,0)/nodes.length):0
}
export function graphFrames(mode='same'){
  if(!['same','single','conflict','alias'].includes(mode))throw Error('Bilinmeyen rota')
  const tracker=new LoopCorrection({poseGraph:true}),frames=[]
  for(let i=0;i<=steps.at(-1);i++){
    const time=i*250,camera=truth(i,mode),drift=mode==='same'?ramp(i,67,123):0
    const q=yawQuaternion(4.9*Math.PI/180*drift),bias=[.65*drift,.045*drift,-.16*drift]
    const rawMatrix=rotatePose(testCamera({x:camera[0],y:camera[1],forward:-camera[2]}).worldFromCamera,q,bias)
    const fixedMatrix=tracker.correctedPose({worldFromCamera:rawMatrix}).worldFromCamera
    const corrected=p=>rotatePoint(p,tracker.status.rotation,tracker.status.offset)
    const a=i<20||i>=140&&i<150,b=i>=48&&i<=66||i>=177&&mode!=='single'
    const alias=a&&i>=140&&mode!=='same'||b&&i>=177&&mode==='alias'
    const points=a||b?scene.map(p=>{
      const original=p.xyz.map((v,k)=>v+(k===0?(b?5.6:0)+(alias?1.05:0):0))
      const look=b?p.look.map((v,k)=>k>0&&k<4?(v+75)%360:v):p.look
      return {...p,look,score:.96,xyz:corrected(rotatePoint(original,q,bias))}
    }):[]
    tracker.update(points,time,null,fixedMatrix.slice(12,15),rawMatrix)
    if(steps.includes(i)){
      const graph=tracker.trajectory,fix=tracker.status
      const position=tracker.correctedPose({worldFromCamera:rawMatrix}).worldFromCamera.slice(12,15)
      frames.push({time,graph,fix,raw:distance(rawMatrix.slice(12,15),camera),fixed:distance(position,camera),
        pathRaw:pathError(graph.nodes,mode,'raw'),pathFixed:pathError(graph.nodes,mode,'position')})
    }
  }
  return frames
}
const by=id=>document.getElementById(id)
const cm=v=>Math.round(v*100).toLocaleString('tr-TR')+' cm'
const phase=['İlk gözlemler','A bölgesi arşivde','B bölgesi arşivde','Dönüş yolunda','A’ya dönüş','A’dan B’ye hareket','B’ye dönüş','Son ölçüm']
export function drawTrajectory(canvas,graph){
  if(!canvas.clientWidth)return
  const w=canvas.clientWidth,h=Math.min(270,Math.max(190,w*.55)),dpi=Math.min(2,window.devicePixelRatio||1)
  canvas.width=Math.round(w*dpi);canvas.height=Math.round(h*dpi)
  const ctx=canvas.getContext('2d');ctx.scale(dpi,dpi)
  const nodes=graph.nodes
  if(!nodes.length)return
  const landmarks=graph.landmarks??[]
  const positions=nodes.flatMap(n=>[n.raw,n.position]).concat(landmarks.flatMap(l=>[l.observedPosition,l.position]))
  const xs=positions.map(p=>p[0]),zs=positions.map(p=>p[2])
  const loX=Math.min(-.5,...xs),hiX=Math.max(6.3,...xs),loZ=Math.min(-.5,...zs),hiZ=Math.max(4.8,...zs)
  const scale=Math.min((w-38)/(hiX-loX),(h-38)/(hiZ-loZ))
  const xy=p=>[w/2+(p[0]-(loX+hiX)/2)*scale,h/2+(p[2]-(loZ+hiZ)/2)*scale]
  const draw=(key,color,dash)=>{
    ctx.strokeStyle=color;ctx.lineWidth=2.3;ctx.setLineDash(dash);ctx.beginPath()
    for(const e of graph.edges){ctx.moveTo(...xy(nodes[e.from][key]));ctx.lineTo(...xy(nodes[e.to][key]))}
    ctx.stroke();ctx.setLineDash([])
  }
  draw('raw','#ffca89',[6,5]);draw('position','#9ff4c9',[])
  ctx.font='bold 12px system-ui';ctx.textAlign='center';ctx.textBaseline='middle'
  for(const c of graph.constraints){
    const [x,y]=xy(c.position);ctx.strokeStyle='#a9cfff';ctx.lineWidth=2;ctx.strokeRect(x-5,y-5,10,10)
    if(Number.isInteger(c.archivedNode)){
      ctx.setLineDash([2,4]);ctx.beginPath();ctx.moveTo(...xy(nodes[c.archivedNode].position))
      ctx.lineTo(...xy(nodes[c.node].position));ctx.stroke();ctx.setLineDash([])
    }
  }
  for(const l of landmarks){
    const [x,y]=xy(l.observedPosition),[X,Y]=xy(l.position)
    ctx.strokeStyle='#ffca89';ctx.lineWidth=2
    ctx.beginPath();ctx.arc(x,y,5,0,Math.PI*2);ctx.stroke()
    ctx.fillStyle='#a9cfff';ctx.fillRect(X-3,Y-3,6,6)
  }
  for(const node of nodes.filter(n=>n.placeId)){
    const [x,y]=xy(node.position)
    ctx.fillStyle='#173d36';ctx.strokeStyle='#eefaf4';ctx.lineWidth=1.5
    ctx.beginPath();ctx.arc(x,y,10,0,Math.PI*2);ctx.fill();ctx.stroke()
    ctx.fillStyle='#eefaf4';ctx.fillText(String.fromCharCode(64+node.placeId),x,y)
  }
}
export function bindGraphLab(){
  const panel=by('graph24'),mode=by('graphMode'),prev=by('graphPrev'),next=by('graphNext')
  let i=0,frames=null
  function render(index){
    frames??=graphFrames(mode.value);i=index
    const {graph,fix,raw,fixed,pathRaw,pathFixed}=frames[i],route=fix.route
    const state=mode.value==='alias'&&fix.graph.closures?'Yanlış eşleşme: iki bölge de ayırt edilemedi':
      route.state==='pending'?'İlk bölge aday; ikinci bağımsız bölge bekleniyor':
      route.state==='accepted'?'İki bölge uyumlu; rota yeniden hesaplandı':
      route.state==='conflict'?'Rota kanıtı uyuşmadı; dönüşüm uygulanmadı':'Ölçülen hareket grafiğe ekleniyor'
    by('graphStatus').textContent='Adım '+(i+1)+' / '+graphSteps+' · '+phase[i]+'. '+state+'.'
    for(const [id,v] of Object.entries({graphNodes:fix.graph.nodes,graphEdges:fix.graph.edges,
      graphAccepted:fix.graph.closures,graphSupport:route.support,graphRaw:cm(raw),graphFixed:cm(fixed),
      graphPathRaw:cm(pathRaw),graphPathFixed:cm(pathFixed)}))by(id).textContent=v
    drawTrajectory(by('graphPlot'),graph)
    prev.disabled=i===0;next.textContent=i===graphSteps-1?'Başa dön':'Sonraki adım'
  }
  next.onclick=()=>render((i+1)%graphSteps)
  prev.onclick=()=>{if(i>0){render(i-1);if(!i)next.focus({preventScroll:true})}}
  by('graphReturn').onclick=()=>render(4)
  mode.onchange=()=>{frames=null;render(0)}
  panel.ontoggle=()=>{if(panel.open){frames=null;render(0)}else frames=null}
  new ResizeObserver(()=>{if(panel.open&&frames)drawTrajectory(by('graphPlot'),frames[i].graph)}).observe(by('graphPlotWrap'))
  return {reset(hidden){panel.open=false;panel.hidden=hidden;frames=null;mode.value='same'}}
}
