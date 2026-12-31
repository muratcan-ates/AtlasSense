import test from 'node:test'
import assert from 'node:assert/strict'
import {loadStreet13Detector,loadAdaptiveDetector,loadCompactDetector,loadConeDetector,loadMobileDetector} from './mobile-detector.mjs'
import {decodeMobile as decodeGrid} from './mobile-head.mjs'

const frame={width:640,height:480}
const boxes=[{label:'traffic cone',score:.83,box:[.2,.3,.1,.2]}]

function fixture(t,side=256){
  const grid=side/8
  const draws=[],rgba=new Uint8ClampedArray(side*side*4),cuts=[.6,.7,.8,.9]
  const ctx={
    drawImage:(...args)=>draws.push(args),
    getImageData(){
      rgba.set([5,20,255,122,12,34,56,78])
      rgba.set([10,11,12,13],rgba.length-4)
      return {data:rgba}
    },
    clearRect:t.mock.fn()
  }
  const canvas={getContext:()=>ctx}
  const previous=globalThis.document
  globalThis.document={createElement:()=>canvas}
  t.after(()=>{
    if(previous===undefined)delete globalThis.document
    else globalThis.document=previous
  })
  class Tensor{
    constructor(type,data,dims){Object.assign(this,{type,data,dims,dispose:t.mock.fn()})}
  }
  const raw=new Tensor('float32',new Float32Array(grid*grid*20),[1,grid,grid,4,5])
  const session={
    inputNames:['rgb'],outputNames:['raw'],
    run:t.mock.fn(async()=>({raw})),release:t.mock.fn()
  }
  const create=t.mock.fn(async()=>session)
  const ort={env:{wasm:{}},Tensor,InferenceSession:{create}}
  const decodeMobile=t.mock.fn(()=>boxes)
  const open=(mobileSide,loader=loadMobileDetector)=>loader(undefined,async()=>({
    ort,decodeMobile,mobileWeights:'AAD/',mobileCuts:cuts,mobileSide
  }))
  return {draws,rgba,cuts,ctx,canvas,raw,session,create,ort,decodeMobile,open}
}

test('mobile loads embedded bytes in WASM and snapshots a full XR or photo canvas once',async t=>{
  const {draws,rgba,cuts,ctx,raw,session,create,ort,decodeMobile,open}=fixture(t)
  assert.equal(create.mock.callCount(),0)
  const detector=await open()
  assert.equal(detector.name,'AtlasSense Mobil')
  assert.equal(ort.env.wasm.numThreads,1)
  assert.equal(ort.env.wasm.wasmPaths,'https://cdn.jsdelivr.net/npm/onnxruntime-web@1.23.2/dist/')
  const [bytes,options]=create.mock.calls[0].arguments
  assert.deepEqual(bytes,new Uint8Array([0,0,255]))
  assert.deepEqual(options.executionProviders,['wasm'])
  for(const options of [undefined,{photo:true,focus:true}]){
    const result=detector.detect(frame,options)
    assert.deepEqual(draws.at(-1),[frame,0,0,640,480,0,0,256,256])
    assert.deepEqual(ctx.clearRect.mock.calls.at(-1).arguments,[0,0,256,256])
    assert.ok(rgba.every(x=>x===0))
    const [{rgb}]=session.run.mock.calls.at(-1).arguments
    assert.equal(rgb.type,'uint8')
    assert.deepEqual(rgb.dims,[1,256,256,3])
    assert.equal(rgb.data.length,256*256*3)
    assert.deepEqual([...rgb.data.slice(0,6)],[5,20,255,12,34,56])
    assert.deepEqual([...rgb.data.slice(-3)],[10,11,12])
    await assert.rejects(detector.detect(frame),/hazır değil/)
    assert.deepEqual(await result,boxes)
    assert.deepEqual(decodeMobile.mock.calls.at(-1).arguments,[raw.data,cuts,32])
    assert.ok(rgb.data.every(x=>x===0))
    assert.equal(rgb.dispose.mock.callCount(),1)
  }
  assert.equal(draws.length,2)
  assert.equal(session.run.mock.callCount(),2)
  assert.equal(raw.dispose.mock.callCount(),2)
  await detector.dispose()
})

