import {createFrame, registerFrames} from './align.mjs'
import {compareObservations} from './differences.mjs'

// All reference data is owned by one open page. No user coordinates, depth maps,
// face tracks or camera image are written to the palace or browser storage.
const tracked = p => (p.layer===1 || p.layer===2)
const snapshot = p => ({
  id:p.id, frame:p.frame, name:p.name, layer:p.layer, manual:Boolean(p.manual),
  score:p.score, box:[...p.box], u:p.u, v:p.v
})

export class VisitPair {
  #baseline
  get frameId(){ return this.#baseline?.id }

  clear(){
    this.#baseline?.frame.data.fill(0)
    this.#baseline=undefined
  }

  pin(id, image, items){
    const points=items.filter(tracked)
    if(!id || !points.length || points.some(p=>p.frame!==id))return 'objects'
    const frame=createFrame(image)
    if(!frame)return 'format'
    // Reject an unusable baseline before asking someone to take the second photo.
    if(!registerFrames(frame,frame).ok){
      frame.data.fill(0)
      return 'texture'
    }
    this.clear()
    this.#baseline={id,frame,points:points.map(snapshot)}
    return 'ready'
  }

  compare(id, image, items){
    const ref=this.#baseline
    const failed=reason=>({ok:false,reason,events:[]})
    if(!ref || !id || id===ref.id)return failed('second')
    const current=items.filter(tracked)
    if(!current.length || current.some(p=>p.frame!==id))return failed('objects')
    const shared=manual=>ref.points.some(p=>p.manual===manual) &&
      current.some(p=>Boolean(p.manual)===manual)
    if(!shared(true) && !shared(false))return failed('method')
    const frame=createFrame(image)
    const alignment=registerFrames(ref.frame, frame)
    frame?.data.fill(0)
    if(!alignment.ok)return failed(alignment.reason)
    const {events,comparable}=compareObservations(ref.points,current,alignment)
    if(!comparable)return failed('quality')
    return {ok:true,alignment,events}
  }
}

const errors={
  quality:'Ortak alanda karşılaştırmaya uygun işaret yok. Nesneleri kadrajın kenarından uzak tut veya elle işaretle.',
  format:'Boyutlar uyuşmadı veya görüntü çok küçük. Aynı en boy oranıyla tekrar dene.',
  texture:'İlk karede yeterli ayırt edici ayrıntı yok. Daha belirgin bir referans seç.',
  ambiguous:'Görüntüler eşleştirilemedi. Aynı yeri benzer ışıkta ve aynı açıdan çek.',
  inconsistent:'Görüntüdeki noktalar tutarlı biçimde eşleşmedi. Telefonun açısını ve yakınlaştırmayı kontrol et.',
  shift:'Kamera çok fazla kaymış. İlk kadraja yaklaşarak tekrar dene.',
  second:'Yeni bir fotoğraf seç veya kameradan ikinci kareyi al.',
  objects:'Sabit veya değişken en az bir nesneyi işaretle ya da analiz et.',
  method:'İki karede de aynı yöntemi kullan. Elle işaretlediysen ikinci karede de elle işaretle.'
}

export function visitControls(capture, report){
  const pair=new VisitPair()
  const by=id=>document.getElementById(id)
  const pin=by('pin'), unpin=by('unpin'), compare=by('compare'), status=by('visitStatus')
  function message(value='',warning=false){
    status.dataset.warning=String(warning)
    status.textContent=value
  }
  function refresh(reset=false,justPinned=false){
    const {id,items,busy}=capture.current()
    const edited=id && id===pair.frameId && !justPinned
    if(reset || edited)pair.clear()
    const pinned=Boolean(pair.frameId)
    const second=pinned && id && pair.frameId!==id
    const available=Boolean(id) && !busy && items.some(tracked)
    pin.hidden=pinned
    pin.disabled=!available
    compare.hidden=unpin.hidden=!pinned
    compare.disabled=!second || !available
    by('visitPhase').textContent=!pinned?'İlk kare':second?'İkinci kare':'Referans hazır'
    by('howToCompare').textContent=!pinned
      ? 'Kareyi analiz et veya elle işaretle. Bir durağı izlemek için önce onu sabit olarak doğrula ve hafıza sarayına ekle. Yaya gibi anlık nesneler kıyaslanmaz.'
      : second
        ? 'İkinci karede aynı yöntemle nesneleri belirle. İki karedeki işaretlerin tamamını kontrol edip karşılaştır.'
        : 'Yeni fotoğraf seç veya aynı yerden ikinci bir kare al. Telefonun açısını ve yakınlaştırmayı koru.'
    message(edited?'İlk karedeki işaretler değişti. Referansı yeniden seç.':'',Boolean(edited))
    report(null)
  }
  function forget(){
    refresh(true)
    message('Referans bellekten silindi.')
  }
  pin.onclick=()=>{
    const {id,items,read}=capture.current()
    if(pin.disabled || !id)return
    const result=pair.pin(id,read(),items)
    if(result!=='ready'){message(errors[result],true);return}
    refresh(false,true)
    message('Referans hazır. İkinci kareyi seçebilirsin.')
    by('photo').focus()
  }
  unpin.onclick=()=>{
    forget()
    if(pin.disabled)by('photo').focus()
    else pin.focus()
  }
  compare.onclick=()=>{
    const {id,items,read}=capture.current()
    if(compare.disabled || !id)return
    const result=pair.compare(id,read(),items)
    if(!result.ok){
      message(errors[result.reason]+' Karşılaştırma yapılmadı.',true)
      report(null)
      return
    }
    message(result.alignment.matches+' görüntü bölgesi eşleşti. '+(result.events.length
      ? result.events.length+' olası farkı aşağıda inceleyebilirsin.'
      : 'Karşılaştırılabilen işaretlerde belirgin bir fark bulunamadı.'))
    report(result)
  }
  refresh()
  return {refresh,forget}
}

// Return only geometry in the aligned picture. Relative model depth changes
// scale independently in each frame, so comparison vectors stay off the 3D map.
export function paintDifference(ctx, event, alignment, width, height){
  if(!event || !alignment?.ok || event.type==='uncertain')return
  ctx.save()
  const radius=Math.max(8,Math.min(width,height)*.025)
  const old=event.before && [(event.before.u+alignment.dx)*width,(event.before.v+alignment.dy)*height]
  const now=event.after && [event.after.u*width,event.after.v*height]
  function stroke(path,dashed){
    ctx.setLineDash(dashed?[6,4]:[])
    ctx.beginPath()
    path()
    ctx.strokeStyle='#0a1616'
    ctx.lineWidth=6
    ctx.stroke()
    ctx.strokeStyle='#ffcd9c'
    ctx.lineWidth=3
    ctx.stroke()
  }
  if(old && now)stroke(()=>{ctx.moveTo(...old);ctx.lineTo(...now)},true)
  if(old)stroke(()=>ctx.arc(...old,radius,0,2*Math.PI),true)
  if(now)stroke(()=>ctx.arc(...now,radius,0,2*Math.PI),false)
  ctx.restore()
}
