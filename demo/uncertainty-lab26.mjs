// Side-by-side use of both real estimators on the *same* synthetic route.
import {jointFrames,jointSteps} from './joint-lab25.mjs'
import {drawTrajectory} from './graph-lab24.mjs'

export function uncertaintyFrames(mode='mixed'){
  const baseline=jointFrames(mode),weighted=jointFrames(mode,{uncertaintyMap:true})
  return baseline.map((old,i)=>({old,weighted:weighted[i]}))
}

const by=id=>document.getElementById(id)
const cm=v=>Number.isFinite(v)?(v*100).toLocaleString('tr-TR',{maximumFractionDigits:1})+' cm':'—'
const names={entrance:'Bina girişi',storefront:'Mağaza'}
const phases=['İlk gözlemler','A bölgesi arşivde','B bölgesi arşivde','Dönüş yolunda','A’ya dönüş','A’dan B’ye hareket','B’ye dönüş','Son ölçüm']

export function bindUncertaintyLab(){
  const panel=by('uncertainty26'),mode=by('uncertaintyMode'),prev=by('uncertaintyPrev'),next=by('uncertaintyNext')
  let i=0,frames=null
  function render(index){
    frames??=uncertaintyFrames(mode.value)
    i=index
    const {old,weighted:w}=frames[i],diag=w.fix.graph.joint
    const closure=w.fix.graph.closures>0
    const state=mode.value==='alias'&&closure?'Yanlış eşleşme: ölçüm tutarlılığı kopya bölgeleri ayıramadı.':
      mode.value==='saturated'&&old.fix.graph.closures&&!closure?'Ağırlıklı mod, tamamen düşük kaliteli dönüşü kabul etmedi.':
      closure?'Ortak çözüm uygulandı; aşağıdaki göstergeler mutlak doğruluk garantisi değildir.':
      w.fix.route.state==='pending'?'İlk bölge aday; ikinci bağımsız bölge bekleniyor.':
      w.fix.route.state==='conflict'?'Referans veya kalite kanıtı yetersiz, çözüm uygulanmadı.':
      'Ölçümler toplanıyor; ortak çözüm henüz yok.'
    by('uncertaintyStatus').textContent='Adım '+(i+1)+' / '+jointSteps+' · '+phases[i]+'. '+state
    for(const [id,value] of Object.entries({
      uncertaintyPathOld:cm(old.pathFixed),uncertaintyPathNew:cm(w.pathFixed),
      uncertaintyRefOld:cm(old.landmarkFixed),uncertaintyRefNew:cm(w.landmarkFixed),
      uncertaintyCameraOld:cm(old.fixed),uncertaintyCameraNew:cm(w.fixed),
      uncertaintyAcceptedOld:old.fix.graph.closures,uncertaintyAcceptedNew:w.fix.graph.closures,
      uncertaintySigma:cm(diag?.meanSigma),
      uncertaintyDownweighted:diag?.downweightedObservations??0,
      uncertaintyFactors:diag?.observations??0
    }))by(id).textContent=value
    const refs=w.graph.landmarks??[]
    by('uncertaintyList').replaceChildren(...refs.map(l=>{
      const li=document.createElement('li')
      const u=l.uncertainty
      li.textContent=names[l.label]+' · '+l.position.map(v=>v.toFixed(2)).join(', ')+' m · '+
        (u?'Destek '+Math.round(100*u.confidence)+'/100 · Ölçek '+cm(u.estimatedSigma):'Belirsizlik tahmini yok')
      return li
    }))
    drawTrajectory(by('uncertaintyPlot'),w.graph)
    prev.disabled=i===0;next.textContent=i===jointSteps-1?'Başa dön':'Sonraki adım'
  }
  next.onclick=()=>render((i+1)%jointSteps)
  prev.onclick=()=>{if(i>0){render(i-1);if(!i)next.focus({preventScroll:true})}}
  by('uncertaintyReturn').onclick=()=>render(4)
  mode.onchange=()=>{frames=null;render(0)}
  panel.ontoggle=()=>{if(panel.open){frames=null;render(0)}else frames=null}
  new ResizeObserver(()=>{if(panel.open&&frames)drawTrajectory(by('uncertaintyPlot'),frames[i].weighted.graph)}).observe(by('uncertaintyPlotWrap'))
  return {reset(hidden){panel.open=false;panel.hidden=hidden;frames=null;mode.value='mixed'}}
}
