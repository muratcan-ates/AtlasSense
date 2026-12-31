import {loadDetector} from './live-detector.mjs'
import {loadRelativeDepth,loadVision} from './vision.js'

// A model belongs to one camera session. Closing during a download or a
// prediction must never update the next session or dispose a model mid-read.
export function localModels({relative=false,progress=()=>{},load=loadDetector,
    backup=loadVision,depthLoader=loadRelativeDepth}={}){
  let detector,depth,opening,depthOpening,active,closing,closed=false
  const report=value=>{if(!closed)progress(value)}
  async function prepare(){
    try{detector=await load(report)}
    catch{
      if(closed)return
      report('Hızlı model yüklenemedi. YOLOS Tiny deneniyor…')
      detector=await backup(report,{detectorOnly:true})
    }
    // Ordinary RGB can already return boxes while the larger depth model loads.
    if(!closed && relative)depthOpening=prepareDepth()
  }
  async function prepareDepth(){
    try{depth=await depthLoader(report)}
    catch{report('Derinlik kullanılamıyor. Algılama 2B olarak sürecek.')}
  }
  async function infer(canvas){
    // The detector must consume the input synchronously. The ordinary-camera
    // loop also keeps its canvas unchanged through relative depth estimation.
    const found=await detector.detect(canvas)
    if(closed)return []
    if(!depth || !found.length)return found
    try{return await depth.attach(canvas,found)}
    catch{
      const failed=depth
      depth=null
      await failed.dispose()
      report('Derinlik kesildi. Yalnızca karedeki nesneler gösteriliyor.')
      return found
    }
  }
  return {
    get name(){return detector?.name||''},
    open(){
      if(closed)throw new Error('Oturum kapalı.')
      return opening??=prepare()
    },
    async detect(canvas){
      if(closed||!detector||active)throw new Error('Model hazır değil.')
      active=infer(canvas)
      try{return await active}finally{active=null}
    },
    close(){
      closed=true
      return closing??=(async()=>{
        await Promise.allSettled([opening,depthOpening,active])
        await Promise.allSettled([detector,depth].map(async m=>m?.dispose()))
        detector=depth=null
      })()
    }
  }
}
