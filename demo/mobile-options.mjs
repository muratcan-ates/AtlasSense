// Only import the model runtime after an explicit selection. The live
// camera, photo comparison and timing panel must select the same graph.
export async function openMobile(mode,progress){
  const api=await import('./mobile-detector.mjs')
  switch(mode){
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
  if(mode==='adaptive')return (info?.scanned===0&&info.reason==='none')||
    (info?.scanned===1&&info.reason==='scanned')
  return true
}
