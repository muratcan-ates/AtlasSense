import {photoComparison} from './photo-compare.mjs'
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

test('the selected benchmark model is latched before loading and cancellation cannot publish a comparison',async()=>{
  const button={},status={},modes=[],results=[]
  let mode='compact',complete
  const cancel=mobileTiming(button,status,{mode:()=>mode,source:()=>new Promise(r=>{complete=r}),
    open:async key=>{modes.push(key);return {detect:()=>[],dispose(){}}},
    clock:()=>0,pause:()=>Promise.resolve(),measured:(...values)=>results.push(values)})
  const first=button.onclick()
  mode='mobile'
  complete({width:640,height:427})
  await first
  assert.deepEqual(modes,['compact'])
  assert.deepEqual(results,[['compact','Mobil 0.10',0]])
  const second=button.onclick()
  cancel()
  complete({width:640,height:427})
  await second
  assert.equal(results.length,1)
  assert.equal(modes.length,1)
  assert.match(status.textContent,/durduruldu/)
})

test('an interrupted timing run must finish disposal before a photo can start loading',async()=>{
  const gate=Promise.withResolvers(),entered=Promise.withResolvers()
  const order=[]
  const {button,cancel}=timer({
    detect(){entered.resolve();return gate.promise},
    async dispose(){await Promise.resolve();order.push('timing closed')}
  })
  const timing=button.onclick()
  await entered.promise
  cancel()
  const compare=photoComparison({notify(){},report(){order.push('report')},async load(mode){
    order.push(mode)
    return {detect:()=>[],dispose(){}}
  }})
  const score=compare.run({},{reviewed:['entrance'],boxes:[]})
  await Promise.resolve()
  assert.deepEqual(order,[])
  gate.resolve([])
  await Promise.all([timing,score])
  assert.deepEqual(order,['timing closed','compact','mobile','report'])
})

test('selective device timing distinguishes a skipped window from a failed window',async()=>{
  for(const reason of ['failed','none','scanned']){
    const button={},status={},scanned=reason==='scanned'?1:0
    const model={
      detect:async(_,options)=>{assert.equal(options.photo,true);return []},
      lastFocus:{scanned,reason},dispose(){}
    }
    mobileTiming(button,status,{mode:()=> 'adaptive',source:async()=>({width:44,height:44}),
      open:async()=>model,pause:async()=>{}})
    await button.onclick()
    if(reason==='failed')assert.match(status.textContent,/yapılamadı/)
    else{
      assert.match(status.textContent,/Mobil 0.12/)
      assert.ok(status.textContent.includes('10 denemenin '+(10*scanned)+' tanesinde'))
    }
  }
})

for(const [id,title] of [['street13','Mobil 0.13'],['street14','Mobil 0.14'],['street15','Mobil 0.15'],
                         ['strict15','Mobil 0.15 Sıkı']]){
  test(id+' counts completed selective crops, excludes warmup and rejects an incomplete scan',async()=>{
    for(const fail of [false,true]){
      const button={},status={},history=[]
      let calls=0
      const model={
        async detect(_,options){
          assert.equal(options.photo,true)
          calls++
          this.lastFocus=calls%2?{scanned:1,reason:'scanned'}:{scanned:0,reason:'none'}
          if(fail&&calls===11)this.lastFocus={scanned:0,reason:'failed'}
          return []
        },
        dispose(){history.push('closed')}
      }
      mobileTiming(button,status,{mode:()=>id,source:async()=>({width:44,height:44}),
        open:async mode=>{history.push(mode);return model},pause:async()=>{},
        clock:()=>0,measured:(mode,name,ms)=>history.push([mode,name,ms])})
      await button.onclick()
      assert.equal(calls,11)
      if(fail){
        assert.deepEqual(history,[id,'closed'])
        assert.match(status.textContent,/yapılamadı/)
      }else{
        assert.deepEqual(history,[id,[id,title,0],'closed'])
        assert.ok(status.textContent.startsWith(title+' · '))
        assert.match(status.textContent,/10 denemenin 5 tanesinde/)
      }
    }
  })
}

for(const id of ['street14','street15','strict15']){
  test(id+' reserves live focus for RGB and never schedules a second pass on an XR frame',async()=>{
    for(const [relative,focus,photo,expected] of [
      [true,true,false,true],[true,false,false,false],[false,true,false,false],[false,false,true,false]
    ]){
      const basic={name:'Base',detect:()=>[],dispose(){}}
      const modes=[],calls=[]
      const models=localModels({relative,focus,street:true,streetMode:id,
        load:()=>basic,depthLoader:()=>null,photoEngine:photo?basic:null,
        streetLoader:(_,mode)=>{
          modes.push(mode)
          return {...basic,detect:(_,opts)=>{calls.push([opts.photo,opts.focus]);return []}}
        }})
      await models.open()
      await models.detect({})
      await models.close()
      assert.deepEqual(modes,[id])
      assert.deepEqual(calls,[[photo,expected]])
    }
  })
}
