import {test} from 'node:test'
import assert from 'node:assert/strict'
import {walkFrames} from './street-walk19.mjs'

test('moving phone keeps two bins, an entrance and a storefront separate through a missed measurement',()=>{
  const frames=walkFrames()
  assert.equal(frames.length,9)
  const positions=[[-.48,-.9,-2.55],[.48,-.9,-2.55],[.68,-.2,-4.1],[-.55,.05,-4.1]]
  for(const [i,{pins,cm,count,pending,merged,yaw}] of frames.entries()){
    const missed=i===3||i===4
    assert.equal(cm,-120+30*i)
    assert.ok(Math.abs(yaw+Math.atan(cm/350)*180/Math.PI)<1e-6)
    assert.equal(count,i===2?5:missed?2:4)
    assert.equal(merged,i===2?1:0)
    assert.equal(pending,i===0||i===5?1:0)
    assert.deepEqual(pins.map(p=>p.number),i?[25,26,27,28]:[25,26,27])
    for(const [j,p] of pins.entries()){
      assert.equal(p.label,['trash can','trash can','entrance','storefront'][j])
      assert.equal(p.layer,j<2?1:2)
      assert.equal(p.current,!(j===0&&missed)&&!(j===3&&(missed||i===5)))
      assert.equal(p.seen,p.current?i*400:800)
      assert.equal(p.candidate,j>=2)
      assert.equal(p.repeated,j>=2&&p.current&&i>0)
      assert.ok(Math.hypot(...p.xyz.map((v,k)=>v-positions[j][k]))<.02)
    }
  }
  assert.ok(frames[0].pins[0].distance<frames.at(-1).pins[0].distance)
  assert.ok(frames[0].pins[1].distance>frames.at(-1).pins[1].distance)
})

test('restarting the synthetic walk has fresh markers and no carried shop gate',()=>{
  const first=walkFrames(),second=walkFrames()
  assert.notEqual(first[0].pins[0].xyz,second[0].pins[0].xyz)
  assert.deepEqual(first,second)
  assert.equal(second[0].pending,1)
})
