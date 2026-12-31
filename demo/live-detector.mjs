// Load only on user action. No network calls are needed to process a frame.
// Both MediaPipe Tasks Vision and this version of EfficientDet-Lite0 use Apache-2.0.
// Recheck outbound requests on upgrades. Version 1.5.0 logged task usage on close.
const assets = {
  base:'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.35',
  model:'https://storage.googleapis.com/mediapipe-models/object_detector/efficientdet_lite0/int8/1/efficientdet_lite0.tflite'
}
const name='EfficientDet-Lite0'
const minimum=.5
const maxResults=20

function overlap([x,y,w,h],[a,b,c,d]){
  const area=Math.max(0,Math.min(x+w,a+c)-Math.max(x,a))*
             Math.max(0,Math.min(y+h,b+d)-Math.max(y,b))
  return area/(w*h+c*d-area)
}

// MediaPipe gives pixel coordinates in the source canvas, not the network input.
export function normalizeResults(detections,width,height){
  if(!Array.isArray(detections) || ![width,height].every(n=>Number.isInteger(n)&&n>0))return []
  const candidates=[]
  for(const item of detections){
    const category=item?.categories?.[0], box=item?.boundingBox
    if(typeof category?.categoryName!=='string' || !box)continue
    const label=category.categoryName.trim().toLowerCase(),score=category.score
    if(!label || label==='???' || label==='n/a' || !Number.isFinite(score) || score<minimum || score>1)continue
    const {originX:x,originY:y,width:w,height:h}=box
    if(![x,y,w,h].every(Number.isFinite) || w<=0 || h<=0)continue
    const left=Math.max(x,0),top=Math.max(y,0),right=Math.min(x+w,width),bottom=Math.min(y+h,height)
    if(right<=left || bottom<=top)continue
    candidates.push({label,score,box:[left/width,top/height,(right-left)/width,(bottom-top)/height]})
  }
  const kept=[]
  for(const result of candidates.sort((a,b)=>b.score-a.score)){
    if(!kept.some(d=>d.label===result.label && overlap(d.box,result.box)>.6))kept.push(result)
    if(kept.length>=maxResults)break
  }
  return kept
}

// This function is also used as a classic worker entry point. All dependencies
// are parameters or browser APIs to support a self-contained HTML bundle.
async function createTask({base,model},scoreThreshold,maxResults){
  const {FilesetResolver,ObjectDetector}=await import(base+'/vision_bundle.mjs')
  const wasm=await FilesetResolver.forVisionTasks(base+'/wasm')
  return ObjectDetector.createFromOptions(wasm,{
    baseOptions:{modelAssetPath:model,delegate:'CPU'},
    runningMode:'IMAGE',scoreThreshold,maxResults
  })
}

function runWorker(init){
  let detector
  self.onmessage=async ({data})=>{
    try{
      if(data.init){
        detector=await init(...data.init)
        self.postMessage({ready:true})
      }else{
        self.postMessage({detections:detector.detect(data.frame).detections})
      }
    }catch{
      self.postMessage({failed:true})
    }finally{
      data.frame?.close()
    }
  }
}

function workerEngine(){
  const code='('+runWorker.toString()+')('+createTask.toString()+')'
  const url=URL.createObjectURL(new Blob([code],{type:'text/javascript'}))
  let worker,pending,closed=false
  try{worker=new Worker(url)}finally{URL.revokeObjectURL(url)}
  const failed=()=>new Error('Canlı nesne algılama kullanılamıyor.')
  function finish(value,error){
    if(!pending)return
    clearTimeout(pending.timer)
    const {resolve,reject}=pending
    pending=null
    if(error)reject(error)
    else resolve(value)
  }
  function dispose(){
    if(closed)return
    closed=true
    worker.terminate()
    finish(null,failed())
  }
  worker.onerror=worker.onmessageerror=dispose
  worker.onmessage=({data})=>{
    if(data.failed)finish(null,failed())
    else finish(data.detections)
  }
  function request(data){
    if(closed || pending){
      data.frame?.close()
      throw failed()
    }
    return new Promise((resolve,reject)=>{
      pending={resolve,reject,timer:setTimeout(dispose,data.init?60000:10000)}
      try{worker.postMessage(data,data.frame?[data.frame]:[])}
      catch{data.frame?.close();dispose()}
    })
  }
  return {dispose,request}
}

export async function loadDetector(progress=()=>{}){
  progress('Nesne algılayıcı yükleniyor…')
  const init=[assets,minimum,maxResults]
  let worker,task,closed=false,busy=false
  if(typeof Worker==='function' && typeof OffscreenCanvas==='function' && typeof createImageBitmap==='function'){
    try{
      worker=workerEngine()
      await worker.request({init})
    }catch{
      worker?.dispose()
      worker=null
    }
  }
  // Some WebViews do not offer workers with an OffscreenCanvas WebGL context.
  if(!worker)task=await createTask(...init)
  return {
    name,
    async detect(canvas){
      if(closed || busy)throw new Error('Algılayıcı kapalı veya başka bir kare işleniyor.')
      const {width,height}=canvas
      if(![width,height].every(n=>Number.isInteger(n)&&n>0))throw new Error('Kare hazır değil.')
      busy=true
      try{
        let results
        if(worker){
          // Snapshot the canvas now, before returning control to the camera loop.
          const frame=await createImageBitmap(canvas)
          if(closed){frame.close();return []}
          results=await worker.request({frame})
        }else{
          results=task.detect(canvas).detections
        }
        return closed?[]:normalizeResults(results,width,height)
      }catch(error){
        if(closed)return []
        throw error
      }finally{busy=false}
    },
    dispose(){
      if(closed)return
      closed=true
      worker?.dispose()
      task?.close()
    }
  }
}
