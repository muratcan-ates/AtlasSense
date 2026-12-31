import {test} from 'node:test'
import assert from 'node:assert/strict'
import {numberLayout} from './annotation-layout.mjs'

const separate=([x,y,w,h],[a,b,s,t])=>x+w<=a || a+s<=x || y+h<=b || b+t<=y

test('numbers do not hide adjacent tiny cones or overrun the image edges',()=>{
  const boxes=[[0,0,.03,.05],[.43,.7,.02,.06],[.47,.7,.02,.06],[.96,.94,.04,.06]]
  const labels=numberLayout(boxes,600,400,36,26)
  for(const [i,label] of labels.entries()){
    const [x,y,w,h]=label
    assert.ok(x>=0 && x+w<=600 && y>=0 && y+h<=400)
    assert.ok(labels.slice(0,i).every(l=>separate(label,l)))
    assert.ok(boxes.every(([a,b,s,t])=>separate(label,[a*600,b*400,s*600,t*400])))
  }
})

test('a single full-frame detection keeps its number inside the canvas',()=>{
  const [[x,y,w,h]]=numberLayout([[0,0,1,1]],320,180,50,42)
  assert.ok(x>=0 && y>=0 && x+w<=320 && y+h<=180)
  assert.deepEqual(numberLayout([],320,180,50,42),[])
})