test('unavailable canvas or incompatible session fails at load and releases acquired resources',async t=>{
  const {canvas,session,create,open}=fixture(t)
  session.outputNames=['wrong']
  await assert.rejects(open(),/yüklenemedi/)
  assert.equal(session.release.mock.callCount(),1)
  canvas.getContext=()=>null
  await assert.rejects(open(),/işlenemedi/)
  assert.equal(create.mock.callCount(),1)
})

test('bad frames and failed inference leave no local pixels',async t=>{
  const {ctx,draws,session,open}=fixture(t)
  const detector=await open()
  for(const bad of [null,{width:0,height:1},{width:1,height:3.5},{width:Infinity,height:1}])
    await assert.rejects(detector.detect(bad),/hazır değil/)
  assert.equal(draws.length,0)
  session.run.mock.mockImplementation(async()=>{throw Error('inference failed')})
  await assert.rejects(detector.detect(frame),/işleyemedi/)
  const [{rgb}]=session.run.mock.calls[0].arguments
  assert.ok(rgb.data.every(x=>x===0))
  assert.equal(rgb.dispose.mock.callCount(),1)
  ctx.getImageData=()=>{throw Error('tainted canvas')}
  await assert.rejects(detector.detect(frame),/işleyemedi/)
  assert.equal(ctx.clearRect.mock.callCount(),2)
  await detector.dispose()
})

test('invalid mobile tensors never reach the decoder',async t=>{
  const {raw,open,session,decodeMobile}=fixture(t)
  const detector=await open()
  const corrupt=new Float32Array(20480)
  corrupt[20479]=NaN
  const bad=[{type:'float16'},{dims:[1,4,32,32,5]},{data:new Uint32Array(20480)},
    {data:new Float32Array(20479)},{data:corrupt}]
  for(const change of bad){
    session.run.mock.mockImplementation(async()=>({raw:{...raw,...change}}))
    await assert.rejects(detector.detect(frame),/işleyemedi/)
  }
  assert.equal(decodeMobile.mock.callCount(),0)
  assert.equal(raw.dispose.mock.callCount(),bad.length)
  await detector.dispose()
})

test('cancel discards late output, tolerates transferred pixels and releases the stopped session once',async t=>{
  const {session,raw,decodeMobile,open}=fixture(t)
  const gate=Promise.withResolvers()
  session.run.mock.mockImplementation(async({rgb})=>{
    structuredClone(rgb.data,{transfer:[rgb.data.buffer]})
    await gate.promise
    return {raw}
  })
  const detector=await open()
  const pending=detector.detect(frame)
  detector.cancel()
  const closed=detector.dispose()
  await assert.rejects(detector.detect(frame),/hazır değil/)
  assert.equal(session.release.mock.callCount(),0)
  gate.resolve()
  assert.deepEqual(await pending,[])
  await closed
  await detector.dispose()
  assert.equal(decodeMobile.mock.callCount(),0)
  assert.equal(raw.dispose.mock.callCount(),1)
  assert.equal(session.release.mock.callCount(),1)
})

for(const side of [256,320,384]){
  test(`mobile ${side}px uses the correct RGB input, grid and normalized coordinates`,async t=>{
    const grid=side/8
    const {open,raw,canvas,ctx,session,draws,decodeMobile,cuts}=fixture(t,side)
    const detector=await open(side)
    assert.deepEqual([canvas.width,canvas.height],[side,side])
    const x=grid-4,y=grid-3
    raw.data.set([2,.25,-.25,0,0],(y*grid+x)*20)
    decodeMobile.mock.mockImplementation(decodeGrid)
    const found=await detector.detect(frame)
    assert.deepEqual(draws[0],[frame,0,0,640,480,0,0,side,side])
    assert.deepEqual(ctx.clearRect.mock.calls[0].arguments,[0,0,side,side])
    const [{rgb}]=session.run.mock.calls[0].arguments
    assert.deepEqual(rgb.dims,[1,side,side,3])
    assert.equal(rgb.data.length,side*side*3)
    assert.deepEqual(decodeMobile.mock.calls[0].arguments,[raw.data,cuts,grid])
    assert.equal(found.length,1)
    assert.equal(found[0].label,'traffic cone')
    const expected=[x-.25,y-.75,2,2].map(n=>n/grid)
    assert.ok(found[0].box.every((n,i)=>Math.abs(n-expected[i])<1e-12))
    if(side===256)assert.deepEqual(found,decodeGrid(raw.data,cuts))
    // The minimum normalized box size stays fixed across resolutions.
    raw.data.set([2,0,0,Math.log(.0034*grid),0],(y*grid+x)*20)
    assert.equal(decodeGrid(raw.data,cuts,grid).length,0)
    raw.data[(y*grid+x)*20+3]=Math.log(.0036*grid)
    assert.equal(decodeGrid(raw.data,cuts,grid).length,1)
    raw.dims=[1,grid/2,grid*2,4,5]
    await assert.rejects(detector.detect(frame),/işleyemedi/)
    assert.equal(decodeMobile.mock.callCount(),1)
    await detector.dispose()
  })
}

