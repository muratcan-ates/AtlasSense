import {completePhotoScan,mobileNames,openMobile} from './mobile-options.mjs'
import {reserveModelSlot} from './model-slot.mjs'
import {compareReviewed,drawMarks,markStyles} from './sample-check.mjs'

const pairs=new Map([
  ['compact',['compact','mobile']],['cones',['cones','mobile']],
  ['adaptive',['adaptive','mobile']],['adaptive-cones',['adaptive','cones']],
  ['street13-adaptive',['street13','adaptive']],['street14-street13',['street14','street13']],
  ['street15-street14',['street15','street14']],['street15-street13',['street15','street13']],
  ['strict15-street14',['strict15','street14']],['strict15-street15',['strict15','street15']]
])
export function photoProfiles(){
  return [...pairs].map(([id,modes])=>[id,modes.map(m=>mobileNames[m]).join(' ve ')])
}
const percent=new Intl.NumberFormat('tr-TR',{style:'percent',maximumFractionDigits:4})

// Own one session at a time. A changing photo or a label edit immediately
// invalidates the outstanding work, even while the runtime is downloading.
export function photoComparison({load=openMobile,notify,report}){
  let pending
  function cancel(){
    const previous=pending
    pending=null
    previous?.model?.cancel?.()
  }
  async function run(canvas,labels,profile='compact'){
    if(!pairs.has(profile))return
    if(pending||!canvas||!labels?.reviewed?.length)return
    // A cancelled detector can still be loading or releasing its WASM session.
    // Wait for its cleanup even when a different photo owns the next editor.
    const slot=reserveModelSlot(),task={}
    pending=task
    try{
      notify('İki model bu fotoğrafta deneniyor…',true)
      if(slot.ready)await slot.ready
      if(pending!==task)return
      const results=[]
      for(const mode of pairs.get(profile)){
        task.model=await load(mode)
        try{
          if(pending!==task)return
          const found=await task.model.detect(canvas,{photo:true})
          if(pending!==task)return
          if(!completePhotoScan(mode,task.model.lastFocus))throw Error('Yakın tarama tamamlanmadı.')
          results.push(compareReviewed(found,labels))
        }finally{
          await task.model.dispose()
          task.model=null
        }
        if(pending!==task)return
      }
      report(results,profile)
      notify('Karşılaştırma tamamlandı. Sonuçlar yalnızca bu fotoğraf için geçerli.',false)
    }catch{
      if(pending===task)notify('Karşılaştırma tamamlanamadı. Etiketler değişmedi. İnternet bağlantısını ve tarayıcı desteğini kontrol et.',false)
    }finally{
      slot.release()
      if(pending===task)pending=null
    }
  }
  return {run,cancel}
}

export function positionText([x,y,w,h]){
  const [l,t,r,b]=[x,y,x+w,y+h].map(n=>percent.format(Math.min(1,n)))
  return 'Sol '+l+', üst '+t+', sağ '+r+', alt '+b
}

export function comparisonSummary([a,b],[first,second]){
  const wrong=`${first} ile ${a.fp}, ${second} ile ${b.fp} yanlış işaret oluştu.`
  const total=a.tp+a.fn
  if(!total)return 'Seçilen türlerde etiket yok. Yalnızca yanlış işaretler sayıldı. '+wrong
  let both=0
  for(const index of a.matched)if(b.matched.has(index))both++
  const onlyA=a.tp-both,onlyB=b.tp-both,neither=total-both-onlyA-onlyB
  return `Seçilen türlerdeki ${total} etiketten ${both} tanesini iki model de buldu, ${neither} tanesini ikisi de kaçırdı. `+
    `${onlyA} etiketi yalnızca ${first}, ${onlyB} etiketi yalnızca ${second} buldu. `+wrong
}

export function smallConeSummary([a,b],[first,second]){
  if(!a.smallCones?.length)return ''
  let both=0,onlyA=0,onlyB=0,neither=0
  for(const index of a.smallCones){
    const left=a.matched.has(index),right=b.matched.has(index)
    if(left&&right)both++
    else if(left)onlyA++
    else if(right)onlyB++
    else neither++
  }
  return `${a.smallCones.length} küçük koni işaretledin. ${both} tanesini iki model de buldu, ${neither} tanesini ikisi de kaçırdı. `+
    `${onlyA} tanesini yalnızca ${first}, ${onlyB} tanesini yalnızca ${second} buldu. `+
    'Kutu genişliği fotoğraf genişliğinin veya kutu yüksekliği fotoğraf yüksekliğinin %8’inden azsa koni küçük sayılır.'
}

