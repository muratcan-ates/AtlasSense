import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {focusPolicy,planFocus,projectCones,mergeFocus,scanFocus} from './cone-focus.mjs'
import {localModels} from './live-models.mjs'
import {loadStreetDetector} from './street-detector.mjs'

const cone=(score=.9,box=[.2,.3,.1,.2])=>({label:'traffic cone',score,box})
const region=[.1,.25,.2]
const crops=[region,[.5,.25,.2],[0,0,.2],[.8,.8,.2]]
const heat=()=>new Float32Array(32*32*10).fill(-100)
const signal=(raw,x,y,z)=>{raw[(y*32+x)*10]=z}
const scan=options=>scanFocus({
  crops,photo:false,clock:()=>800,started:100,closed:()=>false,read:async()=>[cone()],...options
})

test('scan policy agrees with the measured benchmark and respects the pass limits',()=>{
  const report=JSON.parse(readFileSync(new URL('../ml/focus-metrics.json',import.meta.url),'utf8'))
  assert.deepEqual(focusPolicy,report.policy)
  for(const split of ['validation','test']){
    for(const mode of ['live','photo']){
      const {focus,v06}=report[split][mode]
      assert.equal(focus.targets,v06.targets)
      assert.equal(focus.tp+focus.fp,focus.predictions)
      assert.equal(focus.small_tp+focus.larger_tp,focus.tp)
      assert.ok(focus.frames_with_crop<=focus.images)
      assert.ok(focus.additional_passes<=focus.frames_with_crop*focusPolicy[mode].limit)
    }
  }
})

test('heat ranks cone cells by score, ignores nearby repeats and clips to the image',()=>{
  const raw=heat()
  raw[5]=40 // Storefront logit.
  raw[10]=Infinity
  raw[20]=NaN
  assert.deepEqual(planFocus(raw,false),[])
  signal(raw,31,31,6)
  signal(raw,29,29,5)
  signal(raw,10,18,4)
  signal(raw,11,20,3)
  signal(raw,31,0,2)
  signal(raw,0,31,2)
  signal(raw,6,5,1)
  assert.deepEqual(planFocus(raw,false),[[.8,.8,.2]])
  assert.deepEqual(planFocus(raw,true),[
    [.8,.8,.2],[10.5/32-.1,18.5/32-.1,.2],[.8,0,.2],[0,.8,.2]
  ])
  assert.throws(()=>planFocus(null,true))
  assert.throws(()=>planFocus(raw.subarray(10),false))
})

test('a weak proposal can schedule a scan but cannot be reported as a cone',async()=>{
  const raw=heat()
  signal(raw,0,0,Math.log(.4/.6))
  assert.deepEqual(planFocus(raw,true),[])
  const planned=planFocus(raw,false)
  assert.deepEqual(planned,[[0,0,.2]])
  const result=await scan({crops:planned,read:async()=>[cone(.73)]})
  assert.deepEqual(result,{areas:planned,extra:[],reason:'scanned'})
  signal(raw,0,0,Math.log(.35/.65))
  assert.deepEqual(planFocus(raw,false),[])
  assert.deepEqual(await scan({crops:[]}),{areas:[],extra:[],reason:'none'})
})

test('normalised crop edges reject cut-off cones only on internal boundaries',()=>{
  const left=cone(.9,[.01,.3,.1,.2]),top=cone(.9,[.3,0,.1,.2])
  const right=cone(.9,[.89,.3,.1,.2]),bottom=cone(.9,[.3,.8,.1,.2])
  const edges=[left,top,right,bottom]
  assert.deepEqual(projectCones(edges,region),[])
  assert.deepEqual(projectCones(edges,[0,0,.2]),[
    cone(.9,[.01*.2,.3*.2,.1*.2,.2*.2]),cone(.9,[.3*.2,0,.1*.2,.2*.2])
  ])
  assert.deepEqual(projectCones(edges,[.8,.8,.2]),[
    cone(.9,[.8+.89*.2,.8+.3*.2,.1*.2,.2*.2]),cone(.9,[.8+.3*.2,.8+.8*.2,.1*.2,.2*.2])
  ])
})

