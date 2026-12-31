import test from 'node:test'
import assert from 'node:assert/strict'
import {loadDetector,normalizeResults} from './live-detector.mjs'

const raw=(categoryName='car',score=.8,originX=10,originY=10,width=40,height=30)=>({
  categories:[{categoryName,score}], boundingBox:{originX,originY,width,height}
})

test('detector returns normalized source coordinates and clips to the actual frame',()=>{
  assert.deepEqual(normalizeResults([raw(' Traffic Light ',.95,-10,20,60,100)],200,80),
    [{label:'traffic light',score:.95,box:[0,.25,.25,.75]}])
  assert.deepEqual(normalizeResults([raw('person')],100,200),
    [{label:'person',score:.8,box:[.1,.05,.4,.15]}])
})

test('detector rejects malformed, weak, unknown and invisible predictions',()=>{
  for(const n of [0,NaN,-2,.5,Infinity])assert.deepEqual(normalizeResults([raw()],100,n),[])
  const items=[null,{},raw('???'),raw('N/A'),raw(' '),raw(null),raw('person',.49),
    raw('bus',NaN),raw('chair',1.2),raw('car',.88,NaN),raw('car',.88,120),
    raw('car',.88,-120),raw('car',.88,0,0,0),raw('car',.88,0,0,10,-3)]
  assert.deepEqual(normalizeResults(items,100,100),[])
  assert.deepEqual(normalizeResults(null,100,100),[])
})

test('same-class duplicates keep their best score without collapsing distinct objects',()=>{
  const items=[raw('car',.7,12),raw('car',.91),raw('car',.62,58),raw('person',.87)]
  const out=normalizeResults(items,100,100)
  assert.deepEqual(out.map(o=>[o.label,o.score]),[['car',.91],['person',.87],['car',.62]])
  assert.equal(out[0].box[0],.1)
  assert.equal(normalizeResults(Array.from({length:32},(_,i)=>raw('car',.8,10*i,0,6,6)),320,90).length,20)
})

// Only the asynchronous worker boundary is mocked. No model download in node:test.
async function sandbox(t){
  const state={captures:[],terminations:0}
  function install(name,value){
    const original=Object.getOwnPropertyDescriptor(globalThis,name)
    Object.defineProperty(globalThis,name,{value,configurable:true})
    t.after(()=>{
      if(original)Object.defineProperty(globalThis,name,original)
      else delete globalThis[name]
    })
  }
  install('Worker',class {
    constructor(){state.worker=this}
    postMessage(data,transfer){
      if(data.init){
        const [{model,base}]=data.init
        assert.match(base,/tasks-vision@\d+\.\d+\.\d+$/)
        assert.match(model,/efficientdet_lite0\/int8\/1\/efficientdet_lite0\.tflite$/)
        queueMicrotask(()=>this.onmessage({data:{ready:true}}))
      }else{
        assert.deepEqual(transfer,[data.frame])
        state.frame=data.frame
      }
    }
    terminate(){state.terminations++}
  })
  install('OffscreenCanvas',class {})
  install('createImageBitmap',async canvas=>{
    const frame={sample:canvas.sample,close(){this.closed=true}}
    state.captures.push(frame)
    return frame
  })
  const detector=await loadDetector()
  t.after(()=>detector.dispose())
  return {state,detector,canvas:{width:100,height:50,sample:'before'}}
}

test('live inference snapshots once before returning and never backlogs another frame',async t=>{
  const {state,detector,canvas}=await sandbox(t)
  const first=detector.detect(canvas)
  canvas.width=200
  canvas.sample='after'
  assert.equal(state.captures[0].sample,'before')
  await assert.rejects(detector.detect(canvas))
  assert.equal(state.captures.length,1)
  assert.equal(state.frame.sample,'before')
  state.worker.onmessage({data:{detections:[raw()]}})
  assert.deepEqual((await first)[0].box,[.1,.2,.4,.6])
  detector.dispose()
  detector.dispose()
  assert.equal(state.terminations,1)
  await assert.rejects(detector.detect(canvas))
})

test('stopping during capture closes a late bitmap without publishing it',async t=>{
  const {state,detector,canvas}=await sandbox(t)
  const first=detector.detect(canvas)
  detector.dispose()
  assert.deepEqual(await first,[])
  assert.ok(state.captures[0].closed)
  assert.equal(state.frame,undefined)
})

test('stopping a pending inference cannot restore results after a session ends',async t=>{
  const {state,detector,canvas}=await sandbox(t)
  const first=detector.detect(canvas)
  await Promise.resolve()
  assert.ok(state.frame)
  detector.dispose()
  state.worker.onmessage({data:{detections:[raw('person')]}})
  assert.deepEqual(await first,[])
})

test('a failed frame releases the detector for a retry',async t=>{
  const {state,detector,canvas}=await sandbox(t)
  const failed=detector.detect(canvas)
  await Promise.resolve()
  state.worker.onmessage({data:{failed:true}})
  await assert.rejects(failed)
  const retry=detector.detect(canvas)
  await Promise.resolve()
  state.worker.onmessage({data:{detections:[raw('bus')]}})
  assert.equal((await retry)[0].label,'bus')
})
