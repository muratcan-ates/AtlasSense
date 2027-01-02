import {renderSample} from './sample-check.mjs'
import {mobileNames} from './mobile-options.mjs'
import {mobileTiming} from './mobile-timing.mjs'
import {localModels} from './live-models.mjs'
import {clipReview} from './clip-review.mjs'
import {StreetTemporal} from './street-temporal.mjs'
import {imageResults} from './live-pipeline.mjs'
import {bindTurnLab} from './turn-lab21.mjs'
import {bindTiltLab} from './tilt-lab22.mjs'
import {bindLoopLab} from './loop-lab23.mjs'
import {bindGraphLab} from './graph-lab24.mjs'
import {bindJointLab} from './joint-lab25.mjs'
import {bindUncertaintyLab} from './uncertainty-lab26.mjs'
import {bindMultiviewLab} from './multiview-lab27.mjs'
import {bindStructuralLab} from './structural-lab28.mjs'
import {bindDriftLab} from './drift-lab20.mjs'
import {bindStreetWalk} from './street-walk19.mjs'
import {bindConeOrbit} from './cone-orbit18.mjs'
import {bindConeLab} from './cone-lab17.mjs'
import {replayPair,pairFrames} from './pair-example.mjs'
import {drawScan,example,drawPair} from './scan-render.mjs'

const by=id=>document.getElementById(id)
const text=(id,v)=>{const el=by(id);if(el.textContent!==v)el.textContent=v}
const hide=(id,hidden)=>{by(id).hidden=hidden}
const stopTracks=stream=>stream?.getTracks().forEach(t=>t.stop())
const wipe=canvas=>{canvas.width=canvas.height=1}
const noCamera='Kamera açılamadı. HTTPS veya localhost üzerinden açıp izni kontrol et.'