test('projection keeps only small valid cones, discards crop-relative metadata',()=>{
  const invalid=[null,{...cone(),label:'storefront'},cone(.7399),cone(NaN),cone(1.01),
    cone(.93,[.1,.1,.5,.4]),cone(.92,[0,0,-1,1]),cone(.8,[0,0,.1]),cone(.91,[0,0,NaN,.3]),
    cone(.92,[.2,.3,.1,1.01]),cone(.88,[.6,.7,0,.2])]
  invalid.push({...cone(),box:{length:4}})
  for(const bad of [null,[],Array(3),[0,0],[0,0,NaN],[-.1,0,.2],[.9,0,.2],[0,.9,.2],[0,0,0]]){
    assert.deepEqual(projectCones([cone()],bad),[])
  }
  assert.deepEqual(projectCones(null,region),[])
  const ok={...cone(.74),depth:.6}
  assert.deepEqual(projectCones([...invalid,ok],region),[
    cone(.74,[.1+.2*.2,.25+.3*.2,.1*.2,.2*.2])
  ])
})

test('cross-crop suppression ranks only cones and preserves nested non-cones',()=>{
  const shop={...cone(.96),label:'storefront'}
  const duplicate=cone(.8),best=cone(.95),separate=cone(.78,[.44,.4,.05,.1])
  const base=Object.freeze([shop,duplicate])
  assert.equal(mergeFocus(base,[]),base)
  assert.deepEqual(mergeFocus(base,[best,separate,cone(.75)]),[shop,best,separate])
  const dense=Array.from({length:25},(_,i)=>cone(.75+i/100,[i*.035,0,.02,.02]))
  const merged=mergeFocus([shop],dense)
  assert.equal(merged.filter(d=>d.label==='traffic cone').length,20)
  assert.ok(merged.includes(shop))
  assert.ok(merged.includes(dense.at(-1)))
})

test('live scan starts at most once within 700 ms and ignores invalid clocks',async()=>{
  const reads=[]
  const read=async crop=>{reads.push(crop);return [cone()]}
  for(const time of [801,99,NaN,Infinity]){
    assert.deepEqual(await scan({clock:()=>time,read}),{areas:[],extra:[],reason:'budget'})
  }
  assert.deepEqual(reads,[])
  assert.deepEqual(await scan({read}),{
    areas:[region],extra:projectCones([cone()],region),reason:'scanned'
  })
  assert.deepEqual(reads,[region])
  const photo=await scan({photo:true,crops:[...crops,region],read,clock:()=>assert.fail('photo used live budget')})
  assert.deepEqual(photo.areas,crops)
  assert.equal(photo.extra.length,4)
  assert.deepEqual(reads.slice(1),crops)
})

test('a closed scan never accesses a frame or returns earlier partial detections',async()=>{
  const empty={areas:[],extra:[],reason:'closed'}
  assert.deepEqual(await scan({closed:()=>true,read:()=>assert.fail('read after close')}),empty)
  const pending=Promise.withResolvers()
  let closed=false
  const result=scan({photo:true,closed:()=>closed,read:crop=>{
    if(crop===region)return [cone()]
    closed=true
    return pending.promise
  }})
  pending.resolve([cone()])
  assert.deepEqual(await result,empty)
  closed=false
  assert.deepEqual(await scan({photo:true,closed:()=>closed,read:async crop=>{
    if(crop===region)return [cone()]
    closed=true
    throw Error('cancelled')
  }}),empty)
})

test('optional region failures leave the ordinary result and completed crops intact',async()=>{
  const failed=await scan({read:async()=>{throw Error('crop inference failed')}})
  assert.deepEqual(failed,{areas:[],extra:[],reason:'failed'})
  assert.deepEqual(mergeFocus([cone()],failed.extra),[cone()])
  const partial=await scan({photo:true,read:async crop=>{
    if(crop!==region)throw Error('bad crop')
    return [cone()]
  }})
  assert.deepEqual(partial,{areas:[region],extra:projectCones([cone()],region),reason:'failed'})
})

test('only opted-in normal live sessions request live crops, never XR',async()=>{
  for(const [relative,focus,street,photo] of [
    [false,true,true,false],[true,true,true,false],[true,false,true,false],
    [true,true,false,false],[false,false,true,true]
  ]){
    const base={detect:()=>[],dispose(){},depthAt:(u,v)=>u+v}
    const options=[],report={areas:[region],scanned:1,reason:'scanned'}
    const models=localModels({relative,focus,street,load:()=>base,
      photoEngine:photo?base:undefined,depthLoader:()=>({attach:(_,items)=>items,dispose(){}}),
      streetLoader:()=>({lastFocus:report,dispose(){},detect:(_,opts)=>{
        options.push(opts)
        return projectCones([cone()],region)
      }})
    })
    await models.open()
    const start=performance.now(),found=await models.detect({})
    assert.equal(options.length,street?1:0)
    if(street){
      assert.equal(options[0].photo,photo)
      assert.equal(options[0].focus,relative&&focus)
      assert.ok(options[0].started>=start && options[0].started<=performance.now())
      assert.equal(models.focus,report)
      if(photo){
        const [x,y,w,h]=found[0].box
        assert.equal(found[0].depth,(x+w/2)+(y+h/2))
      }
    }
    await models.close()
    assert.equal(models.focus,undefined)
  }
})

