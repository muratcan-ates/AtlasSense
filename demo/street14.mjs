// One v0.13 graph. No second classifier download or extra inference pass.
// The same feature order and limits are used in ml/street14_policy.py.
import {prepareStreet13,scanStreet13,street13Policy} from './street13.mjs'
import {streetLabels} from './street-head.mjs'
import {street14Filter} from './street14-filter.mjs'

const grid=street13Policy.side/8
for(const name of streetLabels){
  const rule=street14Filter[name]
  if(!rule||!Array.isArray(rule.weights)||rule.weights.length!==9||
    ![...rule.weights,rule.cut,rule.bias].every(Number.isFinite))throw Error('Geçersiz tespit filtresi.')
  Object.freeze(rule.weights)
  Object.freeze(rule)
}
Object.freeze(street14Filter)

function bounds(start,length){
  const mid=(start+.5*length)*grid,r=Math.max(1,.5*length*grid)
  return [Math.max(0,Math.floor(mid-r)),Math.min(grid-1,Math.floor(mid+r))]
}

export function signals({box:[x,y,w,h],score,label},logits){
  const c=streetLabels.indexOf(label)
  if(c<0||!(w>0&&h>0)||logits?.length!==grid*grid*4)throw Error('Geçersiz tespit.')
  const [left,right]=bounds(x,w),[top,bottom]=bounds(y,h)
  let first=0,second=0,inside=0,outside=0,n=0,m=0
  for(let b=Math.max(0,top-1);b<Math.min(grid,bottom+2);b++){
    for(let a=Math.max(0,left-1);a<Math.min(grid,right+2);a++){
      const z=logits[(b*grid+a)*4+c]
      const p=1/(1+Math.exp(-Math.max(-40,Math.min(40,z))))
      if(a>=left&&a<=right&&b>=top&&b<=bottom){
        if(p>first){second=first;first=p}
        else if(p>second)second=p
        inside+=p
        n++
      }else{
        outside+=p
        m++
      }
    }
  }
  const ratio=Math.log(w/h),density=inside/n
  return [score,Math.log(w*h),ratio,Math.abs(ratio),Number(Math.min(x,y,1-x-w,1-y-h)<.01),
          first,second,density,density-outside/Math.max(m,1)]
}

export function keepCandidate(item,logits){
  const data=signals(item,logits),rule=street14Filter[item.label]
  let value=rule.bias
  for(let j=0;j<data.length;j++)value+=rule.weights[j]*data[j]
  return Number.isFinite(value)&&value>=rule.cut
}

export function prepareStreet14(raw,decode){
  const scan=prepareStreet13(raw,decode)
  // The ONNX tensor is released before the optional crop. Keep only 16 KiB
  // of full-frame logits for this scan and never retain RGB or an XR frame.
  const logits=new Float32Array(grid*grid*4)
  for(let i=0;i<logits.length;i++)logits[i]=raw[i*5]
  return {...scan,logits}
}

export async function scanStreet14(frame){
  try{
    const {items,info}=await scanStreet13(frame)
    if(frame.closed())return {items:[],info:null}
    return {items:items.filter(item=>keepCandidate(item,frame.logits)),info}
  }finally{
    frame.logits.fill(0)
  }
}
