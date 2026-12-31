import {test} from 'node:test'
import assert from 'node:assert/strict'
import {changePalace,mergeAppends,palaceKey} from './palace-store.mjs'
import {restore} from './space.mjs'

const stop=id=>({name:id,id,relative:false,memo:'İpucu',layer:2})
const [a,b,c]=['a','b','c'].map(stop)
const old=JSON.stringify({version:1,loci:[a]})
function browser(initial=old){
  let raw=initial
  return {getItem(k){assert.equal(k,palaceKey);return raw},
    setItem(k,v){assert.equal(k,palaceKey);raw=v}, removeItem(k){assert.equal(k,palaceKey);raw=null}}
}
test('legacy data remains readable and two appenders retain the remote rehearsal order',()=>{
  const storage=browser()
  const first=changePalace(storage,old,[a,b])
  const next=changePalace(storage,old,[a,c])
  assert.equal(first.merged,false)
  assert.equal(next.merged,true)
  assert.equal(JSON.parse(next.raw).revision,2)
  assert.deepEqual(restore(next.raw),[a,b,c])
  assert.deepEqual(mergeAppends([a],[a,b],[a,b]),[a,b])
})
test('do not discard another tab’s memo, new stop, reordering or removal',()=>{
  for(const [other,ours] of [[[a,b],[a,{...b,memo:'Farklı'}]],[[a,b],[]],[[],[a,b]],[[a,b],[c,a]]]){
    const storage=browser()
    const first=changePalace(storage,old,other)
    assert.deepEqual(changePalace(storage,old,ours),{conflict:true})
    assert.deepEqual(changePalace(storage,old,ours,true),{conflict:true})
    assert.equal(storage.getItem(palaceKey),first.raw)
  }
  assert.deepEqual(mergeAppends([a,b],[b,a],[a,b,c]),null)
  assert.equal(mergeAppends([],Array.from({length:40},(_,i)=>stop(String(i))),[a]),null)
})
test('explicit removal prevents an obsolete write from reviving storage',()=>{
  const storage=browser()
  const result=changePalace(storage,old,[a],true)
  assert.deepEqual(result,{raw:null,loci:[a]})
  assert.deepEqual(changePalace(storage,old,[a,b]),{deleted:true})
  assert.equal(storage.getItem(palaceKey),null)
})
test('failed writes, malformed data and unexpected metadata cannot erase a good copy',()=>{
  for(const data of ['{','null','{"version":2,"loci":[]}',JSON.stringify({version:1,loci:[a,a]})]){
    const storage=browser(data)
    assert.throws(()=>changePalace(storage,null,[b]))
    assert.equal(storage.getItem(palaceKey),data)
  }
  const storage=browser()
  assert.throws(()=>changePalace(storage,old,[{...a,pixels:'not permitted'}]))
  storage.setItem=()=>{}
  assert.throws(()=>changePalace(storage,old,[a,b]))
  assert.equal(storage.getItem(palaceKey),old)
})
