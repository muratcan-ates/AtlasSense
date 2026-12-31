import test from 'node:test'
import assert from 'node:assert/strict'
import {replayConeLab,labText} from './cone-lab17.mjs'
import {pairFrames,conePositions} from './pair-example.mjs'

test('a double proposal, score reversal and a dropout do not split the two cones',()=>{
  const frames=Array.from({length:pairFrames},(_,i)=>replayConeLab(i))
  assert.deepEqual(frames.map(f=>f.estimates.length),[3,2,3,1,2,2,3])
  for(const [i,f] of frames.entries()){
    assert.deepEqual(f.markers.map(p=>p.number),[25,26])
    assert.deepEqual(f.objects.map(p=>p.number),i===3?[26]:[25,26])
    assert.match(labText(f,i),new RegExp('Adım '+(i+1)+' / 7\\.'))
    for(const [j,p] of f.markers.entries()){
      assert.equal(p.current,j!==0||i!==3)
      assert.ok(Math.abs(p.xyz[0]-conePositions[j])<.015)
      assert.ok(Math.abs(p.xyz[2]+2.55)<.05)
      if(!p.current)continue
      const object=f.objects.find(q=>q.number===p.number)
      assert.ok(Math.abs(object.xyz[0]+f.offset/100-p.xyz[0])<1e-6)
      assert.ok(Math.abs(object.xyz[2]+p.xyz[2]-f.camera.worldFromCamera[14])<1e-6)
      const [x,y,w,h]=object.box
      assert.ok(x>=0 && y>=0 && x+w<=1 && y+h<=1)
    }
  }
  assert.deepEqual(frames[0].camera.worldFromCamera,frames.at(-1).camera.worldFromCamera)
  assert.ok(Math.abs(frames[0].estimates[0]-frames[0].estimates[2]-.11)<1e-6)
  assert.ok(Math.abs(frames[2].estimates[2]-frames[2].estimates[1])>.10)
  assert.equal(frames[2].objects[1].score,.91)
  assert.ok(frames[0].objects[1].xyz[0]>0)
  assert.ok(frames[3].objects[0].xyz[0]<0)
})

test('seeking backwards rebuilds the same frame without reusing a later marker',()=>{
  const first=replayConeLab(3)
  replayConeLab(6)
  assert.deepEqual(replayConeLab(3),first)
  for(const index of [-1,1.5,pairFrames])assert.throws(()=>replayConeLab(index),RangeError)
})