test('mobile rejects unsupported input sizes and mismatched decoder grids',async t=>{
  const {open,create,raw,cuts}=fixture(t)
  for(const side of [null,0,288,512,320.5,'320',NaN]){
    await assert.rejects(open(side),/yüklenemedi/)
  }
  assert.equal(create.mock.callCount(),0)
  assert.throws(()=>decodeGrid(raw.data,cuts,40),/Geçersiz/)
  assert.throws(()=>decodeGrid(new Float32Array(36*36*20),cuts,36),/Geçersiz/)
  assert.throws(()=>decodeGrid(raw.data,cuts,'32'),/Geçersiz/)
})

test('packed and unaligned RGBA paths copy every RGB byte and reuse only cleared storage',async t=>{
  const side=384
  const {ctx,open,session}=fixture(t,side)
  const detector=await open(side)
  const size=side*side
  const expected=new Uint8Array(size*3)
  let first
  for(const offset of [0,1,4]){
    const bytes=new Uint8ClampedArray(size*4+offset+1).fill(178)
    const data=bytes.subarray(offset,offset+size*4)
    for(let i=0;i<data.length;i++)data[i]=(i*59+(i>>>8)+offset)&255
    for(let i=0,j=0;i<data.length;i++)if(i%4!==3)expected[j++]=data[i]
    ctx.getImageData=()=>({data})
    const pending=detector.detect(frame)
    const [{rgb}]=session.run.mock.calls.at(-1).arguments
    assert.deepEqual(rgb.data,expected)
    if(first)assert.equal(rgb.data,first)
    first=rgb.data
    assert.ok(data.every(n=>n===0))
    assert.equal(bytes.at(-1),178)
    if(offset)assert.equal(bytes[0],178)
    await pending
    assert.ok(rgb.data.every(n=>n===0))
    assert.equal(rgb.dispose.mock.callCount(),1)
  }
  await detector.dispose()
})

test('another capture replaces worker-transferred buffers, even after a failed run',async t=>{
  const {session,raw,open}=fixture(t)
  const detector=await open()
  let transferred
  session.run.mock.mockImplementation(async({rgb})=>{
    assert.equal(rgb.data.length,256*256*3)
    assert.deepEqual([...rgb.data.slice(-3)],[10,11,12])
    if(!transferred){
      transferred=rgb.data
      structuredClone(rgb.data,{transfer:[rgb.data.buffer]})
      throw Error('worker failed')
    }
    assert.notEqual(rgb.data,transferred)
    return {raw}
  })
  await assert.rejects(detector.detect(frame),/işleyemedi/)
  assert.equal(transferred.byteLength,0)
  assert.deepEqual(await detector.detect(frame),boxes)
  await detector.dispose()
})

test('if canvas cleanup throws after conversion, pooled pixels are wiped before retry',async t=>{
  const {session,ctx,open}=fixture(t)
  const detector=await open()
  await detector.detect(frame)
  const [{rgb}]=session.run.mock.calls[0].arguments
  ctx.clearRect.mock.mockImplementationOnce(()=>{throw Error('context invalidated')})
  await assert.rejects(detector.detect(frame),/işleyemedi/)
  assert.equal(session.run.mock.callCount(),1)
  assert.ok(rgb.data.every(n=>n===0))
  assert.deepEqual(await detector.detect(frame),boxes)
  await detector.dispose()
})

