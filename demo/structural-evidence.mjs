// Opt-in image+depth bridge. Keep the semantic map, pose graph and manual
// palace stops completely independent. RGB bytes only live in this call.
import {describeStructuralFeatures} from './structural-features.mjs'
import {structuralCapturePose,structuralDepthPoint} from './semantic-map.mjs'
import {partialBox} from './street-view.mjs'

const eligible=det=>det&&['entrance','storefront'].includes(det.label)&&
  Number.isFinite(det.score)&&det.score>=.6&&det.score<=1&&
  Array.isArray(det.box)&&det.box.length===4&&det.box.every(Number.isFinite)&&
  det.box[0]>=0&&det.box[1]>=0&&det.box[2]>0&&det.box[3]>0&&
  det.box[0]+det.box[2]<=1&&det.box[1]+det.box[3]<=1&&!partialBox(det.box)

export function structuralObservations(snapshot,detections,frame){
  if(!structuralCapturePose(snapshot)||!Array.isArray(detections)||!frame)return []
  const boxes=detections.slice(0,100).filter(eligible).sort((a,b)=>b.score-a.score).slice(0,6)
  const observations=[]
  for(const {label,box} of boxes){
    const features=describeStructuralFeatures(frame,box).map(feature=>{
      const xyz=structuralDepthPoint(snapshot,box,feature.u,feature.v)
      return xyz?Object.freeze({...feature,xyz}):null
    }).filter(Boolean)
    observations.push({label,box:Object.freeze(box.slice()),features})
  }
  // No duplicate evidence, even across labels/overlapping boxes. Refuse a
  // pixel whose semantic ownership is contested rather than guessing.
  const margin=3/Math.max(1,Math.min(frame.width,frame.height))
  return Object.freeze(observations.map((o,i)=>Object.freeze({...o,features:Object.freeze(o.features.filter(f=>
    !observations.some((other,j)=>j!==i&&other.features.some(g=>Math.hypot(f.u-g.u,f.v-g.v)<=margin))))})))
}

export function fromStructuralCanvas(snapshot,items,canvas){
  if(!structuralCapturePose(snapshot)||!Array.isArray(items)||!items.slice(0,100).some(eligible))return []
  let data
  try{
    const {width,height}=canvas
    if(![width,height].every(n=>Number.isInteger(n)&&n>0&&n<=640))return null
    data=canvas.getContext('2d').getImageData(0,0,width,height).data
    if(!(data instanceof Uint8ClampedArray)||data.length!==4*width*height)return null
    return structuralObservations(snapshot,items,{data,width,height})
  }catch{return null}
  finally{if(data instanceof Uint8ClampedArray)data.fill(0)}
}
