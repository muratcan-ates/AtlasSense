import test from 'node:test'
import assert from 'node:assert/strict'
import {street13Policy as p,prepareStreet13,scanStreet13} from './street13.mjs'
import {planAdaptive} from './adaptive-focus.mjs'
import {decodeMobile} from './mobile-head.mjs'

test('street scan schedules only the cone channel and scales the band on all trained sizes',()=>{
  for(const grid of [32,40,48]){
    const input=new Float32Array(grid*grid*20)
    const offset=(y,x)=>(y*grid+x)*20
    input[offset(Math.round(.3*grid)-1,0)]=4
    input[offset(Math.round(.8*grid),grid-1)]=4
    input[offset(grid/2,0)+5]=4
    assert.equal(planAdaptive(input,grid,.5),null)
    input[offset(Math.round(.3*grid),0)]=1
    assert.deepEqual(planAdaptive(input,grid,.5),[0,.3,.5])
    input[offset(grid/2,grid-1)]=2
    assert.deepEqual(planAdaptive(input,grid,.5),[.5,.3,.5])
    input[offset(grid/2,grid/4)]=input[offset(grid/2,grid/2)]=3
    assert.deepEqual(planAdaptive(input,grid,.5),[.25,.3,.5])
  }
})

test('street operating point only publishes confirmed full-frame boxes or strong crop hits',async()=>{
  const grid=p.side/8,raw=new Float32Array(grid*grid*20)
  const score=(p.hint+p.cuts[0])/2
  raw[(grid/2*grid+grid/2)*20]=Math.log(score/(1-score))
  const proposal=prepareStreet13(raw,decodeMobile)
  assert.deepEqual(proposal.full,[])
  assert.deepEqual(proposal.proposal,[.25,.30,.5])
  const scan=score=>scanStreet13({...proposal,photo:true,closed:()=>false,
    read:async()=>[{label:'traffic cone',box:[.2,.3,.07,.21],score}]})
  assert.equal((await scan(p.threshold-.001)).items.length,0)
  assert.equal((await scan(p.threshold)).items.length,1)
})

test('the browser uses the entire frozen validation policy, including crop and landmark rules',async()=>{
  const {readFile}=await import('node:fs/promises')
  const report=JSON.parse(await readFile(new URL('../ml/street13-selection.json',import.meta.url),'utf8'))
  assert.deepEqual(p,report.policy)
  const {mobileSide,mobileCuts,mobileWeights}=await import('./street13-weights.mjs')
  const {createHash}=await import('node:crypto')
  assert.equal(mobileSide,p.side)
  assert.deepEqual(mobileCuts,p.cuts)
  assert.equal(createHash('sha256').update(mobileWeights,'base64').digest('hex'),report.model.onnx_sha256)
})
