// A synthetic camera translates by 30 cm per capture and keeps looking at
// the same part of the street. Only projected boxes and a depth grid reach
// the map. No known identity, appearance, saved stop or image is supplied.
import {cameraPoint,measure,testCamera} from './motion.mjs'
import {SemanticMap,snapshotDepth} from './semantic-map.mjs'

const positions=[-120,-90,-60,-30,0,30,60,90,120]
const leftBin=['trash can',[-.48,-.9,-2.55],.66,.8]
const rightBin=['trash can',[.48,-.9,-2.55],.66,.8]
const entrance=['entrance',[.68,-.2,-4.1],1,2.2]
const shop=['storefront',[-.55,.05,-4.1],2.4,2.7]

function project(camera,[label,xyz,width,height],score){
  const [u,v]=measure(xyz,camera).screen
  const depth=-cameraPoint(xyz,camera.worldFromCamera)[2]
  const w=width*camera.projection[0]/(2*depth)
  const h=height*camera.projection[5]/(2*depth)
  return {label,score,box:[u-w/2,v-h/2,w,h]}
}

function scene(cm,i){
  const x=cm/100,yaw=-Math.atan(x/3.5)*180/Math.PI
  const camera={time:i*400,...testCamera({x,yaw})}
  const hide=i===3||i===4
  const boxes=(hide?[rightBin,entrance]:[leftBin,rightBin,entrance,shop])
    .map((object,j)=>project(camera,object,.95-((j+i)%4)*.04))
  const bins=boxes.filter(p=>p.label==='trash can')
  if(i===2){
    // A second, lower scoring box for the same bin, displaced 12 cm.
    boxes.push(project(camera,['trash can',[-.36,-.9,-2.55],.66,.8],.72))
  }
  // Two front-facing depth planes, with the bins in front of the facade.
  // Convert the world Z of the hit into the rotated camera's axial depth.
  const m=camera.worldFromCamera
  const sensor={width:192,height:144,getDepthInMeters(u,v){
    const near=bins.some(({box:[l,t,w,h]})=>u>=l&&u<=l+w&&v>=t&&v<=t+h)
    return (near?2.55:4.1)/(m[10]-m[2]*(2*u-1)/camera.projection[0])
  }}
  return {camera,yaw,boxes,snapshot:snapshotDepth(camera,sensor)}
}

export function walkFrames(){
  const map=new SemanticMap()
  return positions.map((cm,i)=>{
    const {camera,yaw,boxes,snapshot}=scene(cm,i)
    const now=camera.time+20
    map.ingest(snapshot,boxes,now)
    const pins=map.visible(now).map(p=>({...p,distance:measure(p.xyz,camera).distance}))
    return {cm,yaw,pins,count:boxes.length,merged:map.mergedStreetObjects,pending:map.pendingStorefronts}
  })
}

const by=id=>document.getElementById(id)
const svg=tag=>document.createElementNS('http://www.w3.org/2000/svg',tag)
const px=x=>160+56*x
const offset=cm=>cm===0?'Orta':Math.abs(cm)+' cm '+(cm<0?'sol':'sağ')

function glyph(pin){
  const [x,,z]=pin.xyz
  const group=svg('g'),plate=svg('rect'),text=svg('text')
  group.setAttribute('transform','translate('+px(x)+' '+(278+56*z)+')')
  if(!pin.current)group.classList.add('past')
  if(pin.layer===1)group.classList.add('bin')
  plate.setAttribute('x',-21)
  plate.setAttribute('y',-21)
  plate.setAttribute('width',42)
  plate.setAttribute('height',42)
  plate.setAttribute('rx',pin.layer===1?21:7)
  text.setAttribute('y',7)
  text.textContent=pin.number
  group.append(plate,text)
  return group
}

function row(pin){
  const item=document.createElement('li')
  const title=document.createElement('strong'),note=document.createElement('small')
  const layer=pin.layer===1?'Değişken':'Sabit adayı'
  const metres=pin.distance.toFixed(1).replace('.',',')+' m'
  title.textContent=pin.number+' · '+pin.name
  note.textContent=layer+' · '+(pin.current?'Güncel':'Son konum')+' · '+metres
  if(pin.layer===1)item.classList.add('bin')
  if(!pin.current)item.classList.add('past')
  item.append(title,note)
  return item
}

function describe(frames,i){
  const {pins,pending,merged,count}=frames[i]
  const previous=frames[i-1]?.pins??[]
  const missing=pins.filter(p=>!p.current)
  const back=pins.find(p=>p.current&&previous.some(q=>q.number===p.number&&!q.current))
  const step='Adım '+(i+1)+' / '+frames.length+'. '
  if(merged)return step+count+' tespitten '+pins.length+' işaret çıktı. Aynı çöp kutusuna ait iki ölçüm birleştirildi.'
  if(back)return step+back.name+' '+back.number+' aynı numarayla döndü.'+
    (pending?' Mağaza cephesi için ikinci ölçüm bekleniyor.':'')
  if(missing.length)return step+missing.map(p=>p.number).join(' ve ')+' numaralı nesneler ölçülemedi. Kesik çizgiler son konumlarını gösteriyor.'
  if(pending)return step+'İki çöp kutusu ve giriş ölçüldü. Mağaza cephesi için ikinci ölçüm bekleniyor.'
  if(pins.length>previous.length)return step+'Mağaza cephesi ikinci ölçümle eklendi. Girişin ayrı bir numarası var.'
  if(i===frames.length-1)return step+'Telefon 2,4 m sağa kaydı. İlk adımlardaki numaralarla karşılaştır.'
  return step+'Telefon sağa kayarken '+pins.length+' işaretin uzaklığı değişiyor.'
}

export function bindStreetWalk(){
  const panel=by('walk19'),slider=by('walkX'),prev=by('walkPrev'),next=by('walkNext')
  let frames,index=0
  function render(i){
    if(!panel.open||panel.hidden)return
    frames??=walkFrames()
    const {cm,yaw,pins}=frames[i]
    index=i
    slider.value=cm
    slider.setAttribute('aria-valuetext',offset(cm))
    by('walkValue').textContent=offset(cm)
    prev.disabled=i===0
    next.textContent=i===frames.length-1?'Başa dön':'Sonraki adım'
    const x=px(cm/100)
    by('walkDevice').setAttribute('transform','translate('+x+' 278) rotate('+yaw+')')
    by('walkTrail').setAttribute('x2',x)
    by('walkPins').replaceChildren(...pins.map(glyph))
    by('walkList').replaceChildren(...pins.map(row))
    by('walkStatus').textContent=describe(frames,i)
  }
  next.onclick=()=>render((index+1)%positions.length)
  prev.onclick=()=>{
    if(!index)return
    render(index-1)
    if(!index)next.focus({preventScroll:true})
  }
  slider.oninput=()=>render(positions.indexOf(+slider.value))
  panel.ontoggle=()=>{
    if(panel.open)render(0)
    else frames=null
  }
  return {reset(hidden){
    panel.open=false
    panel.hidden=hidden
    frames=null
  }}
}
