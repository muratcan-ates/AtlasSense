// Geometry always comes from this capture. A short appearance history can
// break a tie between already plausible positions, never supply depth or
// landmark confirmation. It is private to the current SemanticMap.
import {appearanceDistance} from './cone-appearance.mjs'
import {streetDistance,validStreetAppearance} from './street-appearance.mjs'
import {overlap} from './street-head.mjs'

export const streetLabel=label=>label==='trash can'||label==='entrance'||label==='storefront'
const recent=(view,time)=>(view?.looks??[]).filter(s=>time-s.time<8000)
const comparable=(a,b)=>Math.min(a,b)>=.5*Math.max(a,b)

// A partial doorway or shop can shift its measured centre by over half
// a metre as it crosses the edge. Waiting for a complete box works in both
// directions, even if the session starts on a fragment or crops two axes.
export function partialBox([x,y,w,h]){
  return x<=.002 || y<=.002 || x+w>=.998 || y+h>=.998
}

export function streetEvidence(item,appearance){
  if(validStreetAppearance(item.label,appearance))item.look=Object.freeze(appearance.slice())
}

export function updateStreetView(point,prior,time){
  const looks=recent(prior,time)
  // Do not teach a track its own guess.
  if(point.look && !point.visualMatch)looks.push({look:point.look,time})
  return {looks:looks.slice(-4)}
}

// Near centres can also describe two different objects. Check actual depth,
// both image dimensions and overlap. Include nested crops missed by IoU-only
// suppression, without collapsing a doorway into a shop or its neighbour.
export function streetDuplicate(a,b,d){
  if(d>=.25 || Math.abs(a.z-b.z)>.12)return false
  const [,,w,h]=a.box,[,,bw,bh]=b.box
  if(!comparable(w,bw)||!comparable(h,bh))return false
  const iou=overlap(a.box,b.box)
  const intersection=iou*(w*h+bw*bh)/(1+iou)
  if(iou<.40 && (iou<.20 || intersection<.78*Math.min(w*h,bw*bh)))return false
  const difference=streetDistance(a.label,a.look,b.look)
  return difference===null || difference<.55
}

function evidence(p,track,time){
  if(!p.look)return null
  const past=recent(track.view,time)
  if(past.length<2)return null
  const scores=past.map(s=>p.label==='traffic cone'?appearanceDistance(s.look,p.look):
    streetDistance(p.label,s.look,p.look))
  if(scores.filter(d=>d!==null && d<=.20).length>=2 && !scores.some(d=>d>=.55))return 'same'
  if(scores.every(d=>d!==null && d>=.55))return 'different'
  return null
}

export function supportsReturn(point,previous,time){
  return streetLabel(point.label) && previous.settled && !point.visualMatch &&
    evidence(point,previous,time)==='same'
}

// Every alternative must disagree. Check both directions of the matching
// graph. A weak or missing summary leaves the original tie unresolved.
export function visualChoice(edges,points,time){
  let chosen=null
  for(const edge of edges){
    if(edge.d>.35)return null
    const verdict=evidence(points[edge.i],edge.track,time)
    if(!verdict)return null
    if(verdict==='same'){
      if(chosen || edge.d>.2)return null
      chosen=edge
    }
  }
  return chosen
}
