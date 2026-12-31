import {test} from 'node:test'
import assert from 'node:assert/strict'
import {compareReviewed} from './sample-check.mjs'
import {comparisonSummary,smallConeSummary,inspectRegion,photoComparison,photoProfiles,positionText} from './photo-compare.mjs'

const cone={label:'traffic cone',box:[.2,.3,.1,.2]}
const data={reviewed:['traffic cone','storefront'],boxes:[cone]}
const detected={...cone,score:.84}
const sign={...detected,label:'storefront'}
const counts=score=>score.rows.map(({tp,fp,fn})=>[tp,fp,fn])

test('screen readers get Turkish edge percentages, including boxes touching a photo edge',()=>{
  assert.equal(positionText([.000001,.125,.999999,.875]),'Sol %0,0001, üst %12,5, sağ %100, alt %100')
  assert.equal(positionText([.1,0,.900001,.25]),'Sol %10, üst %0, sağ %100, alt %25')
})

test('photo scoring counts explicit negatives, excludes unreviewed classes and matches a box once',()=>{
  const score=compareReviewed([sign,detected,detected,{...sign,label:'entrance'}],data)
  assert.deepEqual(counts(score),[[1,1,0],[0,1,0]])
  assert.deepEqual(score.marks.map(m=>[m.label,m.kind]),[
    ['traffic cone','hit'],['traffic cone','false'],['storefront','false']
  ])
  assert.deepEqual(counts(compareReviewed([],data)),[[0,0,1],[0,0,0]])
  assert.equal(data.boxes[0].label,'traffic cone')
})

test('equal hit counts reveal different cones without counting unreviewed objects',()=>{
  const at=x=>({...detected,box:[x,.3,.1,.2]})
  const labels={reviewed:['traffic cone'],boxes:[cone,sign,at(.4),at(.6),at(.8)]}
  const before=structuredClone(labels)
  const a=compareReviewed([at(.4),at(.21),detected,sign],labels)
  const b=compareReviewed([detected,at(.6),sign],labels)
  assert.deepEqual(a.matched,new Set([0,2]))
  assert.deepEqual(b.matched,new Set([0,3]))
  assert.deepEqual(labels,before)
  assert.equal(comparisonSummary([a,b],['Mobil 0.13','Mobil 0.12']),
    'Seçilen türlerdeki 4 etiketten 1 tanesini iki model de buldu, 1 tanesini ikisi de kaçırdı. '+
    '1 etiketi yalnızca Mobil 0.13, 1 etiketi yalnızca Mobil 0.12 buldu. '+
    'Mobil 0.13 ile 1, Mobil 0.12 ile 0 yanlış işaret oluştu.')
})

test('reviewed small cone identities are compared even when total hits are equal',()=>{
  const at=(x,w,h)=>({...detected,box:[x,.25,w,h]})
  const boxes=[sign,at(.10,.04,.13),at(.30,.14,.07),at(.51,.06,.07),at(.72,.08,.08),at(.90,.03,.06)]
  const labels={reviewed:['traffic cone'],boxes}
  const a=compareReviewed([boxes[1],boxes[2],at(.72,.06,.08)],labels)
  const b=compareReviewed([boxes[2],boxes[3],boxes[4]],labels)
  assert.deepEqual(a.smallCones,[1,2,3,5])
  assert.deepEqual(b.smallCones,a.smallCones)
  assert.equal(a.tp,b.tp)
  const text=smallConeSummary([a,b],['Mobil 0.15','Mobil 0.14'])
  assert.match(text,/4 küçük koni işaretledin. 1 tanesini iki model de buldu, 1 tanesini ikisi de kaçırdı/)
  assert.match(text,/1 tanesini yalnızca Mobil 0.15, 1 tanesini yalnızca Mobil 0.14 buldu/)
})

test('a predicted small box cannot create a small-cone label or score an unreviewed cone',()=>{
  const tiny={...detected,box:[.2,.3,.07,.2]}
  for(const labels of [data,{reviewed:['storefront'],boxes:[tiny]},{reviewed:['traffic cone'],boxes:[]}]){
    const scores=[[tiny],[]].map(items=>compareReviewed(items,labels))
    assert.deepEqual(scores[0].smallCones,[])
    assert.equal(smallConeSummary(scores,['A','B']),'')
  }
})

test('overlapping boxes of different classes remain distinct across model reports',()=>{
  const labels={...data,boxes:[sign,cone]}
  const results=[[sign,detected],[sign]].map(found=>compareReviewed(found,labels))
  assert.deepEqual(results[0].matched,new Set([0,1]))
  assert.deepEqual(results[1].matched,new Set([0]))
  assert.match(comparisonSummary(results,['A','B']),
    /2 etiketten 1 tanesini iki model de buldu, 0 tanesini ikisi de kaçırdı. 1 etiketi yalnızca A, 0 etiketi yalnızca B buldu/)
})

