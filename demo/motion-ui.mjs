import {MotionMap,labels,measure,overlayPins,testCamera} from './motion.mjs'
import {drawRadar,drawView,street} from './motion-view.mjs'
import {DepthGrid} from './depth-grid.mjs'
import {autoMapping,layerNames} from './live-pipeline.mjs'
import {localModels} from './live-models.mjs'
import {xrSession} from './xr-session.mjs'
import {tiers} from './space.mjs'
import {ImuEvidence} from './imu-evidence.mjs'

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
  const map=new MotionMap(),grid=new DepthGrid(),imu=new ImuEvidence()
  let motionEnabled=false,imuActive=false,imuFresh=false,permissionPending=false
  const opt=by('imuEnable'),optStatus=by('imuPermission')
  const motionText=()=>{
    const status=imu.state
    const text={
      ready:'Hareket sensörü · Yerçekimi ölçümü hazır.',
      orientation:'Hareket sensörü · Telefonu dikey ekran yönüne getir.',
      calibrating:'Hareket sensörü · Sabit dur, telefonu hafifçe eğ ve tekrar sabit tut.',
      waiting:'Hareket sensörü · Durağan ve eşzamanlı ölçüm bekleniyor.'
    }[status]??'Hareket sensörü · Ölçüm yok; görsel referanslar kullanılıyor.'
    if(by('xrImuStatus').textContent!==text)by('xrImuStatus').textContent=text
  }
  opt.onclick=async()=>{
    if(session||permissionPending)return
    if(motionEnabled){
      motionEnabled=false
      imu.stop()
      opt.textContent='Hareket sensörü izni ver'
      opt.setAttribute('aria-pressed','false')
      optStatus.textContent='Hareket sensörü kapalı. Görsel düzeltme kullanılacak.'
      return
    }
    permissionPending=true
    opt.disabled=true
    optStatus.textContent='Hareket sensörü izni bekleniyor…'
    try{motionEnabled=await imu.authorize(window)}
    catch{motionEnabled=false}
    finally{permissionPending=false;opt.disabled=false}
    opt.setAttribute('aria-pressed',String(motionEnabled))
    opt.textContent=motionEnabled?'Hareket sensörünü kapat':'Hareket sensörü izni ver'
    optStatus.textContent=motionEnabled?'İzin hazır. Sensör yalnız tanıma AR oturumu sırasında okunacak.':
      'Hareket sensörü izni veya desteği yok. Görsel düzeltme kullanılacak.'
  }
  const say=message=>{by('xrNotice').textContent=message}
  let auto,restoreFocus,nextGrid=0
  const jointPanel=by('xrJointPanel')
  const jointList=by('xrJointList')
  const structuralPanel=by('xrStructuralPanel'),structuralList=by('xrStructuralList')
  function renderStructural(){
    if(structuralPanel.hidden||!structuralPanel.open)return
    const now=sampleTime()
    const result=auto?.structuralState(now)
    const points=result?.points??[]
    by('xrStructuralCount').textContent=points.filter(p=>p.validated&&p.current).length+
      ' güncel, çok konumlu fiziksel nokta · '+points.length+' toplam aday'
    for(const [i,p] of points.entries()){
      let row=structuralList.children[i]
      if(!row){row=document.createElement('li');structuralList.append(row)}
      const s='Nokta '+p.id+' · '+(p.label==='entrance'?'Bina girişi':'Mağaza')+' · '+
        (p.reason==='conflict'?'Çelişki · Son ölçüm':p.current?(p.validated?'Çok konumlu destek':'Aday'):'Son ölçüm')+
        ' · '+coords(p.xyz)+' m · '+p.views+' ayrı kamera merkezi'
      if(row.textContent!==s)row.textContent=s
    }
    while(structuralList.children.length>points.length)structuralList.lastChild.remove()
  }
  function clearStructural(){
    structuralPanel.open=false
    structuralPanel.hidden=true
    structuralList.replaceChildren()
    by('xrStructuralCount').textContent=''
  }
  structuralPanel.ontoggle=renderStructural
  function renderJointMemory(){
    if(jointPanel.hidden||!jointPanel.open)return
    const refs=auto?.landmarkMap??[]
    by('xrJointCount').textContent=refs.length+' geçmiş sabit referans tahmini'
    for(const [i,l] of refs.entries()){
      let row=jointList.children[i]
      if(!row){row=document.createElement('li');jointList.append(row)}
      const quality=l.uncertainty?' · Ölçüm destek göstergesi '+Math.round(100*l.uncertainty.confidence)+'/100 · Belirsizlik ölçeği '+Math.round(100*l.uncertainty.estimatedSigma)+' cm (hata sınırı değil)':''
      const view=l.multiview?(l.multiview.applied?' · Çok görüşlü tahmin · Değişim '+Math.round(100*l.multiview.appliedShift)+' cm':' · Çok görüşlü değişiklik yok'):''
      const value=(l.label==='entrance'?'Bina girişi':'Mağaza')+' · '+coords(l.position)+' m · '+l.observations+' ölçüm'+(l.uncertain?' · Değişim şüphesi':'')+quality+view
      if(row.textContent!==value)row.textContent=value
    }
    while(jointList.children.length>refs.length)jointList.lastChild.remove()
  }
  jointPanel.ontoggle=()=>renderJointMemory()
  let session, lastFrame, lastText, watchdog, sessionKey, recovering=false
  // Animation callbacks may run late. Project elapsed wall time onto the XR
  // timeline without rewinding it when a delayed callback finally arrives.
  let latestTime=-Infinity
  function sampleTime(){
    if(lastFrame===undefined)return NaN
    latestTime=Math.max(latestTime,map.time+Math.max(0,performance.now()-lastFrame))
    return latestTime
  }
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
  function correctionBlocked(){
    const fix=auto?.correction
    // A capture already in flight must not leave an approval enabled as
    // soon as trustworthy gravity disappears after a tilt correction.
    return Boolean(fix?.blocked || imuActive&&!imuFresh&&fix&&
      Math.abs(fix.pitch??0)+Math.abs(fix.roll??0)>1e-9)
  }
  function paint(force=false){
    const stale=lastFrame!==undefined && performance.now()-lastFrame>200
    const pose=stale?null:map.pose,manual=stale?[]:map.pins
    const estimated=auto && pose?auto.visible(sampleTime()):[]
    const pins=overlayPins(manual,estimated)
    const target=pose&&!correctionBlocked()?map.target:null
    const depthPoints=pose?Array.from(grid.surface(map.time)):[]
    const surface=!pose?[]:depthPoints.length?depthPoints:Array.from(map.surface())
    drawView(by('xrView'),pose,pins,null,{surface,target})
    drawRadar(by('xrRadar'),pose,pins,null,true)
    const disabled=!target||map.full
    if(disabled!==pin.disabled)force=true
    pin.disabled=disabled
    by('xrUndo').disabled=manual.length===0
    const fixed=manual.findLast(p=>p.layer===2)
    by('xrCheck').hidden=!fixed
    by('xrCheck').disabled=!target || !fixed
    if(!force && map.time-lastText<180)return
    lastText=map.time
    renderJointMemory()
    renderStructural()
    by('xrAim').textContent=stale?'Yeni konum ölçümü bekleniyor.':!pose?'Takip bekleniyor.':map.full?'İşaret sınırına ulaştın.':
      !target?'Yüzeyi tara, sonra nişangâhı sabit tut.':
      'Yüzey hazır · '+meters(measure(target,pose).distance)
    by('xrCount').textContent=surface.length+(depthPoints.length?' derinlik noktası':' yüzey noktası')+' · '+pins.length+' işaret'
    const list=by('xrList')
    const wasFocused=list.contains(document.activeElement)
    for(const [i,p] of pins.entries()){
      let row=list.children[i]
      if(!row){row=document.createElement('li');list.append(row)}
      const d=measure(p.xyz,pose)
      row.dataset.layer=p.layer
      const layer=p.automatic?' · '+layerNames[p.layer]+' · %'+Math.round(100*p.score):''
      const estimate=p.axisEstimate?' · Merkez tahmini':p.pendingView?' · İkinci açı bekleniyor':''
      const old=p.automatic && (!p.current || sampleTime()-p.seen>1200)
      const match=p.referenceChanged?' · Referans değişimi şüphesi, son konum':old?'':p.referenceUncertain?' · Referans doğrulaması bekleniyor':p.competing?' · İki tespit, konum belirsiz':
        p.visualMatch && p.label!=='traffic cone'?' · Görünüm yardımıyla eşleşti':''
      const s=p.number+'. '+p.name+layer+estimate+match+' · '+meters(d.distance)+' · '+bearing(d)+' · '+(old?'Son görülen konum':where(d))
      if(!row.firstChild)row.append(document.createElement('span'))
      if(row.firstChild.textContent!==s)row.firstChild.textContent=s
      const canSave=!correctionBlocked() && !p.referenceChanged && p.current && p.repeated && d.screen && sampleTime()-p.seen<=1200 && !map.full
      let button=row.querySelector('button')
      // Recycled numbers are not identities. Only reuse the control for the
      // exact frozen position object belonging to this same candidate track.
      if(button && (!canSave || button.anchor!==p.xyz)){button.remove();button=null}
      if(canSave && !button){
        const anchor=p.xyz
        button=document.createElement('button')
        button.anchor=anchor
        button.textContent='Doğrula ve durağa ekle'
        button.setAttribute('aria-label',p.name+' · Doğrula ve durağa ekle')
        button.onclick=()=>confirmCandidate(anchor)
        row.append(button)
      }
    }
    while(list.children.length>pins.length)list.lastChild.remove()
    if(wasFocused&&!list.contains(document.activeElement)&&!overlay.hidden)
      by('xrExit').focus({preventScroll:true})
  }
  function confirmCandidate(anchor){
    const now=sampleTime()
    const latest=auto?.visible(now).find(p=>p.xyz===anchor)
    if(correctionBlocked() || map.confirmLandmark(latest,now)!=='added'){
      say('Aday artık doğrulanamıyor. Hedefi yeniden görüntüle.')
      return
    }
    const p=map.pins.at(-1)
    const saved=saveStop({id:'xr-'+sessionKey+'-'+p.uid,relative:true,layer:2},p.name+' '+p.number)
    if(!saved)map.undo()
    say(saved?p.name+' doğrulandı. Durak adı hafıza sarayına eklendi.':'Durak listesi dolu. Aday kaydedilmedi.')
    paint(true)
    by('xrExit').focus({preventScroll:true})
  }
  function lost(){
    recovering=true
    map.clear()
    grid.clear()
    nextGrid=0
    auto?.reset()
    imu.reset()
    imuFresh=false
    if(imuActive)motionText()
    lastFrame=undefined
    latestTime=-Infinity
    keep.checked=false
    paint(true)
    say('Takip kesildi. Eski harita silindi. Yeniden ölçüm gerekli.')
  }
  function frame(sample,depth,canvas){
    const state=map.update(sample)
    if(state==='lost'){lost();return}
    if(state==='ignored')return
    const first=lastFrame===undefined
    lastFrame=performance.now()
    if(state==='reset'){
      latestTime=-Infinity
      grid.clear()
      nextGrid=0
      auto?.reset()
      imu.reset()
      imuFresh=false
      keep.checked=false
      say('Konum değişimi doğrulanamadı. Harita sıfırlandı.')
    }else if(first){
      say(recovering?'Takip yeniden başladı. Önceki işaretler silindi.':'Takip açık. Son konumlar ve merkez tahminleri listede belirtilir.')
      recovering=false
    }
    if(depth && sample.time>=nextGrid){
      grid.integrate(sample.time,map.pose.worldFromCamera,sample.projection,depth)
      nextGrid=sample.time+100
    }
    const wasBlocked=correctionBlocked()
    const evidence=imuActive?imu.sample(sample):null
    imuFresh=Boolean(evidence)
    if(imuActive)motionText()
    auto?.capture(evidence?{...sample,imu:evidence}:sample,depth,canvas)
    paint(first || state==='reset' || wasBlocked!==correctionBlocked())
  }
  pin.onclick=()=>{
    if(!session || pin.disabled || correctionBlocked() || lastFrame===undefined)return
    const result=map.pin(Number(type.value),sampleTime())
    if(result!=='added'){
      say(result==='duplicate'?'Bu konumda aynı işaret zaten var.':
        result==='full'?'İşaret sınırına ulaştın.':'Ölçüm eskidi. Yüzeyi tekrar hedefle.')
      return
    }
    const p=map.pins.at(-1)
    let message=p.name+' işaretlendi.'
    if(p.layer===2 && keep.checked){
      const stop={id:'xr-'+sessionKey+'-'+p.uid,relative:true,layer:2}
      const saved=saveStop(stop,p.name+' '+p.number)
      message+=saved?' Adı hafıza sarayına eklendi.':' Durak listesi dolu.'
    }
    keep.checked=false
    say(message)
    paint(true)
  }
  by('xrCheck').onclick=()=>{
    const check=correctionBlocked()?null:map.compareLastStop(sampleTime())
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
    imu.stop()
    imuActive=false
    imuFresh=false
    by('xrImuStatus').hidden=true
    by('xrImuStatus').textContent=''
    auto?.close()
    auto=null
    jointPanel.open=false
    jointPanel.hidden=true
    jointList.replaceChildren()
    by('xrJointCount').textContent=''
    clearStructural()
    nextGrid=0
    by('xrAutoStatus').textContent=''
    by('streetXRStatus').textContent=''
    clearInterval(watchdog)
    lastFrame=undefined
    latestTime=-Infinity
    map.clear()
    grid.clear()
    keep.checked=false
    paint(true)
    setOverlay(false)
    by(restoreFocus==='autoXR'?'autoStatus':'xrStatus').textContent=message
    by(restoreFocus).disabled=false
    if(restoreFocus==='autoXR'){
      by('streetLive').disabled=false
      by('streetLiveMode').disabled=!by('streetLive').checked
    }
    if(!by(restoreFocus).closest('[hidden]'))by(restoreFocus).focus({preventScroll:true})
  }
  by('xrExit').onclick=()=>session?.stop()
  overlay.onkeydown=e=>{if(e.key==='Escape')session?.stop()}
  overlay.addEventListener('beforexrselect',e=>e.preventDefault())
  by('xrStart').onclick=()=>start(false)
  async function start(recognize){
    if(session||permissionPending)return
    restoreFocus=recognize?'autoXR':'xrStart'
    sim.pause()
    type.value='0';type.onchange()
    recovering=false
    sessionKey=Date.now().toString(36)
    by(restoreFocus).disabled=true
    jointPanel.hidden=!(recognize&&(by('jointEnable').checked||by('uncertaintyEnable').checked||by('multiviewEnable').checked))
    jointPanel.open=false
    jointList.replaceChildren()
    by('xrJointCount').textContent=''
    clearStructural()
    structuralPanel.hidden=!(recognize&&by('structuralEnable').checked)
    by('xrAutoStatus').hidden=!recognize
    by('xrImuStatus').hidden=true
    if(recognize){
      const notice=value=>{by('xrAutoStatus').textContent=value}
      by('streetLive').disabled=by('streetLiveMode').disabled=true
      const models=localModels({progress:notice,street:by('streetLive').checked,
        streetMode:by('streetLiveMode').value,
        streetStatus:value=>{by('streetXRStatus').textContent=value}})
      auto=autoMapping({models,clock:sampleTime,notice,loopClosure:by('loopEnable').checked,poseGraph:by('graphEnable').checked,jointMap:by('jointEnable').checked,uncertaintyMap:by('uncertaintyEnable').checked,multiviewMap:by('multiviewEnable').checked,structuralMap:by('structuralEnable').checked,changed:()=>{
        if(!session)return
        const fix=auto.correction
        if(map.setCorrection(fix.offset,fix.rotation??fix.yaw,Boolean(fix.loop?.closures))){
          grid.clear()
          nextGrid=0
        }
        paint(true)
      }})
      notice('Kamera erişimi bekleniyor.')
    }
    setOverlay(true)
    say('AR oturumu açılıyor…')
    paint(true)
    const current=xrSession(overlay,{auto,onFrame:frame,onReset:lost,
      onEnd:()=>finish('Canlı oturum bitti. Geçici 3B harita temizlendi.')})
    session=current
    try{
      await current.start()
      if(session!==current)return
      if(recognize&&motionEnabled){
        try{imuActive=imu.start(window)}catch{imuActive=false}
        by('xrImuStatus').hidden=false
        motionText()
      }
      auto?.start()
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
  return {recognize:()=>start(true),show(active){if(!active)session?.stop();sim.show(active)}}
}
