// Only the explicitly selected mobile detector loads this WASM-only build.
// Keep its glue and binary on the same pinned version, including in a worker.
const base='https://cdn.jsdelivr.net/npm/onnxruntime-web@1.23.2/dist/'
const moduleURL=base+'ort.wasm.min.mjs'

async function runtime(variant){
  const [ort,weights,{decodeMobile}]=await Promise.all([
    import(moduleURL),
    variant==='street13'?import('./street13-weights.mjs'):
      variant==='compact'?import('./compact-weights.mjs'):import('./mobile-weights.mjs'),
    import('./mobile-head.mjs')
  ])
  return {ort,...weights,decodeMobile}
}

function unpack(encoded){
  if(Uint8Array.fromBase64)return Uint8Array.fromBase64(encoded)
  const bytes=atob(encoded),model=new Uint8Array(bytes.length)
  for(let i=0;i<bytes.length;i++)model[i]=bytes.charCodeAt(i)
  return model
}

async function openModel(getRuntime,expected){
  // The v0.8 module has no size field. Each session owns its own shape.
  const {ort,mobileWeights,mobileCuts,mobileSide:side=256,decodeMobile}=await getRuntime()
  if(![256,320,384].includes(side)||(expected&&side!==expected.side))throw Error('Geçersiz mobil model boyutu.')
  if(expected?.cuts && (mobileCuts?.length!==4 || expected.cuts.some((t,i)=>mobileCuts[i]!==t)))
    throw Error('Mobil model eşikleri uyuşmuyor.')
  const grid=side/8
  ort.env.logLevel='error'
  ort.env.wasm.numThreads=1
  // Local HTML files can have opaque origins that reject the proxy worker.
  ort.env.wasm.proxy=typeof Worker!=='undefined'&&globalThis.location?.protocol!=='file:'
  ort.env.wasm.wasmPaths=base
  const session=await ort.InferenceSession.create(unpack(mobileWeights),{
    executionProviders:['wasm'],graphOptimizationLevel:'all'
  })
  if(session.inputNames?.join(',')!=='rgb'||session.outputNames?.join(',')!=='raw'){
    await session.release()
    throw Error('Uyumsuz mobil model.')
  }
  return {session,Tensor:ort.Tensor,side,grid,decodeMobile,decode:raw=>decodeMobile(raw,mobileCuts,grid)}
}

// Every supported side is a multiple of four. In little-endian storage
// four RGBA words pack exactly into three RGB words without copying pixels
// to an intermediate array. Keep the byte path for unaligned views.
const littleEndian=new Uint8Array(new Uint32Array([1]).buffer)[0]===1
function packRGB(rgba,rgb){
  if(littleEndian&&rgba.byteOffset%4===0&&rgba.BYTES_PER_ELEMENT===1){
    const src=new Uint32Array(rgba.buffer,rgba.byteOffset,rgba.length/4)
    const dst=new Uint32Array(rgb.buffer)
    for(let i=0,j=0;i<src.length;i+=4,j+=3){
      const a=src[i],b=src[i+1],c=src[i+2],d=src[i+3]
      dst[j]=(a&0xffffff)|(b<<24)
      dst[j+1]=((b>>>8)&0xffff)|(c<<16)
      dst[j+2]=((c>>>16)&0xff)|(d<<8)
    }
  }else{
    for(let i=0,j=0;i<rgba.length;i+=4){
      rgb[j++]=rgba[i]
      rgb[j++]=rgba[i+1]
      rgb[j++]=rgba[i+2]
    }
  }
}

// The exported graph normalizes interleaved RGB itself. An XR frame expires
// on the first yield. Only stable canvases are eligible for extra crops.
function snapshot(ctx,source,side,rgb,[x,y,size]=[0,0,1]){
  let rgba
  try{
    const {width,height}=source
    ctx.drawImage(source,x*width,y*height,size*width,size*height,0,0,side,side)
    rgba=ctx.getImageData(0,0,side,side).data
    if(rgba.length!==side*side*4)throw Error('Geçersiz kare.')
    packRGB(rgba,rgb)
  }finally{
    rgba?.fill(0)
    ctx.clearRect(0,0,side,side)
  }
}

export function loadMobileDetector(progress=()=>{},getRuntime=()=>runtime()){
  return load('AtlasSense Mobil',progress,getRuntime)
}

export function loadCompactDetector(progress=()=>{},getRuntime=()=>runtime('compact')){
  return load('AtlasSense Mobil 0.10',progress,getRuntime)
}

export async function loadConeDetector(progress=()=>{},getRuntime=()=>runtime()){
  const {scanMobileCones}=await import('./mobile-cones.mjs')
  return load('AtlasSense Mobil 0.11',progress,getRuntime,scanMobileCones)
}

export async function loadAdaptiveDetector(progress=()=>{},getRuntime=()=>runtime()){
  const [{scanAdaptive,planAdaptive},{adaptiveCuts,keepLandmark}]=await Promise.all([
    import('./adaptive-focus.mjs'),import('./mobile-head.mjs')
  ])
  return load('AtlasSense Mobil 0.12',progress,getRuntime,scanAdaptive,(raw,decode)=>({
    full:decode(raw,adaptiveCuts,48,keepLandmark),proposal:planAdaptive(raw)
  }))
}

