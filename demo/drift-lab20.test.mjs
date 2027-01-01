import test from 'node:test'
import assert from 'node:assert/strict'
import {driftFrames,driftSteps} from './drift-lab20.mjs'

const cm=m=>Math.round(100*m)||0
test('synthetic phone drift replay uses bounded correction supported by two reference measurements',()=>{
  const frames=driftFrames()
  assert.equal(frames.length,driftSteps)
  for(const [i,f] of frames.entries()){
    assert.equal(cm(f.raw-f.x),Math.max(0,Math.min(32,(i-5)*4)))
    assert.equal(f.pins.length,i===0?1:2)
    assert.equal(f.pins[0].number,25)
    if(i)assert.equal(f.pins[1].number,26)
    assert.ok(f.pins.every(pin=>pin.layer===2))
    assert.ok(Math.abs(f.corrected-f.x)<=Math.abs(f.raw-f.x)+.0001)
  }
  const early=frames[0]
  assert.equal(early.correction.state,'collecting')
  assert.equal(early.correction.support,0)
  const missing=frames.filter(f=>f.missing)
  for(const f of missing){
    assert.equal(f.correction.state,'waiting')
    assert.equal(f.correction.support,1)
    assert.equal(f.pins[1].current,false)
    assert.deepEqual(f.correction.offset,frames[11].correction.offset)
  }
  const last=frames.at(-1)
  assert.equal(last.correction.state,'corrected')
  assert.equal(last.correction.support,2)
  assert.equal(cm(last.raw-last.x),32)
  assert.ok(Math.abs(last.corrected-last.x)<.03)
  assert.ok(last.pins.every(p=>p.current))
})

test('starting again produces the same measurements without retaining corrections or refs',()=>{
  const first=driftFrames(),restarted=driftFrames()
  assert.deepEqual(first,restarted)
  assert.deepEqual(restarted[0].correction.offset,[0,0,0])
})
