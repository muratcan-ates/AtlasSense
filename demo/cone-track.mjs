import {overlap} from './street-head.mjs'

// Only the coordinates of unexpired cone proposals are kept. A match is
// evidence about a *current* box. It cannot create or move one on its own.
const similar=(a,b)=>Math.min(a,b)>=Math.max(a,b)*2/3

function assign(rows,history,threshold,matches){
  const candidates=[],used=new Set()
  for(const {index,box:a} of rows){
    if(matches.has(index))continue
    for(const b of history){
      if(!similar(a[2],b[2])||!similar(a[3],b[3]))continue
      const iou=overlap(a,b)
      if(iou>=threshold)candidates.push({index,b,iou})
    }
  }
  for(const {index,b,iou} of candidates.sort((a,b)=>b.iou-a.iou)){
    if(used.has(b)||matches.has(index))continue
    matches.set(index,iou)
    used.add(b)
  }
  return used
}

export function coneSignals(items,rows,previous=[],older=[],aspect=1){
  const matches=new Map()
  const used=assign(rows,previous,.15,matches)
  const direct=new Map(matches)
  // One missing observation is allowed only for unused boxes from the
  // previous assignment, with a higher overlap requirement.
  assign(rows,older,.45,matches)
  const votes=rows.map(({index,box})=>{
    const score=items[index].score
    const [x,y,w,h]=box
    const scale=Math.log(w*h)
    const shape=Math.log(w*aspect/h)
    const edge=Math.min(x,y,1-x-w,1-y-h)<.01
    const prior=direct.get(index)??0
    const support=matches.get(index)??0
    const evidence=items[index].coneEvidence
    const measured=Array.isArray(evidence)&&evidence.length===2&&evidence.every(Number.isFinite)
    const [object,alignment]=measured?evidence:[0,0]
    const features=[score,+(score<.66),scale,shape,Math.abs(shape+.55),+edge,y+h,
      support,+!!prior,+(support>0&&!prior),object,alignment]
    return {index,features,prior,support,measured}
  })
  return {votes,unused:previous.filter(box=>!used.has(box))}
}

export function protectedCone({box:[,y,w,h],depth,score}){
  return score>=.85||Math.min(w,h)>=.08||Math.max(w,h)>=.16||
    y+h+Number.EPSILON>=.9||(Number.isFinite(depth)&&depth>=.75&&depth<=1)
}

// This is a veto/confirmation policy, not a calibrated probability. Strong
// patch evidence can release a weak secondary cone before it repeats.
export function showCone(item,{features,support,measured},rule){
  if(protectedCone(item)||item.score>=rule.high)return true
  if(!measured)return item.score>=.72||support>=.3
  const value=features.reduce((sum,x,i)=>sum+x*rule.weights[i],rule.bias)
  const first=item.score>=.72?rule.primary:rule.secondary
  const threshold=support>=.3?Math.min(first,rule.repeat):support>0?Math.min(first,0):first
  return Number.isFinite(value)&&value>=threshold
}
