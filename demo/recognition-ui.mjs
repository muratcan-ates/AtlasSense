import {localModels} from './live-models.mjs'
import {imageResults} from './live-pipeline.mjs'
import {drawScan,example} from './scan-render.mjs'

const by=id=>document.getElementById(id)
const text=(id,v)=>{const el=by(id);if(el.textContent!==v)el.textContent=v}
const hide=(id,hidden)=>{by(id).hidden=hidden}
const stopTracks=stream=>stream?.getTracks().forEach(t=>t.stop())
const wipe=canvas=>{canvas.width=canvas.height=1}
const noCamera='Kamera açılamadı. HTTPS veya localhost üzerinden açıp izni kontrol et.'

export function recognitionUI(startXR){
  const video=by('liveFeed')
  const display=by('scanImage'),original=document.createElement('canvas')
  const visible=new Set([0,1,2])
  let active=false,current,frame
  function paint(){
    if(!active||!frame)return
    drawScan(display,original,by('scanRadar'),by('scanList'),frame,visible)
    text('scanCount',frame.objects.filter(p=>visible.has(p.layer)).length+' / '+frame.objects.length+' görünür')
    text('scanScale',frame.sample?'Merkez telefon · Örnek ölçüm':
      frame.objects.some(p=>p.xyz)?'Göreli derinlik · Ölçeksiz':'Konum için derinlik bekleniyor')
  }
  function demo(){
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
  function controls(state){
    hide('autoStart',state)
    hide('autoXR',state)
    hide('autoStop',!state)
    hide('scanExample',state)
    hide('scanStream',!state)
    hide('autoConsent',state)
    hide('streetLiveOption',state)
    text('streetLiveStatus','')
  }
  function stop(message='Kamera kapatıldı. Geçici sonuçlar temizlendi.'){
    const session=current
    current=null
    if(session){
      clearTimeout(session.timer)
      clearInterval(session.watch)
      stopTracks(session.stream)
      video.pause()
      video.srcObject=null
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
    if(active)demo()
  }
  function failure(session,message){
    if(current===session)stop(message)
  }
  function publish(session,items,started){
    if(current!==session)return
    const {canvas}=session
    const age=performance.now()-started
    session.last=performance.now()
    if(age>2000){
      blank()
      text('scanTiming','İşlem gecikti. Sonuç gösterilmedi.')
      return
    }
    const objects=imageResults(items,canvas.width/canvas.height)
    original.width=canvas.width;original.height=canvas.height
    original.getContext('2d').drawImage(canvas,0,0)
    frame={objects,sample:false}
    session.shown=started
    text('scanSource','İşlenen kare')
    text('scanTiming',session.models.name+' · '+Math.round(age)+' ms · Kare '+(++session.count))
    const depth=objects.filter(p=>p.xyz).length
    text('autoStatus',objects.length?objects.length+' nesne algılandı. '+
      (depth?depth+' göreli konum.':'Derinlik yok. Yalnızca görüntü konumu gösteriliyor.'):
      'Bu karede yeterli skora sahip nesne bulunamadı. Görüş alanında engel olabilir.')
    paint()
  }
  async function next(session){
    if(current!==session)return
    const start=performance.now()
    try{
      if(video.readyState>=2 && video.videoWidth && video.videoHeight && video.currentTime!==session.videoTime){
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
    if(!navigator.mediaDevices?.getUserMedia){text('autoStatus',noCamera);return}
    const session={canvas:document.createElement('canvas'),count:0,street:by('streetLive').checked}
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
    session.models=localModels({relative:true,progress,street:session.street,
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
  by('autoStart').onclick=begin
  by('autoStop').onclick=()=>{stop();by('autoStart').focus({preventScroll:true})}
  by('autoXR').onclick=()=>{if(active&&!current)startXR()}
  by('scanPosition').oninput=()=>{if(active&&!current)demo()}
  for(const button of by('scanFilters').children)button.onclick=()=>{
    const layer=Number(button.dataset.layer)
    if(visible.has(layer))visible.delete(layer)
    else visible.add(layer)
    button.setAttribute('aria-pressed',String(visible.has(layer)))
    paint()
  }
  document.addEventListener('visibilitychange',()=>{if(document.hidden&&current)stop()})
  window.addEventListener('pagehide',()=>{if(current)stop()})
  return {show(value){
    if(value===active)return
    active=value
    if(!active){stop();return}
    text('autoStatus','Örnek ölçümler gösteriliyor. Kamera kapalı, model çalışmıyor.')
    demo()
  }}
}
