import {MotionMap,labels,measure,testCamera} from './motion.mjs'
import {drawRadar,drawView,street} from './motion-view.mjs'
import {DepthGrid} from './depth-grid.mjs'
import {xrSession} from './xr-session.mjs'
import {tiers} from './space.mjs'

const by=id=>document.getElementById(id)
const fmt=n=>n.toFixed(2).replace('.',',').replace(/0$/,'')
const meters=n=>n.toFixed(1).replace('.',',')+' m'
const sign=(v,left,right,unit)=>v===0?'0'+unit:fmt(Math.abs(v))+unit+' '+(v<0?left:right)
const bearing=d=>d.clock?'Saat '+d.clock:'Yön belirsiz'
const where=d=>d.screen?'Kadrajda':'Kadraj dışında'
const coords=v=>['X','Y','Z'].map((n,i)=>n+' '+fmt(v[i])).join(' · ')

function rehearsal(){
  const canvas=by('streetView'),list=by('motionList')
  const sliders=['mx','mf','myaw','mpitch'].map(by)
  let active=false, selected=1, raf, elapsed=0
  const rows=street.map(pin=>{
    const li=document.createElement('li'), button=document.createElement('button')
    const badge=document.createElement('i'),num=document.createElement('span')
    const label=document.createElement('span'),desc=document.createElement('span')
    button.dataset.layer=pin.layer
    num.textContent=pin.number
    badge.append(num)
    label.textContent=pin.name+' · '+tiers[pin.layer]
    desc.className='sub'
    label.append(desc)
    button.append(badge,label)
    button.onclick=()=>{selected=pin.number;render()}
    li.append(button)
    list.append(li)
    return {button,desc}
  })
  function render(){
    if(!active || !canvas.clientHeight)return
    const [x,forward,yaw,pitch]=sliders.map(s=>Number(s.value))
    const pose=testCamera({x,forward,yaw,pitch,aspect:canvas.clientWidth/canvas.clientHeight})
    drawView(canvas,pose,street,selected,{simulation:true})
    const range=drawRadar(by('motionRadar'),pose,street,selected)
    by('motionRadius').textContent='Yarıçap '+range+' m'
    const readings=[sign(x,'sol','sağ',' m'),sign(forward,'geri','ileri',' m'),
      sign(yaw,'sol','sağ','°'),sign(pitch,'aşağı','yukarı','°')]
    for(const [i,id] of ['xValue','fValue','yawValue','pitchValue'].entries()){
      by(id).textContent=readings[i]
      sliders[i].setAttribute('aria-valuetext',readings[i])
    }
    let visible=0
    street.forEach((p,i)=>{
      const d=measure(p.xyz,pose)
      if(d.screen)visible++
      const chosen=selected===p.number
      rows[i].button.setAttribute('aria-pressed',String(chosen))
      rows[i].desc.textContent=where(d)+' · '+bearing(d)+' · '+meters(d.distance)
      if(chosen){
        by('pinTitle').textContent=p.number+'. '+p.name+' · '+where(d)
        by('pinLocation').textContent='Harita (m) · '+coords(p.xyz)
        by('pinOffset').textContent='Telefona göre · '+bearing(d)+' · '+meters(d.distance)
      }
    })
    by('inView').textContent=visible+' / '+street.length+' kadrajda'
  }
  function pause(){
    if(raf!==undefined)cancelAnimationFrame(raf)
    raf=undefined
    by('motionPlay').textContent=elapsed?'Sürdür':'Hareketi oynat'
  }
  function set(values){
    sliders.forEach((s,i)=>{s.value=values[i]})
    render()
  }
  sliders.forEach(s=>s.oninput=()=>{elapsed=0;pause();render()})
  by('motionHome').onclick=()=>{elapsed=0;pause();set([0,0,0,0])}
  by('motionPlay').onclick=()=>{
    if(raf!==undefined){pause();return}
    const start=performance.now()-elapsed
    const steps=[[0,0,0,0],[1,0,0,0],[1,1,-14,-4],[1,1,70,0],[.3,.5,130,6],[0,0,0,0]]
    let last=-Infinity
    function tick(now){
      elapsed=Math.max(0,now-start)
      if(elapsed>=12000){elapsed=0;pause();set(steps[0]);return}
      if(now-last>=30){
        const phase=elapsed/2400, i=Math.floor(phase)
        const t=(1-Math.cos((phase-i)*Math.PI))/2
        set(steps[i].map((n,k)=>n+(steps[i+1][k]-n)*t))
        last=now
      }
      raf=requestAnimationFrame(tick)
    }
    by('motionPlay').textContent='Duraklat'
    raf=requestAnimationFrame(tick)
  }
  document.addEventListener('visibilitychange',()=>{if(document.hidden)pause()})
  new ResizeObserver(render).observe(canvas)
  return {pause,show(value){active=value;if(active)render();else pause()}}
}

