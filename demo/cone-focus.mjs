// The first-pass heat map only chooses where to look. A candidate cell is
// never published as a cone. See ml/focus_eval.py for the validation sweep.
import {suppress} from './street-head.mjs'

export const focusPolicy=Object.freeze({
  size:.20, threshold:.74,
  live:Object.freeze({limit:1,minimum:.36}),
  photo:Object.freeze({limit:4,minimum:.46})
})

export function planFocus(raw,photo){
  if(raw?.length!==1024*10)throw Error('Koni tarama verisi geçersiz.')
  const {size}=focusPolicy
  const {minimum,limit}=photo?focusPolicy.photo:focusPolicy.live
  const cells=[]
  for(let i=0;i<1024;i++){
    const z=raw[10*i]
    if(Number.isFinite(z) && 1/(1+Math.exp(-z))>=minimum)cells.push(i)
  }
  const origin=k=>Math.max(0,Math.min(1-size,(k+.5)/32-size/2))
  const crops=[]
  for(const i of cells.sort((a,b)=>raw[10*b]-raw[10*a])){
    const x=origin(i%32),y=origin(i>>5)
    if(crops.some(([u,v])=>Math.max(Math.abs(x-u),Math.abs(y-v))<.6*size))continue
    crops.push([x,y,size])
    if(crops.length===limit)break
  }
  return crops
}

export function projectCones(items,crop,threshold=focusPolicy.threshold){
  if(!Array.isArray(items) || !Array.isArray(crop) || crop.length!==3 ||
     !Number.isFinite(threshold) || threshold<0 || threshold>1)return []
  const [u,v,s]=crop
  if(![u,v,s].every(Number.isFinite) || u<0 || v<0 || s<=0 || u+s>1 || v+s>1)return []
  const projected=[]
  for(const item of items){
    if(item?.label!=='traffic cone' || !Number.isFinite(item.score) ||
       item.score<threshold || item.score>1 || !Array.isArray(item.box) || item.box.length!==4)continue
    const [x,y,w,h]=item.box
    if(![x,y,w,h].every(Number.isFinite) || x<0 || y<0 || w<=0 || h<=0 ||
       x+w>1.00001 || y+h>1.00001)continue
    // Ignore fragments touching an artificial edge, but allow image borders.
    if((u>0 && x<.02) || (v>0 && y<.02) ||
       (u+s<1 && x+w>.98) || (v+s<1 && y+h>.98))continue
    if(Math.min(w*s,h*s)>=.08)continue
    projected.push({label:item.label,score:item.score,box:[u+x*s,v+y*s,w*s,h*s]})
  }
  return projected
}

export function mergeFocus(base,extra){
  if(!extra.length)return base
  const cones=base.filter(p=>p.label==='traffic cone')
  const rest=base.filter(p=>p.label!=='traffic cone')
  return rest.concat(suppress(cones.concat(extra),.35)).sort((a,b)=>b.score-a.score)
}

// One live crop at most. Estimate cost from this frame, reserving time for
// depth and rendering. The caller still drops any result older than 2s.
export async function scanFocus({crops,photo,started,clock,read,closed}){
  const areas=[],extra=[]
  const limit=photo?focusPolicy.photo.limit:focusPolicy.live.limit
  for(const crop of crops.slice(0,limit)){
    if(closed())return {areas:[],extra:[],reason:'closed'}
    if(!photo){
      const elapsed=clock()-started
      if(!Number.isFinite(elapsed)||elapsed<0||elapsed>700)return {areas,extra,reason:'budget'}
    }
    try{
      const found=await read(crop)
      if(!Array.isArray(found))throw Error('Geçersiz yakın tarama çıktısı.')
      if(closed())return {areas:[],extra:[],reason:'closed'}
      extra.push(...projectCones(found,crop))
      areas.push(crop)
    }catch{
      if(closed())return {areas:[],extra:[],reason:'closed'}
      // A failed optional crop must not erase the normal full-frame result.
      return {areas,extra,reason:'failed'}
    }
  }
  return {areas,extra,reason:areas.length?'scanned':'none'}
}