export function recognitionUI(startXR,inspectFrame){
  const clearClip=clipReview()
  const turn=bindTurnLab(),tilt=bindTiltLab(),loop=bindLoopLab(),graph=bindGraphLab(),joint=bindJointLab(),uncertainty=bindUncertaintyLab(),multiview=bindMultiviewLab()
  const structural=bindStructuralLab()
  const drift=bindDriftLab()
  const walk=bindStreetWalk()
  const orbit=bindConeOrbit()
  const video=by('liveFeed')
  const cancelTiming=mobileTiming(by('timeMobile'),by('timeStatus'),{
    mode:()=>by('timeMode').value,
    measured(mode,name,ms){
      text(mode+'Time',name+' · '+ms+' ms')
      hide('timeHistory',Object.keys(mobileNames).filter(key=>by(key+'Time').textContent).length<2)
    },
    reset(){
      hide('sampleResults',true)
      by('sampleReview').replaceChildren()
    },
    onSample(source,predictions,mode){
      const {tp,fp,fn}=renderSample(by('sampleReview'),source,predictions)
      const id=mode+'Time'
      text(id,by(id).textContent+' · '+tp+' doğru, '+fp+' yanlış, '+fn+' kaçan')
      hide('sampleResults',false)
    }
  })
  by('timeMode').onchange=()=>{
    cancelTiming()
    text('timeStatus','')
    hide('sampleResults',true)
    by('sampleReview').replaceChildren()
  }
  const display=by('scanImage'),original=document.createElement('canvas')
  const visible=new Set([0,1,2])
  let active=false,current,frame,exampleMode=true
  function paint(){
    if(!active||!frame)return
    if(frame.sample&&pairIndex>=0){
      const note=visible.has(1)?'':' Değişken katmanı kapalı. İşaretler gizlendi.'
      text('pairStatus',coneLab.describe(frame,pairIndex,visible.has(1))+note)
    }
    drawScan(display,original,by('scanRadar'),by('scanList'),frame,visible)
    text('scanCount',frame.objects.filter(p=>visible.has(p.layer)).length+' / '+frame.objects.length+' görünür')
    text('scanScale',frame.sample?'Merkez telefon · Örnek ölçüm':
      frame.objects.some(p=>p.xyz)?'Göreli derinlik · Ölçeksiz':'Konum için derinlik bekleniyor')
  }
  let pairIndex=-1
  const coneLab=bindConeLab(()=>renderPair(0))
  function setPairPanel(open){
    hide('pairSteps',!open)
    hide('scanSlider',open)
    text('pairToggle',open?'Sokak örneğine dön':'İki koniyi adım adım izle')
    by('pairToggle').setAttribute('aria-expanded',String(open))
    if(!open){
      coneLab.reset()
      pairIndex=-1
      text('pairStatus','')
    }
  }
  function renderPair(index){
    if(!active||current||!exampleMode)return
    pairIndex=index
    setPairPanel(true)
    frame=coneLab.enabled()?coneLab.replay(index):replayPair(index)
    drawPair(original,frame.camera)
    text('scanSource','İki koni · Simülasyon')
    text('scanTiming','Adım '+(index+1)+' / '+pairFrames+' · Yapay ölçüm')
    by('pairPrev').disabled=index===0
    text('pairNext',index===pairFrames-1?'Başa dön':'Sonraki adım')
    by('scanList').setAttribute('aria-label','Güncel koni işaretleri')
    paint()
  }
  by('pairToggle').onclick=()=>{
    if(!active||current||!exampleMode)return
    if(pairIndex<0)renderPair(0)
    else demo()
  }
  by('pairNext').onclick=()=>{if(pairIndex>=0)renderPair((pairIndex+1)%pairFrames)}
  by('pairPrev').onclick=()=>{
    if(pairIndex<=0)return
    renderPair(pairIndex-1)
    if(pairIndex===0)by('pairNext').focus({preventScroll:true})
  }
  function demo(){
    exampleMode=true
    setPairPanel(false)
    hide('scanExample',false)
    hide('scanRadar',false)
    hide('openExample',true)
    text('autoStart','Kamerayı başlat')
    by('scanList').setAttribute('aria-label','Örnek sahnedeki nesneler')
    const offset=Number(by('scanPosition').value)
    frame=example(original,offset/100)
    const label=offset===0?'0 cm':Math.abs(offset)+' cm '+(offset>0?'sağ':'sol')
    text('scanOffset',label)
    by('scanPosition').setAttribute('aria-valuetext',label)
    text('scanSource','Örnek sahne')
    text('scanTiming','Canlı görüntü kullanılmıyor.')
    paint()
  }
  function blank(){
    by('scanFreeze').disabled=true
    wipe(original)
    display.width=880;display.height=560
    const ctx=display.getContext('2d')
    ctx.fillStyle='#aec9c4'
    ctx.textAlign='center'
    ctx.font='500 30px system-ui'
    ctx.fillText('Yeni kare bekleniyor',440,280)
    frame={objects:[]}
    paint()
  }
  function coneControls(){
    const enabled=by('streetLive').checked
    const supported=['street15','strict15'].includes(by('streetLiveMode').value)
    by('streetLiveMode').disabled=by('confirmObstacles').disabled=!!current||!enabled
    hide('coneTrackOption',!enabled||!supported)
    by('confirmCones').disabled=!!current||!enabled||!supported
    if(!enabled||!supported)by('confirmCones').checked=false
  }
  by('streetLive').onchange=by('streetLiveMode').onchange=coneControls
  by('confirmCones').onchange=()=>{
    if(by('confirmCones').checked)by('confirmObstacles').checked=true
  }
  by('confirmObstacles').onchange=()=>{
    if(!by('confirmObstacles').checked)by('confirmCones').checked=false
  }
  function controls(state){
    turn.reset(state)
    tilt.reset(state)
    loop.reset(state)
    graph.reset(state)
    joint.reset(state)
    uncertainty.reset(state)
    multiview.reset(state)
    structural.reset(state)
    hide('multiviewOption',state)
    hide('structuralOption',state)
    hide('uncertaintyOption',state)
    hide('jointOption',state)
    hide('graphOption',state)
    hide('loopOption',state)
    hide('imuOption',state)
    drift.reset(state)
    walk.reset(state)
    orbit.reset(state)
    hide('autoStart',state)
    hide('autoXR',state)
    hide('autoStop',!state)
    hide('scanFreeze',!state)
    by('scanFreeze').disabled=true
    hide('scanExample',state||!exampleMode)
    hide('scanRadar',!state&&!exampleMode)
    hide('openExample',state||exampleMode)
    hide('scanStream',!state)
    hide('autoConsent',state)
    hide('streetLiveOption',state)
    by('streetLive').disabled=state
    coneControls()
    text('streetLiveStatus','')
  }
  function stop(message='Kamera kapatıldı. Geçici sonuçlar temizlendi.',retryFocus=true){
    cancelTiming()
    clearClip()
    const session=current
    current=null
    if(session){
      clearTimeout(session.timer)
      clearInterval(session.watch)
      stopTracks(session.stream)
      video.pause()
      video.srcObject=null
      session.temporal.reset()
      session.models?.close()
      wipe(session.canvas)
    }
    frame=null
    wipe(original)
    wipe(display)
    by('scanList').replaceChildren()
    by('scanRadar').width=1
    controls(false)
    text('autoStatus',message)
    if(active && !exampleMode){
      text('scanSource','Kamera kapalı')
      text('scanScale','Canlı ölçüm yok.')
      text('scanTiming','Canlı ölçüm yok.')
      text('scanCount','Ölçüm yok')
      by('scanList').setAttribute('aria-label','Kamera kapalı. Canlı ölçüm yok.')
      by('scanImage').width=880
      by('scanImage').height=120
      by('scanRadar').width=by('scanRadar').height=1
      text('autoStart','Kamerayı yeniden dene')
      if(retryFocus&&!document.hidden)by('autoStart').focus({preventScroll:true})
    }
  }
  function failure(session,message){
    if(current===session)stop(message+' Canlı ölçüm yok.')
  }
  function publish(session,items,started){
    if(current!==session)return
    const {canvas}=session
    const age=performance.now()-started
    session.last=performance.now()
    if(!Number.isFinite(age)||age<0||age>2000){
      session.temporal.reset()
      session.shown=undefined
      blank()
      text('autoStatus','Son analiz zamanında tamamlanamadı. Yeni kare bekleniyor.')
      text('scanTiming','İşlem gecikti. Sonuç gösterilmedi.')
      return
    }
    const accepted=session.temporal.update(items,{time:started,width:canvas.width,height:canvas.height})
    const objects=imageResults(accepted.items,canvas.width/canvas.height)
    original.width=canvas.width;original.height=canvas.height
    original.getContext('2d').drawImage(canvas,0,0)
    frame={objects,sample:false}
    session.shown=started
    by('scanFreeze').disabled=false
    text('scanSource','İşlenen kare')
    const {scanned,reason}=session.models.focus??{}
    const zoom=reason==='failed'?' · Ek tarama tamamlanamadı':scanned?' · Koni için yakın tarama':
      reason==='budget'||reason==='none'?' · Yalnız tam kare':''
    text('scanTiming',session.models.name+zoom+(session.coneTrack&&session.models.streetActive?' · 0.16 takip':'')+' · '+Math.round(age)+' ms · Kare '+(++session.count))
    const depth=objects.filter(p=>p.xyz).length
    const waiting=[
      accepted.pending?accepted.pending+' mağaza adayı ikinci kareyi bekliyor.':'',
      accepted.pendingObstacles?accepted.pendingObstacles+' küçük koni veya çöp kutusu adayı '+
        (session.coneTrack?'bu karede gösterilmedi.':'ikinci kareyi bekliyor.'):''
    ].filter(Boolean).join(' ')
    const summary=objects.length?objects.length+' nesne algılandı. '+
      (depth?depth+' göreli konum.':'Derinlik yok. Yalnızca görüntü konumu gösteriliyor.'):
      waiting?'':'Bu karede yeterli skora sahip nesne bulunamadı. Görüş alanında engel olabilir.'
    text('autoStatus',[summary,waiting].filter(Boolean).join(' '))
    paint()
  }
  async function next(session){
    if(current!==session)return
    const start=performance.now()
    try{
      if(video.readyState>=2 && video.videoWidth && video.videoHeight && video.currentTime!==session.videoTime){
        if(video.currentTime<session.videoTime)session.temporal.reset()
        session.videoTime=video.currentTime
        const scale=Math.min(1,640/Math.max(video.videoWidth,video.videoHeight))
        const canvas=session.canvas
        canvas.width=Math.max(1,Math.round(video.videoWidth*scale))
        canvas.height=Math.max(1,Math.round(video.videoHeight*scale))
        canvas.getContext('2d',{willReadFrequently:true}).drawImage(video,0,0,canvas.width,canvas.height)
        const results=await session.models.detect(canvas)
        if(current!==session)return
        publish(session,results,start)
        wipe(canvas)
      }
      if(current===session)session.timer=setTimeout(()=>next(session),Math.max(30,250-performance.now()+start))
    }catch{failure(session,'Görüntü analizi kesildi. Kamera kapatıldı.')}
  }
  async function begin(){
    if(current||!active)return
    cancelTiming()
    clearClip()
    exampleMode=false
    if(!navigator.mediaDevices?.getUserMedia){stop(noCamera+' Canlı ölçüm yok.');return}
    by('scanList').setAttribute('aria-label','Kameranın tanıdığı nesneler')
    const session={canvas:document.createElement('canvas'),count:0,street:by('streetLive').checked,
      streetMode:by('streetLiveMode').value,coneTrack:!by('confirmCones').disabled&&by('confirmCones').checked}
    session.temporal=new StreetTemporal({confirmObstacles:session.street&&by('confirmObstacles').checked,
      confirmCones:session.coneTrack})
    current=session
    controls(true)
    blank()
    by('autoStop').focus({preventScroll:true})
    text('scanSource','Kamera')
    text('scanTiming','Kamera izni bekleniyor.')
    text('autoStatus','Kamera izni bekleniyor. Mikrofon kapalı.')
    try{
      const stream=await navigator.mediaDevices.getUserMedia({audio:false,
        video:{facingMode:{ideal:'environment'},width:{ideal:640},height:{ideal:480}}})
      if(current!==session || document.hidden){stopTracks(stream);failure(session,'Kamera kapatıldı.');return}
      session.stream=stream
      for(const track of stream.getVideoTracks()){
        track.addEventListener('ended',()=>failure(session,'Kamera bağlantısı kesildi.'))
      }
      video.srcObject=stream
      await video.play()
    }catch{failure(session,noCamera);return}
    if(current!==session)return
    text('scanTiming','Model hazırlanıyor.')
    const progress=v=>{if(current===session)text('autoStatus',v)}
    session.models=localModels({relative:true,focus:true,progress,
      street:session.street,streetMode:session.streetMode,coneContext:session.coneTrack,
      streetStatus:value=>{if(current===session)text('streetLiveStatus',value)}})
    try{await session.models.open()}
    catch{failure(session,'Model yüklenemedi. Kamera kapatıldı. Bağlantıyı kontrol et.');return}
    if(current!==session)return
    progress('Görüntüler cihazda analiz ediliyor…')
    session.last=performance.now()
    session.watch=setInterval(()=>{
      if(current!==session)return
      const now=performance.now()
      if(now-session.last>10000){failure(session,'Görüntü güncellenemedi. Kamera kapatıldı.');return}
      if(session.shown!==undefined && now-session.shown>=2000){
        session.shown=undefined
        blank()
        text('scanTiming','Yeni ölçüm bekleniyor.')
        progress('Önceki sonuçlar eskidi.')
      }
    },150)
    next(session)
  }
  by('scanFreeze').onclick=()=>{
    const session=current
    if(!session || session.shown===undefined || !active || original.width<=1)return
    if(performance.now()-session.shown>=2000){
      session.shown=undefined
      blank()
      text('autoStatus','Kare eskidi. Yeni bir sonuç bekle.')
      return
    }
    // Copy only the last published, unannotated pixels. Switching tabs
    // terminates this camera session and discards any in-flight prediction.
    const still=document.createElement('canvas')
    still.width=original.width
    still.height=original.height
    try{
      still.getContext('2d').drawImage(original,0,0)
      inspectFrame(still,session.street,session.streetMode)
    }finally{wipe(still)}
  }
  by('autoStart').onclick=begin
  by('openExample').onclick=()=>{
    if(!active||current)return
    demo()
    text('autoStatus','Örnek sahne gösteriliyor. Kamera kapalı.')
    by('scanPosition').focus({preventScroll:true})
  }
  by('autoStop').onclick=()=>{stop();by('autoStart').focus({preventScroll:true})}
  by('autoXR').onclick=()=>{if(active&&!current){exampleMode=false;stop('AR açılıyor. Canlı kamera ölçümü yok.',false);startXR()}}
  by('scanPosition').oninput=()=>{if(active&&exampleMode&&!current)demo()}
  for(const button of by('scanFilters').children)button.onclick=()=>{
    const layer=Number(button.dataset.layer)
    if(visible.has(layer))visible.delete(layer)
    else visible.add(layer)
    button.setAttribute('aria-pressed',String(visible.has(layer)))
    paint()
  }
  document.addEventListener('visibilitychange',()=>{if(document.hidden){cancelTiming();if(current)stop()}})
  window.addEventListener('pagehide',()=>{cancelTiming();if(current)stop()})
  return {show(value){
    if(value===active)return
    active=value
    if(!active){stop();return}
    if(!exampleMode){stop('Kamera kapalı. Canlı ölçüm yok.');return}
    text('autoStatus','Örnek ölçümler gösteriliyor. Kamera kapalı, model çalışmıyor.')
    demo()
  }}
}
