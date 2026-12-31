// Replay only synthetic observations. No camera, model, map or storage from
// a real session is used. Seeking always rebuilds the same ordered timeline.
import {testCamera,measure} from './motion.mjs'
import {SemanticMap,snapshotDepth} from './semantic-map.mjs'

export const conePositions=Object.freeze([-.18,.18])
const travel=[-38,-26,-13,0,16,28,38]
export const pairFrames=travel.length
const depth=2.55,aspect=880/560

export function replayPair(index){
  if(!Number.isInteger(index)||index<0||index>=pairFrames)throw RangeError('Geçersiz adım.')
  const map=new SemanticMap()
  for(let i=0;i<=index;i++){
    const x=travel[i]/100,time=i*300
    const camera={...testCamera({x,aspect}),time}
    const detections=conePositions.map((position,j)=>{
      const [u,v]=measure([position,-1.13,-depth],camera).screen
      const w=.34*camera.projection[0]/(2*depth),h=.58*camera.projection[5]/(2*depth)
      return {label:'traffic cone',score:.92-j*.01,box:[u-w/2,v-h/2,w,h]}
    })
    // Both cones remain in the illustration. The detector temporarily
    // misses the right cone at startup, then again after the midpoint.
    const seen=i===0||i===4?detections.slice(0,1):detections.slice()
    if(i%2)seen.reverse()
    const sensor={width:192,height:128,getDepthInMeters(u){
      return depth+(i===5&&u>(.5-x*camera.projection[0]/(2*depth))?.04:0)
    }}
    const now=time+20
    const current=map.ingest(snapshotDepth(camera,sensor),seen,now)
    if(i!==index)continue
    const tracks=map.visible(now)
    const objects=current.map(p=>{
      const [a,b,z]=p.xyz
      const j=Number(a>0)
      return {...p,box:detections[j].box,xyz:[a-x,b,-z]}
    }).sort((a,b)=>a.number-b.number)
    return {sample:true,showLateral:true,objects,camera,offset:travel[i],pending:map.pendingNeighbors,
            last:tracks.filter(p=>!p.current).map(p=>p.number)}
  }
}

export function pairText(frame,index){
  const numbers=frame.objects.map(p=>p.number).join(' ve ')
  const position=frame.offset===0?'ortada':Math.abs(frame.offset)+' cm '+(frame.offset>0?'sağda':'solda')
  const prefix='Adım '+(index+1)+' / '+pairFrames+'. Telefon '+position+'. '
  if(frame.pending)return prefix+'İkinci koni ilk kez algılandı. Ayrı işaret için bir ölçüm daha gerekiyor.'
  if(frame.last.length)return prefix+frame.last.join(', ')+' numaralı koni bu karede algılanmadı. Son konumu bellekte, güncel listede yok.'
  if(index===0)return prefix+'İki koni var. Yalnızca soldaki algılandı. İşaret numarası '+numbers+'.'
  return prefix+(index===5?'Sağdaki koni aynı numarayla geri geldi. ':'')+
    'Güncel işaretler '+numbers+'. İki koni de yerinde duruyor.'
}
