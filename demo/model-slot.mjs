// The two optional benchmark panels share one slot. A pending download or
// WASM release can outlive the panel that started it. Even cancelled waiters
// must await their turn before releasing the next one.
let tail
export function reserveModelSlot(){
  const ready=tail
  let done
  const held=new Promise(resolve=>{done=resolve})
  tail=held
  return {
    ready,
    release(){
      if(tail===held)tail=undefined
      done()
    }
  }
}
