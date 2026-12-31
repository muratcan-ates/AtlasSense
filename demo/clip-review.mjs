import {numberLayout} from './annotation-layout.mjs'
import {reserveModelSlot} from './model-slot.mjs'
import {completePhotoScan,openMobile} from './mobile-options.mjs'
import {StreetTemporal} from './street-temporal.mjs'

const wipe=canvas=>{canvas.width=canvas.height=1}
const discard=frames=>{for(const frame of frames)wipe(frame.canvas)}
const invalid='Video okunamadı. Tarayıcının açabildiği bir MP4 veya WebM seç.'
class ClipError extends Error{}

export function sampleTimes(duration){
  if(!Number.isFinite(duration)||duration<=.5)throw new ClipError('Yarım saniyeden uzun bir video seç.')
  const times=[]
  for(let ms=0;ms<8000&&ms<duration*1000;ms+=500)times.push(ms)
  return times
}

function check(signal){
  if(signal.aborted)throw new ClipError('İnceleme durduruldu.')
}

// Seek a paused, muted local video. Never start playback. Remove all listeners
// before clearing the element so late media events cannot resume an old run.
function waitFor(video,event,signal,start){
  check(signal)
  return new Promise((resolve,reject)=>{
    const timer=setTimeout(fail,15000)
    function finish(){
      clearTimeout(timer)
      signal.removeEventListener('abort',fail)
      video.removeEventListener(event,done)
      video.removeEventListener('error',fail)
    }
    function fail(){finish();reject(new ClipError(invalid))}
    function done(){finish();resolve()}
    video.addEventListener(event,done)
    video.addEventListener('error',fail)
    signal.addEventListener('abort',fail)
    try{start()}catch{fail()}
  })
}

async function openClip(file,signal){
  if(file?.type&&!['video/mp4','video/webm'].includes(file.type))throw new ClipError(invalid)
  if(!file?.size||file.size>64*1024*1024)throw new ClipError('En fazla 64 MiB boyutunda bir video seç.')
  const head=new Uint8Array(await file.slice(0,12).arrayBuffer())
  check(signal)
  // Do not pass playlists, remote URLs or arbitrary text to a media loader.
  const isWebm=[0x1a,0x45,0xdf,0xa3].every((v,i)=>head[i]===v)
  if(!isWebm&&String.fromCharCode(...head.slice(4,8))!=='ftyp')throw new ClipError(invalid)
  const video=document.createElement('video')
  video.muted=video.defaultMuted=true
  video.playsInline=true
  video.preload='auto'
  const url=URL.createObjectURL(file)
  let closed=false
  function close(){
    if(closed)return
    closed=true
    signal.removeEventListener('abort',close)
    URL.revokeObjectURL(url)
    video.removeAttribute('src')
    video.load()
  }
  signal.addEventListener('abort',close)
  try{
    await waitFor(video,'loadeddata',signal,()=>{video.src=url})
    check(signal)
    const times=sampleTimes(video.duration)
    return {close,times,async frame(ms){
      check(signal)
      if(ms||video.currentTime!==0)await waitFor(video,'seeked',signal,()=>{video.currentTime=ms/1000})
      check(signal)
      const {videoWidth:w,videoHeight:h}=video
      if(!w||!h||video.readyState<2||Math.abs(video.currentTime-ms/1000)>.1)throw new ClipError(invalid)
      const canvas=document.createElement('canvas')
      const scale=Math.min(1,640/Math.max(w,h))
      canvas.width=Math.max(1,Math.round(w*scale))
      canvas.height=Math.max(1,Math.round(h*scale))
      try{
        canvas.getContext('2d',{willReadFrequently:true}).drawImage(video,0,0,canvas.width,canvas.height)
        return canvas
      }catch{
        wipe(canvas)
        throw new ClipError(invalid)
      }
    }}
  }catch(error){
    close()
    throw error
  }
}

// Reuse the exact same detector outputs for both temporal policies, once per
// sampled time. Do not infer identities or treat any of these boxes as labels.
export async function inspectClip(file,signal,{load=openMobile,read=openClip,progress=()=>{}}={}){
  check(signal)
  const source=await read(file,signal)
  const frames=[]
  let model,slot
  const cancel=()=>{
    model?.cancel?.()
    discard(frames)
  }
  signal.addEventListener('abort',cancel)
  try{
    check(signal)
    slot=reserveModelSlot()
    if(slot.ready)await slot.ready
    check(signal)
    model=await load('street15')
    check(signal)
    const repeat=new StreetTemporal({confirmObstacles:true})
    const follow=new StreetTemporal({confirmObstacles:true,confirmCones:true})
    for(const time of source.times){
      progress(frames.length+1,source.times.length)
      const canvas=await source.frame(time)
      const frame={canvas,time}
      frames.push(frame)
      check(signal)
      const items=await model.detect(canvas,{photo:true,coneContext:true})
      check(signal)
      if(!completePhotoScan('street15',model.lastFocus))throw new ClipError('Yakın tarama tamamlanamadı. Yeniden dene.')
      const size={time,width:canvas.width,height:canvas.height}
      const cones=items.filter(d=>d.label==='traffic cone')
      const previous=repeat.update(cones,size).items
      const shown=follow.update(cones,size).items
      frame.boxes=cones.map(item=>({box:item.box.slice(),shown:shown.includes(item)}))
      frame.raw=cones.length
      frame.repeat=previous.length
      frame.follow=shown.length
    }
    return frames
  }catch(error){
    discard(frames)
    throw error
  }finally{
    try{
      source.close()
    }finally{
      try{await model?.dispose()}catch{ /* Session is no longer usable. */ }
      signal.removeEventListener('abort',cancel)
      slot?.release()
    }
  }
}

