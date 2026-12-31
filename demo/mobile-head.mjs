import {overlap,streetLabels,suppress} from './street-head.mjs'

// Parity with ml/mobile_metrics.py. A cell covers 8 × 8 input pixels.
// The four independent labels permit e.g. a doorway inside a storefront.
export const adaptiveCuts=Object.freeze([.70,.72,.62,.60])

// Only the selective full pass opts in. The number of supporting cells
// is already available while voting, without another model or crop.
export function keepLandmark({label,box:[,,w,h],score},votes,grid){
  if(label==='entrance')return votes>=Math.min(3,.25*grid*grid*w*h)
  if(label==='storefront')return Math.min(w,h)>=.08||score>=.70
  return true
}

export function decodeMobile(raw,cuts,grid=32,accept=null){
  if(![32,40,48].includes(grid) || raw?.length!==grid*grid*4*5 || cuts?.length!==4 ||
      !Array.from(cuts).every(n=>Number.isFinite(n)&&n>=.6&&n<=1)){
    throw Error('Geçersiz mobil model çıktısı veya eşiği.')
  }
  const candidates=[]
  const radius=n=>Math.exp(Math.min(2.8,Math.max(-3,n)))/grid
  for(let i=0;i<raw.length;i+=5){
    const z=raw[i]
    if(!Number.isFinite(z)||z<Math.log(.6/.4))continue
    const cell=Math.floor(i/20),label=streetLabels[(i/5)%4]
    const u=(cell%grid+.5+raw[i+1])/grid,v=(Math.floor(cell/grid)+.5+raw[i+2])/grid
    if(![u,v,raw[i+3],raw[i+4]].every(Number.isFinite))continue
    const w=radius(raw[i+3]),h=radius(raw[i+4])
    const x=Math.max(0,u-w),y=Math.max(0,v-h)
    const box=[x,y,Math.min(1,u+w)-x,Math.min(1,v+h)-y]
    if(Math.min(box[2],box[3])>=.007)candidates.push({label,box,score:1/(1+Math.exp(-z))})
  }
  const result=[]
  for(const p of suppress([...candidates])){
    if(p.score<cuts[streetLabels.indexOf(p.label)])continue
    if(p.label==='traffic cone'){result.push(p);continue}
    // Nearby lower scoring cells can refine the extent but cannot create a hit.
    const box=[0,0,0,0]
    let total=0,votes=0
    for(const q of candidates){
      if(q.label!==p.label||overlap(q.box,p.box)<.35)continue
      const weight=q.score**3
      total+=weight
      votes++
      for(let j=0;j<4;j++)box[j]+=weight*q.box[j]
    }
    const voted={...p,box:box.map(n=>n/total)}
    if(!accept||accept(voted,votes,grid))result.push(voted)
  }
  return suppress(result)
}
