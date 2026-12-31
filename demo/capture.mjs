import {photoReview} from './photo-review.mjs'
import {numberLayout} from './annotation-layout.mjs'
import {fromDetection} from './space.mjs'
import {loadVision} from './vision.js'
import {localModels} from './live-models.mjs'
import {paintDifference} from './visits.mjs'

export function captureUI(onPoints, onFrameChange){
  const by=id=>document.getElementById(id)
  const status=message=>{by('visionStatus').textContent=message}
  const video=document.querySelector('#cameraView video'), view=by('image')
  const defaultLabel=view.getAttribute('aria-label')
  const raw=document.createElement('canvas')
  const review=photoReview(by('photoReviewBody'))
  const context=view.getContext('2d')
  let stream=null, engine, items=[], generation=0, working=false, ready=false, frameId, nextId=0
  let highlight,streetModels,areas=[]
  function showAreas(focus){
    areas=focus?.areas??[]
    const panel=by('focusAreas')
    panel.open=false
    panel.hidden=!areas.length
    by('focusTitle').textContent='Yakın tarama bölgeleri ('+areas.length+')'
    const descriptions=areas.map(([x,y,s])=>{
      const item=document.createElement('li')
      item.textContent='Merkez soldan %'+Math.round(100*(x+s/2))+', yukarıdan %'+Math.round(100*(y+s/2))+'.'
      return item
    })
    by('focusList').replaceChildren(...descriptions)
  }
  by('focusAreas').ontoggle=()=>overlay()
  function releaseStreet(){
    streetModels?.close()
    streetModels=null
  }
  by('streetPhoto').onchange=by('streetPhotoMode').onchange=()=>{
    releaseStreet()
    showAreas()
    controls()
    overlay()
    by('streetPhotoStatus').textContent=items.some(p=>!p.manual)?'Seçimin bir sonraki analizde uygulanacak.':''
  }
  let selected, visible=new Set([0,1,2])
  function overlay(id=selected,filters=visible){
    selected=id; visible=filters
    view.setAttribute('aria-label',defaultLabel)
    if(!ready)return
    const w=view.width, h=view.height
    context.drawImage(raw,0,0)
    if(areas.length&&by('focusAreas').open){
      context.save()
      context.setLineDash([8,6])
      for(const [x,y,s] of areas){
        for(const [color,width] of [['#071916',5],['#ffffff',2]]){
          context.strokeStyle=color;context.lineWidth=width
          context.strokeRect(x*w,y*h,s*w,s*h)
        }
      }
      context.restore()
      view.setAttribute('aria-label',defaultLabel+' Kesik çizgiler yakın tarama bölgelerini gösteriyor.')
    }
    const size=Math.max(16,w/32)
    context.font='bold '+size+'px system-ui'
    const shown=items.filter(p=>visible.has(p.layer))
    const labels=numberLayout(shown.map(p=>p.box),w,h,size*1.7,size*1.45)
    let index=0
    items.forEach((p,i)=>{
      if(!visible.has(p.layer))return
      const [x,y,width,height]=p.box
      const color=['#9fcaff','#ffd292','#9ff4c9'][p.layer]
      context.lineWidth=p.id===id?5:2
      context.strokeStyle=color
      context.strokeRect(x*w,y*h,width*w,height*h)
      const [l,top]=labels[index++]
      context.fillStyle=color
      context.fillRect(l,top,size*1.7,size*1.45)
      context.fillStyle='#071916'
      context.fillText(String(i+1),l+size*.15,top+size)
    })
    if(highlight && (!highlight.event.after || highlight.event.after.id===id)){
      const {event,alignment}=highlight
      paintDifference(context,event,alignment,w,h)
      const old=event.before?' Kesik daire önceki işareti gösteriyor.':''
      const now=event.after?' Düz daire yeni işareti gösteriyor.':''
      view.setAttribute('aria-label',event.name+'.'+old+now)
    }
    if(!by('annotation').hidden){
      const x=w*by('u').value/100,y=h*by('v').value/100
      for(const [color,thick] of [['black',5],['white',2]]){
        context.beginPath();context.arc(x,y,12,0,2*Math.PI)
        context.strokeStyle=color;context.lineWidth=thick;context.stroke()
      }
    }
  }
  function controls(){
    by('detect').disabled=!ready||working
    by('streetPhoto').disabled=working
    by('streetPhotoMode').disabled=working||!by('streetPhoto').checked
    by('sampleStreet').disabled=working
    by('mark').disabled=!ready
    by('undoMark').disabled=!items.some(p=>p.manual)
    by('freeze').hidden=!stream
    by('discard').hidden=!ready&&!stream
    by('cameraView').hidden=!ready&&!stream
    view.hidden=!ready
    video.hidden=!stream
  }
  function stop(){
    stream?.getTracks().forEach(t=>t.stop())
    stream=null;video.srcObject=null
  }
  function changed(reset=false){
    highlight=null
    onFrameChange(reset)
  }
  function clear(keepReference=false){
    generation++; stop();engine?.clearFrame()
    review.clear()
    releaseStreet()
    showAreas()
    by('streetPhotoStatus').textContent=''
    by('sampleInfo').hidden=true
    ready=false;items=[];raw.width=raw.height=view.width=view.height=1
    by('photo').value='';by('annotation').hidden=true
    by('detect').textContent=engine?'Analiz et':'Modeli yükle ve analiz et'
    by('u').value=by('v').value=50
    by('horizontal').textContent=by('vertical').textContent='50%'
    for(const id of ['u','v'])by(id).setAttribute('aria-valuetext','yüzde 50')
    controls();status('');changed(!keepReference);onPoints([])
  }
  function take(source,w,h){
    if(!w||!h) {status('Kamera henüz hazır değil.');return}
    const factor=Math.min(1,768/Math.max(w,h))
    raw.width=view.width=Math.max(1,Math.round(factor*w))
    raw.height=view.height=Math.max(1,Math.round(factor*h))
    raw.getContext('2d',{willReadFrequently:true}).drawImage(source,0,0,raw.width,raw.height)
    stop();ready=true
    frameId='capture-'+Date.now()+'-'+generation
    status(engine?'Kare hazır.':'Kare hazır. İlk analiz için yaklaşık 60 MB indirme gerekebilir.')
    controls();changed();overlay()
  }
  by('sampleStreet').onclick=async()=>{
    if(working)return
    clear()
    const token=generation
    try{
      const {scene}=await import('./street-sample.mjs')
      if(token!==generation)return
      const image=new Image()
      image.src=scene
      await image.decode()
      if(token!==generation)return
      take(image,image.naturalWidth,image.naturalHeight)
      by('sampleInfo').hidden=false
      status('Yapay örnek hazır. Henüz analiz yapılmadı. İlk analizde model dosyaları indirilir.')
    }catch{if(token===generation)status('Örnek açılamadı. Başka bir görüntü seç.')}
  }
  by('photo').onchange=async event=>{
    const file=event.target.files[0]
    if(!file)return
    clear(true)
    const token=generation
    if(!file.type.startsWith('image/')||file.type.includes('svg')||file.size>20000000){
      status('20 MB altında bir JPG, PNG veya WebP fotoğraf seç.');return
    }
    const url=URL.createObjectURL(file)
    try{
      const image=new Image()
      image.src=url;await image.decode()
      if(token===generation){
        take(image,image.naturalWidth,image.naturalHeight)
        if(ready)review.load(raw)
      }
    }catch{if(token===generation)status('Görüntü açılamadı. Başka bir fotoğraf seç.')}
    finally{URL.revokeObjectURL(url)}
  }
  by('camera').onclick=async()=>{
    clear(true)
    const token=generation
    if(!navigator.mediaDevices?.getUserMedia){status('Kamera için HTTPS veya localhost gerekiyor. Fotoğraf seçebilirsin.');return}
    try{
      const next=await navigator.mediaDevices.getUserMedia({video:{facingMode:{ideal:'environment'}},audio:false})
      if(token!==generation||document.hidden){next.getTracks().forEach(t=>t.stop());return}
      stream=next;video.srcObject=next;controls()
      await video.play()
      if(token===generation)status('Kare alındığında kamera kapanır.')
    }catch{
      if(token===generation){stop();controls();status('Kamera açılamadı. İzni kontrol et veya fotoğraf seç.')}
    }
  }
  by('freeze').onclick=()=>take(video,video.videoWidth,video.videoHeight)
  by('discard').onclick=()=>clear()
  document.addEventListener('visibilitychange',()=>{if(document.hidden&&stream)clear()})
  window.addEventListener('pagehide',()=>clear())
  function point(kind,u,v){
    const obj=fromDetection({label:kind,score:1,box:[u-.02,v-.02,.04,.04],depth:engine?.depthAt(u,v)??null},
      frameId,++nextId,raw.width/raw.height)
    if(obj){obj.manual=true;obj.kind=kind}
    return obj
  }
  by('detect').onclick=async()=>{
    if(working||!ready)return
    const token=generation
    showAreas()
    working=true;by('annotation').hidden=true;controls();changed();overlay()
    try{
      engine??=await loadVision(msg=>{if(token===generation)status(msg)})
      if(token!==generation)return
      status('Bu karede nesneler ve derinlik inceleniyor…')
      if(by('streetPhoto').checked){
        streetModels??=localModels({street:true,streetMode:by('streetPhotoMode').value,photoEngine:engine,
          streetStatus:value=>{if(token===generation)by('streetPhotoStatus').textContent=value}})
        await streetModels.open()
        if(token!==generation)return
      }
      const results=await (streetModels||engine).detect(raw)
      if(token!==generation)return
      review.suggest(results)
      if(streetModels && !streetModels.streetActive)releaseStreet()
      if(streetModels?.focus){
        const focus=streetModels.focus
        showAreas(focus)
        const result=focus.reason==='failed'?'Ek tarama tamamlanamadı.':
          focus.scanned?focus.scanned+' bölge yakından tarandı.':'Ek tarama için bölge seçilmedi.'
        by('streetPhotoStatus').textContent='Deneysel sokak modeli açık. '+result+' Tahminler hatalı olabilir.'
      }
      const marks=items.filter(p=>p.manual)
      for(const p of marks) p.xyz=point(p.kind,p.u,p.v)?.xyz??null
      const detected=results.map(d=>fromDetection(d,frameId,'model-'+(++nextId),raw.width/raw.height)).filter(Boolean)
      // A different detection may occupy the same array index after a retry.
      // Carry a confirmed ID only for the same label and box in this exact image.
      for(const p of detected){
        const prior=items.find(o=>!o.manual && o.name===p.name && o.box.every((n,i)=>n===p.box[i]))
        if(prior){p.id=prior.id;p.layer=prior.layer}
      }
      items=detected.concat(marks)
      onPoints(items)
      by('detect').textContent='Yeniden analiz et'
      status((detected.length?detected.length+' model tahmini. ':'Nesne tespit edilmedi. Elle işaretleyebilirsin. ')+
        (engine.hasDepth && engine.depthAt(.5,.5)!==null?'Konumlar sadece bu karede karşılaştırılabilir.':'Derinlik yok. Yalnızca görüntü konumları gösteriliyor.'))
    }catch{
      if(token===generation)status('Model çalıştırılamadı. İnterneti ve tarayıcı desteğini kontrol et. Elle işaretleme kullanılabilir.')
    }finally{working=false;controls();changed()}
  }
  by('mark').onclick=()=>{
    by('annotation').hidden=!by('annotation').hidden
    overlay()
    if(!by('annotation').hidden)by('kind').focus()
  }
  function position(){
    by('horizontal').textContent=by('u').value+'%'
    by('vertical').textContent=by('v').value+'%'
    for(const id of ['u','v'])by(id).setAttribute('aria-valuetext','yüzde '+by(id).value)
    overlay()
  }
  by('u').oninput=by('v').oninput=position
  view.onclick=e=>{
    if(by('annotation').hidden)return
    const r=view.getBoundingClientRect()
    by('u').value=Math.round(100*(e.clientX-r.left)/r.width)
    by('v').value=Math.round(100*(e.clientY-r.top)/r.height)
    position()
  }
  by('annotation').onsubmit=e=>{
    e.preventDefault()
    if(!ready)return
    const p=point(by('kind').value,by('u').value/100,by('v').value/100)
    if(!p)return
    items.push(p);by('annotation').hidden=true;controls();changed();onPoints(items,p.id)
    status(p.name+' işaretlendi. '+(p.candidate?'Sabit noktaları nesne ayrıntılarında doğrulayabilirsin.':''))
  }
  by('undoMark').onclick=()=>{
    const index=items.findLastIndex(p=>p.manual)
    if(index<0)return
    const [removed]=items.splice(index,1)
    controls();changed();onPoints(items)
    status(removed.name+' işareti geri alındı. Kaydettiğin duraklara dokunulmadı.')
    if(by('undoMark').disabled)by('kind').focus()
  }
  function current(){
    return {id:ready?frameId:null,items,busy:working,
      read:()=>raw.getContext('2d').getImageData(0,0,raw.width,raw.height)}
  }
  function inspect(event,alignment){
    highlight=event?{event,alignment}:null
    if(event)by('annotation').hidden=true
    overlay()
  }
  function fromScan(canvas,street,streetMode){
    clear()
    by('streetPhoto').checked=street
    if(street)by('streetPhotoMode').value=streetMode
    take(canvas,canvas.width,canvas.height)
    status('Kamera kapatıldı. Son işlenen kare hazır. '+(street?
      'Seçtiğin sokak modeliyle incelemek için analizi başlat.':'İstersen deneysel sokak modelini seçip analizi başlat.'))
    by('detect').focus()
  }
  return {clear,overlay,current,inspect,fromScan}
}
