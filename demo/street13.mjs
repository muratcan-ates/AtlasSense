// Same input scaling and vote ordering as ml/street13_policy.py.
// Only load this policy when the separately trained graph is requested.
import {planAdaptive,scanAdaptive} from './adaptive-focus.mjs'

export const street13Policy=Object.freeze({
  side:256,cuts:Object.freeze([0.66, 0.76, 0.64, 0.7]),hint:0.6,threshold:0.68,
  budget:500,shop_min:0.08,votes:1
})

export function keepStreet13({label,box:[,,w,h],score},votes,grid){
  if(label==='entrance')return votes>=Math.min(street13Policy.votes,.25*grid*grid*w*h)
  if(label==='storefront')return Math.min(w,h)>=street13Policy.shop_min||score>=.70
  return true
}

export function prepareStreet13(raw,decode){
  const {side,cuts,hint}=street13Policy
  return {full:decode(raw,cuts,side/8,keepStreet13),proposal:planAdaptive(raw,side/8,hint)}
}

export function scanStreet13(frame){
  return scanAdaptive(frame,street13Policy)
}
