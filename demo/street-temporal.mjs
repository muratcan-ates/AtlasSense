import {overlap} from './street-head.mjs'
import {coneSignals,showCone} from './cone-track.mjs'
import {coneRule} from './cone16-rule.mjs'

// A match in normalised full-frame coordinates establishes only short-term
// consistency, never the identity, distance or 3D position of an object.
const maxShopGap=2000
const maxObstacleGap=750
const dimension=n=>Number.isSafeInteger(n)&&n>0
const similar=(a,b)=>Math.min(a,b)>=Math.max(a,b)*2/3
const obstacle=d=>d.label==='traffic cone'||d.label==='trash can'

function usable(d){
  if(typeof d?.label!=='string' || !d.label.trim() || d.label==='N/A' ||
     !Number.isFinite(d.score) || d.score<.6 || d.score>1 ||
     !Array.isArray(d.box) || d.box.length!==4)return false
  const [x,y,w,h]=d.box
  return [x,y,w,h].every(Number.isFinite) && x>=0 && y>=0 && w>0 && h>0 &&
    x+w<=1.001 && y+h<=1.001
}

// Never delay a large, low-in-frame, high-scoring or relatively near box.
// Relative inverse depth can exempt a detection but cannot prove it is far.
function needsRepeat(d){
  const [,y,w,h]=d.box
  const near=Number.isFinite(d.depth)&&d.depth>=.75&&d.depth<=1
  return d.score<.72 && Math.min(w,h)<.08 && Math.max(w,h)<.16 && y+h+Number.EPSILON<.9 && !near
}

function candidates(items,isObstacle){
  const rows=[]
  for(const [index,d] of items.entries()){
    if(!(isObstacle?obstacle(d):d.label==='storefront'))continue
    rows.push({index,label:d.label,box:d.box.slice(),wait:!isObstacle||needsRepeat(d)})
  }
  // An overlapping weak candidate must not hide an immediate observation.
  if(isObstacle)rows.sort((a,b)=>a.wait-b.wait||items[b.index].score-items[a.index].score)
  const unique=[]
  for(const row of rows){
    if(unique.some(p=>p.label===row.label&&overlap(p.box,row.box)>.8))continue
    unique.push(row)
    if(unique.length===20)break
  }
  return unique
}

// This helper is also used by the offline trainer, so proposal deduplication
// and the 20-item cap agree during fitting and in the camera.
export function coneRows(items){
  return candidates(items,true).filter(d=>d.label==='traffic cone')
}

function accept(rows,previous,minOverlap,accepted){
  const pairs=[]
  for(const {index,label,box} of rows){
    for(const prior of previous){
      if(label!==prior.label || !similar(box[2],prior.box[2]) || !similar(box[3],prior.box[3]))continue
      const iou=overlap(box,prior.box)
      if(iou>=minOverlap)pairs.push({index,prior,iou})
    }
  }
  // Neither side can vote twice. Immediate observations participate in the
  // assignment, so a neighbouring weak box cannot reuse their previous vote.
  const used=new Set()
  for(const {index,prior} of pairs.sort((a,b)=>b.iou-a.iou)){
    if(used.has(prior) || accepted.has(index))continue
    used.add(prior)
    accepted.add(index)
  }
  let pending=0
  for(const {index,wait} of rows){
    if(!wait)accepted.add(index)
    else if(!accepted.has(index))pending++
  }
  return pending
}

// Retain one frame of geometry and optionally unmatched cone boxes from
// one more frame. No pixels, depth, people,
// model scores or identities survive the call.
const geometry=rows=>rows.map(({label,box})=>({label,box}))

export class StreetTemporal{
  #previous=null
  #confirmObstacles
  #confirmCones

  constructor({confirmObstacles=false,confirmCones=false}={}){
    this.#confirmObstacles=confirmObstacles===true
    this.#confirmCones=this.#confirmObstacles&&confirmCones===true
  }

  reset(){this.#previous=null}

  update(items,frame){
    const last=this.#previous
    this.reset()
    if(!Array.isArray(items))return {items:[],pending:0,pendingObstacles:0}
    const current=items.slice(0,100).filter(usable)
    const shops=candidates(current,false)
    const obstacles=this.#confirmObstacles?candidates(current,true):[]
    const {time,width,height}=frame??{}
    const valid=dimension(width)&&dimension(height)&&Number.isFinite(time)&&time>=0&&
      (!last || time>last.time)
    const gap=valid && last && width===last.width && height===last.height ? time-last.time : Infinity
    const accepted=new Set()
    const pending=accept(shops,gap<=maxShopGap?last.shops:[],.4,accepted)
    const recent=gap<=maxObstacleGap
    const regular=this.#confirmCones?obstacles.filter(d=>d.label!=='traffic cone'):obstacles
    let pendingObstacles=accept(regular,recent?last.obstacles:[],.3,accepted)
    const next={time,width,height,shops:geometry(shops),obstacles:geometry(regular)}
    if(this.#confirmCones){
      const cones=obstacles.filter(d=>d.label==='traffic cone')
      const older=recent&&time-last.spareTime<=1100?last.spare:[]
      const {votes,unused}=coneSignals(current,cones,recent?last.cones:[],older,valid?width/height:1)
      for(const vote of votes){
        if(showCone(current[vote.index],vote,coneRule))accepted.add(vote.index)
        else pendingObstacles++
      }
      next.cones=cones.map(row=>row.box)
      next.spare=unused
      next.spareTime=recent?last.time:null
    }
    if(valid)this.#previous=next
    return {
      items:current.filter((d,i)=>accepted.has(i)||
        (d.label!=='storefront'&&(!this.#confirmObstacles||!obstacle(d)))),
      pending,pendingObstacles
    }
  }
}
