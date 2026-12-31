// One frozen encoder pass. Fuse 16x16 DINOv2 patches with RGB detail from
// 7x7 pixel cells of the same frame. Tensor order is HWC, kernels are OHWI.
import {half,overlap,suppress,streetLabels,mergePhoto} from './street-head.mjs'

const classes=[streetLabels[0],streetLabels[2]]
export function unpackDetail(source){
  const bytes=atob(source)
  const n=384*2+24*(384+1)+24*(147+1)+32*(432+1)+32*(288+1)+10*(64+1)
  if(bytes.length!==2*n)throw Error('Eksik ayrıntı modeli.')
  const flat=new Float32Array(n)
  for(let i=0;i<n;i++)flat[i]=half(bytes.charCodeAt(2*i)+256*bytes.charCodeAt(2*i+1))
  let pos=0
  const take=k=>{const start=pos;pos+=k;return flat.subarray(start,pos)}
  const layer=(inputs,outputs)=>({w:take(inputs*outputs),b:take(outputs)})
  return {mean:take(384),scale:take(384),semantic:layer(384,24),texture:layer(147,24),
    mix:layer(9*48,32),context:layer(9*32,32),predict:layer(64,10)}
}

function project(x,{w,b},dest,offset,relu=true){
  for(let k=0,i=0;k<b.length;k++){
    let sum=b[k]
    for(let j=0;j<x.length;j++)sum+=x[j]*w[i++]
    dest[offset+k]=relu?Math.max(0,sum):sum
  }
}

// One scratch row per layer. A missing neighbour means zero padding.
function spatial(input,channels,layer){
  const x=new Float32Array(9*channels),out=new Float32Array(1024*32)
  for(let p=0;p<1024;p++){
    const col=p%32, row=p>>5
    let i=0
    for(let dy=-1;dy<=1;dy++)for(let dx=-1;dx<=1;dx++){
      if(col+dx<0 || col+dx>31 || row+dy<0 || row+dy>31){
        x.fill(0,i,i+channels)
        i+=channels
      }else{
        const start=(p+32*dy+dx)*channels
        for(let j=0;j<channels;j++)x[i++]=input[start+j]
      }
    }
    project(x,layer,out,p*32)
  }
  return out
}

export function predictDetail(model,features,rgb){
  if(features?.length!==256*384 || rgb?.length!==224*224*3)throw Error('Geçersiz ayrıntı karesi.')
  const patch=new Float32Array(256*24),x=new Float32Array(384)
  for(let p=0;p<256;p++){
    for(let j=0;j<384;j++){
      const n=features[p*384+j]
      if(!Number.isFinite(n))throw Error('Geçersiz görüntü özelliği.')
      x[j]=Math.max(-5,Math.min(5,(n-model.mean[j])*model.scale[j]))
    }
    project(x,model.semantic,patch,24*p)
  }
  const fused=new Float32Array(1024*48),pixels=new Float32Array(147)
  for(let p=0;p<1024;p++){
    const col=p%32,row=p>>5,src=((row>>1)*16+(col>>1))*24
    for(let j=0;j<24;j++)fused[48*p+j]=patch[src+j]
    for(let y=0;y<7;y++){
      const start=((row*7+y)*224+col*7)*3
      for(let j=0;j<21;j++)pixels[y*21+j]=rgb[start+j]/64-2
    }
    project(pixels,model.texture,fused,p*48+24)
  }
  const mixed=spatial(fused,48,model.mix),context=spatial(mixed,32,model.context)
  const both=new Float32Array(64),raw=new Float32Array(1024*10)
  for(let p=0;p<1024;p++){
    for(let j=0;j<32;j++){
      both[j]=mixed[p*32+j]
      both[j+32]=context[p*32+j]
    }
    project(both,model.predict,raw,p*10,false)
  }
  return raw
}

const halfExtent=n=>Math.exp(Math.min(2.8,Math.max(-3,n)))/32
export function decodeDetail(raw,cuts=[.6,.6]){
  if(raw?.length!==1024*10 || cuts?.length!==2 ||
     !cuts.every(n=>Number.isFinite(n)&&n>=.6&&n<=1))throw Error('Geçersiz ayrıntı çıktısı.')
  const candidates=[]
  for(let p=0;p<1024;p++)for(let c=0;c<2;c++){
    const i=p*10+c*5,score=1/(1+Math.exp(-raw[i]))
    if(!Number.isFinite(raw[i]) || score<.6)continue
    const u=(p%32+.5+raw[i+1])/32,v=((p>>5)+.5+raw[i+2])/32
    if(![u,v,raw[i+3],raw[i+4]].every(Number.isFinite))continue
    const w=halfExtent(raw[i+3]),h=halfExtent(raw[i+4])
    const x=Math.max(0,u-w),y=Math.max(0,v-h)
    const box=[x,y,Math.min(1,u+w)-x,Math.min(1,v+h)-y]
    if(Math.min(box[2],box[3])>=.007)candidates.push({label:classes[c],box,score})
  }
  // Several neighbouring cells may localise one shop. Vote on its box
  // before rechecking duplicates. Small, separate cones keep their centres.
  const refined=suppress(candidates,.33).map(obj=>{
    if(obj.label!=='storefront')return obj
    const box=[0,0,0,0]
    let total=0
    for(const other of candidates){
      if(other.label!==obj.label || overlap(other.box,obj.box)<.33)continue
      const weight=other.score**3
      total+=weight
      for(let j=0;j<4;j++)box[j]+=weight*other.box[j]
    }
    return {...obj,box:box.map(n=>n/total)}
  })
  return suppress(refined,.33).filter(p=>p.score>=cuts[classes.indexOf(p.label)])
}

export function combineStreet(views,photo=null){
  // Preserve the old head's NMS and view selection for bins and entrances.
  const base=photo?mergePhoto(views.map(v=>v.base),photo.base):views[0].base
  const detail=photo?mergePhoto(views.map(v=>v.detail),photo.detail):views[0].detail
  return [...base.filter(p=>!classes.includes(p.label)),...detail].sort((a,b)=>b.score-a.score)
}
