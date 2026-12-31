// The q8 encoder is shared with Python by model revision. Its position
// embeddings expect exactly 224 x 224 pixels. Keep the full camera frustum.
import {runtime} from './vision.js'
import {planFocus,scanFocus,mergeFocus} from './cone-focus.mjs'
import {decodeStreet,photoCrops,predictHead,unpack} from './street-head.mjs'
import {packed,revision,thresholds} from './street-weights.mjs'

import {unpackDetail,predictDetail,decodeDetail,combineStreet} from './detail-head.mjs'
import {detailWeights,liveCuts} from './detail-weights.mjs'
import {detailPhoto} from './detail-photo.mjs'
import {photoSettings} from './street-photo.mjs'

const length=224*224
export function pixelTensor(rgba){
  if(rgba?.length!==length*4)throw Error('Geçersiz sokak karesi.')
  const input=new Float32Array(length*3)
  for(let i=0;i<length;i++){
    input[i]=(rgba[4*i]/255-.485)/.229
    input[length+i]=(rgba[4*i+1]/255-.456)/.224
    input[2*length+i]=(rgba[4*i+2]/255-.406)/.225
  }
  return input
}

export async function loadStreetDetector(progress=()=>{},getRuntime=runtime){
  const {AutoModel,Tensor,options}=await getRuntime(progress)
  const head=unpack(packed),detail=unpackDetail(detailWeights)
  const canvas=document.createElement('canvas')
  canvas.width=canvas.height=224
  const ctx=canvas.getContext('2d',{willReadFrequently:true})
  if(!ctx)throw Error('Görüntü işlenemedi.')
  ctx.imageSmoothingQuality='high'
  progress('AtlasSense sokak modeli yükleniyor…')
  const encoder=await AutoModel.from_pretrained('Xenova/dinov2-small',{...options,revision})
  let closed=false,active=null,closing,lastFocus=null
  function snapshot(source,[x,y,size]){
    // Consume the canvas now, before the first await. An XRView expires at
    // the end of its callback. Retain no reference to a GPU camera texture.
    const w=source.width,h=source.height
    ctx.drawImage(source,x*w,y*h,w*size,h*size,0,0,224,224)
    const pixels=ctx.getImageData(0,0,224,224).data
    ctx.clearRect(0,0,224,224)
    const data=pixelTensor(pixels)
    const rgb=new Uint8Array(length*3)
    for(let i=0;i<length;i++){
      rgb[3*i]=pixels[4*i]
      rgb[3*i+1]=pixels[4*i+1]
      rgb[3*i+2]=pixels[4*i+2]
    }
    pixels.fill(0)
    return {data,rgb}
  }
  async function infer({data,rgb},photo,plan=false,cropOnly=false){
    const input=new Tensor('float32',data,[1,3,224,224])
    let output
    try{
      output=await encoder({pixel_values:input})
      if(closed)return null
      const patches=output.last_hidden_state
      if(patches?.dims?.join(',')!=='1,257,384')throw Error('Beklenmeyen görüntü özellikleri.')
      // Index zero is the class token, the 256 patches are row-major.
      const features=patches.data.subarray(384)
      const raw=predictDetail(detail,features,rgb)
      if(cropOnly)return decodeDetail(raw)
      return {
        crops:plan?planFocus(raw,photo):[],
        base:decodeStreet(predictHead(head,features),photo?[.6,.6,.6,.6]:thresholds),
        detail:decodeDetail(raw,photo?undefined:liveCuts)
      }
    }finally{
      input.dispose()
      if(output)for(const tensor of Object.values(output))tensor?.dispose?.()
    }
  }
  function erase({rgb,data}){
    rgb.fill(0)
    if(data.byteLength)data.fill(0)
  }
  async function scan(source,photo,focus,started){
    // Only the still or normal camera owns an immutable canvas across awaits.
    // For XR consume the texture now and never touch it after capture.
    const inputs=[],views=[]
    const local=photo||focus?source:null
    lastFocus=null
    try{
      inputs.push(snapshot(source,[0,0,1]))
      if(photo)for(const crop of photoCrops)inputs.push(snapshot(source,crop))
      for(const frame of inputs){
        if(closed)return []
        const view=await infer(frame,photo,!!local&&!views.length)
        if(closed || !view)return []
        views.push(view)
      }
      const main=combineStreet(views,photo?{base:photoSettings,detail:detailPhoto}:null)
      if(!local)return main
      const {extra,areas,reason}=await scanFocus({
        crops:views[0].crops,photo,started,clock:()=>performance.now(),closed:()=>closed,
        async read(crop){
          const region=snapshot(local,crop)
          try{return await infer(region,true,false,true)}
          finally{erase(region)}
        }
      })
      if(closed)return []
      lastFocus={scanned:areas.length,areas,reason}
      return mergeFocus(main,extra)
    }finally{
      for(const frame of inputs)erase(frame)
    }
  }
  return {
    name:'AtlasSense',
    get lastFocus(){return lastFocus},
    async detect(source,{photo=false,focus=false,started=performance.now()}={}){
      if(closed || active || ![source?.width,source?.height].every(v=>Number.isSafeInteger(v)&&v>0))
        throw Error('Sokak modeli hazır değil.')
      active=scan(source,photo,focus,started)
      try{return await active}finally{active=null}
    },
    cancel(){closed=true;lastFocus=null},
    dispose(){
      closed=true;lastFocus=null
      canvas.width=canvas.height=1
      return closing??=Promise.allSettled([active]).then(()=>encoder.dispose())
    }
  }
}
