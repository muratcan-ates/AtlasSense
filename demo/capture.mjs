import {fromDetection} from './space.mjs'
import {loadVision} from './vision.js'

export function captureUI(onPoints){
  const by=id=>document.getElementById(id)
  const status=message=>{by('visionStatus').textContent=message}
  const video=document.querySelector('video'), view=by('image')
  const raw=document.createElement('canvas')
  const context=view.getContext('2d')
  let stream=null, engine, items=[], generation=0, working=false, ready=false, frameId, nextId=0
  let selected, visible=new Set([0,1,2])
  function overlay(id=selected,filters=visible){
    selected=id; visible=filters
    if(!ready)return
    const w=view.width, h=view.height
    context.drawImage(raw,0,0)
    const size=Math.max(16,w/32)
    context.font='bold '+size+'px system-ui'
    items.forEach((p,i)=>{
      if(!visible.has(p.layer))return
      const [x,y,width,height]=p.box
      const color=['#9fcaff','#ffd292','#9ff4c9'][p.layer]
      context.lineWidth=p.id===id?5:2
      context.strokeStyle=color
      context.strokeRect(x*w,y*h,width*w,height*h)
      const l=Math.min(w-size*1.7,x*w), top=Math.min(h-size*1.45,y*h)
      context.fillStyle=color
      context.fillRect(l,top,size*1.7,size*1.45)
      context.fillStyle='#071916'
      context.fillText(String(i+1),l+size*.15,top+size)
    })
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
    by('mark').disabled=!ready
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
  function clear(){
    generation++; stop();engine?.clearFrame()
    ready=false;items=[];raw.width=raw.height=view.width=view.height=1
    by('photo').value='';by('annotation').hidden=true
    by('detect').textContent=engine?'Analiz et':'Modeli yükle ve analiz et'
    by('u').value=by('v').value=50
    by('horizontal').textContent=by('vertical').textContent='50%'
    controls();status('');onPoints([])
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
    controls();overlay()
  }
  by('photo').onchange=async event=>{
    const file=event.target.files[0]
    if(!file)return
    clear()
    const token=generation
    if(!file.type.startsWith('image/')||file.type.includes('svg')||file.size>20000000){
      status('20 MB altında bir JPG, PNG veya WebP fotoğraf seç.');return
    }
    const url=URL.createObjectURL(file)
    try{
      const image=new Image()
      image.src=url;await image.decode()
      if(token===generation)take(image,image.naturalWidth,image.naturalHeight)
    }catch{if(token===generation)status('Görüntü açılamadı. Başka bir fotoğraf seç.')}
    finally{URL.revokeObjectURL(url)}
  }
  by('camera').onclick=async()=>{
    clear()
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
  by('discard').onclick=clear
  document.addEventListener('visibilitychange',()=>{if(document.hidden&&stream)clear()})
  window.addEventListener('pagehide',()=>{if(ready||stream)clear()})
  function point(kind,u,v){
    const obj=fromDetection({label:kind,score:1,box:[u-.02,v-.02,.04,.04],depth:engine?.depthAt(u,v)??null},
      frameId,++nextId,raw.width/raw.height)
    if(obj){obj.manual=true;obj.kind=kind}
    return obj
  }
  by('detect').onclick=async()=>{
    if(working||!ready)return
    const token=generation
    working=true;by('annotation').hidden=true;controls();overlay()
    try{
      engine??=await loadVision(msg=>{if(token===generation)status(msg)})
      if(token!==generation)return
      status('Bu karede nesneler ve derinlik inceleniyor…')
      const results=await engine.detect(raw)
      if(token!==generation)return
      const marks=items.filter(p=>p.manual)
      for(const p of marks) p.xyz=point(p.kind,p.u,p.v)?.xyz??null
      const detected=results.map((d,i)=>fromDetection(d,frameId,'model-'+i,raw.width/raw.height)).filter(Boolean)
      items=detected.concat(marks)
      onPoints(items)
      by('detect').textContent='Yeniden analiz et'
      status((detected.length?detected.length+' model tahmini. ':'Nesne tespit edilmedi. Elle işaretleyebilirsin. ')+
        (engine.hasDepth && engine.depthAt(.5,.5)!==null?'Konumlar sadece bu karede karşılaştırılabilir.':'Derinlik yok. Yalnızca görüntü konumları gösteriliyor.'))
    }catch{
      if(token===generation)status('Model çalıştırılamadı. İnterneti ve tarayıcı desteğini kontrol et. Elle işaretleme kullanılabilir.')
    }finally{working=false;controls()}
  }
  by('mark').onclick=()=>{
    by('annotation').hidden=!by('annotation').hidden
    overlay()
    if(!by('annotation').hidden)by('kind').focus()
  }
  function position(){
    by('horizontal').textContent=by('u').value+'%'
    by('vertical').textContent=by('v').value+'%'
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
    items.push(p);by('annotation').hidden=true;onPoints(items,p.id)
    status(p.name+' işaretlendi. '+(p.candidate?'Sabit noktaları nesne ayrıntılarında doğrulayabilirsin.':''))
  }
  return {clear,overlay}
}
