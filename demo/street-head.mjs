// The frozen ViT has already mixed information across the 16x16 patch grid.
// The AtlasSense head adds local context and four independent box regressors.
export const streetLabels=Object.freeze(['traffic cone','trash can','storefront','entrance'])
const clamp=(x,min,max)=>Math.max(min,Math.min(max,x))

export function half(n){
  const sign=n&32768?-1:1, exponent=(n>>10)&31, fraction=n&1023
  if(exponent===31)throw Error('Geçersiz model ağırlığı.')
  return sign*(exponent===0?fraction*2**-24:(1024+fraction)*2**(exponent-25))
}

export function unpack(source){
  const bytes=atob(source)
  const number=384*2+384*48+48+9*48*48+48+96*20+20
  if(bytes.length!==2*number)throw Error('Eksik model ağırlığı.')
  const flat=new Float32Array(number)
  for(let i=0;i<number;i++)flat[i]=half(bytes.charCodeAt(2*i)+256*bytes.charCodeAt(2*i+1))
  let offset=0
  const take=n=>{const start=offset;offset+=n;return flat.subarray(start,offset)}
  return {mean:take(384),scale:take(384),project:take(384*48),b1:take(48),
    context:take(9*48*48),b2:take(48),predict:take(20*96),b3:take(20)}
}

export function predictHead(model,features){
  if(features?.length!==256*384)throw Error('Geçersiz görüntü özellikleri.')
  const patch=new Float32Array(256*48)
  const inputs=new Float32Array(384)
  const mixed=new Float32Array(96)
  const raw=new Float32Array(256*20)
  for(let p=0;p<256;p++){
    for(let j=0;j<384;j++){
      const n=features[384*p+j]
      if(!Number.isFinite(n))throw Error('Geçersiz görüntü özelliği.')
      inputs[j]=clamp((n-model.mean[j])*model.scale[j],-5,5)
    }
    for(let k=0;k<48;k++){
      let total=model.b1[k]
      for(let j=0;j<384;j++)total+=inputs[j]*model.project[384*k+j]
      patch[48*p+k]=Math.max(0,total)
    }
  }
  for(let p=0;p<256;p++){
    const x=p%16,y=p>>4
    mixed.set(patch.subarray(48*p,48*p+48))
    for(let k=0;k<48;k++){
      let total=model.b2[k]
      for(let dy=-1;dy<=1;dy++){
        if(y+dy<0 || y+dy>15)continue
        for(let dx=-1;dx<=1;dx++){
          if(x+dx<0 || x+dx>15)continue
          const a=48*(p+dy*16+dx)
          const b=48*(k*9+dy*3+dx+4)
          for(let j=0;j<48;j++)total+=patch[a+j]*model.context[b+j]
        }
      }
      mixed[48+k]=Math.max(0,total)
    }
    for(let k=0;k<20;k++){
      let total=model.b3[k]
      for(let j=0;j<96;j++)total+=mixed[j]*model.predict[96*k+j]
      raw[p*20+k]=total
    }
  }
  return raw
}

export function overlap([x,y,w,h],[a,b,s,t]){
  const common=Math.max(0,Math.min(x+w,a+s)-Math.max(x,a))*
               Math.max(0,Math.min(y+h,b+t)-Math.max(y,b))
  return common/(w*h+s*t-common)
}

export function decodeStreet(raw,thresholds){
  if(raw?.length!==256*20 || thresholds?.length!==4 ||
     !thresholds.every(n=>Number.isFinite(n)&&n>=.6&&n<=1))throw Error('Geçersiz model çıktısı.')
  const candidates=[]
  for(let p=0;p<256;p++)for(let c=0;c<4;c++){
    const i=p*20+c*5,score=1/(1+Math.exp(-raw[i]))
    if(!Number.isFinite(raw[i]) || score<.6)continue
    const u=(p%16+.5+raw[i+1])/16, v=((p>>4)+.5+raw[i+2])/16
    const w=Math.exp(clamp(raw[i+3],-3,2.1))/16, h=Math.exp(clamp(raw[i+4],-3,2.1))/16
    if(![u,v,raw[i+3],raw[i+4]].every(Number.isFinite))continue
    const x=Math.max(0,u-w),y=Math.max(0,v-h)
    const box=[x,y,Math.min(1,u+w)-x,Math.min(1,v+h)-y]
    if(Math.min(box[2],box[3])>=.02)candidates.push({label:streetLabels[c],score,box})
  }
  return suppress(candidates).filter(p=>p.score>=thresholds[streetLabels.indexOf(p.label)])
}

// Apply the common .60 floor and cap before per-class thresholds, exactly as
// in the validation pipeline. Keep landmark and doorway boxes independent.
export function suppress(candidates,limit=.35){
  const kept=[]
  for(const candidate of candidates.sort((a,b)=>b.score-a.score)){
    if(!kept.some(prev=>prev.label===candidate.label && overlap(prev.box,candidate.box)>limit))kept.push(candidate)
    if(kept.length===20)break
  }
  return kept
}

// Only the still-photo path can afford four additional encoder passes.
// Tile boxes are first mapped back into the original image's coordinates.
export const photoCrops=[[0,0,.57],[0,.43,.57],[.43,0,.57],[.43,.43,.57]]
export function mergePhoto([full,...tiles],{thresholds,zoom}){
  const candidates=[]
  for(const [i,tile] of tiles.entries()){
    const [u,v,s]=photoCrops[i]
    for(const obj of tile){
      const [x,y,w,h]=obj.box
      if((x<.02 && u>0) || (y<.02 && v>0) ||
         (x+w>.98 && !u) || (y+h>.98 && !v))continue
      candidates.push({...obj,box:[u+x*s,v+y*s,w*s,h*s]})
    }
  }
  const all=suppress(candidates.concat(full))
  return streetLabels.flatMap((label,i)=>(zoom[i]?all:full)
    .filter(p=>p.label===label && p.score>=thresholds[i]))
    .sort((a,b)=>b.score-a.score)
}
