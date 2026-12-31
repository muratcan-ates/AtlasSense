export const mobileNames=Object.freeze({
  mobile:'Mobil 0.9',compact:'Mobil 0.10',cones:'Mobil 0.11',adaptive:'Mobil 0.12',
  street13:'Mobil 0.13',street14:'Mobil 0.14',street15:'Mobil 0.15',strict15:'Mobil 0.15 Sıkı'
})
export const selectiveMode=mode=>mode==='adaptive'||mode==='street13'||mode==='street14'||mode==='street15'||mode==='strict15'
export const usesMobileFocus=mode=>mode==='cones'||selectiveMode(mode)

// Only import the model runtime after an explicit selection. The live
// camera, photo comparison and timing panel must select the same graph.
export async function openMobile(mode,progress){
  const api=await import('./mobile-detector.mjs')
  switch(mode){
    case 'strict15':return api.loadStrict15Detector(progress)
    case 'street15':return api.loadStreet15Detector(progress)
    case 'street14':return api.loadStreet14Detector(progress)
    case 'street13':return api.loadStreet13Detector(progress)
    case 'adaptive':return api.loadAdaptiveDetector(progress)
    case 'cones':return api.loadConeDetector(progress)
    case 'compact':return api.loadCompactDetector(progress)
    case 'mobile':return api.loadMobileDetector(progress)
    default:throw Error('Geçersiz mobil model.')
  }
}

// A photo has no live deadline. Intentional abstention counts as a complete
// selective scan, but a failed crop must not be scored as a fast scan.
export function completePhotoScan(mode,info){
  if(mode==='cones')return info?.scanned===2
  if(selectiveMode(mode))return (info?.scanned===0&&info.reason==='none')||
    (info?.scanned===1&&info.reason==='scanned')
  return true
}
