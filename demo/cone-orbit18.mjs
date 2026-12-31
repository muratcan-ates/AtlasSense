// Offline exercise. The camera travels a semicircle around two stationary
// cones. The depth ray ends at the near surface, not the known centre.
import {cameraPoint,measure,testCamera} from './motion.mjs'
import {SemanticMap,snapshotDepth} from './semantic-map.mjs'

const centers=[[-.35,-.78,0],[.35,-.78,0]]
const degrees=15,frames=13

function capture(index){
  const angle=index*degrees
  const radians=angle*Math.PI/180
  const x=2.1*Math.sin(radians),z=2.1*Math.cos(radians)
  const camera={time:index*400,...testCamera({x,forward:-z,yaw:-angle,pitch:-20})}
  const rays=[]
  for(const [j,center] of centers.entries()){
    // At the side view the nearer cone hides the farther one.
    if(j===0&&angle>=75&&angle<=105)continue
    const [u,v]=measure(center,camera).screen
    const axial=-cameraPoint(center,camera.worldFromCamera)[2]
    const w=.4*camera.projection[0]/(2*axial),h=.7*camera.projection[5]/(2*axial)
    const distance=Math.hypot(x-center[0],z)
    const depth=axial*(1-.12/distance)
    const detection={label:'traffic cone',score:(j+index)%2 ? .86 : .9,box:[u-w/2,v-h/2,w,h]}
    rays.push({u,depth,detection})
  }
  const sensor={width:192,height:144,getDepthInMeters(u){
    return rays.reduce((a,b)=>Math.abs(a.u-u)<Math.abs(b.u-u)?a:b).depth
  }}
  return {angle,camera,snapshot:snapshotDepth(camera,sensor),items:rays.map(r=>r.detection)}
}

export function orbitFrames(){
  const map=new SemanticMap()
  let initial
  return Array.from({length:frames},(_,i)=>{
    const {angle,camera,snapshot,items}=capture(i)
    const now=camera.time+20
    map.ingest(snapshot,items,now)
    const markers=map.visible(now)
    // Evaluate against the assignment from the first frame, without
    // revealing ground truth, surface offset or identity to the tracker.
    initial??=markers.slice().sort((a,b)=>a.xyz[0]-b.xyz[0])
    const pins=markers.map(marker=>{
      const center=centers[initial.findIndex(p=>p.number===marker.number)]
      const [x,,z]=marker.xyz
      const error=center?Math.hypot(x-center[0],z-center[2]):null
      return {...marker,error}
    })
    const leftToRight=pins.filter(p=>p.current)
      .sort((a,b)=>measure(a.xyz,camera).screen[0]-measure(b.xyz,camera).screen[0])
      .map(p=>p.number)
    return {angle,camera,pins,leftToRight}
  })
}

function describe({angle,leftToRight,pins},index){
  const step='Adım '+(index+1)+' / '+frames+' · '+angle+'°. '
  const last=pins.find(p=>!p.current)
  if(last)return step+'Koni '+last.number+' örtüldü. Kesik çerçeve son konumu gösteriyor. Yalnız '+leftToRight.join(', ')+' görünüyor.'
  const order='Soldan sağa '+leftToRight.join(' ve ')+'.'
  if(angle===0)return step+'İlk açı. '+order
  if(angle===30&&pins.every(p=>p.axisEstimate))return step+'Farklı açılardan merkezler tahmin edildi. '+order
  if(angle===120)return step+'İki koni de yeniden görünüyor. '+order
  if(angle===180)return step+'Telefon karşı tarafta. '+order+' İlk açıyla karşılaştır.'
  return step+order
}

const by=id=>document.getElementById(id)
const svg=name=>document.createElementNS('http://www.w3.org/2000/svg',name)
function pinGlyph(pin){
  const [x,,z]=pin.xyz
  const group=svg('g'),circle=svg('circle'),text=svg('text')
  group.setAttribute('transform','translate('+(110+60*x)+' '+(160+60*z)+')')
  if(!pin.current)group.classList.add('past')
  circle.setAttribute('r',17)
  text.setAttribute('y',7)
  text.textContent=pin.number
  group.append(circle,text)
  return group
}

function reading(pin){
  const row=document.createElement('li')
  const label=document.createElement('strong')
  label.textContent='Koni '+pin.number+(pin.current?'':' · Son konum')
  const distance=document.createElement('span')
  distance.textContent=pin.error===null?'Bilinmiyor':Math.round(pin.error*100)+' cm'
  const source=document.createElement('small')
  source.textContent=pin.axisEstimate?'Çok açılı merkez tahmini':'Yüzey ölçümü'
  row.append(label,distance,source)
  return row
}

export function bindConeOrbit(){
  const panel=by('orbit18'),slider=by('orbitAngle')
  const prev=by('orbitPrev'),next=by('orbitNext')
  let index=0,timeline
  function render(i){
    if(!panel.open||panel.hidden)return
    timeline??=orbitFrames()
    const frame=timeline[i]
    index=i
    slider.value=frame.angle
    slider.setAttribute('aria-valuetext',frame.angle+' derece')
    by('orbitDegrees').textContent=frame.angle+'°'
    next.textContent=i===frames-1?'Başa dön':'Sonraki açı'
    prev.disabled=i===0
    by('orbitView').setAttribute('transform','rotate('+(-frame.angle)+' 110 160)')
    const m=frame.camera.worldFromCamera
    const x=110+60*m[12],z=160+60*m[14]
    by('orbitTrail').setAttribute('d',i?'M110 286A126 126 0 0 0 '+x+' '+z:'M110 286')
    by('orbitPins').replaceChildren(...frame.pins.map(pinGlyph))
    by('orbitList').replaceChildren(...frame.pins.map(reading))
    by('orbitStatus').textContent=describe(frame,i)
  }
  next.onclick=()=>render((index+1)%frames)
  prev.onclick=()=>{
    if(!index)return
    render(index-1)
    if(!index)next.focus({preventScroll:true})
  }
  slider.oninput=()=>render(+slider.value/degrees)
  panel.ontoggle=()=>{
    if(panel.open)render(0)
    else timeline=null
  }
  return {reset(hidden){
    panel.open=false
    panel.hidden=hidden
    timeline=null
  }}
}