test('compact mode uses its own weights, status and thresholds with the common detector',async t=>{
  const {ort,raw,create,session,decodeMobile}=fixture(t)
  const cuts=[.7,.8,.72,.76]
  const notices=[]
  const detector=await loadCompactDetector(s=>notices.push(s),async()=>({
    ort,mobileWeights:'AQID',mobileCuts:cuts,mobileSide:256,decodeMobile
  }))
  assert.equal(detector.name,'AtlasSense Mobil 0.10')
  assert.deepEqual(notices,['AtlasSense Mobil 0.10 yükleniyor…'])
  assert.deepEqual(create.mock.calls[0].arguments[0],new Uint8Array([1,2,3]))
  assert.deepEqual(await detector.detect(frame),boxes)
  assert.deepEqual(decodeMobile.mock.calls[0].arguments,[raw.data,cuts,32])
  await detector.dispose()
  assert.equal(session.release.mock.callCount(),1)
  await assert.rejects(loadCompactDetector(undefined,async()=>{throw Error('offline')}),
    /AtlasSense Mobil 0.10 yüklenemedi/)
})

test('only the opt-in 384 cone mode runs two photo crops and never rereads XR textures',async t=>{
  const {open,draws,create,session,rgba,decodeMobile}=fixture(t,384)
  await assert.rejects(open(256,loadConeDetector),/yüklenemedi/)
  assert.equal(create.mock.callCount(),0)
  const ordinary=await open(384)
  await ordinary.detect(frame,{photo:true,focus:true})
  assert.equal(draws.length,1)
  assert.equal(ordinary.lastFocus,undefined)
  await ordinary.dispose()
  const detector=await open(384,loadConeDetector)
  assert.equal(detector.name,'AtlasSense Mobil 0.11')
  const photo=await detector.detect(frame,{photo:true})
  assert.equal(photo.length,3)
  assert.deepEqual(draws.slice(1),[
    [frame,0,0,640,480,0,0,384,384],
    [frame,0,144,320,240,0,0,384,384],
    [frame,320,144,320,240,0,0,384,384]
  ])
  assert.equal(detector.lastFocus.scanned,2)
  assert.ok(rgba.every(v=>v===0))
  for(const call of session.run.mock.calls){
    const [{rgb}]=call.arguments
    assert.ok(rgb.data.every(v=>v===0))
    assert.equal(rgb.dispose.mock.callCount(),1)
  }
  decodeMobile.mock.mockImplementationOnce(()=>[{...boxes[0],label:'trash can',score:.71}])
  const pending=detector.detect(frame)
  assert.equal(draws.length,5)
  assert.deepEqual(await pending,[])
  assert.equal(draws.length,5)
  assert.equal(detector.lastFocus,null)
  await detector.dispose()
})

test('a live cone scan alternates sides when only one extra pass fits in time',async t=>{
  const {open,draws}=fixture(t,384)
  const detector=await open(384,loadConeDetector)
  const times=[500,1001,501,500,1001]
  t.mock.method(performance,'now',()=>times.shift())
  for(const expected of [1,0,1]){
    await detector.detect(frame,{focus:true,started:0})
    assert.equal(detector.lastFocus.scanned,expected)
    assert.equal(detector.lastFocus.reason,'budget')
  }
  assert.deepEqual(draws.filter(d=>d[3]===320).map(d=>d[1]),[0,320])
  await detector.dispose()
})

test('disposal mid-crop waits for WASM, clears pixels and blocks the second region',async t=>{
  const {open,session,raw,draws}=fixture(t,384)
  const detector=await open(384,loadConeDetector)
  const entered=Promise.withResolvers(),gate=Promise.withResolvers()
  session.run.mock.mockImplementation(async()=>{
    if(draws.length===2){entered.resolve();await gate.promise}
    return {raw}
  })
  const result=detector.detect(frame,{photo:true})
  await Promise.race([entered.promise,result.then(()=>assert.fail('expected crop'))])
  await assert.rejects(detector.detect(frame),/hazır değil/)
  detector.cancel()
  const closing=detector.dispose()
  assert.equal(session.release.mock.callCount(),0)
  gate.resolve()
  assert.deepEqual(await result,[])
  await closing
  assert.equal(session.release.mock.callCount(),1)
  assert.equal(draws.length,2)
  assert.equal(detector.lastFocus,null)
  assert.ok(session.run.mock.calls[1].arguments[0].rgb.data.every(v=>v===0))
})

