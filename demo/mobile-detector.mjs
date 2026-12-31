// Only the explicitly selected mobile detector loads this WASM-only build.
// Keep its glue and binary on the same pinned version, including in a worker.
const base='https://cdn.jsdelivr.net/npm/onnxruntime-web@1.23.2/dist/'
const moduleURL=base+'ort.wasm.min.mjs'

async function runtime(compact){
  const [ort,weights,{decodeMobile}]=await Promise.all([
    import(moduleURL),
    compact?import('./compact-weights.mjs'):import('./mobile-weights.mjs'),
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

async function openModel(getRuntime){
  // The v0.8 module has no size field. Each session owns its own shape.
  const {ort,mobileWeights,mobileCuts,mobileSide:side=256,decodeMobile}=await getRuntime()
  if(![256,320,384].includes(side))throw Error('Geçersiz mobil model boyutu.')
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
  return {session,Tensor:ort.Tensor,side,grid,decode:raw=>decodeMobile(raw,mobileCuts,grid)}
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

// The exported graph normalizes interleaved RGB itself. Resize the whole
// frame once, even for a still photo. An XR frame expires on the first yield.
function snapshot(ctx,source,side,rgb){
  let rgba
  try{
    ctx.drawImage(source,0,0,source.width,source.height,0,0,side,side)
    rgba=ctx.getImageData(0,0,side,side).data
    if(rgba.length!==side*side*4)throw Error('Geçersiz kare.')
    packRGB(rgba,rgb)
  }finally{
    rgba?.fill(0)
    ctx.clearRect(0,0,side,side)
  }
}

export function loadMobileDetector(progress=()=>{},getRuntime=()=>runtime(false)){
  return load('AtlasSense Mobil',progress,getRuntime)
}

export function loadCompactDetector(progress=()=>{},getRuntime=()=>runtime(true)){
  return load('AtlasSense Mobil 0.10',progress,getRuntime)
}

async function load(name,progress,getRuntime){
  const canvas=document.createElement('canvas')
  const ctx=canvas.getContext('2d',{willReadFrequently:true})
  if(!ctx)throw Error('Görüntü işlenemedi.')
  progress(name+' yükleniyor…')
  const {session,Tensor,side,grid,decode}=await openModel(getRuntime).catch(cause=>{
    throw Error(name+' yüklenemedi.',{cause})
  })

  canvas.width=canvas.height=side
  ctx.imageSmoothingQuality='high'
  const shape=[1,grid,grid,4,5]
  const elements=shape.reduce((a,b)=>a*b)
  const inputShape=[1,side,side,3]
  let closed=false,active=null,closing,spare=null
  async function scan(source){
    let rgb,input,output
    try{
      rgb=spare??new Uint8Array(side*side*3)
      spare=null
      snapshot(ctx,source,side,rgb)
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
      return decode(data)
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

  return {
    name,
    async detect(source){
      if(closed||active||![source?.width,source?.height].every(v=>Number.isSafeInteger(v)&&v>0))
        throw Error('Mobil model hazır değil.')
      active=scan(source)
      try{return await active}finally{active=null}
    },
    cancel(){closed=true;spare=null},
    dispose(){
      closed=true
      spare=null
      canvas.width=canvas.height=1
      return closing??=Promise.allSettled([active]).then(()=>session.release())
    }
  }
}
