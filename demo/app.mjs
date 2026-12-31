import {tiers, location as relative, sample, remember, restore, placeLabel} from './space.mjs'
import {recognitionUI} from './recognition-ui.mjs'
import {motionUI} from './motion-ui.mjs'
import {captureUI} from './capture.mjs'
import {visitControls} from './visits.mjs'
import {compareObjects} from './differences.mjs'
import {drawHistory, renderReport, relatedStopId} from './review.mjs'

const by = id => document.getElementById(id)
const text = (id,value) => { by(id).textContent=value }
const show = (id,on) => { by(id).hidden=!on }
const make = (tag,words='',cls='') => {
  const node=document.createElement(tag)
  node.textContent=words
  node.className=cls
  return node
}
const btn = (label,action,hint) => {
  const b=make('button',label)
  b.type='button'
  if(hint) b.setAttribute('aria-label',hint)
  b.onclick=action
  return b
}
const badge = number => {
  const icon=make('i')
  icon.append(make('span',number))
  icon.setAttribute('aria-hidden','true')
  return icon
}
const svg = (tag,attrs) => {
  const n=document.createElementNS('http://www.w3.org/2000/svg',tag)
  for(const [k,v] of Object.entries(attrs)) n.setAttribute(k,v)
  return n
}
const format = n => n.toLocaleString('tr-TR',{minimumFractionDigits:1,maximumFractionDigits:1})
const pointLayer=p=>p.candidate && p.layer===1?'Sabit adayı · Onaya kadar değişken':tiers[p.layer]
const filters=new Set([0,1,2])
let simulated=true, step=0, selected='cone', points=sample(), lastDetail, loci=[]
let rotation=0, tilted=false, reversed=false, comparison=null
const firstObservation=sample()
const sameMap={ok:true,dx:0,dy:0}
function activeEvents(){
  return simulated ? compareObjects(firstObservation,points,sameMap) : comparison?.events||[]
}
const key='atlassense.palace.v1'
try {
  const saved=localStorage.getItem(key)
  if(saved) { loci=restore(saved); by('persist').checked=true }
} catch { by('persist').disabled=true }