export function motionUI(saveStop){
  const sim=rehearsal()
  const overlay=by('xrOverlay'),pin=by('xrPin'),type=by('xrLabel'),keep=by('xrKeep')
  const map=new MotionMap(),grid=new DepthGrid()
  const say=message=>{by('xrNotice').textContent=message}
  let session, lastFrame, lastText, watchdog, sessionKey, recovering=false
  const sampleTime=()=>map.time+Math.max(0,performance.now()-lastFrame)
  for(const [i,label] of labels.entries()){
    const option=document.createElement('option')
    option.value=i
    option.textContent=label.name+' · '+tiers[label.layer]
    type.append(option)
  }
  type.onchange=()=>{
    keep.checked=false
    by('xrLocus').hidden=labels[+type.value].layer!==2
  }
  function paint(force=false){
    const stale=lastFrame!==undefined && performance.now()-lastFrame>200
    const pose=stale?null:map.pose,pins=stale?[]:map.pins
    const target=pose?map.target:null
    const depthPoints=pose?Array.from(grid.surface(map.time)):[]
    const surface=!pose?[]:depthPoints.length?depthPoints:Array.from(map.surface())
    drawView(by('xrView'),pose,pins,null,{surface,target})
    drawRadar(by('xrRadar'),pose,pins,null,true)
    const disabled=!target||map.full
    if(disabled!==pin.disabled)force=true
    pin.disabled=disabled
    by('xrUndo').disabled=pins.length===0
    const fixed=pins.findLast(p=>p.layer===2)
    by('xrCheck').hidden=!fixed
    by('xrCheck').disabled=!target || !fixed
    if(!force && map.time-lastText<180)return
    lastText=map.time
    by('xrAim').textContent=stale?'Yeni konum ölçümü bekleniyor.':!pose?'Takip bekleniyor.':map.full?'İşaret sınırına ulaştın.':
      !target?'Yüzeyi tara, sonra nişangâhı sabit tut.':
      'Yüzey hazır · '+meters(measure(target,pose).distance)
    by('xrCount').textContent=surface.length+(depthPoints.length?' derinlik noktası':' yüzey noktası')+' · '+pins.length+' işaret'
    const list=by('xrList')
    for(const [i,p] of pins.entries()){
      let row=list.children[i]
      if(!row){row=document.createElement('li');list.append(row)}
      const d=measure(p.xyz,pose)
      row.dataset.layer=p.layer
      const s=p.number+'. '+p.name+' · '+meters(d.distance)+' · '+bearing(d)+' · '+where(d)
      if(row.textContent!==s)row.textContent=s
    }
    while(list.children.length>pins.length)list.lastChild.remove()
  }
  function lost(){
    recovering=true
    map.clear()
    grid.clear()
    lastFrame=undefined
    keep.checked=false
    paint(true)
    say('Takip kesildi. Eski harita silindi. Yeniden ölçüm gerekli.')
  }
  function frame(sample,depth){
    const state=map.update(sample)
    if(state==='lost'){lost();return}
    if(state==='ignored')return
    const first=lastFrame===undefined
    lastFrame=performance.now()
    if(state==='reset'){
      grid.clear()
      keep.checked=false
      say('Konum değişimi doğrulanamadı. Harita sıfırlandı.')
    }else if(first){
      say(recovering?'Takip yeniden başladı. Önceki işaretler silindi.':'Takip açık. İşaretler son ölçülen konumda kalır.')
      recovering=false
    }
    if(depth)grid.integrate(sample.time,sample.worldFromCamera,sample.projection,depth)
    paint(first || state==='reset')
  }
  pin.onclick=()=>{
    if(!session || pin.disabled || lastFrame===undefined)return
    const result=map.pin(Number(type.value),sampleTime())
    if(result!=='added'){
      say(result==='duplicate'?'Bu konumda aynı işaret zaten var.':
        result==='full'?'İşaret sınırına ulaştın.':'Ölçüm eskidi. Yüzeyi tekrar hedefle.')
      return
    }
    const p=map.pins.at(-1)
    let message=p.name+' işaretlendi.'
    if(p.layer===2 && keep.checked){
      const stop={id:'xr-'+sessionKey+'-'+p.number,relative:true,layer:2}
      const saved=saveStop(stop,p.name+' '+p.number)
      message+=saved?' Adı hafıza sarayına eklendi.':' Durak listesi dolu.'
    }
    keep.checked=false
    say(message)
    paint(true)
  }
  by('xrCheck').onclick=()=>{
    const check=map.compareLastStop(sampleTime())
    if(!check){say('Yeni ölçüm bekleniyor.');return}
    const {stop,meters:gap}=check
    say(stop.number+'. '+stop.name+' · İki işaret arası '+gap.toFixed(2).replace('.',',')+' m. İlk işaret korundu.')
  }
  by('xrUndo').onclick=()=>{
    if(map.undo())say('Son işaret silindi. Hafıza sarayındaki duraklar korundu.')
    paint(true)
  }
  function setOverlay(visible){
    overlay.hidden=!visible
    document.body.classList.toggle('immersive',visible)
    for(const e of document.querySelectorAll('body > :is(.skip,header,main,footer)'))e.inert=visible
  }
  function finish(message){
    session=null
    clearInterval(watchdog)
    lastFrame=undefined
    map.clear()
    grid.clear()
    keep.checked=false
    paint(true)
    setOverlay(false)
    by('xrStatus').textContent=message
    by('xrStart').disabled=false
    if(!by('motionPanel').hidden)by('xrStart').focus({preventScroll:true})
  }
  by('xrExit').onclick=()=>session?.stop()
  overlay.onkeydown=e=>{if(e.key==='Escape')session?.stop()}
  overlay.addEventListener('beforexrselect',e=>e.preventDefault())
  by('xrStart').onclick=async()=>{
    if(session)return
    sim.pause()
    type.value='0';type.onchange()
    recovering=false
    sessionKey=Date.now().toString(36)
    by('xrStart').disabled=true
    setOverlay(true)
    say('AR oturumu açılıyor…')
    paint(true)
    const current=xrSession(overlay,{onFrame:frame,onReset:lost,
      onEnd:()=>finish('Canlı oturum bitti. Geçici 3B harita temizlendi.')})
    session=current
    try{
      await current.start()
      if(session!==current)return
      if(lastFrame===undefined)say('Takip bekleniyor. Telefonu yavaşça hareket ettir.')
      by('xrExit').focus({preventScroll:true})
      watchdog=setInterval(()=>{
        if(lastFrame===undefined)return
        const age=performance.now()-lastFrame
        if(age>750)lost()
        else if(age>200)paint(true)
      },100)
    }catch(error){
      if(session!==current)return
      finish(error?.name==='NotAllowedError'||error?.name==='SecurityError'?
        'AR izni alınamadı. Güvenli bağlantıyı ve tarayıcı izinlerini kontrol et.':
        'Canlı AR açılamadı. HTTPS ve WebXR yüzey algılama desteği olan bir telefon gerekir. Simülasyon kullanılabilir.')
    }
  }
  return {show(active){if(!active)session?.stop();sim.show(active)}}
}
