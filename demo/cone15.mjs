// The verifier looks only at a local patch of the original 256x256 frame.
// Each output channel has its own scale for signed byte weights.
import {cone15Weights} from './cone15-weights.mjs'
const shapes=[[12,27],[20,108],[28,180],[48,252],[6,48]]

export function unpackCone(blocks){
  if(!Array.isArray(blocks)||blocks.length!==shapes.length)throw Error('Eksik koni modeli.')
  return shapes.map(([count,width],i)=>{
    const {weights,scale,bias}=blocks[i]
    const bytes=atob(weights)
    if(bytes.length!==count*width||bias?.length!==count||scale?.length!==count||
       !bias.every(Number.isFinite)||!scale.every(v=>Number.isFinite(v)&&v>0))throw Error('Geçersiz koni modeli.')
    const w=new Float32Array(bytes.length)
    for(let k=0;k<bytes.length;k++){
      const n=bytes.charCodeAt(k)
      w[k]=(n>=128?n-256:n)*scale[Math.floor(k/width)]
    }
    return {w,b:Float32Array.from(bias),width,count}
  })
}

const layers=unpackCone(cone15Weights)
const clamp=v=>Math.min(255,Math.max(0,v))
function sample(rgb,[x,y,w,h],tile){
  let i=0
  for(let j=0;j<24;j++){
    const v=clamp((y+h*((j+.5)/12-.5))*256-.5),top=Math.floor(v),b=v-top
    const bottom=Math.min(255,top+1)
    for(let k=0;k<24;k++){
      const u=clamp((x+w*((k+.5)/12-.5))*256-.5),left=Math.floor(u),a=u-left
      const right=Math.min(255,left+1)
      for(let c=0;c<3;c++){
        const p=rgb[(256*top+left)*3+c]*(1-a)+rgb[(256*top+right)*3+c]*a
        const q=rgb[(256*bottom+left)*3+c]*(1-a)+rgb[(256*bottom+right)*3+c]*a
        tile[i++]=(Math.fround(p*(1-b)+q*b)-127.5)/64
      }
    }
  }
}

// One 3x3 neighbourhood per stride-two output. Reuse a bounded workspace
// across all candidates and both orientations, then clear it in finally.
function run(buf,flip){
  let src=buf.tile,dst=buf.a,side=24,channels=3
  for(let i=0;i<5;i++){
    const {w,b,count,width}=layers[i]
    const conv=i<3
    const size=conv?side/2:1
    let index=0
    for(let y=0;y<size;y++)for(let x=0;x<size;x++){
      const inputs=conv?buf.patch:src
      if(conv){
        let pos=0
        for(let j=2*y-1;j<=2*y+1;j++)for(let k=2*x-1;k<=2*x+1;k++){
          if(j<0||k<0){
            inputs.fill(0,pos,pos+channels)
            pos+=channels
          }else{
            const start=(j*side+(flip&&i===0?side-1-k:k))*channels
            for(let c=0;c<channels;c++)inputs[pos++]=src[start+c]
          }
        }
      }
      for(let n=0;n<count;n++){
        let z=b[n]
        const start=n*width
        for(let t=0;t<width;t++)z+=inputs[t]*w[start+t]
        dst[index++]=i<4?Math.max(0,z):z
      }
    }
    src=dst
    dst=dst===buf.a?buf.b:buf.a
    channels=count
    side=size
  }
  return src.slice(0,6)
}

export function coneEvidence(rgb,boxes,strict=false){
  if(!boxes.length)return []
  if(!(rgb instanceof Uint8Array)||rgb.length!==256*256*3||boxes.length>36)throw Error('Koni tarama verisi eksik.')
  const buf={tile:new Float32Array(1728),a:new Float32Array(1728),b:new Float32Array(720),patch:new Float32Array(180)}
  try{
    return boxes.map(box=>{
      sample(rgb,box,buf.tile)
      const first=run(buf,false),second=run(buf,true)
      const agreement=strict?[Math.min(first[0],second[0]),Math.min(first[1],second[1])]:null
      second[2]*=-1
      for(let i=0;i<6;i++)first[i]=(first[i]+second[i])*.5
      if(!first.every(Number.isFinite))throw Error('Koni ölçümü geçersiz.')
      return strict?[...first,...agreement]:first
    })
  }finally{
    for(const a of Object.values(buf))a.fill(0)
  }
}