export function comparisonTable(root,results,profile='compact',source){
  const models=pairs.get(profile).map(mode=>mobileNames[mode])
  const node=(tag,text)=>{
    const el=root.ownerDocument.createElement(tag)
    if(text!==undefined)el.textContent=String(text)
    return el
  }
  const th=(scope,text)=>{
    const cell=node('th',text)
    cell.scope=scope
    return cell
  }
  const table=node('table'),head=node('thead'),titles=node('tr'),body=node('tbody')
  const summary=node('div'),small=smallConeSummary(results,models)
  summary.id='reviewPairSummary'
  summary.append(node('p',comparisonSummary(results,models)))
  if(small){
    const cones=node('p',small)
    cones.id='reviewSmallCones'
    summary.append(cones)
  }
  table.setAttribute('aria-describedby',summary.id)
  table.className='photoScores'
  table.append(node('caption','İşaretlediğin türler · Tek fotoğraf'),head,body)
  for(const title of ['Tür ve model','Doğru','Yanlış','Kaçan'])titles.append(th('col',title))
  head.append(titles)
  for(const [index,row] of results[0].rows.entries()){
    for(const [id,name] of models.entries()){
      const tr=node('tr'),score=results[id].rows[index]
      tr.append(th('row',row.name+' · '+name),node('td',score.tp),node('td',score.fp),node('td',score.fn))
      body.append(tr)
    }
  }
  root.replaceChildren(summary,table)
  if(source)return inspectBoxes(root,node,results,models,source)
}

// Keep context around a single small object and preserve the source aspect
// ratio. This changes only the display, never the original edge percentages.
export function inspectRegion([x,y,w,h]){
  const size=Math.max(.10,1.4*Math.max(w,h))
  if(size>=1)return null
  const origin=center=>Math.max(0,Math.min(1-size,center-size/2))
  return [origin(x+w/2),origin(y+h/2),size]
}

// Draw from the scored marks only. Switching models or isolating a box
// does not run inference, modify the labels or touch the map.
function inspectBoxes(root,node,results,models,source){
  const types=new Map(results[0].rows.map(({label,name})=>[label,name]))
  const statuses={hit:'Doğru',false:'Yanlış',missed:'Kaçan'}
  const model=node('select'),box=node('select'),preview=node('canvas'),detail=node('p')
  const controls=node('div'),legend=node('div')
  const zoom=node('button','Seçili kutuyu büyüt')
  zoom.type='button'
  zoom.setAttribute('aria-pressed','false')
  controls.className='inspectControls'
  legend.className='inspectLegend'
  for(const [input,title] of [[model,'İncelenecek model'],[box,'Gösterilecek kutu']]){
    const label=node('label',title)
    input.autocomplete='off'
    label.append(input)
    controls.append(label)
  }
  for(const name of models)model.append(node('option',name))
  for(const [kind,style] of Object.entries(markStyles)){
    const key=node('span',style.symbol+' '+style.text)
    key.className=kind
    legend.append(key)
  }
  preview.setAttribute('role','img')
  detail.setAttribute('role','status')
  detail.setAttribute('aria-atomic','true')
  root.append(controls,zoom,legend,preview,detail)

  function showBox(){
    const {marks}=results[model.selectedIndex]
    const name=models[model.selectedIndex],mark=marks[box.value]
    preview.getContext('2d')?.clearRect(0,0,preview.width,preview.height)
    const region=mark&&inspectRegion(mark.box)
    zoom.hidden=!region
    const enlarged=region&&zoom.getAttribute('aria-pressed')==='true'
    if(!marks.length){
      detail.textContent=name+' · Kontrol ettiğin türlerde gösterilecek kutu yok.'
      return
    }
    drawMarks(preview,source,mark?[mark]:marks,enlarged?region:null)
    if(mark){
      const type=types.get(mark.label)
      const origin=mark.kind==='missed'?'Senin işaretin':'Model tahmini'
      detail.textContent=(enlarged?'Büyütülmüş görünüm. Konum tam fotoğrafa göredir. ':'')+name+' · '+type+' · '+markStyles[mark.kind].text+'. '+origin+'. '+positionText(mark.box)+'.'
    }else{
      detail.textContent=name+' · '+marks.length+' kutu. Konumunu okumak için bir kutu seç.'
    }
    preview.setAttribute('aria-label',detail.textContent)
  }
  function selectBox(){
    zoom.setAttribute('aria-pressed','false')
    showBox()
  }
  function showModel(){
    const {marks}=results[model.selectedIndex]
    box.disabled=preview.hidden=legend.hidden=!marks.length
    box.replaceChildren()
    if(marks.length!==1){
      const all=node('option',marks.length?'Tüm kutular ('+marks.length+')':'Kutu yok')
      all.value=''
      box.append(all)
    }
    marks.forEach(({kind,label},i)=>{
      const option=node('option',(i+1)+'. '+statuses[kind]+' · '+types.get(label))
      option.value=i
      box.append(option)
    })
    selectBox()
  }
  zoom.onclick=()=>{
    zoom.setAttribute('aria-pressed',String(zoom.getAttribute('aria-pressed')!=='true'))
    showBox()
  }
  preview.width=source.width
  preview.height=source.height
  model.onchange=showModel
  box.onchange=selectBox
  showModel()
  return ()=>{
    zoom.onclick=model.onchange=box.onchange=null
    preview.width=preview.height=0
  }
}