test('selective mode requires 384px and consumes cone logits before disposing transient outputs',async t=>{
  const {open,raw,draws,session,decodeMobile}=fixture(t,384)
  await assert.rejects(open(256,loadAdaptiveDetector),/yüklenemedi/)
  const detector=await open(384,loadAdaptiveDetector)
  assert.equal(detector.name,'AtlasSense Mobil 0.12')
  decodeMobile.mock.mockImplementation(decodeGrid)
  const index=(24*48+21)*20
  const hint=()=>raw.data.set([.6,0,0,0,.2],index)
  raw.dispose.mock.mockImplementation(()=>raw.data.fill(0))
  hint()
  const xr=detector.detect(frame)
  assert.equal(draws.length,1)
  assert.deepEqual(await xr,[])
  assert.equal(detector.lastFocus,null)
  assert.equal(draws.length,1)
  hint()
  session.run.mock.mockImplementation(async()=>{
    if(draws.length===3)raw.data.set([1.5,0,0,0,.2],index)
    return {raw}
  })
  const found=await detector.detect(frame,{photo:true})
  assert.deepEqual(draws.at(-1),[frame,160,144,320,240,0,0,384,384])
  assert.equal(found.length,1)
  assert.equal(found[0].label,'traffic cone')
  assert.deepEqual(detector.lastFocus,{areas:[[.25,.30,.5]],reason:'scanned',scanned:1})
  assert.deepEqual(await detector.detect(frame,{photo:true}),[])
  assert.equal(detector.lastFocus.reason,'none')
  assert.equal(draws.length,4)
  assert.equal(raw.dispose.mock.callCount(),4)
  await detector.dispose()
})

test('selective mode filters tiny shops and counts actual supporting cells for entrances',async t=>{
  const {open,raw,decodeMobile}=fixture(t,384)
  decodeMobile.mock.mockImplementation(decodeGrid)
  const detector=await open(384,loadAdaptiveDetector)
  const index=(30*48+24)*20
  raw.data.set([.6,0,0,0,0],index+10) // weak, tiny shop
  raw.data.set([.5,0,0,1,1],index+15) // weak, large doorway, one vote
  assert.deepEqual(await detector.detect(frame),[])
  raw.data.set([1,0,0,0,0],index+10)
  raw.data.set([.48,-1,0,1,1],index+35)
  assert.deepEqual((await detector.detect(frame)).map(d=>d.label),['storefront'])
  raw.data.set([.48,1,0,1,1],index-5)
  assert.deepEqual((await detector.detect(frame)).map(d=>d.label),['storefront','entrance'])
  await detector.dispose()
})

test('0.13 checks exported cutoffs before opening WASM and selects crops only on persistent frames',async t=>{
  const {street13Policy:policy}=await import('./street13.mjs')
  const {side}=policy,grid=side/8
  const {open,cuts,raw,draws,decodeMobile,create,session}=fixture(t,side)
  decodeMobile.mock.mockImplementation(decodeGrid)
  await assert.rejects(open(side,loadStreet13Detector),/yüklenemedi/)
  cuts.splice(0,4,...policy.cuts)
  await assert.rejects(open(side===384?256:384,loadStreet13Detector),/yüklenemedi/)
  assert.equal(create.mock.callCount(),0)
  const net=await open(side,loadStreet13Detector)
  const pos=((grid/2)*grid+grid-1)*20
  raw.data.set([3,0,0,0,0],pos)
  const pending=net.detect(frame)
  assert.equal(draws.length,1)
  assert.equal((await pending)[0].label,'traffic cone')
  assert.equal(net.lastFocus,null)
  assert.equal(draws.length,1)
  await net.detect(frame,{photo:true})
  assert.deepEqual(net.lastFocus.areas,[[.5,.3,.5]])
  assert.deepEqual(draws.at(-1),[frame,320,144,320,240,0,0,side,side])
  await net.detect(frame,{focus:true,started:performance.now()-1000})
  assert.equal(net.lastFocus.reason,'budget')
  raw.data.fill(0)
  await net.detect(frame,{photo:true})
  assert.equal(net.lastFocus.reason,'none')
  assert.equal(draws.length,5)
  await net.dispose()
  assert.equal(session.release.mock.callCount(),1)
})
