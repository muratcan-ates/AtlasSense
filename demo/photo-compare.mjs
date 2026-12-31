import {reserveModelSlot} from './model-slot.mjs'
import {compareReviewed} from './sample-check.mjs'

async function open(mode){
  const api=await import('./mobile-detector.mjs')
  if(mode==='cones')return api.loadConeDetector()
  return mode==='compact'?api.loadCompactDetector():api.loadMobileDetector()
}

// Own one session at a time. A changing photo or a label edit immediately
// invalidates the outstanding work, even while the runtime is downloading.
export function photoComparison({load=open,notify,report}){
  let pending
  function cancel(){
    const previous=pending
    pending=null
    previous?.model?.cancel?.()
  }
  async function run(canvas,labels,profile='compact'){
    if(!['compact','cones'].includes(profile))return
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
      for(const mode of [profile,'mobile']){
        task.model=await load(mode)
        try{
          if(pending!==task)return
          const found=await task.model.detect(canvas,{photo:true})
          if(mode==='cones'&&task.model.lastFocus?.scanned!==2)throw Error('Yakın tarama tamamlanmadı.')
          if(pending!==task)return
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

export function comparisonTable(root,results,profile='compact'){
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
  table.className='photoScores'
  table.append(node('caption','İşaretlediğin türler · Tek fotoğraf'),head,body)
  for(const title of ['Tür ve model','Doğru','Yanlış','Kaçan'])titles.append(th('col',title))
  head.append(titles)
  for(const [index,row] of results[0].rows.entries()){
    for(const [id,name] of [profile==='cones'?'Mobil 0.11':'Mobil 0.10','Mobil 0.9'].entries()){
      const tr=node('tr'),score=results[id].rows[index]
      tr.append(th('row',row.name+' · '+name),node('td',score.tp),node('td',score.fp),node('td',score.fn))
      body.append(tr)
    }
  }
  root.replaceChildren(table)
}
