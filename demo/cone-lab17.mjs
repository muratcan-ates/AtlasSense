// All distances here belong to the illustrated street in drawPair. Only the
// detector boxes and depth frame are synthetic. No ground-truth ID or cone
// coordinate is provided to the tracker. Seeking replays the whole prefix.
import {testCamera,measure} from './motion.mjs'
import {SemanticMap,snapshotDepth} from './semantic-map.mjs'
import {conePositions,pairText} from './pair-example.mjs'

// Phone lateral/forward displacement, depth error (cm), duplicate box (0/1).
// The left cone is undetected in the fourth shot.
const path=[
  [-38, 0, 0,0],
  [-18, 4, 2],
  [ 12, 9,-3,1],
  [ 38,12, 4],
  [ 14, 8,-2],
  [-12, 3, 1],
  [-38, 0, 0,0]
]
const centers=conePositions.map(x=>[x,-1.13,-2.55])

function boxAt(camera,position){
  const {screen:[u,v],front}=measure(position,camera)
  const w=.34*camera.projection[0]/(2*front),h=.58*camera.projection[5]/(2*front)
  return [u-w/2,v-h/2,w,h]
}

export function replayConeLab(index){
  if(!Number.isInteger(index)||index<0||index>=path.length)throw RangeError('Geçersiz adım.')
  const map=new SemanticMap()
  for(let i=0;i<=index;i++){
    const [offset,advance,noise,duplicate]=path[i],time=i*300
    const camera={...testCamera({x:offset/100,forward:advance/100,aspect:880/560}),time}
    const proposals=[]
    function add([x,y,z],score){
      proposals.push({label:'traffic cone',score,box:boxAt(camera,[x,y,z])})
    }
    if(i!==3)add(centers[0],i%2 ? .89 : .94)
    add(centers[1],.91)
    if(duplicate!==undefined){
      const [x,y,z]=centers[duplicate]
      // At step three the secondary box scores higher, despite being
      // farther from the right cone's established world-space position.
      add([x+Math.sign(x)*.11,y,z],i===2 ? .96 : .79)
    }
    if(i%2)proposals.reverse()
    const depth=2.55+(noise-advance)/100
    const sensor={width:192,height:128,getDepthInMeters:()=>depth}
    const now=time+20
    const current=map.ingest(snapshotDepth(camera,sensor),proposals,now)
    if(i!==index)continue
    const markers=map.visible(now)
    const objects=current.map(p=>{
      const {right,y,front}=measure(p.xyz,camera)
      return {...p,box:boxAt(camera,p.xyz),xyz:[right,y,front]}
    }).sort((a,b)=>a.number-b.number)
    // Plot each noisy estimate independently of matches, in world X.
    const estimates=proposals.map(({box:[left,,width]})=>
      camera.worldFromCamera[12]+(2*left+width-1)*depth/camera.projection[0])
    return {sample:true,showLateral:true,objects,camera,offset,markers,estimates,duplicate}
  }
}

function lateral(cm){
  return cm===0?'ortada':Math.abs(cm)+' cm '+(cm>0?'sağda':'solda')
}

export function labText(frame,index){
  const event=frame.duplicate!==undefined?(frame.duplicate?'Sağdaki':'Soldaki')+' koni için iki kutu geldi. ':
    index===3?'Sol koni bu karede algılanmadı. ':index===4?'Sol koni yeniden algılandı. ':''
  const numbers=frame.objects.map(p=>p.number).join(' ve ')||'yok'
  const label=frame.objects.length>1?'Güncel işaretler':'Güncel işaret'
  return 'Adım '+(index+1)+' / '+path.length+'. '+event+frame.estimates.length+' kutu, haritada '+
    frame.markers.length+' koni. '+label+' '+numbers+'. Telefon '+lateral(frame.offset)+'.'
}

const by=id=>document.getElementById(id)

function dot(x,label='',remembered=false){
  const mark=document.createElement('span')
  mark.style.left=50+x*100+'%'
  mark.textContent=label
  if(remembered)mark.className='past'
  return mark
}

function row(marker,offset){
  const li=document.createElement('li')
  const title=document.createElement('strong')
  const coords=document.createElement('span')
  const x=Math.round(marker.xyz[0]*100)
  title.textContent='Koni '+marker.number+(marker.current?'':' · Son konum')
  // Never report a direction to an unseen cone as a fresh measurement.
  coords.textContent='Haritada '+lateral(x)+(marker.current?' · Telefona göre '+lateral(x-offset):'')
  li.append(title,coords)
  return li
}

export function bindConeLab(restart){
  const toggle=by('coneLabToggle'),panel=by('coneLabPanel'),help=by('pairHelp')
  const normal=help.textContent
  const experiment='Telefon 36 cm aralıklı iki koninin önünden geçip geri dönüyor. Kamera ve model kapalı.'
  toggle.onchange=()=>restart()
  return {
    enabled:()=>toggle.checked,
    replay:replayConeLab,
    reset(){
      toggle.checked=false
      panel.hidden=true
      help.textContent=normal
    },
    describe(frame,index,visible){
      const enabled=toggle.checked
      panel.hidden=!enabled||!visible
      help.textContent=enabled?experiment:normal
      if(!enabled)return pairText(frame,index)
      if(visible){
        by('coneLabBoxes').replaceChildren(...frame.estimates.map(x=>dot(x)))
        by('coneLabMarkers').replaceChildren(...frame.markers.map(p=>dot(p.xyz[0],p.number,!p.current)))
        by('coneLabPhone').replaceChildren(dot(frame.offset/100))
        by('coneLabPositions').replaceChildren(...frame.markers.map(p=>row(p,frame.offset)))
      }
      return labText(frame,index)
    }
  }
}
