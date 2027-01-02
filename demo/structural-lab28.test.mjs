import test from 'node:test'
import assert from 'node:assert/strict'
import {replayStructuralScene as replay,structuralLabModes,structuralLabSteps} from './structural-lab28.mjs'
import {cameraPoint,screenPoint} from './motion.mjs'

test('synthetic RGB and depth replay tracks physical features despite moving boxes',()=>{
  const first=replay('shift',0),last=replay('shift',structuralLabSteps-1)
  assert(first.observed>0)
  assert.equal(first.validated,0)
  assert.equal(first.maxCentre,null)
  assert.equal(first.maxFeature,null)
  assert(last.validated>0)
  assert(last.maxCentre>.1)
  assert(last.maxFeature>0&&last.maxFeature<.085)
  assert.equal(last.scene.frame.data.length,4*last.scene.frame.width*last.scene.frame.height)
  for(const p of last.current){
    const uv=screenPoint(cameraPoint(p.observedXYZ,last.scene.sample.worldFromCamera),last.scene.sample.projection)
    assert(uv)
    assert(last.observations.some(o=>o.label===p.label&&o.features.some(q=>
      Math.hypot(q.u-uv[0],q.v-uv[1])<1e-6)))
  }
  assert.equal(last.validated,last.current.filter(p=>p.validated).length)
})

test('rotation-only and repeating patterns never validate a point',()=>{
  for(const mode of ['rotation','repeat']){
    const r=replay(mode,structuralLabSteps-1)
    if(mode==='rotation')assert(r.observed>0&&r.current.length>0)
    assert.equal(r.validated,0)
    assert(!r.points.some(p=>p.validated))
  }
})

test('moving a real synthetic storefront invalidates its current correspondences',()=>{
  const before=replay('moved',4),after=replay('moved',5)
  assert(before.current.some(p=>p.label==='storefront'&&p.validated))
  assert(!after.current.some(p=>p.label==='storefront'&&p.validated))
  assert(after.current.some(p=>p.label==='entrance'&&p.validated))
  assert(after.status.held>0)
})

test('missing depth clears tracks; subsequent evidence does not inherit support',()=>{
  const before=replay('missing',4),missing=replay('missing',5),resumed=replay('missing',7)
  assert(before.validated>0)
  assert.equal(missing.status.reason,'interrupted')
  assert.equal(missing.observed,0)
  assert.equal(missing.points.length,0)
  assert.equal(resumed.validated,0)
  assert(resumed.points.length)
  assert(resumed.points.every(p=>p.id>Math.max(...before.points.map(q=>q.id))&&p.views===1))
})

test('modes and steps are bounded; seeking to first frame restarts histories',()=>{
  assert.deepEqual(structuralLabModes,['shift','rotation','repeat','moved','missing'])
  const a=replay('shift',0),b=replay('shift',0)
  assert.deepEqual(a.points,b.points)
  assert.deepEqual(a.status,b.status)
  assert.equal(b.maxCentre,null)
  for(const args of [['wrong',0],['shift',NaN],['shift',-1],['shift',structuralLabSteps],['shift',.5]])
    assert.throws(()=>replay(...args))
})
