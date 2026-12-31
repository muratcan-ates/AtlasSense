import {test} from 'node:test'
import assert from 'node:assert/strict'
import {mobileConePolicy,scanMobileCones} from './mobile-cones.mjs'

const [left,right]=mobileConePolicy.crops
const cone=(score=.9,box=[.2,.3,.1,.2])=>({label:'traffic cone',score,box})
const scan=options=>scanMobileCones({full:[],photo:true,focus:false,
  clock:()=>0,started:0,closed:()=>false,read:async()=>[cone()],...options})

test('the validated mobile cuts apply to full frames even without optional crops',async()=>{
  assert.deepEqual(mobileConePolicy,{
    cuts:[.70,.72,.64,.66],threshold:.74,crops:[[0,.30,.50],[.50,.30,.50]],budget:[500,1000]
  })
  const expected=['traffic cone','trash can','storefront','entrance'].map((label,i)=>
    ({...cone(mobileConePolicy.cuts[i]),label}))
  const full=Object.freeze(expected.flatMap(d=>[{...d,score:d.score-.001},d]))
  const result=await scan({full,photo:false,read:()=>assert.fail('unexpected crop')})
  assert.deepEqual(result,{items:expected,info:null})
})

test('both photo regions project only confident small cones away from internal edges',async()=>{
  const common=[{...cone(),label:'trash can'},cone(.7399),cone(.97,[.25,.2,.16,.16]),
    cone(.95,[.3,.01,.1,.1]),cone(.93,[.3,.8,.1,.2]),cone(.98,[.3,.4,-.2,.3])]
  const read=()=>[...common,cone(.74,[0,.25,.1,.2]),{...cone(.96,[.9,.25,.1,.2]),depth:.5}]
  const {items,info}=await scan({read,first:1,clock:()=>assert.fail('photo budget')})
  assert.deepEqual(info,{areas:[left,right],reason:'scanned',scanned:2})
  assert.deepEqual(items,[cone(.96,[.95,.425,.05,.1]),cone(.74,[0,.425,.05,.1])])
})

test('a crop cannot replace a full detection, duplicate an extra cone or exceed 20 outputs',async()=>{
  const base=cone(.7,[.1,.45,.05,.1])
  const shop={...base,label:'storefront',box:[.60,.45,.05,.1]}
  const full=Object.freeze([base,shop])
  const read=()=>[cone(.8),cone(.97)]
  const {items}=await scan({full,read})
  assert.deepEqual(items,[base,shop,cone(.97,[.6,.3+.3/2,.05,.1])])
  const crowded=Array.from({length:19},(_,i)=>cone(.79,[i*.05,.1,.03,.05]))
  const result=await scan({full:crowded,read:c=>[cone(c===left ? .75 : .99)]})
  assert.deepEqual(result.items,[...crowded,cone(.99,[.6,.3+.3/2,.05,.1])])
  assert.equal(crowded.length,19)
})

test('a live scan observes both time limits and a photo ignores the same clock',async()=>{
  const live={photo:false,focus:true,started:50}
  for(const elapsed of [501,-1,NaN,Infinity]){
    const {info}=await scan({...live,clock:()=>50+elapsed,read:()=>assert.fail('over budget')})
    assert.deepEqual(info,{areas:[],scanned:0,reason:'budget'})
  }
  const times=[550,1051,550,1050],clock=()=>times.shift()
  const first=await scan({...live,first:1,clock})
  assert.deepEqual(first.info,{areas:[right],scanned:1,reason:'budget'})
  assert.equal(first.items.length,1)
  const second=await scan({...live,clock})
  assert.deepEqual(second.info,{areas:[left,right],scanned:2,reason:'scanned'})
  assert.equal(second.items.length,2)
  assert.deepEqual(times,[])
})

test('a failed crop keeps previous work while cancellation discards all detections',async()=>{
  const full=[cone(.7)]
  const first=await scan({full,read:()=>null})
  assert.deepEqual(first,{items:full,info:{areas:[],scanned:0,reason:'failed'}})
  const second=await scan({full,read:c=>{
    if(c===right)throw Error('failed')
    return [cone()]
  }})
  assert.deepEqual(second.info,{areas:[left],scanned:1,reason:'failed'})
  assert.equal(second.items.length,2)
  let stopped=false
  const result=await scan({full,closed:()=>stopped,read:c=>{
    stopped=c===right
    return [cone()]
  }})
  assert.deepEqual(result,{items:[],info:null})
})
