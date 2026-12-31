import {test} from 'node:test'
import assert from 'node:assert/strict'
import {adaptiveFocusPolicy,planAdaptive,scanAdaptive} from './adaptive-focus.mjs'
import {projectCones} from './cone-focus.mjs'

const left=[0,.30,.50],middle=[.25,.30,.50],right=[.50,.30,.50]
const raw=()=>new Float32Array(48*48*4*5)
const index=(x,y)=>(y*48+x)*20
const cone=(score=.9,box=[.2,.3,.1,.2])=>({label:'traffic cone',score,box})
const scan=options=>scanAdaptive({full:[],proposal:left,photo:true,focus:false,started:100,
  clock:()=>600,closed:()=>false,read:async()=>[cone()],...options})

test('only cone logits in the 24-row band can schedule a crop',()=>{
  assert.deepEqual(adaptiveFocusPolicy,{hint:.60,threshold:.72,budget:500})
  assert.ok(Object.isFrozen(adaptiveFocusPolicy))
  for(const bad of [null,new Float32Array(32*32*20),new Uint8Array(48*48*20)]){
    assert.throws(()=>planAdaptive(bad))
  }
  const a=raw()
  a[index(0,13)]=a[index(47,38)]=20
  a[index(5,20)]=NaN
  a[index(6,20)]=Infinity
  a.fill(20,index(2,22)+1,index(2,22)+20)
  a[index(47,37)]=Math.log(.59/.41)
  assert.equal(planAdaptive(a),null)
  a[index(47,37)]=Math.log(.61/.39)
  assert.deepEqual(planAdaptive(a),right)
  a[index(0,14)]=a[index(47,37)]
  assert.deepEqual(planAdaptive(a),left)
})

test('summed evidence favors adjacent stripes with center priority on ties',()=>{
  const a=raw()
  a[index(12,20)]=1
  assert.deepEqual(planAdaptive(a),middle)
  a[index(35,20)]=1
  a[index(11,20)]=1
  a[index(36,20)]=1
  assert.deepEqual(planAdaptive(a),middle)
  a[index(10,20)]=1
  assert.deepEqual(planAdaptive(a),left)
  a[index(36,20)]=1.5
  assert.deepEqual(planAdaptive(a),left)
  a[index(36,20)]=2
  assert.deepEqual(planAdaptive(a),right)
})

test('no hint, expired live budget and XR never read a crop',async()=>{
  const full=Object.freeze([cone(.7)])
  const live={full,focus:true,photo:false,read:()=>assert.fail('unexpected read')}
  const unused=()=>assert.fail('unexpected clock')
  const skip=reason=>({items:full,info:{areas:[],scanned:0,reason}})
  assert.deepEqual(await scan({...live,focus:false,clock:unused}),{items:full,info:null})
  assert.deepEqual(await scan({...live,proposal:null,clock:unused}),skip('none'))
  assert.deepEqual(await scan({...live,photo:true,proposal:null,clock:unused}),skip('none'))
  for(const time of [601,99,NaN,Infinity]){
    assert.deepEqual(await scan({...live,clock:()=>time}),skip('budget'))
  }
})

test('one crop respects the 500 ms live boundary and the separate photo policy',async()=>{
  const reads=[]
  const read=crop=>{
    reads.push(crop)
    return [cone(.7199),cone(.95,[.01,.3,.1,.2]),cone(.96,[.25,.25,.16,.16]),
      {...cone(),label:'storefront'},{...cone(.72),depth:1}]
  }
  const expected={items:[cone(.72,[.35,.30+.3/2,.05,.10])],
    info:{areas:[middle],scanned:1,reason:'scanned'}}
  assert.deepEqual(await scan({proposal:middle,read,photo:false,focus:true}),expected)
  assert.deepEqual(await scan({proposal:middle,read,clock:()=>assert.fail('photo clock')}),expected)
  assert.deepEqual(reads,[middle,middle])
  assert.deepEqual(projectCones([cone(.72)],middle),[])
  assert.deepEqual(projectCones([cone()],middle,NaN),[])
})

test('refinement averages only the strongest matching crop, preserving full scores and input',async()=>{
  const y=.30+.30/2
  const base=Object.freeze(cone(.7,[.1,y,.05,.1]))
  const shop={...base,label:'storefront',box:[.3,y,.05,.1]}
  const full=Object.freeze([base,shop])
  const read=()=>[cone(.82),cone(.87,[.6,.3,.1,.2]),cone(.90,[.22,.3,.1,.2]),cone(.85,[.6,.3,.1,.2])]
  const {items}=await scan({full,read})
  assert.deepEqual(items,[cone(.7,[(.1+.11)/2,y,.05,.1]),shop,cone(.87,[.3,y,.05,.1])])
  assert.deepEqual(base.box,[.1,y,.05,.1])
  assert.equal(full.length,2)
})

test('a refinement cannot collide with the next cone or exceed 20 detections',async()=>{
  const y=.30+.30/2
  const full=[cone(.73,[.1,y,.05,.1]),cone(.75,[.13,y,.05,.1])]
  const {items}=await scan({full,read:()=>[cone(.9,[.244,.3,.1,.2])]})
  assert.deepEqual(items,[full[0],cone(.75,[(.13+.122)/2,y,.05,.1])])
  const dense=Array.from({length:19},(_,i)=>cone(.79,[i*.05,.1,.03,.05]))
  const result=await scan({full:dense,read:()=>[cone(.8),cone(.92,[.6,.3,.1,.2])]})
  assert.deepEqual(result.items,[...dense,cone(.92,[.3,y,.05,.1])])
})

test('failed reads retain full detections and cancellation discards even late results',async()=>{
  const full=[cone(.8)]
  const failure={items:full,info:{areas:[],scanned:0,reason:'failed'}}
  for(const read of [()=>null,async()=>{throw Error('failed')}]){
    assert.deepEqual(await scan({full,read}),failure)
  }
  const cancelled={items:[],info:null}
  assert.deepEqual(await scan({full,closed:()=>true,read:()=>assert.fail('closed')}),cancelled)
  for(const fail of [true,false]){
    let stopped=false
    const pending=Promise.withResolvers()
    const result=scan({full,closed:()=>stopped,read:()=>pending.promise})
    stopped=true
    if(fail)pending.reject(Error('cancelled'))
    else pending.resolve([cone()])
    assert.deepEqual(await result,cancelled)
  }
})