// Supply a local canvas and a deterministic synthetic patch tensor. This
// exercises the shipped heads and detector lifecycle without a model download.
async function detectorFixture(before=async()=>{}){
  const reads=[],buffers=[]
  let inputs=0,outputs=0,disposed=0
  const data=new Float32Array(257*384)
  let seed=6
  for(let i=384;i<data.length;i++){
    seed=(seed*1664525+1013904223)>>>0
    data[i]=(seed>>>24)-127
  }
  const encode=async()=>{
    await before(buffers.length)
    return {last_hidden_state:{dims:[1,257,384],data,dispose:()=>outputs++}}
  }
  encode.dispose=()=>disposed++
  class Tensor{
    constructor(type,pixels){buffers.push(pixels)}
    dispose(){inputs++}
  }
  const context={
    drawImage:(...args)=>reads.push(args),
    getImageData:()=>({data:new Uint8ClampedArray(224*224*4)}),
    clearRect(){}
  }
  const previous=globalThis.document
  globalThis.document={createElement:()=>({getContext:()=>context})}
  try{
    const detector=await loadStreetDetector(()=>{},async()=>({
      Tensor,AutoModel:{from_pretrained:async()=>encode}
    }))
    return {detector,reads,verify(){
      assert.equal(disposed,1)
      assert.equal(inputs,buffers.length)
      assert.equal(outputs,buffers.length)
      for(const pixels of buffers)assert.ok(pixels.every(x=>x===0))
    }}
  }finally{
    if(previous===undefined)delete globalThis.document
    else globalThis.document=previous
  }
}

test('XR snapshots once synchronously, photo focuses on the same frame and clears buffers',async()=>{
  const {detector,reads,verify}=await detectorFixture()
  for(const bad of [undefined,null,{},{width:0,height:640},{width:320},{width:-320,height:10},
    {width:320.5,height:10},{width:320,height:Infinity}]){
    await assert.rejects(detector.detect(bad))
  }
  const frame={width:640,height:480}
  const pending=detector.detect(frame)
  assert.equal(reads.length,1)
  await assert.rejects(detector.detect(frame))
  await pending
  assert.equal(reads.length,1)
  assert.deepEqual(reads[0],[frame,0,0,640,480,0,0,224,224])
  assert.equal(detector.lastFocus,null)
  await detector.detect(frame,{photo:true})
  const {areas,reason,scanned}=detector.lastFocus
  assert.equal(reason,'scanned')
  assert.ok(scanned>=1 && scanned<=4)
  assert.equal(reads.length,1+5+scanned)
  for(const [i,[u,v,s]] of areas.entries()){
    assert.deepEqual(reads[6+i],[frame,u*640,v*480,s*640,s*480,0,0,224,224])
  }
  await detector.dispose()
  assert.equal(detector.lastFocus,null)
  verify()
})

test('normal detector skips extra work after slow full passes and clears diagnostics between frames',async t=>{
  const {detector,reads,verify}=await detectorFixture()
  const source={width:480,height:640}
  t.mock.method(performance,'now',()=>1000)
  await detector.detect(source,{focus:true,started:299})
  assert.deepEqual(detector.lastFocus,{areas:[],scanned:0,reason:'budget'})
  assert.equal(reads.length,1)
  await detector.detect(source,{focus:true,started:300})
  assert.equal(detector.lastFocus.scanned,1)
  assert.equal(reads.length,3)
  await detector.detect(source)
  assert.equal(detector.lastFocus,null)
  assert.equal(reads.length,4)
  await detector.dispose()
  verify()
})

test('cancellation during an optional read discards the entire result and releases once',async()=>{
  const active=Promise.withResolvers(),release=Promise.withResolvers()
  const {detector,reads,verify}=await detectorFixture(async i=>{
    if(i===6){
      active.resolve()
      await release.promise
    }
  })
  const frame={width:640,height:480}
  const result=detector.detect(frame,{photo:true})
  await Promise.race([active.promise,result.then(()=>assert.fail('expected an extra crop'))])
  detector.cancel()
  const closed=detector.dispose()
  release.resolve()
  assert.deepEqual(await result,[])
  await closed
  await detector.dispose()
  await assert.rejects(detector.detect(frame))
  assert.equal(detector.lastFocus,null)
  assert.equal(reads.length,6)
  verify()
})
