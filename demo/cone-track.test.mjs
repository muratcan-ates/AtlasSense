import {test} from 'node:test'
import assert from 'node:assert/strict'
import {StreetTemporal} from './street-temporal.mjs'
import {coneSignals,showCone} from './cone-track.mjs'
import {coneRule} from './cone16-rule.mjs'
import {selectCones} from './street15.mjs'

const frame=(time,width=640,height=480)=>({time,width,height})
const cone=(x=.2,score=.69)=>({label:'traffic cone',score,box:[x,.3,.04,.08]})
const track=()=>new StreetTemporal({confirmObstacles:true,confirmCones:true})
const quiet={items:[],pending:0,pendingObstacles:0}

test('a short dropout never displays stale boxes and only confirms a current one',()=>{
  const filter=track(),first=cone()
  const next=cone(.205)
  assert.equal(filter.update([first],frame(0)).pendingObstacles,1)
  first.box[0]=.72
  assert.deepEqual(filter.update([],frame(500)),quiet)
  const matched=filter.update([next],frame(1000))
  assert.equal(matched.items.length,1)
  assert.equal(matched.items[0],next)
  assert.deepEqual(filter.update([],frame(1500)),quiet)
  assert.deepEqual(filter.update([],frame(2000)),quiet)
  assert.equal(filter.update([next],frame(2500)).pendingObstacles,1)
})

test('the spare vote expires after 1100 ms and each step is at most 750 ms',()=>{
  for(const [middle,end,ok] of [[550,1100,true],[550,1101,false],[751,1000,false],[100,900,false]]){
    const g=track()
    g.update([cone()],frame(0))
    g.update([],frame(middle))
    assert.equal(g.update([cone()],frame(end)).items.length,Number(ok))
  }
  for(const h of [frame(0),frame(-1),frame(500,480,640),frame(NaN),frame(50,0)]){
    const g=track()
    g.update([cone()],frame(0))
    g.update([],h)
    assert.equal(g.update([cone()],frame(900)).pendingObstacles,1)
  }
  const g=track()
  g.update([cone()],frame(0))
  g.update([],frame(500))
  g.reset()
  assert.deepEqual(g.update([cone()],frame(1000)).items,[])
})

test('one previous cone cannot release two neighbours, including after a missing frame',()=>{
  const g=track()
  g.update([cone()],frame(0))
  g.update([],frame(500))
  const near=cone(.211),best=cone(.201)
  const result=g.update([near,best],frame(1000))
  assert.deepEqual(result.items,[best])
  assert.equal(result.pendingObstacles,1)
  const h=track()
  h.update([cone()],frame(0))
  h.update([cone()],frame(500))
  assert.deepEqual(h.update([near,best],frame(1000)).items,[best])
})

test('missed cones never vote for bins or stores and defaults remain unchanged',()=>{
  for(const filter of [new StreetTemporal({confirmObstacles:true}),track()]){
    const bin={...cone(),label:'trash can'},shop={...cone(),label:'storefront'}
    filter.update([cone()],frame(0))
    filter.update([],frame(500))
    assert.deepEqual(filter.update([shop,bin],frame(1000)),{...quiet,pending:1,pendingObstacles:1})
    assert.deepEqual(filter.update([bin,shop],frame(1500)).items,[bin,shop])
  }
  const d=cone()
  assert.deepEqual(new StreetTemporal({confirmCones:true}).update([d],frame(0)).items,[d])
})

test('near, large, low and strong boxes bypass a negative local patch',()=>{
  for(const change of [{depth:.75},{score:.93},{box:[.2,.84,.04,.06]},
                      {box:[.2,.4,.08,.08]},{box:[.2,.4,.04,.16]}]){
    const item={...cone(),coneEvidence:[-8,-8],...change}
    assert.deepEqual(track().update([item],frame(0)).items,[item])
  }
})

test('exposing patch logits preserves scores, coordinates, order and raw output',()=>{
  const a=cone(),b=cone(.6,.46)
  const output=[[3,2,.01,0,0,0],[5,4,0,.01,0,0]]
  const original=selectCones([a],[true],[b],output)
  const attached=selectCones([a],[true],[b],output,false,true)
  assert.equal(attached.length,2)
  assert.deepEqual(attached.map(({coneEvidence,...rest})=>rest),original)
  assert.deepEqual(attached.map(d=>d.coneEvidence),[[3,2],[5,4]])
  assert.ok(!('coneEvidence' in a))
  output[0][0]=0
  assert.equal(attached[0].coneEvidence[0],3)
})

test('current evidence can veto a weak repeated candidate or accept a clear secondary cone',()=>{
  const bad={...cone(),coneEvidence:[-6,-6]},good={...cone(.52,.648),coneEvidence:[7,6]}
  const filter=track()
  for(const ms of [0,500]){
    const result=filter.update([bad,good],frame(ms))
    assert.deepEqual(result.items,[good])
    assert.equal(result.pendingObstacles,1)
  }
  for(const coneEvidence of [null,[],[1],[NaN,1],[0,Infinity]]){
    const g=track(),a={...cone(),coneEvidence}
    assert.deepEqual(g.update([a],frame(0)).items,[])
    assert.deepEqual(g.update([a],frame(500)).items,[a])
  }
})

test('moderate movement, disjoint detections and an expired gap are different cases',()=>{
  const item={...cone(.225,.68),coneEvidence:[2,1]}
  const rows=[{index:0,box:item.box}]
  const vote=coneSignals([item],rows,[cone().box],[],4/3).votes[0]
  assert.ok(vote.support>=.15&&vote.support<.3)
  assert.equal(vote.features.length,coneRule.weights.length)
  assert.equal(showCone(item,vote,coneRule),true)
  assert.equal(coneSignals([item],rows,[],[cone().box]).votes[0].support,0)
  assert.equal(coneSignals([item],rows,[cone(.8).box]).votes[0].support,0)
})
