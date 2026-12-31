// Keep the v0.13 scan schedule. Additional cone cells are proposals only.
// See ml/street15_candidates.py and ml/street15_policy.py for the offline path.
import {scanStreet13} from './street13.mjs'
import {prepareStreet14,keepCandidate} from './street14.mjs'
import {overlap} from './street-head.mjs'
import {projectCones} from './cone-focus.mjs'
import {coneEvidence} from './cone15.mjs'

export const street15Policy=Object.freeze({floor:.24,limit:16,veto:-2.5,restore:2,add:2,adjust:.25,refine:.5})
// Additional checks apply only to new proposals, never to a retained
// v0.14 cone. The two orientations share one patch, not independent frames.
export const strict15Policy=Object.freeze({object_min:Math.log(19),alignment_min:0})
const cone='traffic cone'
const small=p=>p.label===cone&&Math.min(p.box[2],p.box[3])<.08
const near=(a,b)=>b.label===cone&&overlap(a,b.box)>.35
const floor=Math.log(street15Policy.floor/(1-street15Policy.floor))

export function weakCones(raw){
  if(!(raw instanceof Float32Array)||raw.length!==32*32*20)throw Error('Koni hücreleri geçersiz.')
  const result=[]
  const radius=z=>Math.exp(Math.min(2.8,Math.max(-3,z)))/32
  for(let i=0;i<raw.length;i+=20){
    const z=raw[i]
    if(z<floor)continue
    const cell=i/20
    const u=(cell%32+.5+raw[i+1])/32,v=((cell>>5)+.5+raw[i+2])/32
    const a=radius(raw[i+3]),b=radius(raw[i+4])
    const x=Math.max(0,u-a),y=Math.max(0,v-b)
    const w=Math.min(1,u+a)-x,h=Math.min(1,v+b)-y
    if(Math.min(w,h)>=.007)result.push({label:cone,box:[x,y,w,h],score:1/(1+Math.exp(-z))})
  }
  return result
}

export function extraCones(base,proposals){
  const extra=[]
  for(const p of proposals.sort((a,b)=>b.score-a.score)){
    if(!small(p)||base.some(d=>near(p.box,d))||extra.some(d=>near(p.box,d)))continue
    extra.push(p)
    if(extra.length===street15Policy.limit)break
  }
  return extra
}

function shift(box,out,amount){
  if(!amount)return box
  const [x,y,w,h]=box
  const delta=i=>amount*Math.max(-.45,Math.min(.45,out[i]))
  const u=x+w*(.5+delta(2)),v=y+h*(.5+delta(3))
  const a=w*Math.exp(delta(4))/2,b=h*Math.exp(delta(5))/2
  const l=Math.max(0,u-a),t=Math.max(0,v-b)
  return [l,t,Math.min(1,u+a)-l,Math.min(1,v+b)-t]
}

export function selectCones(base,kept,extra,outputs,strict=false,context=false){
  const results=[],additions=[]
  const policy=street15Policy
  // The temporal filter can reuse two already-computed logits. No RGB,
  // feature map or previous candidate is copied into the output.
  const enrich=(p,out)=>context?{...p,coneEvidence:[out[0],out[1]]}:p
  let n=0
  for(const [i,item] of base.concat(extra).entries()){
    const old=i<base.length,retain=old&&kept[i]
    if(!small(item)){
      if(retain)results.push(item)
      continue
    }
    const out=outputs[n++]
    if(out?.length!==(strict?8:6)||!out.every(Number.isFinite))throw Error('Koni ölçümü geçersiz.')
    const value=Math.log(item.score/Math.max(1e-12,1-item.score))+.5*(out[0]+out[1])
    if(retain){
      if(value<policy.veto)continue
      const box=shift(item.box,out,policy.refine)
      const adjusted=policy.refine&&!results.concat(base.slice(i+1)).some(p=>near(box,p))
      results.push(enrich(adjusted?{...item,box}:item,out))
    }else if(value>=(old?policy.restore:policy.add)){
      if(strict&&(out[6]<strict15Policy.object_min||out[7]<strict15Policy.alignment_min))continue
      const box=shift(item.box,out,policy.adjust)
      // Secondary candidates never outrank a retained 0.14 cone.
      if(Math.min(box[2],box[3])>=.007)additions.push(enrich({label:cone,box,score:.6+.05/(1+Math.exp(-value))},out))
    }
  }
  if(n!==outputs.length)throw Error('Beklenmeyen koni sayısı.')
  for(const p of additions.sort((a,b)=>b.score-a.score)){
    if(results.length>=20)break
    if(!results.some(d=>near(p.box,d)))results.push(p)
  }
  return results
}

export function prepareStreet15(raw,decode){
  return {...prepareStreet14(raw,decode),proposals:weakCones(raw)}
}

export async function scanStreet15(frame,strict=false){
  try{
    const {items,info}=await scanStreet13({...frame,read:async region=>{
      const zoom=await frame.read(region)
      if(frame.closed())return []
      const projected=projectCones(zoom.proposals,region,0)
      frame.proposals.push(...projected)
      return zoom.found
    }})
    if(frame.closed())return {items:[],info:null}
    const kept=items.map(p=>keepCandidate(p,frame.logits))
    const extra=extraCones(items,frame.proposals)
    const boxes=items.concat(extra).filter(small).map(p=>p.box)
    const outputs=coneEvidence(frame.rgb,boxes,strict)
    return {items:selectCones(items,kept,extra,outputs,strict,frame.coneContext),info}
  }finally{
    frame.logits.fill(0)
    frame.rgb.fill(0)
  }
}
