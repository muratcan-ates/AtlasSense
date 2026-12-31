import test from 'node:test'
import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import {street14Filter} from './street14-filter.mjs'
import {signals,prepareStreet14,scanStreet14,keepCandidate} from './street14.mjs'
import {prepareStreet13,scanStreet13} from './street13.mjs'
import {decodeMobile} from './mobile-head.mjs'

const raw=()=>{
  const a=new Float32Array(32*32*20)
  for(let i=0;i<a.length;i+=5)a[i]=-7
  a[(14*32+4)*20]=2
  a[(14*32+5)*20]=1
  a[(16*32+20)*20+15]=2
  return a
}

test('the filter matches the published selection and never changes a model score or box',async()=>{
  const report=JSON.parse(await readFile(new URL('../ml/street14-selection.json',import.meta.url),'utf8'))
  assert.deepEqual(street14Filter,report.filter)
  const input=raw(),a=prepareStreet13(input,decodeMobile),b=prepareStreet14(input,decodeMobile)
  assert.deepEqual(a.full,b.full)
  assert.deepEqual(a.proposal,b.proposal)
  assert.equal(a.full.length,3)
  assert.equal(b.logits.byteLength,16384)
  const frame={photo:true,closed:()=>false,read:async()=>[
    {label:'traffic cone',box:[.5,.2,.05,.12],score:.99}]}
  const prior=await scanStreet13({...a,...frame})
  const expected=prior.items.filter(item=>keepCandidate(item,b.logits))
  assert.ok(expected.length)
  input.fill(0)
  const after=await scanStreet14({...b,...frame})
  assert.deepEqual(after.items,expected)
  assert.deepEqual(after.info,prior.info)
  assert.ok(b.logits.every(v=>v===0))
})

test('single pass in AR, late or cancelled frame never starts an extra region',async()=>{
  for(const kind of ['xr','late','cancel']){
    const p=prepareStreet14(raw(),decodeMobile)
    const {items,info}=await scanStreet14({...p,focus:kind==='late',started:0,clock:()=>501,
      read:assert.fail,closed:()=>kind==='cancel'})
    assert.equal(info?.reason,kind==='late'?'budget':undefined)
    if(kind==='cancel')assert.deepEqual(items,[])
    assert.ok(p.logits.every(v=>v===0))
  }
})

test('only the label channel and visible area are read for a box at a corner',()=>{
  const p={label:'entrance',box:[0,0,.02,.04],score:.83}
  const a=new Float32Array(4096)
  a[0]=8
  const first=signals(p,a)
  assert.deepEqual(first.slice(4),[1,.5,.5,.5,0])
  a[3]=8
  const next=signals(p,a)
  assert.ok(next[5]>.99&&next[6]===.5&&next[7]>.5&&next[8]>0)
  assert.throws(()=>signals(p,a.slice(1)))
  assert.throws(()=>signals({...p,label:'person'},a))
  assert.throws(()=>signals({...p,box:[0,0,0,1]},a))
})