test('a reviewed negative reports false positives only, even with boxes outside the review',()=>{
  for(const boxes of [[],[sign]]){
    const labels={reviewed:['traffic cone'],boxes}
    const results=[[sign],[sign,detected,detected]].map(found=>compareReviewed(found,labels))
    assert.equal(comparisonSummary(results,['A','B']),
      'Seçilen türlerde etiket yok. Yalnızca yanlış işaretler sayıldı. A ile 0, B ile 2 yanlış işaret oluştu.')
  }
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

test('0.12 compares the same photo with zero or one crop and preserves each box source',async()=>{
  const photo={},history=[],published=[]
  const prediction={...detected,box:[.21,.3,.1,.2]}
  let scanned=0
  const runner=photoComparison({
    load:async mode=>({
      detect(frame,options){
        assert.equal(frame,photo)
        assert.equal(options.photo,true)
        history.push(mode)
        this.lastFocus={scanned,reason:scanned?'scanned':'none'}
        return mode==='adaptive'?[prediction]:[sign]
      },
      dispose(){history.push('closed')}
    }),
    notify(){},report:(results,mode)=>published.push([mode,results.map(result=>result.marks)])
  })
  for(scanned of [0,1])await runner.run(photo,data,'adaptive')
  const expected=['adaptive',[
    [{label:cone.label,kind:'hit',box:prediction.box}],
    [{label:cone.label,kind:'missed',box:cone.box},{label:sign.label,kind:'false',box:sign.box}]
  ]]
  assert.deepEqual(published,[expected,expected])
  assert.deepEqual(history,['adaptive','closed','mobile','closed','adaptive','closed','mobile','closed'])
})

test('a failed or incomplete adaptive scan closes without running the reference model',async()=>{
  for(const lastFocus of [undefined,{}, {scanned:2},{scanned:1,reason:'none'},{scanned:0,reason:'budget'},{scanned:0,reason:'failed'},{scanned:1,reason:'failed'}]){
    const history=[],messages=[]
    const runner=photoComparison({
      async load(mode){
        history.push(mode)
        return {lastFocus,detect:()=>[detected],dispose:()=>history.push('closed')}
      },
      notify:message=>messages.push(message),report:()=>history.push('report')
    })
    await runner.run({},data,'adaptive')
    assert.deepEqual(history,['adaptive','closed'])
    assert.match(messages.at(-1),/tamamlanamadı/)
  }
})

test('0.12 can be compared directly with the two-crop 0.11 baseline on the same labels',async()=>{
  const history=[],published=[]
  let complete=false
  const runner=photoComparison({
    async load(mode){
      history.push(mode)
      const lastFocus=mode==='adaptive'?{scanned:0,reason:'none'}:{scanned:complete?2:1}
      return {lastFocus,detect:()=>mode==='adaptive'?[detected]:[],dispose:()=>history.push('closed')}
    },
    notify(){},report:(results,id)=>published.push([id,results.map(counts)])
  })
  await runner.run({},data,'adaptive-cones')
  assert.deepEqual(published,[])
  complete=true
  await runner.run({},data,'adaptive-cones')
  assert.deepEqual(history.slice(-4),['adaptive','closed','cones','closed'])
  assert.deepEqual(published,[['adaptive-cones',[[[1,0,0],[0,0,0]],[[0,0,1],[0,0,0]]]]])
})

test('photo magnification keeps the full selected box within the frame, including corners',()=>{
  for(const input of [[0,0,.01,.02],[.98,.98,.02,.02],[.15,.35,.30,.40],[.65,.01,.35,.40]]){
    const [x,y,w,h]=input
    const [u,v,s]=inspectRegion(input)
    assert.ok(u>=0&&v>=0&&u+s<=1&&v+s<=1&&s>=.10)
    assert.ok(x>=u&&y>=v&&x+w<=u+s+1e-9&&y+h<=v+s+1e-9)
  }
  assert.equal(inspectRegion([0,0,1,.5]),null)
})

for(const [current,prior,title] of [
  ['street13','adaptive','Mobil 0.13 ve Mobil 0.12'],
  ['street14','street13','Mobil 0.14 ve Mobil 0.13'],
  ['street15','street14','Mobil 0.15 ve Mobil 0.14'],
  ['street15','street13','Mobil 0.15 ve Mobil 0.13'],
  ['strict15','street14','Mobil 0.15 Sıkı ve Mobil 0.14'],
  ['strict15','street15','Mobil 0.15 Sıkı ve Mobil 0.15']
]){
  test(current+' vs '+prior+' comparison requires both selective scans and releases each graph in order',async()=>{
    const id=current+'-'+prior,photo={}
    assert.equal(new Map(photoProfiles()).get(id),title)
    for(const failure of [current,prior,null]){
      const history=[],published=[]
      const runner=photoComparison({
        async load(mode){
          history.push(mode)
          const lastFocus=mode===failure?{scanned:0,reason:'budget'}:
            mode===current?{scanned:1,reason:'scanned'}:{scanned:0,reason:'none'}
          return {lastFocus,detect(frame,options){
            assert.equal(frame,photo)
            assert.equal(options.photo,true)
            return mode===current?[detected]:[]
          },dispose:()=>history.push('closed')}
        },
        notify(){},report:(results,mode)=>published.push([mode,results.map(counts)])
      })
      await runner.run(photo,data,id)
      const expected=[current,'closed']
      if(failure!==current)expected.push(prior,'closed')
      assert.deepEqual(history,expected)
      assert.deepEqual(published,failure?[]:[[id,[[[1,0,0],[0,0,0]],[[0,0,1],[0,0,0]]]]])
    }
  })
}
