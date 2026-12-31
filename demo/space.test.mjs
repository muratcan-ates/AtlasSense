import {test} from 'node:test'
import assert from 'node:assert/strict'
import {sample, changes, classify, fromDetection, location, remember, restore, placeLabel} from './space.mjs'

test('people cannot become anchors, structures need confirmation',()=>{
  assert.equal(classify('person',false,true),0)
  assert.equal(classify('traffic cone',false,true),1)
  assert.equal(classify('door'),1)
  assert.equal(classify('door',false,true),2)
  assert.equal(classify('car',true),0)
  assert.equal(classify('car'),1)
  assert.equal(classify('unknown',false,true),1)
})

test('direction is clockwise from 12, with phone heading subtracted',()=>{
  assert.deepEqual([[0,0,1],[1,0,0],[0,0,-1],[-1,0,0]].map(x=>location(x).clock),[12,3,6,9])
  assert.equal(location([1,0,2],60).clock,11)
  assert.equal(location([1,0,2]).clock,1)
  assert.ok(Math.abs(location([1,-1,2]).distance-Math.sqrt(6))<1e-6)
  assert.equal(location([0,1,0]).elevation,90)
})

test('radial distance changes with range, not camera heading',()=>{
  const a=sample(0,1)[1].xyz,b=sample(0,5)[1].xyz
  assert.ok(location(a).horizontal<location(b).horizontal)
  assert.equal(location(a).horizontal,location(a,120).horizontal)
})

test('a sample obstacle can move or appear, absence alone gives no alert',()=>{
  assert.deepEqual(changes(sample(0),sample(1)),['Çöp kutusu yer değiştirdi.'])
  assert.deepEqual(changes(sample(1),sample(2)),['Bariyer eklendi.'])
  assert.deepEqual(changes(sample(1),[]),[])
  assert.deepEqual(changes(sample(1),[{frame:'uncalibrated',layer:1}]),[])
})

const detect = (depth,box=[.15,.55,.2,.1],score=.78)=>fromDetection({label:'person',score,box,depth},'frame',1,1.5)
test('monocular maps retain nulls and positive depth order',()=>{
  assert.equal(detect(null).xyz,null)
  assert.equal(detect(NaN).xyz,null)
  assert.ok(detect(.8).xyz[2]<detect(.2).xyz[2])
  assert.ok(detect(.8).xyz[0]<0 && detect(.8).xyz[1]<0)
  assert.equal(detect(.5).relative,true)
  assert.equal(detect(.5,[.1,.3,.05,.1],.3),null)
  assert.equal(detect(.5,[-1,0,1,1]),null)
})

test('the rehearsal store rejects people, duplicates and raw coordinates',()=>{
  const route=[]
  assert.equal(remember(route,sample()[0],'Yaya',''),false)
  assert.equal(remember(route,sample()[1],'Koni',''),false)
  assert.ok(remember(route,sample()[2],' Kapı ',' Rüzgâr '))
  assert.equal(remember(route,sample()[2],'Başka kapı',''),false)
  assert.equal(route[0].name,'Kapı')
  assert.equal('xyz' in route[0],false)
  const pack=loci=>restore(JSON.stringify({version:1,loci}))
  assert.deepEqual(pack(route),route)
  assert.deepEqual(pack([...route,...route]),[])
  assert.deepEqual(pack([{...route[0],xyz:[1,2,3]}]),[])
  assert.deepEqual(pack([{...route[0],layer:0}]),[])
  assert.deepEqual(restore('malformed'),[])
})

test('colliding markers keep separate labels, including on narrow layouts',()=>{
  const used=[]
  for(let n=0;n<5;n++) assert.ok(placeLabel(20,-60,used,60))
  for(const [i,[x,y]] of used.entries()){
    assert.ok(Math.hypot(x,y)<166)
    for(const [a,b] of used.slice(i+1))assert.ok(Math.max(Math.abs(a-x),Math.abs(b-y))>=60)
  }
})
