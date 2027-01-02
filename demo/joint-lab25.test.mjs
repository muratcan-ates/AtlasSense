import assert from 'node:assert/strict'
import {test} from 'node:test'
import {jointFrames,jointSteps} from './joint-lab25.mjs'

test('joint lab uses the actual bounded estimator for camera and structural factors',()=>{
  const frames=jointFrames('same')
  assert.equal(frames.length,jointSteps)
  assert.equal(frames[4].fix.graph.closures,0)
  assert.equal((frames[4].graph.landmarks??[]).length,0)
  const f=frames.at(-1)
  assert.equal(f.fix.graph.closures,1)
  assert.equal(f.graph.landmarks.length,8)
  assert.ok(f.fix.graph.joint.observations>=16)
  assert.ok(f.graph.landmarks.every(l=>['entrance','storefront'].includes(l.label)))
  assert.ok(f.pathFixed<f.pathRaw*.4)
  assert.ok(f.fixed<.06)
  assert.ok(f.fix.graph.joint.cost<f.fix.graph.joint.initialCost)
})
test('single and changed second-region cases do not publish a solution',()=>{
  for(const mode of ['single','changed']){
    const f=jointFrames(mode).at(-1)
    assert.equal(f.fix.graph.closures,0)
    assert.equal((f.graph.landmarks??[]).length,0)
    assert.equal(f.fixed,f.raw)
  }
})
test('double alias remains an explicit synthetic failure, not an accuracy claim',()=>{
  const f=jointFrames('alias').at(-1)
  assert.equal(f.fix.graph.closures,1)
  assert.ok(f.fixed>.9)
  assert.equal(f.raw,0)
})
