import test from 'node:test'
import assert from 'node:assert/strict'
import {mobileTiming} from './mobile-timing.mjs'
import {localModels} from './live-models.mjs'

function timer(model){
  const button={},status={},canvas={width:640,height:480}
  let t=0
  const delays=[30,2,10,31,8,3,5,4,6,9]
  const cancel=mobileTiming(button,status,{source:async()=>canvas,open:async()=>model,
    clock:()=>t++%2?delays[(t-2)/2]:0,pause:()=>Promise.resolve()})
  return {button,status,cancel,canvas}
}

test('device timing ignores warmup, reports median and max, releases model',async()=>{
  let n=0,closed=0
  const {button,status,canvas}=timer({detect(c){n++;assert.equal(c.width,640)},dispose(){closed++}})
  const ready=button.onclick()
  assert.equal(button.disabled,true)
  await button.onclick()
  await ready
  assert.equal(n,11)
  assert.equal(closed,1)
  assert.equal(canvas.width,1)
  assert.equal(button.disabled,false)
  assert.match(status.textContent,/7 ms.*31 ms/)
})

test('interrupted run discards stale timings without leaving the model open',async()=>{
  let cancelled=0,closed=0,resolve,started
  const ready=new Promise(r=>{started=r})
  const engine={detect(){started();return new Promise(r=>{resolve=r})},
    cancel(){cancelled++},dispose(){closed++}}
  const {button,cancel,status}=timer(engine)
  const pending=button.onclick()
  await ready
  cancel()
  resolve()
  await pending
  assert.equal(cancelled,1)
  assert.equal(closed,1)
  assert.equal(button.disabled,false)
  assert.match(status.textContent,/durduruldu/)
})

test('failed device check can be retried',async()=>{
  let closed=0
  const {button,status}=timer({detect(){throw Error('failed')},dispose(){closed++}})
  await button.onclick()
  assert.equal(button.disabled,false)
  assert.equal(closed,1)
  assert.match(status.textContent,/yapılamadı/)
})

test('mobile selection only loads one detector and never requests the detail scan',async()=>{
  const modes=[],options=[]
  const basic={name:'Base',detect:()=>[],dispose(){}}
  const models=localModels({relative:true,street:true,streetMode:'mobile',focus:true,load:()=>basic,
    depthLoader:()=>null,streetLoader:(_,mode)=>{
      modes.push(mode)
      return {...basic,name:'Mobile',detect:(_,opts)=>{options.push(opts);return []}}
    }})
  await Promise.all([models.open(),models.open()])
  await models.detect({})
  assert.deepEqual(modes,['mobile'])
  assert.equal(models.name,'Base + Mobile')
  assert.equal(options[0].focus,false)
  assert.equal(models.focus,undefined)
  await models.close()
})

test('only the last timed predictions are compared, before the source is wiped',async()=>{
  let n=0,draws=0
  const button={},status={},canvas={width:640,height:427}
  const model={detect(){return [{round:++n}]},dispose(){}}
  mobileTiming(button,status,{source:async()=>canvas,open:async()=>model,
    pause:()=>Promise.resolve(),onSample(source,items){
      assert.equal(source.width,640)
      assert.deepEqual(items,[{round:11}])
      draws++
    }})
  await button.onclick()
  assert.equal(draws,1)
  assert.equal(canvas.width,1)
  assert.match(status.textContent,/10 denemede/)
})
