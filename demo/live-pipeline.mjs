import {withConeAppearance} from './cone-appearance.mjs'
import {depthHints,SemanticMap,semanticLayer,snapshotDepth,structuralCapturePose} from './semantic-map.mjs'
import {fromDetection} from './space.mjs'
import {StructuralTracks} from './structural-tracks.mjs'
import {fromStructuralCanvas} from './structural-evidence.mjs'

export const layerNames=['Anlık','Değişken','Sabit adayı']

// Ordinary RGB only: coordinates are normalised within the single image.
export function imageResults(items,aspect){
  if(!Array.isArray(items))return []
  const points=[]
  for(const det of items.slice(0,100)){
    if(!det || !(det.score>=.6) || !det.label || det.label==='N/A')continue
    const p=fromDetection(det,'live',points.length+1,aspect)
    if(!p || typeof p.name!=='string')continue
    points.push({...p,number:points.length+1,layer:semanticLayer(det.label),label:det.label})
    if(points.length===20)break
  }
  return points
}

// Keep one frame in flight. The reader's 2D canvas is not overwritten while
// busy. No XR frame or depth API is used after the synchronous capture.
export function autoMapping({models,clock,notice,changed=()=>{},loopClosure=false,poseGraph=false,jointMap=false,uncertaintyMap=false,multiviewMap=false,structuralMap=false}){
  const map=new SemanticMap({loopClosure,poseGraph,jointMap,uncertaintyMap,multiviewMap})
  const structural=structuralMap?new StructuralTracks():null
  let ready=false,closed=false,busy=false,next=0,generation=0,summaryTime
  let hints=null,lastMiss=-Infinity
  function reset(){
    hints=null
    generation++
    map.clear()
    structural?.clear()
    next=0
    lastMiss=-Infinity
    summaryTime=undefined
    if(!closed && ready)notice('Yeni ölçüm bekleniyor.')
  }
  function close(){
    closed=true
    reset()
    return models.close()
  }
  function unavailable(reason){
    if(closed)return
    close()
    const text=reason==='permission'?'AR kamera izni alınamadı.':
      reason==='model'?'Tanıma modeli çalıştırılamadı.':
      'Bu AR oturumunda kamera görüntüsü alınamıyor.'
    notice(text+' Elle işaretleyebilir veya AR’yi kapatıp normal kamerayı deneyebilirsin.')
    changed()
  }
  function wants(time){
    return ready && !closed && !busy && Number.isFinite(time) && time>=next && time>lastMiss
  }
  async function run(task,snapshot,time,ticket,canvas){
    try{
      const result=await task
      if(closed || ticket!==generation)return
      const now=clock()
      if(!Number.isFinite(now) || now<time || now-time>1200){
        const interrupted=map.interrupt(time)
        structural?.interrupt(time)
        notice('Analiz gecikti. Bu kare haritaya eklenmedi.')
        if(interrupted||structural)changed()
        return
      }
      const found=imageResults(result,1)
      hints=depthHints(snapshot,found)
      const detections=snapshot?withConeAppearance(canvas,result):result
      const features=structural&&snapshot?fromStructuralCanvas(snapshot,result,canvas):null
      // Readback can take time on mobile. Apply the same age limit after it.
      const finished=snapshot?clock():now
      if(!Number.isFinite(finished) || finished<now || finished-time>1200){
        const interrupted=map.interrupt(time)
        structural?.interrupt(time)
        hints=null
        notice('Analiz gecikti. Bu kare haritaya eklenmedi.')
        if(interrupted||structural)changed()
        return
      }
      const tracked=map.ingest(snapshot,detections,finished)
      // No feedback to semantic association, loop closure, or phone pose.
      if(structural){
        if(features===null)structural.interrupt(time)
        else{
          try{structural.update({time,pose:structuralCapturePose(snapshot),observations:features})}
          catch{structural.interrupt(time)}
        }
      }
      const fix=map.correction
      const pending=map.pendingStorefronts
      const jumps=map.pendingRelocations
      const neighbors=map.pendingNeighbors
      const measured=tracked.length+pending+jumps+neighbors
      // Unlocated observations are text only, never projected with synthetic depth.
      const total=found.length
      let summary=total+' tespit · '+measured+' konum ölçümü'
      if(fix.state==='conflict')summary+=' · Referanslar uyuşmadı, yeni konum bekleniyor'
      else if(fix.state==='waiting'&&(fix.blocked||fix.support||fix.offset.some(Boolean)||fix.yaw))
        summary+=' · '+fix.support+' referans · Düzeltme bekleniyor'
      else if(fix.state==='corrected'&&fix.offset.some(Boolean))
        summary+=' · '+fix.support+' referans · '+(fix.yaw||fix.pitch||fix.roll?'Yerel öteleme bileşeni ':'Konum sapması düzeltme tahmini ')+Math.round(Math.hypot(...fix.offset)*100)+' cm'
      if(fix.yaw)summary+=' · Yatay yön düzeltme tahmini '+(fix.yaw*180/Math.PI).toFixed(1).replace('.',',')+'°'
      const angleLabel=value=>(value*180/Math.PI).toFixed(1).replace('.',',')+'°'
      if(fix.pitch||fix.roll)summary+=' · Eğim '+angleLabel(fix.pitch)+' · Yatış '+angleLabel(fix.roll)
      if(fix.fusion==='imu')summary+=fix.state==='corrected'?' · Yerçekimi doğrulamalı 3B dönüş':' · Yerçekimi ölçümü var, referans doğrulaması bekleniyor'
      if(fix.fusion==='imu-conflict')summary+=' · Sensör ve görüntü uyuşmadı'
      if(fix.fusion==='imu-waiting')summary+=' · Güvenilir sensör ölçümü bekleniyor'

      if(fix.loop){
        const loopText={
          learning:'Bölge referansları öğreniliyor',tracking:'Bölge referansları bellekte',away:'Önceki bölge bellekte, dönüş bekleniyor',
          candidate:'Eski bölge adayı: bağımsız ölçümler bekleniyor',
          accepted:'Bölge yeniden eşleşti; güncel ölçümler kullanılıyor',
          conflict:'Bölge eşleşmesi belirsiz; eski haritaya birleştirilmedi'
        }[fix.loop.state]
        if(loopText)summary+=' · '+loopText
        if(fix.loop.places)summary+=' · '+fix.loop.places+' geçici bölge'
        if(fix.loop.closures)summary+=' · '+fix.loop.closures+' bölge düzeltmesi · Önceki elle işaretler yeniden doğrulanmadı'
      }
      if(fix.graph){
        const routeText={pending:'Birinci bölge aday; ikinci bağımsız eski bölge bekleniyor',
          ready:'İki bölge uyumlu',accepted:'İki bölgeyle rota doğrulandı',
          conflict:'Rota kanıtı uyuşmadı',expired:'İkinci bölge için süre doldu'}[fix.route?.state]
        if(fix.route?.reason==='expired')summary+=' · İkinci bölge için süre doldu'
        else if(routeText)summary+=' · '+routeText
        summary+=' · '+fix.graph.nodes+' rota düğümü · '+fix.graph.edges+' hareket bağlantısı'
        if(fix.graph.closures)summary+=' · '+fix.graph.closures+' rota düzeltmesi'
        if(fix.graph.state==='full'||fix.graph.state==='conflict')summary+=' · Rota belleği veya dönüşüm doğrulaması yetersiz'
      }
      if(fix.landmarkEvidence){
        summary+=' · '+fix.landmarkEvidence.observations+' sabit referans gözlemi'
        if(fix.graph?.joint)summary+=' · '+fix.graph.joint.landmarks+' birlikte optimize edilmiş referans (geçmiş tahmin)'
        if(fix.graph?.joint?.uncertaintyAware)summary+=' · '+fix.graph.joint.downweightedObservations+' düşük ağırlıklı ölçüm · Güven göstergesi deneysel'
        if(fix.graph?.joint?.multiview)summary+=' · '+fix.graph.joint.multiview.refinedLandmarks+' geçmiş referans çok görüşlü değiştirildi'
      }
      if(fix.suspect)summary+=' · '+fix.suspect+' referansta değişim şüphesi'
      if(fix.rejected)summary+=' · '+fix.rejected+' değişmiş olabilecek referans düzeltme dışında'
      if(map.mergedCones)summary+=' · '+map.mergedCones+' yinelenen koni kutusu birleştirildi'
      if(map.mergedStreetObjects)summary+=' · '+map.mergedStreetObjects+' yinelenen sokak tespiti birleştirildi'
      const partial=map.partialObjects
      if(partial.length)summary+=' · Kadraja tam sığmadı, 3B ölçüm yapılmadı — '+[...new Set(partial)].join(', ')
      const centers=tracked.filter(p=>p.axisEstimate).length
      const distinguished=tracked.filter(p=>p.visualMatch && p.label==='traffic cone').length
      const others=tracked.filter(p=>p.visualMatch && p.label!=='traffic cone').length
      if(centers)summary+=' · '+centers+' koni merkezi farklı açılardan tahmin edildi'
      if(distinguished)summary+=' · '+distinguished+' koni görünüm yardımıyla eşleşti'
      if(others)summary+=' · '+others+' sokak nesnesi görünüm yardımıyla eşleşti'
      if(pending)summary+=' · '+pending+' mağaza adayı ikinci ölçümü bekliyor'
      if(jumps)summary+=' · '+jumps+' konum farkı yeniden ölçüm bekliyor'
      if(neighbors)summary+=' · '+neighbors+' yakın nesne ayrı konum için ikinci ölçümü bekliyor'
      if(!snapshot)summary+=' · Uyumlu derinlik yok'
      if(structural)summary+=' · '+structural.points.filter(p=>p.validated&&p.current).length+' güncel deneysel fiziksel nokta (ayrı panel)'
      if(total && !measured && total>partial.length){
        const names=found.slice(0,4).map(p=>p.name+' ('+layerNames[p.layer]+')')
        summary+=' · Yalnız görüntüde görülenler — '+names.join(', ')
      }
      summaryTime=time
      notice(summary)
      changed()
    }catch{
      if(!closed && ticket===generation)unavailable('model')
    }finally{busy=false}
  }
  return {
    wants,unavailable,reset,close,
    get correction(){return map.correction},
    get trajectory(){return map.trajectory},
    get landmarkMap(){return map.landmarkMap},
    structuralState(now){return structural?.snapshot(now)??null},
    async start(){
      if(closed)return
      try{
        await models.open()
        if(closed)return
        ready=true
        notice(models.name+' hazır. Kamera görüntüsü bekleniyor.')
      }catch{unavailable('model')}
    },
    capture(sample,depth,canvas){
      if(!wants(sample.time))return
      // An eligible capture missed its camera image. Other skipped frames
      // (throttle, one job in flight) do not break consecutive analyses.
      if(!canvas){
        // A miss must not throttle the next valid camera image. It still
        // closes the time window for older images, hints and UI summaries.
        lastMiss=sample.time
        hints=null
        structural?.interrupt(sample.time)
        if(map.interrupt(sample.time)||structural){
          notice('Yeni kamera görüntüsü bekleniyor.')
          changed()
        }
        return
      }
      next=sample.time+200
      busy=true
      const snapshot=snapshotDepth(sample,depth,hints)
      hints=null
      // Missing depth is known before the detector yields. A click while the
      // next image is being analysed must not use the previous evidence.
      if(!snapshot){
        structural?.interrupt(sample.time)
        if(map.interrupt(sample.time)||structural)changed()
      }
      try{return run(models.detect(canvas),snapshot,sample.time,generation,canvas)}
      catch{busy=false;unavailable('model')}
    },
    visible(now){
      if(closed || !ready)return []
      if(summaryTime!==undefined && now-summaryTime>=2000){
        summaryTime=undefined
        notice('Yeni analiz bekleniyor.')
      }
      return map.visible(now)
    }
  }
}