export async function loadStreet13Detector(progress=()=>{},getRuntime=()=>runtime('street13')){
  const {street13Policy,prepareStreet13,scanStreet13}=await import('./street13.mjs')
  return load('AtlasSense Mobil 0.13',progress,getRuntime,scanStreet13,prepareStreet13,street13Policy)
}

export async function loadStreet14Detector(progress=()=>{},getRuntime=()=>runtime('street13')){
  const [{street13Policy},{prepareStreet14,scanStreet14}]=await Promise.all([
    import('./street13.mjs'),import('./street14.mjs')
  ])
  return load('AtlasSense Mobil 0.14',progress,getRuntime,scanStreet14,prepareStreet14,street13Policy)
}

export function loadStreet15Detector(progress=()=>{},getRuntime=()=>runtime('street13')){
  return loadConeVerifier(progress,getRuntime,false)
}

export function loadStrict15Detector(progress=()=>{},getRuntime=()=>runtime('street13')){
  return loadConeVerifier(progress,getRuntime,true)
}

async function loadConeVerifier(progress,getRuntime,strict){
  const [{street13Policy},{prepareStreet15,scanStreet15,weakCones}]=await Promise.all([
    import('./street13.mjs'),import('./street15.mjs')
  ])
  const name=strict?'AtlasSense Mobil 0.15 Sıkı':'AtlasSense Mobil 0.15'
  return load(name,progress,getRuntime,frame=>scanStreet15(frame,strict),prepareStreet15,street13Policy,weakCones)
}

async function load(name,progress,getRuntime,refine,prepare,expected=refine?{side:384}:null,coneCells){
  const canvas=document.createElement('canvas')
  const ctx=canvas.getContext('2d',{willReadFrequently:true})
  if(!ctx)throw Error('Görüntü işlenemedi.')
  progress(name+' yükleniyor…')
  const {session,Tensor,side,grid,decode,decodeMobile}=await openModel(getRuntime,expected).catch(cause=>{
    throw Error(name+' yüklenemedi.',{cause})
  })

  canvas.width=canvas.height=side
  ctx.imageSmoothingQuality='high'
  const shape=[1,grid,grid,4,5]
  const elements=shape.reduce((a,b)=>a*b)
  const inputShape=[1,side,side,3]
  let closed=false,active=null,closing,spare=null
  let lastFocus=null,first=0
  async function scan(source,crop,copy){
    let rgb,input,output
    try{
      rgb=spare??new Uint8Array(side*side*3)
      spare=null
      snapshot(ctx,source,side,rgb,crop)
      // A worker may detach its input. Only v0.15 needs a private full-frame
      // copy for local patches. Never read a second time from a live XR view.
      if(copy)copy.set(rgb)
      input=new Tensor('uint8',rgb,inputShape)
      output=await session.run({rgb:input})
      if(closed)return []
      const raw=output.raw,data=raw?.data
      if(raw?.type!=='float32'||raw.dims?.length!==shape.length||
         !shape.every((n,i)=>raw.dims[i]===n)||!(data instanceof Float32Array)||data.length!==elements)
        throw Error('Geçersiz mobil model çıktısı.')
      // Avoid a callback per scalar while checking even low-score cells.
      for(let i=0;i<data.length;i++)
        if(!Number.isFinite(data[i]))throw Error('Geçersiz mobil model çıktısı.')
      // Consume the heat map before disposing the tensor. Crops use the
      // original graph thresholds and can only supply additional cones.
      if(crop&&coneCells)return {found:decode(data),proposals:coneCells(data)}
      return !crop&&prepare?prepare(data,decodeMobile):decode(data)
    }catch(cause){
      if(closed)return []
      throw Error(name+' kareyi işleyemedi.',{cause})
    }finally{
      // Direct WASM can reuse one cleared buffer. The worker may transfer
      // ownership, leaving a detached view that must never be reused.
      if(rgb?.byteLength){
        rgb.fill(0)
        if(!closed)spare=rgb
      }
      input?.dispose()
      if(output)for(const tensor of Object.values(output))tensor?.dispose?.()
    }
  }

  async function focused(source,{photo=false,focus=false,coneContext=false,started=performance.now()}={}){
    const rgb=coneCells?new Uint8Array(side*side*3):null
    let output
    try{
      const result=await scan(source,undefined,rgb)
      if(closed)return []
      output=await refine({...(prepare?result:{full:result}),photo,focus,first,started,rgb,coneContext,
        clock:()=>performance.now(),closed:()=>closed,read:crop=>scan(source,crop)})
    }finally{
      rgb?.fill(0)
    }
    const {items,info}=output
    if(closed)return []
    // If only one side was scanned, start with the other side next time.
    if(!prepare && !photo && info?.scanned===1)first=1-first
    lastFocus=info
    return items
  }

  return {
    name,
    get lastFocus(){return refine?lastFocus:undefined},
    async detect(source,options){
      if(closed||active||![source?.width,source?.height].every(v=>Number.isSafeInteger(v)&&v>0))
        throw Error('Mobil model hazır değil.')
      lastFocus=null
      active=refine?focused(source,options):scan(source)
      try{
        const items=await active
        return closed?[]:items
      }finally{active=null}
    },
    cancel(){closed=true;spare=null;lastFocus=null},
    dispose(){
      closed=true
      spare=null
      lastFocus=null
      canvas.width=canvas.height=1
      return closing??=Promise.allSettled([active]).then(()=>session.release())
    }
  }
}
