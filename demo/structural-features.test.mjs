import test from 'node:test'
import assert from 'node:assert/strict'
import {describeStructuralFeatures as describe,structuralFeatureDistance as distance,validStructuralDescriptor} from './structural-features.mjs'

const box=[.05,.08,.88,.86]

function image(width,height,pixel){
  const data=new Uint8ClampedArray(4*width*height)
  for(let y=0;y<height;y++)for(let x=0;x<width;x++){
    const [level,alpha]=pixel(x,y)
    data.set([level,level,level,alpha??255],4*(y*width+x))
  }
  return {width,height,data}
}

// Different physical high-contrast junctions separated on a facade. The
// tapered outer region contributes much weaker gradients than the junctions.
function facade(dx=0,dy=0,gain=1,offset=0){
  const centres=[[50,50],[110,50],[170,50],[212,108],[72,120],[140,120]]
  const colours=[[25,225,70,145],[225,55,160,40],[30,60,225,120],[40,180,70,245],[190,20,100,100],[230,160,40,75]]
  return image(260,180,(x,y)=>{
    let v=120
    for(const [i,[a,b]] of centres.entries()){
      const X=x-dx-a,Y=y-dy-b,r=Math.max(Math.abs(X),Math.abs(Y))
      if(r>18)continue
      const alpha=Math.min(1,(18-r)/8)
      v+=(colours[i][(X>=0?1:0)+(Y>=0?2:0)]-120)*alpha
    }
    return [v*gain+offset]
  })
}

const sortedMatches=(p,others)=>others.map(q=>({q,d:distance(p.descriptor,q.descriptor)})).sort((a,b)=>a.d-b.d)

test('translated facade and exposure change preserve multiple unambiguous physical-image features',()=>{
  const A=facade(),B=facade(5,3,.8,14)
  const first=describe(A,box),second=describe(B,[.07,.10,.85,.85])
  assert(first.length>=4&&first.length<=8)
  assert(second.length>=4&&second.length<=8)
  let matches=0
  for(const p of first){
    const [best,rival]=sortedMatches(p,second)
    if(best.d>.16||rival.d-best.d<.08)continue
    const [back,alternate]=sortedMatches(best.q,first)
    if(back.q!==p||alternate.d-back.d<.08)continue
    // Support is a small pixel neighbourhood. Fixed-scale RGB is not a
    // guarantee of subpixel keypoint localization.
    assert(Math.abs((best.q.u-p.u)*A.width-5)<=2.5)
    assert(Math.abs((best.q.v-p.v)*A.height-3)<=2.5)
    matches++
  }
  assert(matches>=4,`only ${matches} stable matches`)
})

test('moving a detector bbox without changing pixels does not move interior features with its centre',()=>{
  const frame=facade()
  const first=describe(frame,[.05,.08,.86,.86]),second=describe(frame,[.08,.095,.89,.84])
  const exact=first.filter(p=>second.some(q=>p.u===q.u&&p.v===q.v&&distance(p.descriptor,q.descriptor)===0))
  assert(exact.length>=4,`only ${exact.length} common points`)
  for(const p of first){
    assert(p.u>.05&&p.u<.91&&p.v>.08&&p.v<.94)
    assert(p.quality>0&&p.quality<=1)
  }
})

test('flat surfaces, a single long edge, and transparent pixels do not produce RGB landmarks',()=>{
  assert.equal(describe(image(160,120,()=>[155]),box).length,0)
  assert.equal(describe(image(160,120,x=>[x<80?40:225]),box).length,0)
  assert.equal(describe(image(160,120,(x,y)=>[x>80&&y>60?225:40,200]),box).length,0)
})

test('periodic checkerboard and repeated corners abstain rather than retain an arbitrary lookalike',()=>{
  const repeated=image(160,120,(x,y)=>[(Math.floor(x/24)%2&&Math.floor(y/24)%2)?210:30])
  const checker=image(160,120,(x,y)=>[(Math.floor(x/16)+Math.floor(y/16))%2?210:30])
  assert.equal(describe(repeated,box).length,0)
  assert.equal(describe(checker,box).length,0)
})

test('rejects invalid, partial or too-small boxes and malformed image metadata',()=>{
  const frame=facade()
  for(const invalid of [undefined,null,[],Array(4),[0,.1,.8,.8],[.2,.2,.8,.3],[.1,.1,.01,.5],
    [.1,.1,.5,Infinity],[-.1,.1,.8,.8],[.2,.2,-.3,.3]])assert.equal(describe(frame,invalid).length,0)
  for(const invalid of [undefined,null,{}, {...frame,width:641}, {...frame,width:NaN},
    {...frame,width:frame.width-1}, {...frame,data:[]}, {...frame,data:frame.data.slice(0,-1)}])
    assert.equal(describe(invalid,box).length,0)
})

test('descriptors contain only forty-eight small integers, are immutable, and do not mutate pixels',()=>{
  const frame=facade(),pixels=frame.data.slice()
  const first=describe(frame,box),second=describe(frame,box)
  assert(first.length)
  assert.deepEqual(first,second)
  assert.deepEqual(frame.data,pixels)
  assert(Object.isFrozen(first))
  for(const p of first){
    assert(Object.isFrozen(p)&&Object.isFrozen(p.descriptor))
    assert.deepEqual(Object.keys(p).sort(),['descriptor','quality','u','v'])
    assert(validStructuralDescriptor(p.descriptor))
    assert.equal(p.descriptor.length,48)
    assert(p.descriptor.every(v=>[-1,0,1].includes(v)))
    assert.equal(distance(p.descriptor,p.descriptor),0)
  }
})

test('invalid or unevidenced descriptors cannot become a zero-distance match',()=>{
  const a=Array(48).fill(1),b=Array(48).fill(-1)
  assert(validStructuralDescriptor(a))
  assert.equal(distance(a,b),1)
  for(const bad of [null,[],Array(48),Array(48).fill(0),Array(47).fill(1),[...a.slice(1),NaN],
    [...a.slice(1),2],new Int8Array(48)]){
    assert(!validStructuralDescriptor(bad))
    assert.equal(distance(a,bad),null)
    assert.equal(distance(bad,a),null)
  }
})
