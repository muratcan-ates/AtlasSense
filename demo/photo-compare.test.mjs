import {test} from 'node:test'
import assert from 'node:assert/strict'
import {compareReviewed} from './sample-check.mjs'
import {photoComparison} from './photo-compare.mjs'

const cone={label:'traffic cone',box:[.2,.3,.1,.2]}
const data={reviewed:['traffic cone','storefront'],boxes:[cone]}
const detected={...cone,score:.84}
const sign={...detected,label:'storefront'}
const counts=score=>score.rows.map(({tp,fp,fn})=>[tp,fp,fn])

test('photo scoring counts explicit negatives, excludes unreviewed classes and matches a box once',()=>{
  const score=compareReviewed([sign,detected,detected,{...sign,label:'entrance'}],data)
  assert.deepEqual(counts(score),[[1,1,0],[0,1,0]])
  assert.deepEqual(counts(compareReviewed([],data)),[[0,0,1],[0,0,0]])
  assert.equal(data.boxes[0].label,'traffic cone')
})

test('both models see the same photograph sequentially, without using one prediction as truth',async()=>{
  const history=[],stats=[],photo={}
  const runner=photoComparison({load:async mode=>{
    history.push(mode)
    return {detect(frame){assert.equal(frame,photo);return mode==='mobile'?[sign]:[detected]},
      dispose(){history.push('closed')}}
  },notify(){},report:scores=>stats.push(...scores)})
  await runner.run(photo,data)
  assert.deepEqual(history,['compact','closed','mobile','closed'])
  assert.deepEqual(stats.map(counts),[[[1,0,0],[0,0,0]],[[0,0,1],[0,1,0]]])
})

test('cancelling at any async boundary discards both reports, releases resources and permits retry',async()=>{
  for(const stage of ['load','detect','dispose']){
    const blocked=Promise.withResolvers(),waiting=Promise.withResolvers()
    const pause=async key=>{if(stage===key){waiting.resolve();await blocked.promise}}
    let reports=0,closed=0,loads=0
    const runner=photoComparison({load:async()=>{
      loads++
      await pause('load')
      return {async detect(){await pause('detect');return []},async dispose(){closed++;await pause('dispose')}}
    },notify(){},report(){reports++}})
    const work=runner.run({},data)
    await waiting.promise
    await runner.run({},data)
    runner.cancel()
    blocked.resolve()
    await work
    assert.deepEqual([loads,closed,reports],[1,1,0])
    await runner.run({},data)
    assert.deepEqual([loads,closed,reports],[3,3,1])
  }
})

test('an unavailable second graph never presents a partial comparison',async()=>{
  let published=0
  const messages=[]
  const runner=photoComparison({load:async mode=>{
    if(mode==='mobile')throw Error('offline')
    return {detect:()=>[],dispose(){}}
  },notify:(message,busy)=>messages.push([message,busy]),report(){published++}})
  await runner.run({},data)
  assert.equal(published,0)
  assert.equal(messages.at(-1)[1],false)
  assert.match(messages.at(-1)[0],/tamamlanamadı/)
})

test('restarting on a new photo waits for cancelled model cleanup, including skipped edits',async()=>{
  const closing=Promise.withResolvers(),gate=Promise.withResolvers()
  let opened=0,active=0,peak=0,reports=0
  function make(){
    return photoComparison({notify(){},report(){reports++},async load(){
      opened++
      peak=Math.max(peak,++active)
      return {detect:()=>[],async dispose(){closing.resolve();await gate.promise;active--}}
    }})
  }
  const first=make(),next=make()
  const old=first.run({},data)
  await closing.promise
  first.cancel()
  const superseded=next.run({},data)
  next.cancel()
  const fresh=next.run({},data)
  await Promise.resolve()
  assert.equal(opened,1)
  gate.resolve()
  await Promise.all([old,superseded,fresh])
  assert.deepEqual([opened,active,peak,reports],[3,0,1,1])
})

test('the 0.11 photo option requires both crops and compares against 0.9',async()=>{
  const published=[],modes=[]
  let scanned=1
  const runner=photoComparison({
    load:async mode=>({lastFocus:{scanned},detect:(_,opts)=>{
      modes.push([mode,opts.photo])
      return [detected]
    },dispose(){}}),
    notify(){},report:(results,mode)=>published.push([mode,results.length])
  })
  await runner.run({},data,'cones')
  assert.deepEqual(published,[])
  scanned=2
  await runner.run({},data,'cones')
  assert.deepEqual(modes,[['cones',true],['cones',true],['mobile',true]])
  assert.deepEqual(published,[['cones',2]])
})
