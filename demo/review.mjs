import {location} from './space.mjs'

// The sample is a shared metric map. Photo observations do not have that guarantee.
export function nearStop(event, points){
  const p=event.after
  if(p?.frame!=='sample' || p.layer!==1)return null
  let best=null, bound=2
  for(const stop of points){
    if(stop.layer!==2 || stop.frame!==p.frame)continue
    const distance=Math.hypot(...p.xyz.map((v,i)=>v-stop.xyz[i]))
    if(distance<=bound && (!best || distance<bound)){
      best=stop
      bound=distance
    }
  }
  return best
}

// An unmatched or displaced saved landmark itself also merits review.
export function relatedStopId(event, points){
  return nearStop(event,points)?.id ?? event.imageAnchorId ??
    (event.before?.layer===2 ? event.before.id : undefined)
}

const labels={
  appeared:'Yeni gözlem',
  shifted:'Konum farkı',
  unseen:'Eşleşme yok',
  uncertain:'Belirsiz'
}
const meter=n=>n.toFixed(1).replace('.',',')+' m'
export function describe(event, simulation, rotation, alignment){
  const {type,before,after}=event
  if(type==='uncertain')return 'Nesneleri güvenle eşleştiremedik. İki kareyi yeniden incele.'
  if(type==='unseen')return 'İkinci karede aynı işaret yok. Nesne hâlâ orada olabilir.'
  if(simulation){
    const now=location(after.xyz,rotation)
    if(type==='appeared')return 'Saat '+now.clock+' yönünde, yatay uzaklık '+meter(now.horizontal)+'.'
    const prior=location(before.xyz,rotation)
    return 'Önce saat '+prior.clock+' yönünde '+meter(prior.horizontal)+', şimdi saat '+
      now.clock+' yönünde '+meter(now.horizontal)+'.'
  }
  const side=p=>p.u<.4?'solda':p.u>.6?'sağda':'ortada'
  if(type==='appeared')return 'İkinci karede '+side(after)+' bir işaret var. İlk karede gözden kaçmış olabilir.'
  const dx=after.u-before.u-(alignment?.dx??0)
  const dy=after.v-before.v-(alignment?.dy??0)
  const offset=[]
  if(Math.abs(dx)>=.025)offset.push(dx<0?'daha solda':'daha sağda')
  if(Math.abs(dy)>=.025)offset.push(dy<0?'daha yukarıda':'daha aşağıda')
  return 'Kareler hizalandığında yeni işaret öncekine göre '+offset.join(' ve ')+'.'
}

export function renderReport({events,simulation,rotation,points,loci,inspect,alignment}){
  const by=id=>document.getElementById(id)
  const node=(tag,value,style='')=>{
    const el=document.createElement(tag)
    el.textContent=value
    el.className=style
    return el
  }
  const review=by('review'), list=by('events')
  list.replaceChildren()
  review.hidden=!events.length
  if(review.hidden)return
  by(simulation?'sampleReport':'photoReport').append(review)
  by('reviewTitle').textContent=simulation?'İlk gözleme göre':'Olası farklar'
  by('reviewCount').textContent=events.length+' bulgu'
  by('reviewHint').textContent=simulation
    ? 'Kesik daire önceki konumu gösterir. Yaya hareketi kıyaslamaya dahil edilmez.'
    : 'İşaretler görüntü üzerindeki farkları gösterir. Nesnelerin fiziksel olarak taşındığı kesin değildir.'
  for(const item of events){
    const {type,name,before,after}=item
    const li=document.createElement('li'), detail=document.createElement('div')
    const source=simulation?'':(before??after)?.manual?' · Elle':' · Model'
    detail.append(node('span',labels[type]+(type==='uncertain'?'':source)),node('strong',name),
      node('p',describe(item,simulation,rotation,alignment)))
    const stop=nearStop(item,points)
    const saved=loci.find(l=>l.id===relatedStopId(item,points))
    if(stop || saved){
      const relation=stop?'Yakındaki durak':item.imageAnchorId?'Görüntüde aynı bölgede':'Kayıtlı durak'
      detail.append(node('p',relation+' · '+(saved?.name||stop.name),'relation'))
    }
    li.append(detail)
    if(type!=='uncertain'){
      const place=simulation?'Radarda':'Karede'
      const button=node('button',place+' göster')
      button.type='button'
      button.setAttribute('aria-label',name+' · '+place+' göster')
      button.onclick=()=>inspect(item)
      li.append(button)
    }
    list.append(li)
  }
}

export function drawHistory(group,events,rotation,visible){
  group.replaceChildren()
  function append(tag,attrs){
    const el=document.createElementNS('http://www.w3.org/2000/svg',tag)
    for(const [key,value] of Object.entries(attrs))el.setAttribute(key,value)
    group.append(el)
  }
  const project=p=>{
    const d=location(p.xyz,rotation)
    return [164*d.right/6,-164*d.front/6]
  }
  const ink={stroke:'#ffcd9c',fill:'none','stroke-width':1.8}
  for(const {type,before,after} of events){
    if(!after || !visible.has(after.layer))continue
    const [x,y]=project(after)
    if(type==='appeared'){
      append('circle',{...ink,cx:x,cy:y,r:21})
    }else if(type==='shifted'){
      const [x0,y0]=project(before)
      append('line',{...ink,x1:x0,y1:y0,x2:x,y2:y,'stroke-dasharray':'4 3'})
      append('circle',{...ink,cx:x0,cy:y0,r:10,'stroke-dasharray':'4 3'})
    }
  }
}
