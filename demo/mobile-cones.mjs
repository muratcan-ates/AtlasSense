import {focusPolicy,projectCones} from './cone-focus.mjs'
import {overlap,streetLabels} from './street-head.mjs'

// This policy uses the 384px mobile graph. Apply the stricter cuts AFTER
// normal decoding, so a different class cut cannot change voting or NMS.
export const mobileConePolicy=Object.freeze({
  cuts:Object.freeze([.70,.72,.64,.66]),
  threshold:focusPolicy.threshold,
  crops:Object.freeze([Object.freeze([0,.30,.50]),Object.freeze([.50,.30,.50])]),
  budget:Object.freeze([500,1000])
})

function supplement(base,extra){
  // Scores from enlarged crops are not calibrated against the original.
  // A new cone may fill a gap but must never move or evict a full-frame box.
  for(const candidate of extra.sort((a,b)=>b.score-a.score)){
    if(base.length>=20)break
    if(base.some(p=>p.label===candidate.label && overlap(p.box,candidate.box)>.35))continue
    base.push(candidate)
  }
  return base
}

export async function scanMobileCones({full,photo,focus,first=0,started,clock,closed,read}){
  if(closed())return {items:[],info:null}
  const {cuts,crops,budget}=mobileConePolicy
  const base=full.filter(item=>item.score>=cuts[streetLabels.indexOf(item.label)])
  // XR textures expire at the first await. Keep only the already decoded
  // full-frame result unless the caller has a stable camera or photo canvas.
  if(!photo&&!focus)return {items:base,info:null}
  const areas=[],extra=[]
  let reason='scanned'
  for(let i=0;i<crops.length;i++){
    if(closed())return {items:[],info:null}
    if(!photo){
      const elapsed=clock()-started
      if(!Number.isFinite(elapsed)||elapsed<0||elapsed>budget[i]){
        reason='budget'
        break
      }
    }
    const crop=crops[photo?i:(first+i)%crops.length]
    try{
      const found=await read(crop)
      if(closed())return {items:[],info:null}
      if(!Array.isArray(found))throw Error('Geçersiz yakın tarama çıktısı.')
      extra.push(...projectCones(found,crop))
      areas.push(crop)
    }catch{
      // An optional crop failure leaves previous successful passes intact.
      reason='failed'
      break
    }
  }
  if(closed())return {items:[],info:null}
  return {items:supplement(base,extra),info:{areas,scanned:areas.length,reason}}
}
