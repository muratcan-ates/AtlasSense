import {restore} from './space.mjs'

export const palaceKey='atlassense.palace.v1'

function parse(raw){
  if(raw===null)return {revision:0,loci:[]}
  const doc=JSON.parse(raw)
  const loci=restore(raw)
  const revision=doc?.revision??0
  if(doc?.version!==1 || !Array.isArray(doc.loci) || doc.loci.length!==loci.length ||
      !Number.isSafeInteger(revision) || revision<0 || revision>=Number.MAX_SAFE_INTEGER)
    throw Error('Geçersiz kayıt')
  return {revision,loci}
}

const same=(a,b)=>Boolean(a&&b)&&['id','layer','relative','name','memo'].every(k=>a[k]===b[k])

// Only independent appends can be merged without guessing about the user's
// intended rehearsal order. Never resurrect removed stops or overwrite a cue.
export function mergeAppends(previous,remote,local){
  if(!previous.every((p,i)=>same(p,remote[i])&&same(p,local[i])))return null
  const combined=remote.slice()
  for(const p of local.slice(previous.length)){
    const other=combined.find(entry=>entry.id===p.id)
    if(other&&!same(p,other))return null
    if(!other)combined.push(p)
  }
  return combined.length<=40?combined:null
}

// The lock covers the read, version check, merge and verified write. A storage
// event is only a notice: it is not the concurrency mechanism or a data source.
export function changePalace(storage,expected,local,remove){
  const raw=storage.getItem(palaceKey)
  const remote=parse(raw)
  if(remove){
    if(raw!==expected && raw!==null)return {conflict:true}
    if(raw!==null)storage.removeItem(palaceKey)
    if(storage.getItem(palaceKey)!==null)throw Error('Silinemedi')
    return {raw:null,loci:local}
  }
  const merged=raw!==expected
  if(merged && raw===null)return {deleted:true}
  const loci=merged?mergeAppends(parse(expected).loci,remote.loci,local):local
  if(!loci)return {conflict:true}
  const next=JSON.stringify({version:1,revision:remote.revision+1,loci})
  parse(next)
  storage.setItem(palaceKey,next)
  if(storage.getItem(palaceKey)!==next)throw Error('Kayıt doğrulanamadı')
  return {raw:next,loci,merged}
}

export function palaceStorage({by,readList,replaceList}){
  const keep=by('persist'),reload=by('palaceReload'),retry=by('palaceRetry')
  let expected=null,serial=0,action=null
  function status(message,allowReload=false,retryAction=null){
    by('privacy').textContent=message
    reload.hidden=!allowReload
    retry.hidden=!retryAction
    action=retryAction
    retry.textContent=action==='remove'?'Silmeyi yeniden dene':'Kaydetmeyi yeniden dene'
  }
  const enabled='Kayıt açık. İşareti kaldırırsan bu tarayıcıdaki kayıt silinir.'
  const temporary='Kayıt kapalı. Bu sekmedeki değişiklikler sayfa kapanınca silinir.'
  function failure(remove){
    keep.checked=false
    status(remove?'Silme doğrulanamadı. Duraklar bu cihazda hâlâ kayıtlı olabilir.':
      'Cihaza kayıt doğrulanamadı. Değişiklikler bu sekmede. Önceki kayıt cihazda kalmış olabilir.',
      true,remove?'remove':'save')
  }
  function read(){
    const raw=localStorage.getItem(palaceKey)
    const record=parse(raw)
    expected=raw
    keep.checked=raw!==null
    status(keep.checked?enabled:temporary)
    return record.loci
  }
  let initial=[]
  try{initial=read()}catch{failure(false)}
  async function save(remove=false){
    const token=++serial
    keep.checked=!remove
    status(remove?'Kayıt siliniyor…':'Duraklar kaydediliyor…')
    try{
      if(!navigator.locks?.request){
        keep.checked=false
        status('Tarayıcı sekmeler arası kayıt kilidini desteklemiyor. Cihazdaki kayıt değiştirilmedi. Yeni düzenlemeler yalnızca bu sekmede.',true)
        return
      }
      await navigator.locks.request(palaceKey,()=>{
        if(token!==serial)return
        const result=changePalace(localStorage,expected,readList(),remove)
        if(result.conflict){
          keep.checked=false
          status('Kayıt başka bir sekmede değişti. İki liste birleştirilemedi. Bu sekmedeki liste korunuyor. Kayıtlı listeyi açarsan bu sekmedeki değişiklikler kaybolur.',true)
          return
        }
        if(result.deleted){deleted();return}
        expected=result.raw
        if(result.merged)replaceList(result.loci)
        status(remove?'Cihazdaki kayıt silindi. '+temporary:(result.merged?'İki sekmedeki eklemeler birleştirildi. ':'')+enabled)
      })
    }catch{if(token===serial)failure(remove)}
  }
  function deleted(){
    ++serial
    expected=null
    keep.checked=false
    status('Kayıt başka bir sekmede silindi. Bu listedeki duraklar yalnızca bellekte.')
  }
  keep.onchange=()=>save(!keep.checked)
  retry.onclick=()=>{if(action)save(action==='remove')}
  reload.onclick=()=>{
    ++serial
    try{
      const saved=read()
      if(expected!==null)replaceList(saved)
      else status('Cihazda kayıt yok. Mevcut liste korunuyor. '+temporary)
      keep.focus()
    }catch{failure(false)}
  }
  window.addEventListener('storage',event=>{
    if(event.key!==palaceKey&&event.key!==null)return
    try{
      const raw=localStorage.getItem(palaceKey)
      if(raw===expected)return
      if(raw===null){deleted();return}
      if(action)return
      status((keep.checked?'Kayıt başka bir sekmede değişti. Yeni eklemeler mümkünse birleştirilecek. ':
        'Bu sekmede kayıt kapalı. Başka bir sekmede kayıt var. ')+
        'Kayıtlı listeyi açarsan bu sekmedeki liste değişir.',true)
    }catch{failure(false)}
  })
  return {initial,sync(){if(keep.checked)return save()}}
}
