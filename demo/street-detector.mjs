// The q8 encoder is shared with Python by model revision. Its position
// embeddings expect exactly 224 x 224 pixels. Keep the full camera frustum.
import {runtime} from './vision.js'
import {decodeStreet,mergePhoto,photoCrops,predictHead,unpack} from './street-head.mjs'
import {packed,revision,thresholds} from './street-weights.mjs'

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

export async function loadStreetDetector(progress=()=>{}){
  const {AutoModel,Tensor,options}=await runtime(progress)
  const head=unpack(packed)
  const canvas=document.createElement('canvas')
  canvas.width=canvas.height=224
  const ctx=canvas.getContext('2d',{willReadFrequently:true})
  if(!ctx)throw Error('Görüntü işlenemedi.')
  ctx.imageSmoothingQuality='high'
  progress('AtlasSense sokak modeli yükleniyor…')
  const encoder=await AutoModel.from_pretrained('Xenova/dinov2-small',{...options,revision})
  let closed=false,active=null,closing
  function snapshot(source,[x,y,size]){
    // Consume the canvas now, before the first await. An XRView expires at
    // the end of its callback. Retain no reference to a GPU camera texture.
    const w=source.width,h=source.height
    ctx.drawImage(source,x*w,y*h,w*size,h*size,0,0,224,224)
    const pixels=ctx.getImageData(0,0,224,224).data
    ctx.clearRect(0,0,224,224)
    const data=pixelTensor(pixels)
    pixels.fill(0)
    return data
  }
  async function infer(data,cutoffs){
    const input=new Tensor('float32',data,[1,3,224,224])
    let output
    try{
      output=await encoder({pixel_values:input})
      if(closed)return []
      const patches=output.last_hidden_state
      if(patches?.dims?.join(',')!=='1,257,384')throw Error('Beklenmeyen görüntü özellikleri.')
      // Index zero is the class token, the 256 patches are row-major.
      return decodeStreet(predictHead(head,patches.data.subarray(384)),cutoffs)
    }finally{
      input.dispose()
      if(output)for(const tensor of Object.values(output))tensor?.dispose?.()
    }
  }
  async function scan(source,photo){
    const frame=snapshot(source,[0,0,1])
    if(!photo)return infer(frame,thresholds)
    const inputs=photoCrops.map(crop=>snapshot(source,crop))
    const views=[]
    for(const data of [frame,...inputs]){
      if(closed)return []
      views.push(await infer(data,[.6,.6,.6,.6]))
    }
    return mergePhoto(views,photoSettings)
  }
  return {
    name:'AtlasSense',
    async detect(source,{photo=false}={}){
      if(closed || active || !source?.width || !source.height)throw Error('Sokak modeli hazır değil.')
      active=scan(source,photo)
      try{return await active}finally{active=null}
    },
    dispose(){
      closed=true
      canvas.width=canvas.height=1
      return closing??=Promise.allSettled([active]).then(()=>encoder.dispose())
    }
  }
}
