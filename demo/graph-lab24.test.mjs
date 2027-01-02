import assert from 'node:assert/strict'
import {test} from 'node:test'
import {graphFrames,graphSteps} from './graph-lab24.mjs'
test('strict graph waits for the independent second old region then smooths history',()=>{
  const rows=graphFrames(),first=rows[4],last=rows.at(-1)
  assert.equal(rows.length,graphSteps)
  assert.equal(first.fix.route.state,'pending')
  assert.equal(first.fix.graph.closures,0)
  assert.ok(first.fixed>.5)
  assert.equal(last.fix.graph.closures,1)
  assert.equal(last.fix.route.confirmed,1)
  assert.ok(last.raw>.5&&last.fixed<.04)
  assert.ok(last.pathFixed<last.pathRaw*.5)
  assert.equal(last.graph.constraints.length,2)
  assert.ok(last.graph.constraints.every(c=>Number.isInteger(c.archivedNode)))
})
test('single alias and disagreeing second region held; dual alias remains explicit failure',()=>{
  for(const mode of ['single','conflict']){
    const last=graphFrames(mode).at(-1)
    assert.equal(last.fix.graph.closures,0)
    assert.ok(last.fixed<.02)
  }
  const last=graphFrames('alias').at(-1)
  assert.equal(last.fix.graph.closures,1)
  assert.ok(last.raw<1e-8&&last.fixed>1)
  assert.ok(last.pathFixed>.6)
})
