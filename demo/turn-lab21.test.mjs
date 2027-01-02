import test from 'node:test'
import assert from 'node:assert/strict'
import {turnFrames,turnSteps} from './turn-lab21.mjs'

const near=(a,b,tol)=>assert.ok(Math.abs(a-b)<tol,a+' vs '+b)

test('camera-free four-reference replay estimates heading and excludes one moved point',()=>{
  const frames=turnFrames()
  assert.equal(frames.length,turnSteps)
  assert.equal(frames[0].references.length,4)
  assert.equal(frames[0].correction.state,'collecting')
  assert.ok(frames.slice(0,12).every(frame=>!frame.references.some(ref=>ref.changed)))
  for(const frame of frames.slice(12)){
    assert.equal(frame.references.filter(ref=>ref.changed).length,1)
    const moved=frame.references.find(ref=>ref.changed)
    assert.equal(moved.id,'C')
    near(Math.hypot(...moved.xyz.map((n,i)=>n-moved.original[i])),.25,1e-12)
  }
  const last=frames.at(-1)
  near(last.rawError,5.8,.00001)
  near(last.correctedError,0,.6)
  assert.equal(last.correction.rejected,1)
  assert.equal(last.correction.support,3)
  assert.equal(last.correction.blocked,false)
  assert.ok(frames.slice(0,12).every(f=>!(f.correction.rejected??0)))
})

test('three-reference replay holds after a disputed geometry; does not quarantine from two votes',()=>{
  const frames=turnFrames('three')
  assert.equal(frames[0].references.length,3)
  assert.equal(frames.at(-1).references.filter(ref=>ref.changed).length,1)
  const held=frames[11].correction
  assert.ok(held.yaw<-.04)
  for(const frame of frames.slice(12)){
    assert.ok(frame.correction.blocked)
    near(frame.correction.yaw,held.yaw,1e-8)
    assert.equal(frame.correction.rejected,0)
  }
  const last=frames.at(-1)
  near(last.rawError,5.8,.00001)
  assert.ok(Math.abs(last.correctedError)>.8)
})

test('scene switching and restarting create fresh deterministic results',()=>{
  assert.deepEqual(turnFrames('four'),turnFrames('four'))
  assert.deepEqual(turnFrames('three'),turnFrames('three'))
  assert.deepEqual(turnFrames()[0].correction.offset,[0,0,0])
  near(turnFrames()[0].correction.yaw,0,1e-8)
  assert.throws(()=>turnFrames('invalid'))
})
