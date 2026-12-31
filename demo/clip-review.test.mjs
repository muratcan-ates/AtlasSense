import test from 'node:test'
import assert from 'node:assert/strict'
import {inspectClip,sampleTimes} from './clip-review.mjs'
import {reserveModelSlot} from './model-slot.mjs'
import {StreetTemporal} from './street-temporal.mjs'

const signal=()=>new AbortController().signal
const cone=(x=.25,score=.62)=>({label:'traffic cone',box:[x,.4,.04,.06],score})
const tick=()=>new Promise(resolve=>setTimeout(resolve,0))
const video=()=>{
  const trail=[],canvases=[]
  const read=async()=>({
    times:[0,500,1000],
    frame:time=>{
      trail.push(time)
      const canvas={width:480,height:320}
      canvases.push(canvas)
      return canvas
    },
    close:()=>trail.push('closed')
  })
  const model={
    detect:async()=>[cone()],
    lastFocus:{reason:'none',scanned:0},
    cancel:()=>trail.push('cancel'),
    dispose:()=>trail.push('dispose')
  }
  return {trail,canvases,read,model,load:async mode=>{
    trail.push(mode)
    return model
  }}
}

test('sample times stay inside the clip and never decode more than sixteen frames',()=>{
  for(const t of [0,-1,.5,Infinity,NaN,undefined])assert.throws(()=>sampleTimes(t))
  assert.deepEqual(sampleTimes(.501),[0,500])
  assert.deepEqual(sampleTimes(1.5),[0,500,1000])
  assert.deepEqual(sampleTimes(8),sampleTimes(100000))
  assert.equal(sampleTimes(20).length,16)
  assert.equal(sampleTimes(8).at(-1),7500)
})

test('reject oversized clips and playlists before creating any media or model',async()=>{
  const load=()=>assert.fail('Unexpected detector initialization')
  await assert.rejects(inspectClip({size:64*1024*1024+1},signal(),{load}),/64 MiB/)
  await assert.rejects(inspectClip(new Blob(['#EXTM3U\ninvalid']),signal(),{load}),/MP4/)
})

test('one standard scan per sampled time feeds both fresh temporal policies, cones only',async()=>{
  const fixture=video(),progress=[]
  const candidates=[[cone(),cone(.6,.84)], [cone()],[cone(.6)]]
  const other={label:'trash can',box:[.3,.4,.1,.1],score:.92}
  let detections=0
  fixture.model.detect=async(canvas,options)=>{
    assert.deepEqual(options,{photo:true,coneContext:true})
    assert.equal(canvas,fixture.canvases[detections])
    return [other,...candidates[detections++]]
  }
  const frames=await inspectClip(null,signal(),{...fixture,progress:(i,n)=>progress.push([i,n])})
  assert.deepEqual(progress,[[1,3],[2,3],[3,3]])
  assert.equal(detections,3)
  assert.deepEqual(fixture.trail,['street15',0,500,1000,'closed','dispose'])
  assert.deepEqual(frames.map(f=>f.raw),[2,1,1])
  assert.deepEqual(frames.map(f=>f.repeat),[1,1,0])
  const follow=new StreetTemporal({confirmObstacles:true,confirmCones:true})
  for(const [i,frame] of frames.entries()){
    const accepted=follow.update(candidates[i],{width:480,height:320,time:i*500}).items
    assert.equal(frame.follow,accepted.length)
    assert.deepEqual(frame.boxes.map(b=>b.shown),candidates[i].map(c=>accepted.includes(c)))
    assert.equal(frame.canvas.width,480)
  }
  const another=await inspectClip(null,signal(),video())
  assert.equal(another[0].repeat,0)
})

test('a partial detector result invalidates the clip and releases all pixels',async()=>{
  const f=video()
  f.model.detect=async()=>{
    if(f.canvases.length===2)f.model.lastFocus={reason:'failed',scanned:0}
    return [cone()]
  }
  await assert.rejects(inspectClip(null,signal(),f),/Yakın tarama/)
  assert.deepEqual(f.trail,['street15',0,500,'closed','dispose'])
  assert.ok(f.canvases.every(c=>c.width===1&&c.height===1))
})

test('cancellation during inference clears pixels and keeps the model slot until disposal',async()=>{
  const job=new AbortController(),f=video()
  let finish
  f.model.detect=()=>new Promise(resolve=>{finish=resolve})
  const pending=inspectClip(null,job.signal,f)
  await tick()
  job.abort()
  assert.equal(f.canvases[0].width,1)
  const after=video()
  const waiting=inspectClip(null,signal(),after)
  await tick()
  assert.deepEqual(after.trail,[])
  finish([cone()])
  await assert.rejects(pending,/durduruldu/)
  await waiting
  assert.deepEqual(f.trail,['street15',0,'cancel','closed','dispose'])
  assert.deepEqual(after.trail,['street15',0,500,1000,'closed','dispose'])
})

test('cancelling while queued never opens another detector',async()=>{
  const slot=reserveModelSlot(),f=video(),job=new AbortController()
  const run=inspectClip(null,job.signal,f)
  await tick()
  job.abort()
  slot.release()
  await assert.rejects(run,/durduruldu/)
  assert.deepEqual(f.trail,['closed'])
})

test('a delayed download after cancellation is disposed without drawing',async()=>{
  const job=new AbortController(),f=video()
  let finish
  f.load=()=>new Promise(resolve=>{finish=resolve})
  const pending=inspectClip(null,job.signal,f)
  await tick()
  job.abort()
  finish(f.model)
  await assert.rejects(pending,/durduruldu/)
  assert.deepEqual(f.trail,['closed','dispose'])
})