const seconds=time=>String(time/1000).replace('.',',')+' sn'
function counts({raw,repeat,follow}){
  return '0.15 ham '+raw+' · 0.15 tekrar '+repeat+' · 0.16 takip '+follow
}

function draw(image,list,{canvas,boxes}){
  const w=image.width=canvas.width,h=image.height=canvas.height
  const ctx=image.getContext('2d')
  ctx.drawImage(canvas,0,0)
  const size=Math.max(14,Math.round(w/30))
  ctx.font='bold '+size+'px system-ui'
  ctx.textAlign='center'
  ctx.textBaseline='middle'
  const labels=numberLayout(boxes.map(b=>b.box),w,h,size*1.6,size*1.3)
  const entries=boxes.map(({box:[x,y,dx,dy],shown},i)=>{
    const color=shown?'#9ff4c9':'#ffd292'
    ctx.setLineDash(shown?[]:[5,4])
    for(const [stroke,thickness] of [['#071916',5],[color,2]]){
      ctx.strokeStyle=stroke
      ctx.lineWidth=thickness
      ctx.strokeRect(x*w,y*h,dx*w,dy*h)
    }
    const [u,v,width,height]=labels[i]
    ctx.fillStyle=color
    ctx.fillRect(u,v,width,height)
    ctx.fillStyle='#071916'
    ctx.fillText(String(i+1),u+width/2,v+height/2)
    const li=document.createElement('li')
    li.textContent=(i+1)+'. Soldan %'+Math.round((x+dx/2)*100)+', yukarıdan %'+
      Math.round((y+dy/2)*100)+'. 0.16’da '+(shown?'gösterildi.':'gösterilmedi.')
    return li
  })
  list.replaceChildren(...entries)
}

export function clipReview(){
  const by=id=>document.getElementById('clip'+id)
  const input=by('File'),start=by('Start'),remove=by('Clear'),panel=by('Review')
  const step=by('Frame'),back=by('Back'),next=by('Next'),image=by('Image')
  const status=message=>{by('Status').textContent=message}
  let active,frames=[]
  function clearResults(){
    discard(frames)
    frames=[]
    wipe(image)
    step.replaceChildren()
    by('Boxes').replaceChildren()
    by('Results').hidden=true
    by('Counts').textContent=by('Summary').textContent=''
  }
  function controls(){
    start.disabled=!!active||!input.files.length
    remove.hidden=!input.files.length
    remove.textContent=active?'İptal et ve temizle':'Videoyu temizle'
  }
  function clear(keepFile=false){
    active?.abort()
    active=null
    clearResults()
    if(!keepFile)input.value=''
    controls()
    status(input.files.length?'Video seçildi. Karşılaştırma başlatılabilir.':'')
  }
  function show(index){
    if(!frames[index])return
    const frame=frames[index]
    step.selectedIndex=index
    back.disabled=index===0
    next.disabled=index===frames.length-1
    by('Counts').textContent=(index+1)+'. kare · '+seconds(frame.time)+' · '+counts(frame)+'.'
    draw(image,by('Boxes'),frame)
  }
  input.onchange=()=>clear(true)
  step.onchange=()=>show(step.selectedIndex)
  back.onclick=()=>{
    show(step.selectedIndex-1)
    if(back.disabled)next.focus()
  }
  next.onclick=()=>{
    show(step.selectedIndex+1)
    if(next.disabled)back.focus()
  }
  remove.onclick=()=>{
    clear()
    status('Video ve sonuçlar temizlendi.')
    input.focus()
  }
  start.onclick=async()=>{
    if(active||!input.files.length||!panel.open||document.hidden)return
    clearResults()
    const job=active=new AbortController()
    controls()
    remove.focus()
    status('Video ve mobil model hazırlanıyor…')
    try{
      // Avoid a burst of live-region announcements on fast devices.
      let lastAnnouncement=performance.now()
      const samples=await inspectClip(input.files[0],job.signal,{progress:(i,n)=>{
        const now=performance.now()
        if(active!==job||now-lastAnnouncement<1500)return
        status('Kareler inceleniyor. '+i+' / '+n)
        lastAnnouncement=now
      }})
      if(active!==job){discard(samples);return}
      frames=samples
      const total={raw:0,repeat:0,follow:0}
      frames.forEach((frame,i)=>{
        for(const key of Object.keys(total))total[key]+=frame[key]
        step.add(new Option((i+1)+'. kare · '+seconds(frame.time),String(i)))
      })
      by('Summary').textContent=frames.length+' karede toplam koni işaretleri · '+counts(total)+'.'
      by('Results').hidden=false
      show(0)
      status('Karşılaştırma tamamlandı. Kareleri tek tek inceleyebilirsin.')
      if(document.activeElement===remove){
        by('Summary').tabIndex=-1
        by('Summary').focus()
      }
    }catch(error){
      if(active!==job)return
      clearResults()
      status(error instanceof ClipError?error.message:'İnceleme tamamlanamadı. Bağlantını ve tarayıcı desteğini kontrol et.')
    }finally{
      if(active===job){active=null;controls()}
    }
  }
  panel.ontoggle=()=>{if(!panel.open)clear()}
  document.addEventListener('visibilitychange',()=>{if(document.hidden)clear()})
  window.addEventListener('pagehide',()=>clear())
  return ()=>clear()
}
