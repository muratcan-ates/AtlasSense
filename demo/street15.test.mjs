import test from 'node:test'
import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import {decodeMobile} from './mobile-head.mjs'
import {unpackCone,coneEvidence} from './cone15.mjs'
import {cone15Weights} from './cone15-weights.mjs'
import {street15Policy,prepareStreet15,scanStreet15,weakCones,extraCones,selectCones} from './street15.mjs'
const cone=(x,score=.78,w=.05)=>({label:'traffic cone',score,box:[x,.58,w,.12]})
const vote=q=>[q,q,0,0,0,0]
const blank=()=>{
  const a=new Float32Array(32*32*20)
  for(let i=0;i<a.length;i+=5)a[i]=-10
  return a
}

test('a weak cell is a proposal, only independent support may add a low-priority result',()=>{
  const raw=blank()
  raw[(15*32+8)*20]=-.4
  const prepared=prepareStreet15(raw,decodeMobile)
  assert.deepEqual(prepared.full,[])
  const more=extraCones([],prepared.proposals)
  assert.equal(more.length,1)
  assert.deepEqual(selectCones([],[],more,[vote(0)]),[])
  const [newCone]=selectCones([],[],more,[vote(4)])
  assert.equal(newCone.label,'traffic cone')
  assert.ok(newCone.score>=.6&&newCone.score<.66)
  assert.deepEqual(newCone.box,more[0].box)
})

test('only small cones change, rejected boxes need evidence and cannot hide a retained one',()=>{
  const base=[cone(.2),cone(.4),cone(.6),cone(.75,.9,.08),{...cone(.02),label:'entrance'}]
  const kept=[true,false,false,true,true]
  const output=selectCones(base,kept,[cone(.2)], [vote(0),vote(3),vote(-1),vote(4)])
  assert.deepEqual(output.slice(1,3),[base[3],base[4]])
  assert.equal(output[0].score,base[0].score)
  assert.ok(output[0].box.every((x,i)=>Math.abs(x-base[0].box[i])<1e-12))
  assert.equal(output.length,4)
  assert.ok(Math.abs(output.at(-1).box[0]-.4)<1e-6)
  assert.deepEqual(selectCones([base[0]],[true],[],[vote(-10)]),[])
  assert.throws(()=>selectCones([base[0]],[true],[],[vote(NaN)]))
  assert.throws(()=>selectCones([],[],[],[vote(0)]))
})

test('proposal and final lists are bounded and retain priority in crowded scenes',()=>{
  const cells=Array.from({length:44},(_,i)=>cone(i*.02,.25+i*.01,.012))
  const extra=extraCones([],cells)
  assert.equal(extra.length,16)
  assert.ok(Math.abs(extra[0].score-.68)<1e-9)
  const base=Array.from({length:20},()=>({...cone(0),label:'storefront'}))
  assert.deepEqual(selectCones(base,base.map(()=>true),extra,extra.map(()=>vote(8))),base)
  assert.throws(()=>weakCones(new Float32Array(40)))
})

test('camera and AR keep the crop budget, including cancellation and scan failure',async()=>{
  for(const scenario of ['full','crop','failed','cancel','timeout','lateCancel']){
    const raw=blank()
    raw[(16*32+8)*20]=2
    const data=prepareStreet15(raw,decodeMobile)
    const rgb=new Uint8Array(256*256*3).fill(128)
    let reads=0,closed=scenario==='cancel'
    const result=await scanStreet15({...data,rgb,focus:scenario!=='full',closed:()=>closed,started:0,
      clock:()=>scenario==='timeout'?501:200,read:async region=>{
        assert.deepEqual(region,data.proposal)
        reads++
        if(scenario==='failed')throw Error('Crop failure')
        if(scenario==='lateCancel')closed=true
        return {found:[],proposals:[cone(.38,.4)]}
      }})
    assert.equal(reads,['crop','failed','lateCancel'].includes(scenario)?1:0)
    assert.equal(result.info?.reason,({crop:'scanned',failed:'failed',timeout:'budget'})[scenario])
    if(closed)assert.deepEqual(result.items,[])
    assert.ok(rgb.every(v=>v===0)&&data.logits.every(v=>v===0))
  }
})

test('published verifier is checked, malformed layers fail and no boxes need no pixel processing',async()=>{
  const selection=JSON.parse(await readFile(new URL('../ml/street15-selection.json',import.meta.url)))
  assert.deepEqual(street15Policy,selection.policy)
  assert.deepEqual(coneEvidence(null,[]),[])
  assert.throws(()=>unpackCone(cone15Weights.slice(1)))
  assert.throws(()=>unpackCone(cone15Weights.map((b,i)=>i?b:{...b,weights:'AA=='})))
  assert.throws(()=>coneEvidence(new Uint8Array(20),[cone(0).box]))
})

test('strict mode requires both views for a new candidate but preserves the same base decisions',()=>{
  const original=cone(.15),extra=cone(.35,.45)
  const out=[...vote(3),-5,-5]
  const check=(x,y)=>selectCones([original],[true],[extra],[out,[...vote(4),x,y]],true)
  for(const [a,b] of [[2.9,1],[4,-.01],[0,0]]){
    const result=check(a,b)
    assert.equal(result.length,1)
    assert.equal(result[0].score,original.score)
  }
  assert.equal(check(Math.log(19),0).length,2)
  assert.throws(()=>selectCones([original],[true],[],[vote(3)],true))
})

test('the strict profile shares patch evidence without changing normal outputs',()=>{
  const image=Uint8Array.from({length:256*256*3},(_,i)=>i%181)
  const boxes=[cone(.18).box,cone(.5).box]
  const normal=coneEvidence(image,boxes)
  const strict=coneEvidence(image,boxes,true)
  for(const [i,q] of strict.entries()){
    assert.deepEqual(q.slice(0,6),Array.from(normal[i]))
    assert.equal(q.length,8)
    assert.ok(q[6]<=q[0]&&q[7]<=q[1])
  }
})
