import test from 'node:test'
import assert from 'node:assert/strict'
import {replayPair,pairFrames,pairText,conePositions} from './pair-example.mjs'

test('the two cones keep their map slots while the synthetic phone crosses the midpoint',()=>{
  const frames=Array.from({length:pairFrames},(_,i)=>replayPair(i))
  assert.deepEqual(frames.map(f=>f.objects.map(o=>o.number)),[[25],[25],[25,26],[25,26],[25],[25,26],[25,26]])
  assert.deepEqual(frames.map(f=>f.pending),[0,1,0,0,0,0,0])
  assert.deepEqual(frames[4].last,[26])
  for(const [i,frame] of frames.entries()){
    assert.match(pairText(frame,i),new RegExp('Adım '+(i+1)))
    for(const item of frame.objects){
      assert.equal(item.layer,1)
      const [x,y,z]=item.xyz
      assert.ok(Math.abs(x+frame.offset/100-conePositions[item.number-25])<.001)
      assert.ok(Math.abs(y+1.13)<.001&&Math.abs(z-2.55)<.001)
    }
  }
  assert.deepEqual(replayPair(1),frames[1])
  assert.throws(()=>replayPair(-1))
  assert.throws(()=>replayPair(pairFrames))
})
