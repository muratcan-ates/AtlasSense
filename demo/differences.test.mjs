import test from 'node:test'
import assert from 'node:assert/strict'
import {fromDetection, sample} from './space.mjs'
import {compareObjects} from './differences.mjs'

const aligned = {ok:true,dx:0,dy:0}
const point = (frame, label, u, v=.5, options={}) => ({
  ...fromDetection({label, score:.94, depth:.5, box:[u-.02,v-.02,.04,.04]}, frame, 1, 1),
  manual:true, ...options
})
const gate = frame => point(frame,'door',.25,.25,{layer:2})

test('shared street IDs give horizontal movement and new barrier, ignoring people',()=>{
  const a = sample(), b = sample(1), c = sample(2)
  assert.deepEqual(compareObjects(a,b,aligned),[
    {type:'shifted',name:'Çöp kutusu',before:a[5],after:b[5]}
  ])
  assert.deepEqual(compareObjects(b,c,aligned),[
    {type:'appeared',name:'Bariyer',before:null,after:c[5]}
  ])
  a[1].xyz[1] += 2
  assert.deepEqual(compareObjects(a,sample().reverse(),aligned),[])
})

test('manual labels match without ID or confirmation parity and compensate for camera movement',()=>{
  const a = [gate('A'),point('A','traffic cone',.5,.5)]
  const b = [point('B','traffic cone',.6,.44,{xyz:[2,4,90]}), point('B','door',.35,.19)]
  const shift = {ok:true,dx:.1,dy:-.06}
  assert.deepEqual(compareObjects(a,b,shift),[])
  b[0] = point('B','traffic cone',.76,.44)
  assert.deepEqual(compareObjects(a,b,shift),[
    {type:'shifted',name:'Koni',before:a[1],after:b[0]}
  ])
})

test('absence is reported as unseen and no instant tracks leak out',()=>{
  const bin = point('A','trash can',.45)
  const barrier = point('B','barrier',.5)
  const events = compareObjects([gate('A'),bin,point('A','person',.5)],
    [gate('B'),barrier,point('B','cat',.3)],aligned)
  assert.deepEqual(events,[
    {type:'appeared',name:'Bariyer',before:null,after:barrier},
    {type:'unseen',name:'Çöp kutusu',before:bin,after:null}
  ])
})

test('no comparison across sources, invalid frames, failed alignment or synthetic/real inputs',()=>{
  const a = [gate('A')], b = [point('B','trash can',.25)]
  for (const invalid of [null,{ok:false,dx:0,dy:0},{ok:true},{...aligned,dx:NaN},{...aligned,dx:1}]) {
    assert.deepEqual(compareObjects(a,b,invalid),[])
  }
  for (const current of [[],sample(),[point('B','person',.5)], [gate('A')], [gate('B'),gate('C')],
    [point('B','chair',.4,.5,{manual:false})]]) {
    assert.deepEqual(compareObjects(a,current,aligned),[])
  }
})

test('weak detections and objects outside the common field cannot create false additions',()=>{
  const a = point('A','chair',.25,.5,{manual:false,score:.53})
  const b = point('B','chair',.4,.5,{manual:false})
  assert.deepEqual(compareObjects([a],[b],aligned),[])
  assert.deepEqual(compareObjects([a],[point('B','bottle',.6,.5,{manual:false})],aligned),[])
  const first = [gate('A'),point('A','traffic cone',.94)]
  const next = [point('B','door',.35,.25),point('B','trash can',.09)]
  assert.deepEqual(compareObjects(first,next,{ok:true,dx:.1,dy:0}),[])
})

test('duplicate labels are insensitive to order, ambiguity yields no invented correspondence',()=>{
  const group = (frame,u) => [point(frame,'traffic cone',u),point(frame,'traffic cone',.75)]
  assert.deepEqual(compareObjects(group('A',.25),group('B',.25).reverse(),aligned),[])
  assert.deepEqual(compareObjects(group('A',.25),group('B',.4).reverse(),aligned),[
    {type:'uncertain',name:'Koni',before:null,after:null}
  ])
})

test('large shifts, scale changes and unstable landmarks are flagged only for review',()=>{
  const old = [point('A','chair',.25,.5,{manual:false})]
  for (const obj of [point('B','chair',.8,.5,{manual:false}),point('B','chair',.35,.5,
    {manual:false,box:[.3,.45,.1,.1]})]) {
    assert.equal(compareObjects(old,[obj],aligned)[0].type,'uncertain')
  }
  assert.equal(compareObjects([gate('A')],[point('B','door',.45,.25)],aligned)[0].type,'uncertain')
})

test('strong model positions are compared by label across detection indices',()=>{
  const car = point('A','car',.4,.6,{manual:false,id:'A-2'})
  const shifted = point('B','car',.6,.6,{manual:false,id:'B-5'})
  const extra = point('B','chair',.4,.6,{manual:false,id:'B-2'})
  assert.deepEqual(compareObjects([car],[extra,shifted],aligned),[
    {type:'shifted',name:'Otomobil',before:car,after:shifted},
    {type:'appeared',name:'Sandalye',before:null,after:extra}
  ])
})
