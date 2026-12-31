import {overlap} from './street-head.mjs'

// These are normalised full-frame image coordinates. A match only establishes
// short-term consistency, never the identity or 3D position of a place.
const maxGap=2000
const dimension=n=>Number.isSafeInteger(n)&&n>0
const similar=(a,b)=>Math.min(a,b)>=Math.max(a,b)*2/3

function usable(d){
  if(typeof d?.label!=='string' || !d.label.trim() || d.label==='N/A' ||
     !Number.isFinite(d.score) || d.score<.6 || d.score>1 ||
     !Array.isArray(d.box) || d.box.length!==4)return false
  const [x,y,w,h]=d.box
  return [x,y,w,h].every(Number.isFinite) && x>=0 && y>=0 && w>0 && h>0 &&
    x+w<=1.001 && y+h<=1.001
}

function match(shops,previous){
  const pairs=[]
  for(const {index,box} of shops){
    for(const prior of previous){
      if(!similar(box[2],prior[2]) || !similar(box[3],prior[3]))continue
      const iou=overlap(box,prior)
      if(iou>=.4)pairs.push({index,prior,iou})
    }
  }
  // Prefer the strongest spatial agreement. Neither side can vote twice.
  const used=new Set(),confirmed=new Set()
  for(const {index,prior} of pairs.sort((a,b)=>b.iou-a.iou)){
    if(used.has(prior) || confirmed.has(index))continue
    used.add(prior)
    confirmed.add(index)
  }
  return confirmed
}

// One instance per ordinary camera session. Keep just the last accepted
// storefront rectangles, without pixels, depth, identities or non-shop history.
export class StreetTemporal{
  #previous=null

  reset(){this.#previous=null}

  update(items,frame){
    const last=this.#previous
    this.reset()
    if(!Array.isArray(items))return {items:[],pending:0}
    const current=items.slice(0,100).filter(usable)
    const shops=[]
    for(const [index,d] of current.entries()){
      if(d.label!=='storefront' || shops.length===20)continue
      if(shops.some(p=>overlap(p.box,d.box)>.8))continue
      shops.push({index,box:d.box.slice()})
    }
    const {time,width,height}=frame??{}
    const valid=dimension(width)&&dimension(height)&&Number.isFinite(time)&&time>=0&&
      (!last || time>last.time)
    const adjacent=valid && last && width===last.width && height===last.height &&
      time-last.time<=maxGap
    const confirmed=match(shops,adjacent?last.boxes:[])
    if(valid)this.#previous={time,width,height,boxes:shops.map(p=>p.box)}
    return {
      items:current.filter((d,i)=>d.label!=='storefront'||confirmed.has(i)),
      pending:shops.length-confirmed.size
    }
  }
}
