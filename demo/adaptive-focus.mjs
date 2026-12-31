import {projectCones} from './cone-focus.mjs'
import {overlap} from './street-head.mjs'

export const adaptiveFocusPolicy=Object.freeze({hint:.60,threshold:.72,budget:500})

// Each model emits four groups of five values per cell. Only the
// first logit (traffic cone) may schedule a crop. It never creates a box.
export function planAdaptive(raw,grid=48,hint=adaptiveFocusPolicy.hint){
  if(![32,40,48].includes(grid)||!(raw instanceof Float32Array)||raw.length!==grid*grid*4*5)throw Error('Koni tarama verisi geçersiz.')
  const gate=Math.log(hint/(1-hint)),stripes=[0,0,0,0]
  for(let y=Math.round(.3*grid);y<Math.round(.8*grid);y++)for(let x=0;x<grid;x++){
    const z=raw[(y*grid+x)*20]
    if(Number.isFinite(z)&&z>gate)stripes[Math.floor(4*x/grid)]+=z-gate
  }
  // Pairs of adjacent stripes cover the left, middle and right half.
  // On ties prefer the middle, then the left.
  const left=stripes[0]+stripes[1],middle=stripes[1]+stripes[2],right=stripes[2]+stripes[3]
  const best=Math.max(left,middle,right)
  if(!best)return null
  const u=middle===best ? .25 : left===best ? 0 : .50
  return [u,.30,.50]
}

function combine(full,extra){
  const items=full.slice()
  extra.sort((a,b)=>b.score-a.score)
  const matches=(p,box)=>p.label==='traffic cone'&&overlap(p.box,box)>.35
  for(const candidate of extra){
    if(items.length>=20)break
    if(!items.some(p=>matches(p,candidate.box)))items.push(candidate)
  }
  // Blend coordinates once per match, keeping the full-frame score and
  // rejecting shifts that introduce an overlap with a different cone.
  const used=new Set()
  for(let i=0;i<full.length;i++){
    const p=full[i]
    if(p.label!=='traffic cone')continue
    const q=extra.find(d=>!used.has(d)&&matches(d,p.box))
    if(!q)continue
    const box=p.box.map((v,j)=>(v+q.box[j])/2)
    if(items.some((d,j)=>j!==i&&matches(d,box)))continue
    items[i]={...p,box}
    used.add(q)
  }
  return items
}

export async function scanAdaptive({full,proposal,photo,focus,started,clock,closed,read},policy=adaptiveFocusPolicy){
  if(closed())return {items:[],info:null}
  if(!photo&&!focus)return {items:full,info:null}
  const skip=reason=>({items:full,info:{areas:[],scanned:0,reason}})
  if(!proposal)return skip('none')
  if(!photo){
    const elapsed=clock()-started
    if(!Number.isFinite(elapsed)||elapsed<0||elapsed>policy.budget)return skip('budget')
  }
  let found
  try{
    found=await read(proposal)
  }catch{
    return closed()?{items:[],info:null}:skip('failed')
  }
  if(closed())return {items:[],info:null}
  if(!Array.isArray(found))return skip('failed')
  const extra=projectCones(found,proposal,policy.threshold)
  return {items:combine(full,extra),info:{areas:[proposal],scanned:1,reason:'scanned'}}
}
