import {test} from 'node:test'
import assert from 'node:assert/strict'
import {orbitFrames} from './cone-orbit18.mjs'

test('two surface measurements converge on distinct centres during a half-orbit',()=>{
  const frames=orbitFrames()
  assert.equal(frames.length,13)
  for(const [index,{camera,angle,pins,leftToRight}] of frames.entries()){
    assert.equal(angle,index*15)
    assert.equal(camera.time,index*400)
    const m=camera.worldFromCamera
    assert.ok(Math.abs(Math.hypot(m[12],m[14])-2.1)<1e-6)
    assert.deepEqual(pins.map(p=>p.number),[25,26])
    const hidden=angle>=75&&angle<=105
    assert.deepEqual(leftToRight,hidden?[26]:angle<90?[25,26]:[26,25])
    for(const [j,pin] of pins.entries()){
      assert.equal(pin.layer,1)
      assert.equal(pin.current,j===1||!hidden)
      assert.equal(pin.seen,pin.current?camera.time:1600)
      if(index===0){
        assert.ok(!pin.axisEstimate)
        assert.ok(Math.abs(pin.error-.12)<.001)
      }
      if(index>=2){
        assert.equal(pin.axisEstimate,true)
        assert.ok(pin.error<.001)
        assert.ok(Math.abs(pin.xyz[0]-(j ? .35 : -.35))<.001)
      }
    }
  }
})

test('reopening the illustration does not share an old map or modify past readings',()=>{
  const first=orbitFrames(),second=orbitFrames()
  assert.notEqual(first[0].pins[0],second[0].pins[0])
  assert.deepEqual(first,second)
  assert.ok(first[0].pins[0].error>.11)
  assert.ok(first.at(-1).pins[0].error<.001)
})
