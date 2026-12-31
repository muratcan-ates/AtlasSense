import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {unpackDetail,predictDetail,decodeDetail,combineStreet} from './detail-head.mjs'
import {detailWeights,liveCuts} from './detail-weights.mjs'
import {detailPhoto} from './detail-photo.mjs'
import {photoSettings} from './street-photo.mjs'
import {imageResults} from './live-pipeline.mjs'

const item=(label,score=.96,box=[.2,.3,.08,.11])=>({label,score,box})

test('fine RGB features share one 224px frame with the frozen encoder',()=>{
  const model=unpackDetail(detailWeights)
  const rgb=new Uint8Array(224*224*3),features=new Float32Array(256*384)
  const first=predictDetail(model,features,rgb)
  assert.equal(first.length,1024*10)
  assert.ok(first.every(Number.isFinite))
  for(let y=217;y<224;y++)rgb.fill(255,(y*224+217)*3,(y*224+224)*3)
  const second=predictDetail(model,features,rgb)
  assert.notDeepEqual(first.slice(-10),second.slice(-10))
  assert.deepEqual(first.slice(0,10),second.slice(0,10))
  assert.throws(()=>predictDetail(model,features,rgb.subarray(1)))
  features[11]=Infinity
  assert.throws(()=>predictDetail(model,features,rgb))
  assert.throws(()=>unpackDetail(detailWeights.slice(4)))
  assert.throws(()=>unpackDetail(btoa('\x00\x7c'+atob(detailWeights).slice(2))))
})

test('tiny cone survives, duplicate and invalid boxes do not',()=>{
  const raw=new Float32Array(1024*10)
  const i=10*(12*32+8)
  raw.set([5,0,0,Math.log(.25),0],i)
  raw.set([4,-1,0,Math.log(.25),0],i+10)
  raw.set([5,NaN,0,0,0],i+5)
  raw.set([Infinity,0,0,0,0],i+15)
  raw.set([4,0,0,-3,-3],i+20)
  const found=decodeDetail(raw,liveCuts)
  assert.equal(found.length,1)
  assert.equal(found[0].label,'traffic cone')
  assert.ok(Math.abs(found[0].box[2]-.015625)<1e-6)
  assert.equal(imageResults(found,1)[0].layer,1)
  assert.throws(()=>decodeDetail(raw,[.5,.6]))
  assert.throws(()=>decodeDetail(raw.subarray(1)))
})

test('replace both previous labels even on a miss and preserve nested entrances',()=>{
  const base=['traffic cone','trash can','storefront','entrance'].map(label=>item(label))
  assert.deepEqual(combineStreet([{base,detail:[]}]),[base[1],base[3]])
  const shop=item('storefront',.99)
  const output=combineStreet([{base,detail:[shop]}])
  assert.deepEqual(output,[shop,base[1],base[3]])
  assert.deepEqual(imageResults(output,1).map(p=>p.layer),[2,1,2])
})

test('tile mapping rejects artificial borders and never creates a second head for bins',()=>{
  const view=()=>({base:[],detail:[]})
  const frames=Array.from({length:5},view)
  frames[0].base.push(item('trash can'),item('traffic cone'))
  frames[4].detail.push(item('traffic cone'),item('storefront',.99,[0,.4,.5,.2]))
  const detail={zoom:[true,false,true,false],thresholds:[.6,1,.6,1]}
  const output=combineStreet(frames,{base:photoSettings,detail})
  assert.equal(output.length,2)
  const cone=output.find(p=>p.label==='traffic cone')
  assert.ok(Math.abs(cone.box[0]-(.43+.2*.57))<1e-6)
  assert.ok(Math.abs(cone.box[2]-.08*.57)<1e-6)
  assert.ok(output.some(p=>p.label==='trash can'))
})

test('published cutoffs and test totals agree with the training report',()=>{
  const report=JSON.parse(readFileSync(new URL('../ml/detail-metrics.json',import.meta.url),'utf8'))
  assert.deepEqual(liveCuts,report.training.thresholds)
  assert.deepEqual([0,2].map(i=>detailPhoto.thresholds[i]),report.photo_settings.thresholds)
  assert.deepEqual([0,2].map(i=>detailPhoto.zoom[i]),report.photo_settings.zoom)
  assert.equal(report.validation.frames,217)
  assert.equal(report.test.frames,242)
  for(const mode of ['live','photo']){
    const metrics=report.test[mode]
    assert.equal(metrics['traffic cone'].small_targets,213)
    assert.equal(metrics.storefront.targets,318)
    for(const m of Object.values(metrics)){
      assert.equal(m.fp+m.tp,m.predictions)
      assert.equal(m.small_tp+m.larger_tp,m.tp)
    }
  }
})

test('neighbouring storefront cells vote on edges without shifting separate cones',()=>{
  const raw=new Float32Array(1024*10),i=10*(12*32+8)
  for(const j of [i,i+5]){
    raw.set([5,0,0,0,0],j)
    raw.set([5,-.5,0,0,0],j+10)
  }
  const [cone,shop]=decodeDetail(raw)
  assert.equal(cone.label,'traffic cone')
  assert.equal(shop.label,'storefront')
  assert.equal(cone.box[0],7.5/32)
  assert.ok(Math.abs(shop.box[0]-7.75/32)<1e-6)
})
