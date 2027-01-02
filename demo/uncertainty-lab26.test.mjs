import assert from 'node:assert/strict'
import {test} from 'node:test'
import {uncertaintyFrames} from './uncertainty-lab26.mjs'

test('lab replays identical observations on equal-weight and quality-aware paths',()=>{
  const frames=uncertaintyFrames()
  assert.equal(frames.length,8)
  const {old,weighted:w}=frames.at(-1)
  assert.equal(old.raw,w.raw)
  assert.equal(old.pathRaw,w.pathRaw)
  assert.equal(old.fix.graph.closures,1)
  assert.equal(w.fix.graph.closures,1)
  assert.equal(w.graph.landmarks.length,8)
  assert.equal(w.fix.graph.joint.uncertaintyAware,true)
  assert.ok(w.fix.graph.joint.downweightedObservations>0)
  for(const l of w.graph.landmarks){
    assert.ok(['entrance','storefront'].includes(l.label))
    assert.ok(Object.isFrozen(l.uncertainty))
    assert.ok(l.uncertainty.confidence>=0&&l.uncertainty.confidence<=1)
    assert.ok(Number.isFinite(l.uncertainty.estimatedSigma)&&l.uncertainty.estimatedSigma>=.015)
  }
  assert.ok(old.graph.landmarks.every(l=>!l.uncertainty))
  assert.ok(w.landmarkFixed<old.landmarkFixed)
})

test('changed references still hold and indistinguishable alias remains a failure',()=>{
  for(const mode of ['changed','alias']){
    const {weighted:w}=uncertaintyFrames(mode).at(-1)
    if(mode==='changed'){
      assert.equal(w.fix.graph.closures,0)
      assert.equal(w.fixed,w.raw)
      assert.equal((w.graph.landmarks??[]).length,0)
    }else{
      assert.equal(w.fix.graph.closures,1)
      assert.ok(w.fixed>.9)
    }
  }
})

test('a wholly saturated return is withheld even when the old solver would accept it',()=>{
  const {old,weighted:w}=uncertaintyFrames('saturated').at(-1)
  assert.equal(old.fix.graph.closures,1)
  assert.equal(w.fix.graph.closures,0)
  assert.equal(w.fixed,w.raw)
  assert.equal((w.graph.landmarks??[]).length,0)
})
