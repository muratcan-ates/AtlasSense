import assert from 'node:assert/strict'
import {test} from 'node:test'
import {localModels} from './live-models.mjs'

const item=(label,score)=>({label,score,box:[.2,.3,.04,.1]})
const cone=score=>item('traffic cone',score)
const people=n=>Array.from({length:n},(_,i)=>item('person',.9-i*.01))
const entrances=n=>Array.from({length:n},(_,i)=>item('entrance',.9-i*.01))

async function detect(streetMode,base,street,{photo=false,relative=false}={}){
  const primary={detect:()=>base,dispose(){},depthAt:()=>.4}
  const models=localModels({streetMode,street:true,relative,depthLoader:()=>null,
    photoEngine:photo?primary:null,load:()=>primary,
    streetLoader:()=>({detect:()=>street,dispose(){}})})
  await models.open()
  try{return await models.detect({})}
  finally{await models.close()}
}

for(const mode of ['street15','strict15']){
  test(mode+' cannot evict a retained storefront or a primary detection with a secondary cone',async()=>{
    const base=people(10),street=[...entrances(8),cone(.66),item('storefront',.641)]
    const result=await detect(mode,base,[...street,cone(.647)])
    assert.deepEqual(result,[...base,...street])
    const primary=people(16),doors=entrances(4)
    assert.deepEqual(await detect(mode,primary,[...doors,cone(.65)],{relative:true}),[...primary,...doors])
  })

  test(mode+' fills only unused slots with the best secondary cones',async()=>{
    const base=people(14),doors=entrances(5),best=cone(.649)
    const extra=[cone(.646),...doors,best,cone(.648)]
    const found=await detect(mode,base,extra)
    assert.deepEqual(found,[...base,...doors,best])
    assert.equal(extra[0].score,.646)
    const crowded=await detect(mode,base,[...entrances(12),best])
    assert.deepEqual(crowded,[...base.slice(0,10),...entrances(10)])
  })
}

test('other live profiles keep their normal priority and photos remain uncapped',async()=>{
  const base=people(15),street=[...entrances(5),cone(.65)]
  assert.deepEqual(await detect('cones',base,street),[...base.slice(0,14),...street])
  const photo=await detect('strict15',base,street,{photo:true})
  assert.equal(photo.length,21)
  assert.deepEqual(photo.at(-1),{...street.at(-1),depth:.4})
})
