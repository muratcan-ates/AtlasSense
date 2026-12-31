import {openMobile,usesMobileFocus} from './mobile-options.mjs'
import {loadDetector} from './live-detector.mjs'
import {loadRelativeDepth,loadVision} from './vision.js'

// Keep the optional code and its weights off the default camera path.
async function loadStreet(progress,mode){
  if(mode!=='detail')return openMobile(mode,progress)
  const {loadStreetDetector}=await import('./street-detector.mjs')
  return loadStreetDetector(progress)
}

const disposeModels=(...models)=>Promise.allSettled(models.map(async m=>m?.dispose()))
const predict=async (model,canvas,options)=>model.detect(canvas,options)

// Both live renderers cap their lists at 20. Scores from different detectors
// are not calibrated against each other. Split a crowded frame fairly, with
// unused slots going to the other detector. The photo list is uncapped.
function mergeLive(base,extra,mode){
  if(base.length+extra.length<=20)return base.concat(extra)
  const ranked=items=>items.filter(d=>d.score>=.6).sort((a,b)=>b.score-a.score)
  const main=ranked(base),street=[],secondary=[]
  // Both v0.15 profiles reserve scores below .66 for new cone proposals.
  // Do not use these to shrink either detector's share of existing slots.
  const verified=mode==='street15'||mode==='strict15'
  for(const item of ranked(extra)){
    if(verified&&item.label==='traffic cone'&&item.score<.66)secondary.push(item)
    else street.push(item)
  }
  const limit=Math.min(main.length,Math.max(10,20-street.length))
  const retained=main.slice(0,limit).concat(street.slice(0,20-limit))
  return retained.concat(secondary.slice(0,20-retained.length))
}

// A model belongs to one camera session. Closing during a download or a
// prediction must never update the next session or dispose a model mid-read.
// A photo session borrows the existing YOLOS/depth engine from captureUI.
export function localModels({relative=false,progress=()=>{},load=loadDetector,
    backup=loadVision,depthLoader=loadRelativeDepth,street=false,streetMode='detail',coneContext=false,streetLoader=loadStreet,focus=false,
    streetStatus=progress,photoEngine}={}){
  let detector,depth,extension,opening,depthOpening,active,closing,ready=false,closed=false
  const report=value=>{if(!closed)progress(value)}
  const streetReport=value=>{if(!closed)streetStatus(value)}
  async function prepare(){
    try{detector=photoEngine||await load(report)}
    catch{
      if(closed)return
      report('Hızlı model yüklenemedi. YOLOS Tiny deneniyor…')
      detector=await backup(report,{detectorOnly:true})
    }
    if(!closed && street){
      try{
        streetReport('Deneysel sokak modeli yükleniyor…')
        extension=await streetLoader(streetReport,streetMode)
        streetReport('Deneysel sokak modeli açık. Tahminler hatalı olabilir.')
      }catch{streetReport('Deneysel sokak modeli yüklenemedi. Temel modelle devam ediliyor.')}
    }
    // Ordinary RGB can already return boxes while the larger depth model loads.
    if(!closed && relative)depthOpening=prepareDepth()
    ready=!closed
  }
  async function prepareDepth(){
    try{depth=await depthLoader(report)}
    catch{report('Derinlik kullanılamıyor. Algılama 2B olarak sürecek.')}
  }
  async function infer(canvas){
    // Both detectors snapshot the same XR canvas before the first yield. Even
    // if the primary fails, don't dispose its partner mid-prediction.
    const options={photo:Boolean(photoEngine),focus:focus&&relative&&(streetMode==='detail'||usesMobileFocus(streetMode)),started:performance.now()}
    if(coneContext)options.coneContext=true
    const [base,extra]=await Promise.allSettled([
      predict(detector,canvas),extension?predict(extension,canvas,options):[]
    ])
    if(closed)return []
    if(extra.status==='rejected' || !Array.isArray(extra.value)){
      const failed=extension
      extension=null
      streetReport('Deneysel sokak modeli durdu. Temel modelle devam ediliyor.')
      await disposeModels(failed)
      if(closed)return []
    }
    if(base.status==='rejected')throw base.reason
    const added=extension?extra.value:[]
    if(photoEngine)return base.value.concat(added.map(d=>{
      const [x,y,w,h]=d.box
      return {...d,depth:photoEngine.depthAt(x+w/2,y+h/2)}
    }))
    const found=added.length?mergeLive(base.value,added,streetMode):base.value
    if(!depth || !found.length)return found
    try{return await depth.attach(canvas,found)}
    catch{
      const failed=depth
      depth=null
      await disposeModels(failed)
      report('Derinlik kesildi. Yalnızca karedeki nesneler gösteriliyor.')
      return found
    }
  }
  return {
    get name(){return [detector?.name,extension?.name].filter(Boolean).join(' + ')},
    get focus(){return extension?.lastFocus},
    get streetActive(){return !closed && Boolean(extension)},
    open(){
      if(closed)throw new Error('Oturum kapalı.')
      return opening??=prepare()
    },
    async detect(canvas){
      if(closed||!ready||active)throw new Error('Model hazır değil.')
      active=infer(canvas)
      try{
        const found=await active
        return closed?[]:found
      }finally{active=null}
    },
    close(){
      closed=true
      return closing??=(async()=>{
        // Stop pending photo crops without releasing an in-flight encoder.
        extension?.cancel?.()
        await Promise.allSettled([opening,depthOpening,active])
        await disposeModels(photoEngine?null:detector,depth,extension)
        detector=depth=extension=null
      })()
    }
  }
}
