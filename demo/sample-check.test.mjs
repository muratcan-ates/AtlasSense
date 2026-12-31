import {test} from 'node:test'
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {scene} from './street-sample.mjs'
import {compareSample,renderSample} from './sample-check.mjs'

const digest=data=>createHash('sha256').update(data).digest('hex')
const truth=compareSample([]).marks
const cone={label:'traffic cone',score:.9,box:truth[0].box}
const counts=({tp,fp,fn})=>[tp,fp,fn]

test('sample JPEG and annotations match generator frame tr06-600-000024',()=>{
  assert.ok(scene.startsWith('data:image/jpeg;base64,'))
  assert.equal(digest(Buffer.from(scene.split(',')[1],'base64')),
    '61427dfabdc6d79ccd78ca998f1b30e5533fd26192b22864294194713fab7a25')
  // Original manifest boxes in drawing coordinates. The test needs no external dataset.
  const boxes=truth.map(({label,box})=>JSON.stringify([label,...box.map((n,i)=>Math.round(n*(i%2?672:1008)))]))
  assert.equal(digest(boxes.sort().join('\n')),
    'cdf805db8e10f89e4663cef7b1bf00a1d161ca2c7ed421f44d87cdb55fc52860')
  assert.deepEqual(compareSample([]).rows.map(r=>r.fn),[2,1,6,2])
  assert.deepEqual(counts(compareSample(truth.map(m=>({...m,score:.99})))),[11,0,0])
})

test('one score-ordered match per object, same label required, exact half-area counts',()=>{
  const [x,y,w,h]=cone.box
  const half={...cone,box:[x,y,w/2,h]}
  const wrong={...cone,label:'entrance'}
  const input=[{...cone,score:.7},half,wrong]
  const result=compareSample(input)
  assert.deepEqual(counts(result),[1,2,10])
  assert.deepEqual(result.marks[0].box,half.box)
  assert.equal(result.marks[0].kind,'hit')
  assert.equal(result.rows[0].fp,1)
  assert.equal(result.rows[3].fp,1)
  assert.equal(input[0].score,.7)
  assert.deepEqual(counts(compareSample([{...half,box:[x,y,w*.4999,h]}])),[0,1,11])
})

test('invalid predictions and unrelated labels are ignored, results never mutate the fixture',()=>{
  const result=compareSample([null,{}, {...cone,score:Infinity},{...cone,box:[.1,.2,NaN,1]},
    {...cone,box:[0,0,-1,1]},{...cone,label:'<img onerror=alert(1)>'}])
  assert.deepEqual(counts(result),[0,0,11])
  result.marks[0].box.fill(0)
  assert.deepEqual(counts(compareSample([cone])),[1,0,10])
})

test('synchronously copies pixels, patterns and accessible summary into a replaceable panel',()=>{
  const traces=[],patterns=new Set()
  const ctx={drawImage(src){traces.push(src.width)},setLineDash(d){patterns.add(d.join())},
    fillRect(){},strokeRect(){},fillText(){}}
  const ownerDocument={createElement:tag=>({tag,children:[],getContext:()=>ctx,
    setAttribute(k,v){this[k]=v},append(...nodes){this.children.push(...nodes)}})}
  const panel={ownerDocument,replaceChildren(...nodes){this.children=nodes}}
  const input={width:640,height:427}
  renderSample(panel,input,[cone,cone])
  input.width=1
  const [summary,canvas,legend,table]=panel.children
  assert.deepEqual(traces,[640])
  assert.equal(canvas.width,640)
  assert.equal(canvas.role,'img')
  assert.ok(canvas['aria-label'])
  assert.equal(patterns.size,3)
  assert.match(summary.textContent,/11 etiketten 1/)
  assert.equal(legend.children.length,3)
  const [caption,head,body]=table.children
  assert.equal(caption.tag,'caption')
  assert.ok(head.children[0].children.every(cell=>cell.scope==='col'))
  assert.equal(body.children.length,4)
  assert.ok(body.children.every(row=>row.children[0].scope==='row'))
  assert.deepEqual(body.children[0].children.map(cell=>cell.textContent),['Trafik konisi','1','1','1'])
})
