import {test} from 'node:test'
import assert from 'node:assert/strict'
import {decodeStreet,mergePhoto,predictHead,streetLabels,unpack} from './street-head.mjs'
import {packed,thresholds} from './street-weights.mjs'
import {pixelTensor} from './street-detector.mjs'
import {localModels} from './live-models.mjs'
import {imageResults} from './live-pipeline.mjs'

const b=(label,score=.8)=>({label,score,box:[.1,.2,.2,.4]})
const labels=streetLabels.map(label=>b(label))
const model=(detect=()=>labels,dispose=()=>{})=>({detect,dispose,name:'test'})

test('street head consumes the complete RGB image and all 256 patch tokens',()=>{
  const bytes=new Uint8Array(224*224*4)
  bytes[0]=255;bytes[bytes.length-2]=255
  const x=pixelTensor(bytes)
  assert.ok(Math.abs(x[0]-(1-.485)/.229)<1e-6)
  assert.ok(Math.abs(x[224*224]+.456/.224)<1e-6)
  assert.ok(Math.abs(x.at(-1)-(1-.406)/.225)<1e-6)
  assert.throws(()=>pixelTensor(bytes.subarray(4)))
  const params=unpack(packed),input=new Float32Array(256*384)
  const out=predictHead(params,input)
  assert.equal(out.length,256*20)
  assert.ok(out.every(Number.isFinite))
  assert.throws(()=>unpack(packed.slice(0,-4)))
  assert.throws(()=>predictHead(params,input.subarray(1)))
  input[0]=NaN
  assert.throws(()=>predictHead(params,input))
})

test('nested entrance and shop remain separate, same-label duplicates are removed',()=>{
  const out=new Float32Array(256*20)
  const row=(8*16+8)*20
  out.set([5,0,0,0,0],row+10)
  out.set([4,-1,0,0,0],row+30)
  out.set([5,0,0,0,0],row+15)
  out.set([4,0,NaN,0,0],row)
  out.set([Infinity,0,0,0,0],row+5)
  const items=decodeStreet(out,thresholds)
  assert.deepEqual(items.map(p=>p.label),['storefront','entrance'])
  assert.deepEqual(items[0].box,[7.5/16,7.5/16,2/16,2/16])
  assert.deepEqual(imageResults(labels,1).map(p=>[p.name,p.layer]),[
    ['Koni',1],['Çöp kutusu',1],['Mağaza cephesi',2],['Giriş',2]
  ])
  assert.throws(()=>decodeStreet(out,[.5,.5,.6,.6]))
  assert.deepEqual(decodeStreet(new Float32Array(out.length),thresholds),[])
})

test('live models share a frame snapshot, fit 20 slots and close after both complete',async()=>{
  const log=[],extra=Promise.withResolvers()
  const models=localModels({street:true,
    load:()=>model(c=>{log.push(c.id);return Array(20).fill(b('person'))},()=>log.push('base')),
    streetLoader:()=>model(c=>{log.push(c.id);return extra.promise},()=>log.push('street'))})
  await models.open()
  const canvas={id:42}
  const work=models.detect(canvas)
  canvas.id=43
  assert.deepEqual(log,[42,42])
  extra.resolve(labels)
  const results=await work
  assert.equal(results.length,20)
  assert.deepEqual(results.slice(-4),labels)
  await models.close()
  assert.deepEqual(log,[42,42,'base','street'])
})

test('without opt-in the extension is never requested, failed predictions preserve base',async()=>{
  let loads=0
  for(const street of [false,true]){
    const engine=localModels({street,load:()=>model(()=>[b('person')]),
      streetLoader:()=>{loads++;return model(()=>{throw Error('quota')})}})
    await engine.open()
    assert.equal(engine.streetActive,street)
    assert.deepEqual(await engine.detect({}),[b('person')])
    assert.equal(engine.streetActive,false)
    await engine.close()
  }
  assert.equal(loads,1)
})

test('a photo borrows its base engine and reads the centre depth on the same frame',async()=>{
  const borrowed={...model(()=>[],()=>assert.fail('disposed borrowed engine')),depthAt:(x,y)=>x+y}
  const engine=localModels({street:true,photoEngine:borrowed,streetLoader:()=>model()})
  await engine.open()
  const result=await engine.detect({})
  assert.equal(result.length,4)
  assert.ok(result.every(p=>Math.abs(p.depth-.6)<1e-6))
  await engine.close()
})

test('closing while the extension loads disposes both without publishing a late status',async()=>{
  const loaded=Promise.withResolvers(),started=Promise.withResolvers()
  const log=[]
  const engine=localModels({street:true,progress:value=>log.push(value),
    load:()=>model(undefined,()=>log.push('base')),
    streetLoader:()=>{started.resolve();return loaded.promise}})
  const open=engine.open()
  await started.promise
  log.length=0
  const closed=engine.close()
  loaded.resolve(model(undefined,()=>log.push('street')))
  await Promise.all([closed,open])
  assert.deepEqual(log,['base','street'])
  assert.equal(engine.streetActive,false)
})

test('still photos remap tile detections, filter seams and use the full-frame bin',()=>{
  const settings={thresholds:[.66,.66,.64,.74],zoom:[true,false,true,true]}
  const door={...b('entrance'),box:[.2,.3,.2,.4]}
  const edge={...b('storefront'),box:[0,.2,.2,.4]}
  const duplicate={...door,score:.75,box:[.544,.601,.114,.228]}
  const full=b('trash can')
  const out=mergePhoto([[full,duplicate],[],[],[],[door,edge,b('trash can',.99)]],settings)
  assert.equal(out.length,2)
  assert.equal(out.find(d=>d.label==='trash can'),full)
  const found=out.find(d=>d.label==='entrance')
  assert.equal(found.score,.8)
  assert.deepEqual(found.box.map(n=>Math.round(1000*n)),[544,601,114,228])
})

test('discard cancels remaining photo tiles before releasing the active encoder',async()=>{
  const log=[]
  let finish
  const pending=new Promise(resolve=>{finish=resolve})
  const models=localModels({street:true,photoEngine:model(()=>[]),streetLoader:()=>({
    detect:()=>pending,cancel:()=>log.push('cancel'),dispose:()=>log.push('dispose')
  })})
  await models.open()
  const result=models.detect({})
  const closed=models.close()
  assert.deepEqual(log,['cancel'])
  finish([b('storefront')])
  assert.deepEqual(await result,[])
  await closed
  assert.deepEqual(log,['cancel','dispose'])
})
