import {completePhotoScan,openMobile} from './mobile-options.mjs'
import {reserveModelSlot} from './model-slot.mjs'

// A voluntary check on the user's own device, with a built-in synthetic image.
// No camera, depth, base detector, tracking, network telemetry or stored results.
async function prepare(){
  const {scene}=await import('./street-sample.mjs')
  const img=new Image()
  img.src=scene
  await img.decode()
  const canvas=document.createElement('canvas')
  const scale=Math.min(1,640/Math.max(img.naturalWidth,img.naturalHeight))
  canvas.width=Math.max(1,Math.round(img.naturalWidth*scale))
  canvas.height=Math.max(1,Math.round(img.naturalHeight*scale))
  canvas.getContext('2d').drawImage(img,0,0,canvas.width,canvas.height)
  return canvas
}
export function mobileTiming(button,status,{source=prepare,open=openMobile,clock=()=>performance.now(),
    mode=()=> 'mobile',measured=()=>{},pause=()=>new Promise(resolve=>setTimeout(resolve,0)),reset=()=>{},onSample=()=>{}}={}){
  let active
  function cancel(){
    const previous=active
    if(!previous)return
    active=null
    previous.model?.cancel?.()
    button.disabled=false
    status.textContent='Ölçüm durduruldu.'
  }
  button.onclick=async()=>{
    if(active)return
    const run={mode:mode()}
    active=run
    button.disabled=true
    reset()
    status.textContent='Örnek görüntü ve mobil model yükleniyor…'
    let result
    try{
      run.canvas=await source()
      if(active!==run)return
      run.slot=reserveModelSlot()
      if(run.slot.ready)await run.slot.ready
      if(active!==run)return
      run.model=await open(run.mode)
      if(active!==run)return
      status.textContent='Örnek görüntü işleniyor…'
      const options=['cones','adaptive'].includes(run.mode)?{photo:true}:{}
      await run.model.detect(run.canvas,options)
      const times=[]
      let predictions,scanned=0
      for(let i=0;i<10;i++){
        if(active!==run)return
        await pause()
        if(active!==run)return
        const start=clock()
        predictions=await run.model.detect(run.canvas,options)
        times.push(clock()-start)
        const info=run.model.lastFocus
        if(!completePhotoScan(run.mode,info))throw Error('Eksik yakın tarama')
        if(run.mode==='adaptive')scanned+=info.scanned
      }
      if(!times.every(t=>Number.isFinite(t)&&t>=0))throw Error('Zaman ölçülemedi.')
      if(active!==run)return
      times.sort((a,b)=>a-b)
      const ms=Math.round((times[4]+times[5])/2)
      const name=run.mode==='adaptive'?'Mobil 0.12':run.mode==='cones'?'Mobil 0.11':run.mode==='compact'?'Mobil 0.10':'AtlasSense Mobil 0.9'
      result=name+' · 10 denemede ortanca süre '+ms+' ms. En yavaş deneme '+Math.round(times[9])+' ms.'
      if(run.mode==='adaptive')result+=' 10 denemenin '+scanned+' tanesinde yakın tarama yapıldı.'
      measured(run.mode,name,ms)
      // Rendering happens outside of the timing interval. Use only the last
      // result, never the sum of ten repetitions of the same scene.
      try{onSample(run.canvas,predictions)}catch{result+=' Örnek karşılaştırması açılamadı.'}
    }catch{
      result='Ölçüm yapılamadı. Bağlantıyı ve tarayıcı desteğini kontrol et.'
    }finally{
      if(run.canvas)run.canvas.width=run.canvas.height=1
      await Promise.allSettled([Promise.resolve().then(()=>run.model?.dispose())])
      run.slot?.release()
      if(active===run){
        active=null
        status.textContent=result
        button.disabled=false
      }
    }
  }
  return cancel
}
