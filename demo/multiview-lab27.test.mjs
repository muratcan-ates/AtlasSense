import assert from 'node:assert/strict'
import {test} from 'node:test'
import {multiviewFrames} from './multiview-lab27.mjs'

test('controlled translated ray experiment refines a depth-biased point without changing camera states',()=>{
  const frames=multiviewFrames('bias')
  for(const {old,refined:w} of frames){
    assert.deepEqual(w.graph.nodes,old.graph.nodes)
    assert.equal(w.fixed,old.fixed)
  }
  const {old,refined:w}=frames.at(-1)
  assert.equal(w.fix.graph.closures,1)
  assert.equal(w.fix.graph.joint.multiview.refinedLandmarks,8)
  assert.ok(w.landmarkError<old.landmarkError*.5)
  for(const l of w.graph.landmarks){
    assert.ok(Object.isFrozen(l.multiview)&&Object.isFrozen(l.depthPosition))
    assert.ok(l.multiview.appliedShift<=.06&&l.multiview.independentViews>=3)
    assert.ok(['entrance','storefront'].includes(l.label))
    assert.deepEqual(l.depthPosition,old.graph.landmarks.find(o=>o.id===l.id).position)
  }
  assert.ok(w.fix.graph.joint.multiview.refinedDepthCost>w.fix.graph.joint.multiview.depthCost,
    'conditional bearing solution is not claimed to lower the depth-only objective')
})
test('pure rotation produces no baseline, conflicting centers are not refined, alias remains a known failure',()=>{
  for(const mode of ['rotation','conflict','alias']){
    const {old,refined:w}=multiviewFrames(mode).at(-1)
    assert.equal(w.fix.graph.closures,1)
    assert.deepEqual(w.graph.nodes,old.graph.nodes)
    if(mode==='conflict'){
      assert.ok(w.graph.landmarks.some(l=>l.multiview.applied))
      for(const l of w.graph.landmarks.filter(l=>l.id.endsWith(':1'))){
        assert.equal(l.multiview.applied,false)
        assert.deepEqual(l.position,l.depthPosition)
      }
    }else{
      assert.equal(w.fix.graph.joint.multiview.refinedLandmarks,0)
      assert.equal(w.landmarkError,old.landmarkError)
      if(mode==='alias')assert.ok(w.fixed>.9)
    }
  }
})
