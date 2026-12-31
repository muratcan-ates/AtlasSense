import {test} from 'node:test'
import assert from 'node:assert/strict'
import {PhotoLabels,reviewBox} from './photo-review.mjs'

const sign='storefront',door='entrance',bin='trash can',cone='traffic cone'
const rect=[.1,.2,.5,.7]
const suggestion={label:sign,box:rect,score:.91,frame:'secret.jpg',depth:.7}

test('opposite corners map to bounded normalized extents with six decimal precision',()=>{
  assert.deepEqual(reviewBox(.1,.2,.6,.9),rect)
  assert.deepEqual(reviewBox(.1234567,0,1,1),[.123457,0,.876543,1])
  for(const bad of [[0,0,0,0],[.2,.9,.8,.1],[0,0,.2,1.01],[0,0,1,NaN],
    [-1,0,1,1],[0,0,1,Infinity],[.4,0,.4000001,.8],[0,'0',1,1]]){
    assert.equal(reviewBox(...bad),null)
  }
})

test('proposals exclude unsupported, empty, malformed and nonfinite boxes',()=>{
  const data=new PhotoLabels()
  const input={...suggestion,box:rect.slice()}
  data.suggest([null,{},input,{...suggestion,label:'person'},{...suggestion,label:'<img>'},
    ...[[0,0,0,1],[0,0,1,NaN],[0,0,1,1,0],[0,.7,1,.4],[-.1,0,.3,.2]].map(box=>({label:cone,box}))])
  input.box.fill(0)
  assert.deepEqual(data.rows,[{label:sign,box:rect,accepted:false}])
  assert.equal(data.check(sign,true),false)
  assert.equal(data.check('person',true),false)
  assert.equal(data.document(),null)
})

test('confirmed positives need explicit class review, unreviewed proposals never leak',()=>{
  const data=new PhotoLabels()
  data.suggest([suggestion,{...suggestion,label:door}])
  assert.equal(data.save(0,sign,rect),true)
  assert.equal(data.check(bin,true),true)
  assert.equal(data.document(),null)
  data.check(sign,true)
  const payload=data.document()
  assert.deepEqual(payload,{version:1,reviewed:[bin,sign],boxes:[{label:sign,box:rect}]})
  payload.boxes[0].box.fill(0)
  assert.deepEqual(data.rows[0].box,rect)
  assert.equal(data.suggest([]),false)
  assert.equal(data.rows.length,2)
  data.check(sign,false)
  assert.equal(data.document(),null)
})

test('adding, correcting and deleting labels invalidates both affected reviews',()=>{
  const data=new PhotoLabels()
  for(const label of [sign,door,cone])data.check(label,true)
  assert.equal(data.save(null,sign,rect),true)
  assert.equal(data.reviewed.has(sign),false)
  data.check(sign,true)
  const changed=reviewBox(.4,.5,.51,1)
  assert.equal(data.save(0,door,changed),true)
  assert.deepEqual([...data.reviewed],[cone])
  assert.equal(data.document(),null)
  data.check(door,true)
  assert.deepEqual(data.document().boxes,[{label:door,box:changed}])
  assert.equal(data.remove(0),true)
  assert.deepEqual(data.document(),{version:1,reviewed:[cone],boxes:[]})
  data.check(cone,false)
  assert.equal(data.document(),null)
  data.check(door,true)
  assert.deepEqual(data.document(),{version:1,reviewed:[door],boxes:[]})
})

test('rejects duplicate labels, invalid indices and oversized sets without mutating accepted edits',()=>{
  const data=new PhotoLabels()
  assert.equal(data.save(null,sign,rect),true)
  data.check(sign,true)
  for(const index of [-1,1,'0',null])assert.equal(data.save(index,sign,rect),false)
  assert.equal(data.remove(-1),false)
  assert.equal(data.save(0,'bad',rect),false)
  assert.equal(data.save(0,sign,null),false)
  assert.deepEqual(data.document().boxes,[{label:sign,box:rect}])
  for(let i=0;i<99;i++)assert.equal(data.save(null,cone,[i/100,0,.01,.1]),true)
  assert.equal(data.save(null,bin,rect),false)
  assert.equal(data.save(0,door,rect),true)
  assert.equal(data.rows.length,100)
})
