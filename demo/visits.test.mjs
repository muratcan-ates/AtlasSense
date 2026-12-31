import assert from 'node:assert/strict'
import {test} from 'node:test'
import {VisitPair} from './visits.mjs'
import {nearStop, describe} from './review.mjs'
import {sample, fromDetection} from './space.mjs'
import {compareObjects} from './differences.mjs'

function texture(shift=0) {
  const width=192,height=144
  const data=new Uint8ClampedArray(4*width*height)
  for(let y=0;y<height;y++)for(let x=0;x<width;x++){
    const value=127+90*Math.sin((x-shift+1)*1.71*y+.233*y*y+.137*(x-shift)**2)
    const n=(y*width+x)*4
    data[n]=data[n+1]=data[n+2]=value
    data[n+3]=255
  }
  return {data,width,height}
}
const mark=(frame,label,x=.4,manual=true,score=1)=>{
  const p=fromDetection({label,score,box:[x-.02,.38,.04,.04],depth:null},frame,label,4/3)
  p.manual=manual
  return p
}
const a=texture()
const b=texture(4)

test('reference is a frozen copy that can be cleared and cannot be compared with itself',()=>{
  const pair=new VisitPair()
  const old=mark('a','trash can')
  assert.equal(pair.pin('a',a,[old]),'ready')
  old.u=.62
  old.box[0]=.6
  assert.equal(pair.compare('a',a,[old]).reason,'second')
  const moved=pair.compare('b',b,[mark('b','trash can',.62)])
  assert.equal(moved.ok,true)
  assert.equal(moved.events[0].type,'shifted')
  assert.equal(moved.events[0].before.u,.4)
  pair.clear()
  assert.equal(pair.frameId,undefined)
  assert.equal(pair.compare('b',b,[mark('b','trash can')]).ok,false)
})
test('manual or automatic comparisons require comparable non-person observations',()=>{
  const pair=new VisitPair()
  assert.equal(pair.pin('a',a,[mark('a','person')]),'objects')
  assert.equal(pair.pin('a',a,[mark('a','door'),mark('a','person')]),'ready')
  assert.equal(pair.compare('b',b,[mark('b','person')]).reason,'objects')
  assert.equal(pair.compare('b',b,[mark('b','bench',.6,false)]).reason,'method')
  assert.equal(pair.compare('b',b,[mark('a','door')]).reason,'objects')
  const result=pair.compare('b',b,[mark('b','door',.42),mark('b','barrier',.55)])
  assert.equal(result.ok,true)
  assert.equal(result.events.length,1)
  assert.equal(result.events[0].name,'Bariyer')
})
test('no photo event without matching backgrounds',()=>{
  const pair=new VisitPair()
  pair.pin('a',a,[mark('a','door')])
  const flat={...b,data:new Uint8Array(b.data.length)}
  assert.equal(pair.pin('b',flat,[mark('b','door')]),'texture')
  assert.equal(pair.frameId,'a')
  const result=pair.compare('b',flat,[mark('b','barrier')])
  assert.equal(result.ok,false)
  assert.deepEqual(result.events,[])
})
test('a nearby stop is identified only on the aligned metric sample map',()=>{
  const street=sample(2)
  const diffs=compareObjects(sample(),street,{ok:true,dx:0,dy:0})
  const event=diffs.find(x=>x.type==='appeared')
  assert.equal(nearStop(event,street).id,'arch')
  assert.equal(nearStop({after:mark('c','barrier')},street),null)
  assert.match(describe(event,true,0),/Saat 12/)
  assert.match(describe({type:'unseen'},false,0),/hâlâ orada olabilir/)
})

test('weak or clipped observations cannot produce a successful no-change comparison',()=>{
  const pair=new VisitPair()
  pair.pin('a',a,[mark('a','bench',.4,false,.6)])
  assert.equal(pair.compare('b',b,[mark('b','bench',.42,false)]).reason,'quality')
  pair.pin('a',a,[mark('a','trash can')])
  assert.equal(pair.compare('b',b,[mark('b','trash can',.02)]).reason,'quality')
  const same=pair.compare('b',b,[mark('b','trash can',.42)])
  assert.equal(same.ok,true)
  assert.deepEqual(same.events,[])
})
test('only a single stable confirmed reference can label the picture region',()=>{
  const pair=new VisitPair()
  const first=mark('a','door',.3), next=mark('b','door',.32)
  const barrier=mark('b','barrier',.35)
  const inspect=(old,current)=> {
    pair.pin('a',a,old)
    return pair.compare('b',b,[...current,barrier]).events.find(e=>e.name==='Bariyer')
  }
  assert.equal(inspect([first],[next]).imageAnchorId,undefined)
  first.layer=2
  assert.equal(inspect([first],[next]).imageAnchorId,first.id)
  assert.equal(inspect([first],[mark('b','door',.43)]).imageAnchorId,undefined)
  assert.equal(inspect([first],[next,mark('b','door',.75)]).imageAnchorId,undefined)
  const second={...mark('a','stairs',.38),layer:2}
  assert.equal(inspect([first,second],[next,mark('b','stairs',.4)]).imageAnchorId,undefined)
  const far=mark('b','barrier',.7)
  pair.pin('a',a,[first])
  assert.equal(pair.compare('b',b,[next,far]).events[0].imageAnchorId,undefined)
})

test('accessible shift text removes camera drift, including vertical changes',()=>{
  const event={type:'shifted',before:{u:.47,v:.5},after:{u:.51,v:.43}}
  const text=describe(event,false,0,{dx:.04,dy:.02})
  assert.match(text,/daha yukarıda/)
  assert.doesNotMatch(text,/sağda|solda|metre/)
})
