// Only the explicitly selected mobile detector loads this WASM-only build.
// Keep its glue and binary on the same pinned version, including in a worker.
const base='https://cdn.jsdelivr.net/npm/onnxruntime-web@1.23.2/dist/'
const moduleURL=base+'ort.wasm.min.mjs'

async function runtime(){
  const [ort,weights,{decodeMobile}]=await Promise.all([
    import(moduleURL),import('./mobile-weights.mjs'),import('./mobile-head.mjs')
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

// The exported graph normalizes interleaved RGB itself. Resize the whole
// frame once, even for a still photo. An XR frame expires on the first yield.
function snapshot(ctx,source,side){
  let rgba
  try{
    ctx.drawImage(source,0,0,source.width,source.height,0,0,side,side)
    rgba=ctx.getImageData(0,0,side,side).data
    if(rgba.length!==side*side*4)throw Error('Geçersiz kare.')
    const rgb=new Uint8Array(side*side*3)
    for(let i=0,j=0;i<rgba.length;i+=4){
      rgb[j++]=rgba[i]
      rgb[j++]=rgba[i+1]
      rgb[j++]=rgba[i+2]
    }
    return rgb
  }finally{
    rgba?.fill(0)
    ctx.clearRect(0,0,side,side)
  }
}

export async function loadMobileDetector(progress=()=>{},getRuntime=runtime){
  const canvas=document.createElement('canvas')
  const ctx=canvas.getContext('2d',{willReadFrequently:true})
  if(!ctx)throw Error('Görüntü işlenemedi.')
  progress('AtlasSense Mobil yükleniyor…')
  const {session,Tensor,side,grid,decode}=await openModel(getRuntime).catch(cause=>{
    throw Error('AtlasSense Mobil yüklenemedi.',{cause})
  })

  canvas.width=canvas.height=side
  ctx.imageSmoothingQuality='high'
  const shape=[1,grid,grid,4,5]
  const elements=shape.reduce((a,b)=>a*b)
  let closed=false,active=null,closing
  async function scan(source){
    let rgb,input,output
    try{
      rgb=snapshot(ctx,source,side)
      input=new Tensor('uint8',rgb,[1,side,side,3])
      output=await session.run({rgb:input})
      if(closed)return []
      const raw=output.raw
      if(raw?.type!=='float32'||raw.dims?.length!==shape.length||
         !shape.every((n,i)=>raw.dims[i]===n)||!(raw.data instanceof Float32Array)||
         raw.data.length!==elements||!raw.data.every(Number.isFinite))
        throw Error('Geçersiz mobil model çıktısı.')
      return decode(raw.data)
    }catch(cause){
      if(closed)return []
      throw Error('AtlasSense Mobil kareyi işleyemedi.',{cause})
    }finally{
      // The WASM proxy can transfer the buffer and leave it detached here.
      if(rgb?.byteLength)rgb.fill(0)
      input?.dispose()
      if(output)for(const tensor of Object.values(output))tensor?.dispose?.()
    }
  }

  return {
    name:'AtlasSense Mobil',
    async detect(source){
      if(closed||active||![source?.width,source?.height].every(v=>Number.isSafeInteger(v)&&v>0))
        throw Error('Mobil model hazır değil.')
      active=scan(source)
      try{return await active}finally{active=null}
    },
    cancel(){closed=true},
    dispose(){
      closed=true
      canvas.width=canvas.height=1
      return closing??=Promise.allSettled([active]).then(()=>session.release())
    }
  }
}
