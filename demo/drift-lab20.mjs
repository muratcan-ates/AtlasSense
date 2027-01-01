// The known scene is used only to generate inputs and evaluate results.
// SemanticMap receives the same measurements as automatic 3D mapping:
// reported pose, projected detector boxes and current depth, without IDs.
import {measure,testCamera} from './motion.mjs'
import {SemanticMap,snapshotDepth} from './semantic-map.mjs'

const entrance=['entrance',[-1.15,.1,-4.2],1,2.1]
const storefront=['storefront',[1.15,.1,-4.2],1.8,2.25]
export const driftSteps=19

function scene(i){
  const x=-.42+.84*i/(driftSteps-1)
  const drift=Math.max(0,Math.min(.32,(i-5)*.04))
  const truth=testCamera({x}),recorded={time:i*360,...testCamera({x:x+drift})}
  const missing=i===12||i===13
  const detections=(missing?[entrance]:[entrance,storefront]).map(([label,world,width,height],j)=>{
    const [u,v]=measure(world,truth).screen
    const w=width*truth.projection[0]/8.4,h=height*truth.projection[5]/8.4
    return {label,score:.94-j*.01,box:[u-w/2,v-h/2,w,h]}
  })
  // Front-facing wall, camera moving parallel to it. Axial depth stays
  // constant even when the reported camera translation is biased.
  const sensor={width:192,height:144,getDepthInMeters:()=>4.2}
  return {x,recorded,detections,missing,sensor}
}

export function driftFrames(){
  const map=new SemanticMap()
  return Array.from({length:driftSteps},(_,i)=>{
    const {x,recorded,detections,missing,sensor}=scene(i)
    const now=recorded.time+20
    map.ingest(snapshotDepth(recorded,sensor),detections,now)
    const correction=map.correction
    const corrected=map.correctedPose(recorded).worldFromCamera[12]
    const raw=recorded.worldFromCamera[12]
    const pins=map.visible(now)
    return {x,raw,corrected,missing,correction,pins}
  })
}
const by=id=>document.getElementById(id)
const svg=tag=>document.createElementNS('http://www.w3.org/2000/svg',tag)
const cm=m=>Math.round(m*100)
const signed=m=>{const n=cm(m);return (n>0?'+':n<0?'−':'')+Math.abs(n)+' cm'}
const px=x=>160+57*x
// Both error bars use the same scale. It is enlarged independently of
// the map to make small differences visible even on narrow phones.
const gauge=d=>160+112*Math.max(-.4,Math.min(.4,d))/.4
const stepLabel=i=>'Adım '+(i+1)+' / '+driftSteps

function summary(frame,i){
  const {support,state}=frame.correction
  const text={
    collecting:'Sabit referans ölçümleri toplanıyor.',
    waiting:'Yeni düzeltme için yeterli ortak ölçüm bekleniyor.',
    corrected:frame.correction.offset.some(n=>Math.abs(n)>.005)?
      'Referansların ortak ölçümüyle konum düzeltildi.':'Referans ölçümleri uyuşuyor.',
    conflict:'Referans ölçümleri uyuşmadı. Yeni düzeltme yapılmadı.'
  }[state]??'Yeni referans ölçümü bekleniyor.'
  return stepLabel(i)+'. '+(frame.missing?'Mağaza tespiti yok. ':'')+text+
    ' Eşleştirilen referans: '+support+'.'
}

function pinGlyph(pin){
  const group=svg('g'),plate=svg('rect'),text=svg('text')
  group.setAttribute('transform','translate('+px(pin.xyz[0])+' '+(278+57*pin.xyz[2])+')')
  group.classList.add('driftPin')
  if(!pin.current)group.classList.add('past')
  plate.setAttribute('x',-20);plate.setAttribute('y',-17)
  plate.setAttribute('width',40);plate.setAttribute('height',34);plate.setAttribute('rx',6)
  text.setAttribute('y',6)
  text.textContent=pin.number
  group.append(plate,text)
  return group
}
function pinRow(pin){
  const item=document.createElement('li'),name=document.createElement('strong'),state=document.createElement('span')
  name.textContent=pin.number+' · '+pin.name
  state.textContent=pin.current?'Güncel ölçüm':'Son konum'
  item.append(name,state)
  return item
}

export function bindDriftLab(){
  const panel=by('drift20'),slider=by('driftStep'),prev=by('driftPrev'),next=by('driftNext')
  let frames,index=0
  function render(i){
    if(!panel.open||panel.hidden)return
    frames??=driftFrames()
    const frame=frames[i]
    index=i
    slider.value=i+1
    slider.setAttribute('aria-valuetext',stepLabel(i))
    by('driftValue').textContent=stepLabel(i)
    prev.disabled=i===0
    next.textContent=i===frames.length-1?'Başa dön':'Sonraki adım'
    by('driftDevice').setAttribute('transform','translate('+px(frame.x)+' 278)')
    by('driftPins').replaceChildren(...frame.pins.map(pinGlyph))
    const before=frame.raw-frame.x,after=frame.corrected-frame.x
    by('driftRaw').textContent=signed(before)
    by('driftCorrected').textContent=signed(after)
    by('driftOffset').textContent=signed(frame.corrected-frame.raw)
    by('driftRawEnd').setAttribute('transform','translate('+gauge(before)+' 46)')
    by('driftCorrectedEnd').setAttribute('transform','translate('+gauge(after)+' 85)')
    by('driftRawLine').setAttribute('x2',gauge(before))
    by('driftCorrectedLine').setAttribute('x2',gauge(after))
    by('driftList').replaceChildren(...frame.pins.map(pinRow))
    const announced=document.createElement('span')
    announced.className='driftSrOnly'
    announced.textContent=' Ham hata '+signed(before)+'. Düzeltilmiş hata '+signed(after)+'.'
    by('driftStatus').replaceChildren(summary(frame,i),announced)
  }
  next.onclick=()=>render((index+1)%driftSteps)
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
  }}
}