function info(p){
  if(!p.xyz) return [p.u<.4?'Solda':p.u>.6?'Sağda':'Ortada','Derinlik yok']
  const data=relative(p.xyz,rotation)
  const distance = p.relative ? (p.xyz[2]<.4?'Görece yakın':p.xyz[2]<.7?'Orta':'Görece uzak') : format(data.horizontal)+' m'
  return ['Saat '+data.clock,distance]
}
function details(p){
  if(!p) return 'Görüntülenecek nesne yok.'
  const quality=p.manual?'Elle işaretlendi. ':p.relative?'Model skoru %'+Math.round(p.score*100)+'. ':''
  if(!p.xyz) return quality+'Görüntüdeki konum biliniyor. Derinlik bilinmediği için işaret radarda yok.'
  const d=relative(p.xyz,rotation)
  const height=d.elevation>5?'Kameranın üstünde':d.elevation< -5?'Kameranın altında':'Kamera hizasında'
  if(p.relative) return quality+height+'. Yön ve derinlik bu kareye göre yaklaşık.'
  return height+'. Yatay uzaklık '+format(d.horizontal)+' m, doğrudan uzaklık '+format(d.distance)+' m.'
}
function redrawDetail(p){
  by('summary').replaceChildren()
  if(p) by('summary').append(make('strong',p.name+' · '+pointLayer(p)+' · '+info(p).join(' · ')))
  by('summary').append(make('p',details(p)))
  show('confirm',p?.candidate && p.layer===1)
  if(p?.xyz && !p.relative){
    const {right,front}=relative(p.xyz,rotation)
    by('summary').append(make('p','X '+format(right)+' m · Y '+format(p.xyz[1])+' m · Z '+format(front)+' m','coordinates'))
  }
  const saved=loci.some(l=>l.id===p?.id)
  show('save',p?.layer===2 && !saved && loci.length<40)
  if(saved) by('summary').append(make('p','Bu durak hafıza sarayında.'))
  if(loci.length>=40) by('summary').append(make('p','40 durak sınırına ulaştın.'))
  if(lastDetail!==p?.id){
    by('title').setCustomValidity('')
    by('title').value=p?.name||''
    by('memo').value=''
    lastDetail=p?.id
  }
}
for(let i=0;i<60;i++) by('ticks').append(svg('line',{x1:0,x2:0,y1:-164,y2:i%5?-160:-156,transform:'rotate('+i*6+')'}))
const paint = ['#9fcaff','#ffd292','#9ff4c9']
function linkStops(visible,range){
  const sequence=by('sequence')
  sequence.replaceChildren()
  const order=reversed ? [...loci].reverse() : loci
  const names=[]
  let last
  for(const stop of order){
    const p=visible.find(it=>it.id===stop.id && it.layer===2 && it.xyz)
    if(!p){last=null;continue}
    const d=relative(p.xyz,rotation)
    const x=164*d.right/range, y=-164*d.front/range
    // Never connect separate captures or skip missing stops.
    if(last && last.frame===p.frame){
      const path=svg('line',{x1:last.x,y1:last.y,x2:x,y2:y,stroke:'#9ff4c9','stroke-width':2,'stroke-dasharray':'6 5'})
      sequence.append(path)
      const midX=(x+last.x)/2, midY=(y+last.y)/2
      const angle=Math.atan2(y-last.y,x-last.x)*180/Math.PI
      sequence.append(svg('path',{d:'M-6 -5 L5 0 L-6 5',fill:'none',stroke:'#9ff4c9','stroke-width':2,transform:'translate('+midX+' '+midY+') rotate('+angle+')'}))
      names.push(last.name+' → '+stop.name)
    }
    last={frame:p.frame,x,y,name:stop.name}
  }
  show('linkGroup',names.length>0)
  sequence.setAttribute('visibility',by('linkStops').checked?'visible':'hidden')
  text('linkText',by('linkStops').checked && names.length ? names.join(' · ')+'. Çizgiler hatırlama sırasıdır. Geçiş güvenliği değerlendirilmez.' : '')
}
by('linkStops').onchange=draw
function inspect(item){
  if(item.after){
    const layer=item.after.layer
    filters.add(layer)
    document.querySelector('#objects .filters button[data-layer="'+layer+'"]').setAttribute('aria-pressed','true')
    selected=item.after.id
  }
  draw()
  if(simulated){
    const target=[...by('targets').children].find(b=>b.dataset.key===selected)
    target?.focus({preventScroll:true})
    by('plot').scrollIntoView({block:'center'})
  }else{
    capture.inspect(item,comparison.alignment)
    by('image').setAttribute('tabindex','-1')
    by('image').focus({preventScroll:true})
    by('cameraView').scrollIntoView({block:'center'})
  }
}
function draw(){
  const events=activeEvents()
  const changed=new Map(events.filter(e=>e.after).map(e=>[e.after.id,e.type]))
  const visible=points.filter(p=>filters.has(p.layer))
  const range=simulated?6:1.2
  linkStops(visible,range)
  drawHistory(by('ghosts'),simulated?events:[],rotation,filters)
  renderReport({events,simulation:simulated,rotation,points,loci,inspect,alignment:comparison?.alignment})
  for(const button of by('visits').children)button.setAttribute('aria-pressed',String(+button.dataset.step===step))
  for(const line of by('route').querySelectorAll('[data-locus]')){
    const relevant=events.filter(e=>relatedStopId(e,points)===line.dataset.locus)
    const label=simulated?'Yakınında fark var':'Fotoğrafta olası fark'
    line.textContent=relevant.length?label+' · '+relevant.map(e=>e.name).join(', '):''
    line.hidden=!relevant.length
  }
  const scale=tilted ? .58 : 1
  by('plane').setAttribute('transform','scale(1 '+scale+')')
  by('north').setAttribute('y',tilted?-132:-172)
  by('south').setAttribute('y',tilted?136:185)
  by('stems').replaceChildren()
  const distanceOf=p=>p.xyz ? relative(p.xyz).horizontal : Infinity
  visible.sort((a,b)=>distanceOf(a)-distanceOf(b))
  const active=visible.find(p=>p.id===selected)||visible[0]
  selected=active?.id
  const focusId=document.activeElement?.dataset?.key
  const tabSource=document.activeElement?.closest('#targets, #list')?.id
  const list=by('list'), targets=by('targets'), spots=by('spots')
  spots.replaceChildren()
  list.replaceChildren()
  for(const button of [...targets.children]) if(!visible.some(p=>p.id===button.dataset.key && p.xyz)) button.remove()
  const diameter=45*380/Math.max(220,by('plot').clientWidth)
  const occupied=[]
  const mapped=visible.filter(p=>p.xyz).length
  text('count',visible.length+' görünür · '+mapped+' radarda')
  if(!visible.length) list.append(make('li',!filters.size?'Bir katman seç.':!simulated?'Görüntüyü analiz et veya bir nokta işaretle.':'Bu katmanda nesne yok.'))
  visible.forEach(p=>{
    const n=p.number??(points.indexOf(p)+1)
    const [dir,dist]=info(p)
    const flag=({appeared:'Yeni gözlem',shifted:'Konum farkı',uncertain:'Belirsiz'})[changed.get(p.id)]
    const alt=n+'. '+p.name+', '+pointLayer(p)+', '+dir+', '+dist+(flag?', '+flag:'')
    function pick(){ selected=p.id; draw() }
    const item=make('li'), row=btn('',pick,alt)
    row.dataset.key=p.id
    row.dataset.layer=p.layer
    row.setAttribute('aria-pressed',String(p===active))
    const left=make('span'), right=make('span','','side')
    left.append(make('strong',p.name),make('span',pointLayer(p),'sub'))
    if(flag)left.append(make('span',flag,'note sub'))
    right.append(make('span',dir),make('span',dist,'sub'))
    row.append(badge(n),left,right)
    item.append(row); list.append(item)
    if(!p.xyz) return
    const d=relative(p.xyz,rotation)
    const x=164*d.right/range, y=-164*d.front/range
    const rise=tilted ? Math.max(-62,Math.min(62,164*p.xyz[1]/range*.815)) : 0
    const markerY=y*scale-rise
    if(tilted && Math.abs(rise)>.01){
      by('stems').append(svg('circle',{cx:x,cy:y*scale,r:4,fill:paint[p.layer]}),
        svg('line',{x1:x,x2:x,y1:y*scale,y2:markerY,stroke:paint[p.layer],'stroke-width':2}))
    }
    if(p===active){
      spots.append(svg('line',{x1:0,y1:0,x2:x,y2:y,stroke:paint[p.layer],'stroke-width':1.5,'stroke-dasharray':'5 4'}))
    }
    const coords=placeLabel(x,markerY,occupied,diameter)
    let target=[...targets.children].find(b=>b.dataset.key===p.id)
    if(!coords || coords[0]!==x || coords[1]!==markerY){
      by('stems').append(svg('circle',{cx:x,cy:markerY,r:p===active?6:4,fill:paint[p.layer],stroke:'#0e2422'}))
      if(!coords){target?.remove();return}
      by('stems').append(svg('line',{x1:x,x2:coords[0],y1:markerY,y2:coords[1],stroke:paint[p.layer],'stroke-dasharray':'3 3'}))
    }
    if(!target) {
      target=btn('',pick)
      target.dataset.key=p.id
      targets.append(target)
    }
    target.replaceChildren(badge(n))
    target.setAttribute('aria-label',alt)
    target.setAttribute('aria-pressed',String(p===active))
    target.dataset.layer=p.layer
    target.dataset.change=changed.get(p.id)||""
    target.style.left=(50+coords[0]/3.8)+'%'
    target.style.top=(50+coords[1]/3.8)+'%'
  })
  if(focusId && tabSource) [...by(tabSource).querySelectorAll('button')].find(b=>b.dataset.key===focusId)?.focus({preventScroll:true})
  redrawDetail(active)
  text('angle',rotation===0?'0°':Math.abs(rotation)+'° '+(rotation>0?'sağa':'sola'))
  text('distance',format(+by('depth').value)+' m')
  by('wave').disabled=!mapped
  if(!simulated) capture.overlay(selected,filters)
}
function viewpoint(tilt){
  tilted=tilt
  by('top').setAttribute('aria-pressed',String(!tilted))
  by('tilt').setAttribute('aria-pressed',String(tilted))
  show('elevation',tilted)
  draw()
}
by('top').onclick=()=>viewpoint(false)
by('tilt').onclick=()=>viewpoint(true)
function wave() {
  const ring=svg('circle',{r:160,stroke:'#b0ffda','stroke-width':2,fill:'none',opacity:'.7'})
  by('rings').replaceChildren(ring)
  if(matchMedia('(prefers-reduced-motion: reduce)').matches) {
    setTimeout(()=>ring.remove(),500)
  } else {
    const pulse=ring.animate([{transform:'scale(0)',opacity:.85},{transform:'scale(1)',opacity:0}],{duration:1100,easing:'linear'})
    for(const target of by('targets').children){
      const p=points.find(pt=>pt.id===target.dataset.key)
      const delay=1100*relative(p.xyz).horizontal/(simulated?6:1.2)
      target.firstChild.animate([{boxShadow:'0 0 0 0 transparent'},{boxShadow:'0 0 0 8px #b5ffdc66'},{boxShadow:'0 0 0 14px transparent'}],{duration:440,delay})
    }
    pulse.onfinish=()=>ring.remove()
  }
  text('change','Görsel tarama · '+by('count').textContent+'. Yeni ölçüm yapılmadı.')
}
by('wave').onclick=wave
function restart(){
  rotation=0; step=0; by('yaw').value=0; by('depth').value=2
  points=sample(); selected='cone'
  for(const b of document.querySelectorAll('#objects .filters button')){filters.add(+b.dataset.layer);b.setAttribute('aria-pressed','true')}
  text('change','İlk gözlem · İşaretler ve liste aynı numaraları kullanır.')
  text('step','Sonraki an')
  draw()
}
by('reset').onclick=restart
by('yaw').oninput=()=>{rotation=+by('yaw').value;draw()}
by('depth').oninput=()=>{
  points=sample(step,+by('depth').value)
  if(filters.has(1))selected='cone'
  text('change','Koninin öndeki konumu '+format(+by('depth').value)+' m. Diğer referanslar aynı yerde.')
  draw()
}
function visit(index){
  step=index
  points=sample(step,+by('depth').value)
  selected=['cone','bin','barrier'][step]
  text('change',[
    'İlk gözlem · İşaretler ve liste aynı numaraları kullanır.',
    'İkinci gözlem · Çöp kutusu yer değiştirdi.',
    'Üçüncü gözlem · Bariyer eklendi. Çarşı girişinin yakınında yeni bir engel var.'
  ][step])
  text('step',step===2?'İlk ana dön':'Sonraki an')
  draw()
}
by('step').onclick=()=>visit((step+1)%3)
for(const b of by('visits').children)b.onclick=()=>visit(Number(b.dataset.step))
for(const button of document.querySelectorAll('#objects .filters button'))button.onclick=()=>{
  const layer=+button.dataset.layer
  if(filters.has(layer))filters.delete(layer)
  else filters.add(layer)
  button.setAttribute('aria-pressed',String(filters.has(layer)))
  draw()
}
const capture=captureUI((items,id)=>{
  if(simulated)return
  points=items;selected=id||items[0]?.id
  route();draw()
}, reset=>visits.refresh(reset))
const visits=visitControls(capture,result=>{
  comparison=result
  if(simulated)return
  capture.inspect(null)
  draw()
})
const motion=motionUI((stop,name)=>{
  if(!remember(loci,stop,name,''))return false
  route();sync()
  return true
})
const recognition=recognitionUI(()=>motion.recognize(),(canvas,street,streetMode)=>{
  source('capture')
  capture.fromScan(canvas,street,streetMode)
})
let mode='sample'
function source(next){
  if(mode===next)return
  if(mode==='capture')capture.clear()
  mode=next
  simulated=next!=='capture'
  const moving=next==='motion',automatic=next==='auto'
  rotation=0
  for(const id of ['sample','capture','motion','auto'])by(id).setAttribute('aria-pressed',String(id===next))
  show('input',!simulated)
  show('motionPanel',moving)
  show('autoPanel',automatic)
  document.querySelector('.columns').hidden=moving||automatic
  for(const a of document.querySelectorAll('header a:not([href="#palace"])'))a.href=automatic?'#autoPanel':moving?'#motionPanel':'#map'
  document.querySelector('.skip').href=automatic?'#scanList':moving?'#motionList':'#list'
  motion.show(moving)
  recognition.show(automatic)
  if(moving||automatic){points=[];route();return}
  for(const id of ['simulation','step','reset','visits'])show(id,simulated)
  text('source',simulated?'Simülasyon':'Tek kare')
  text('scale',simulated?'Merkez sensin · Halkalar 2, 4 ve 6 m':'Merkez kamera · Görüş alanı yalnızca ön taraf. Halkalar göreli uzaklığı gösterir.')
  if(simulated)restart()
  else {
    for(const b of document.querySelectorAll('#objects .filters button')){filters.add(+b.dataset.layer);b.setAttribute('aria-pressed','true')}
    points=[];text('change','Tek görüntüde metre ölçülmez. Farklı karelerin konumları birleştirilmez.')
  }
  route();draw()
}
for(const id of ['sample','capture','motion','auto'])by(id).onclick=()=>source(id)
by('confirm').onclick=()=>{
  const p=points.find(o=>o.id===selected)
  if(!p?.candidate || p.layer!==1)return
  p.layer=2;filters.add(2)
  visits.refresh()
  document.querySelector('#objects .filters button[data-layer="2"]').setAttribute('aria-pressed','true')
  draw();by('title').focus()
}
function sync(){
  const keep=by('persist').checked
  try{
    if(keep) localStorage.setItem(key,JSON.stringify({version:1,loci}))
    else localStorage.removeItem(key)
    text('privacy',keep?'Bu tarayıcıda yalnızca seçtiğin duraklar saklanıyor. İşareti kaldırırsan kayıt silinir.':'Kayıt kapalı. Sayfa kapanınca duraklar silinir.')
  }catch{ text('privacy','Tarayıcı depolamasına erişilemedi. Kayıt veya silme işlemi doğrulanamadı.') }
}
by('persist').onchange=sync
window.addEventListener('storage',event=>{
  if((event.key===key||event.key===null) && event.newValue===null){
    by('persist').checked=false
    text('privacy','Kayıt başka bir sekmede kapatıldı. Bu listedeki duraklar yalnızca bellekte.')
  }
})
function route(){
  reversed=false
  const ol=by('route')
  ol.replaceChildren()
  text('total',loci.length+' / 40 durak')
  show('practice',loci.length>0);show('recall',false);show('route',true)
  if(!loci.length)ol.append(make('li',(mode==='motion'||mode==='auto')?'Canlı AR sırasında bir sabit durağın adını buraya ekleyebilirsin.':'Başlamak için listeden “Çarşı girişi” gibi sabit bir nesne seç.'))
  loci.forEach((p,i)=>{
    const li=make('li'), words=make('div')
    words.append(make('strong',(i+1)+'. '+p.name),make('p',p.memo||'İpucu eklenmedi.'),
      make('span',p.id.startsWith('xr-')?'Canlı AR · Ad kaydı':p.relative?'Kullanıcı onaylı kare':'Örnek sokak','sub'))
    const note=make('span','','relation sub')
    note.dataset.locus=p.id
    words.append(note)
    const controls=make('div','','row')
    const move=delta=>{
      const j=i+delta
      if(j<0||j>=loci.length)return
      ;[loci[i],loci[j]]=[loci[j],loci[i]]
      route(); sync(); draw(); text('feedback',p.name+' artık '+(j+1)+'. sırada.')
      ol.children[j].querySelector('button:not(:disabled)').focus()
    }
    const up=btn('↑',()=>move(-1),p.name+' önceye al')
    up.disabled=i===0
    const down=btn('↓',()=>move(1),p.name+' sonraya al')
    down.disabled=i===loci.length-1
    if(points.some(it=>it.id===p.id && it.xyz)){
      controls.append(btn('Bul',()=>{
        filters.add(2)
        document.querySelector('#objects .filters button[data-layer="2"]').setAttribute('aria-pressed','true')
        selected=p.id; draw()
        const match=[...by('targets').children,...by('list').querySelectorAll('button')].find(el=>el.dataset.key===p.id)
        if(match){match.focus({preventScroll:true});match.scrollIntoView({block:'center'})}
      },p.name+' durağını haritada bul'))
    }
    controls.append(up,down,btn('Çıkar',()=>{
      loci.splice(i,1);route();sync();draw()
      text('feedback',p.name+' rotadan çıkarıldı.')
      const line=ol.children[Math.min(i,loci.length-1)]
      if(line)line.querySelector('button:not(:disabled)').focus()
      else by('persist').focus()
    },p.name+' durağını çıkar'))
    li.append(words,controls);ol.append(li)
  })
}
by('save').onsubmit=e=>{
  e.preventDefault()
  const p=points.find(o=>o.id===selected)
  if(!p || !remember(loci,p,by('title').value,by('memo').value)) {
    by('title').setCustomValidity('Geçerli ve benzersiz bir durak seç.');by('title').reportValidity();return
  }
  text('feedback',loci.at(-1).name+' eklendi.')
  route();sync();draw()
  by('forward').focus({preventScroll:true})
  by('palace').scrollIntoView({block:'nearest'})
}
by('title').oninput=()=>by('title').setCustomValidity('')
function practice(reverse){
  reversed=reverse;draw()
  const order=reverse?[...loci].reverse():[...loci]
  let index=0,revealed=false
  show('route',false);show('practice',false);show('recall',true);text('feedback','')
  const render=()=>{
    const p=order[index]
    const prompt=(reverse?'Dönüş':'Gidiş')+' · '+(index+1)+' / '+order.length+' — '
    text('question',prompt+(revealed?p.name+' · '+(p.memo||'İpucu yok'):(p.memo||'Bir sonraki durağı hatırla.')+' Hangi durak?'))
    text('answer',revealed?(index===order.length-1?'Provayı tamamla':'Sonraki durak'):'Yanıtı göster')
  }
  by('answer').onclick=()=>{
    if(revealed)index++
    if(index===order.length){finish();return}
    revealed=!revealed; render()
  }
  render();by('answer').focus()
}
function finish(){route();draw();by('forward').focus()}
by('forward').onclick=()=>practice(false)
by('reverse').onclick=()=>practice(true)
by('close').onclick=finish
route();draw()
let lastWidth=by('plot').clientWidth
new ResizeObserver(()=>{
  if(lastWidth!==by('plot').clientWidth){lastWidth=by('plot').clientWidth;draw()}
}).observe(by('plot'))
if(by('persist').checked)text('privacy','Kayıt açık. Yalnızca seçtiğin duraklar bu tarayıcıda saklanıyor.')
