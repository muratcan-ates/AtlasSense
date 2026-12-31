import {numberLayout} from './annotation-layout.mjs'
import {overlap,streetLabels} from './street-head.mjs'

// tr06-600-000024 in ml/turkiye_scenes.py uses a 1008 × 672 drawing grid.
// Keep the annotations separate from model input and the live map.
const names=['Trafik konisi','Çöp kutusu','Mağaza bölgesi','Bina girişi']
const targets=[
  [[234,346,44,75],[315,368,39,71]],
  [[243,240,84,113]],
  [[0,37,344,70],[0,96,221,206],[363,91,297,90],[362,172,227,106],[679,0,233,20],[679,0,329,277]],
  [[221,87,123,233],[592,167,69,133]]
].map(boxes=>boxes.map(([x,y,w,h])=>[x/1008,y/672,w/1008,h/672]))

function valid(p){
  if(!Array.isArray(p?.box)||p.box.length!==4||!Number.isFinite(p.score)||p.score<0||p.score>1)return false
  const [x,y,w,h]=p.box
  return p.box.every(Number.isFinite)&&x>=0&&y>=0&&w>0&&h>0&&x+w<=1.00001&&y+h<=1.00001
}

export function compareSample(predictions){
  return compareReviewed(predictions,{
    reviewed:streetLabels,
    boxes:targets.flatMap((group,i)=>group.map(box=>({label:streetLabels[i],box})))
  })
}

// Only selected classes are scored. In particular an unreviewed class cannot
// create false positives when the user drew boxes for a different class.
export function compareReviewed(predictions,{reviewed,boxes}){
  // Compare models using indices in the same unmodified annotation list.
  const marks=[],matched=new Set(),smallCones=[]
  const ordered=predictions.filter(valid).sort((a,b)=>b.score-a.score)
  const rows=streetLabels.filter(label=>reviewed.includes(label)).map(label=>{
    const remaining=[...boxes.keys()].filter(i=>boxes[i].label===label)
    // Match the evaluation protocol. Size comes from reviewed annotations,
    // never from a prediction or the current zoom of the display.
    if(label==='traffic cone')for(const i of remaining){
      const [,,w,h]=boxes[i].box
      if(Math.min(w,h)<.08)smallCones.push(i)
    }
    let tp=0,fp=0
    for(const p of ordered){
      if(p.label!==label)continue
      let match=-1,best=0
      for(const [j,index] of remaining.entries()){
        const iou=overlap(p.box,boxes[index].box)
        if(iou>=best){best=iou;match=j}
      }
      // Exact half-width boxes may round just below 0.5 after normalization.
      const hit=best>=.5-8*Number.EPSILON
      if(hit){
        tp++
        matched.add(remaining[match])
        remaining.splice(match,1)
      }else fp++
      marks.push({label,box:p.box.slice(),kind:hit?'hit':'false'})
    }
    for(const index of remaining)marks.push({label,box:boxes[index].box.slice(),kind:'missed'})
    return {label,name:names[streetLabels.indexOf(label)],tp,fp,fn:remaining.length}
  })
  const sum=k=>rows.reduce((n,row)=>n+row[k],0)
  return {rows,tp:sum('tp'),fp:sum('fp'),fn:sum('fn'),marks,matched,smallCones}
}

const styles={
  hit:{color:'#7fffe0',dash:[],symbol:'✓',text:'Doğru tespit · Düz çizgi'},
  false:{color:'#ff9e81',dash:[14,8],symbol:'×',text:'Yanlış işaret · Kesik çizgi'},
  missed:{color:'#ffe476',dash:[1,9],symbol:'?',text:'Kaçan nesne · Noktalı çizgi'}
}

function draw(canvas,source,marks,region){
  const ctx=canvas.getContext('2d')
  if(!ctx)return
  const {width,height}=canvas
  if(region){
    const [u,v,s]=region
    ctx.drawImage(source,u*source.width,v*source.height,s*source.width,s*source.height,0,0,width,height)
    marks=marks.map(({box:[x,y,w,h],...mark})=>({...mark,box:[(x-u)/s,(y-v)/s,w/s,h/s]}))
  }else ctx.drawImage(source,0,0)
  const badges=numberLayout(marks.map(m=>m.box),width,height,30,30)
  const dark='#081421'
  ctx.lineCap='round'
  for(const {box:[x,y,w,h],kind} of marks){
    const rect=[x*width,y*height,w*width,h*height]
    // Solid dark backing keeps the three patterns legible on the bright pavement.
    ctx.setLineDash([])
    ctx.strokeStyle=dark
    ctx.lineWidth=7
    ctx.strokeRect(...rect)
    ctx.setLineDash(styles[kind].dash)
    ctx.strokeStyle=styles[kind].color
    ctx.lineWidth=3.5
    ctx.strokeRect(...rect)
  }
  ctx.font='bold 22px sans-serif'
  ctx.textAlign='center'
  ctx.textBaseline='middle'
  for(const [i,[x,y]] of badges.entries()){
    const style=styles[marks[i].kind]
    ctx.fillStyle=dark
    ctx.fillRect(x,y,30,30)
    ctx.fillStyle=style.color
    ctx.fillText(style.symbol,x+15,y+16)
  }
}

export {draw as drawMarks,styles as markStyles}

export function renderSample(container,source,predictions){
  const result=compareSample(predictions)
  const el=(tag,value,cls)=>{
    const node=container.ownerDocument.createElement(tag)
    if(value!==undefined)node.textContent=String(value)
    if(cls)node.className=cls
    return node
  }
  const {tp,fp,fn,marks,rows}=result
  const found=tp?(tp+fn)+' etiketten '+tp+' tanesini buldu.':'Etiketlerin hiçbirini bulamadı.'
  const summary=el('p','Mobil model '+found+' '+(fp?fp+' yanlış işaret üretti.':'Yanlış işaret üretmedi.'),'sampleSummary')
  const canvas=el('canvas',undefined,'sampleScene')
  canvas.width=source.width
  canvas.height=source.height
  canvas.setAttribute('role','img')
  canvas.setAttribute('aria-label','Yapay sokakta solda iki koni ve bir çöp kutusu, arkada altı mağaza bölgesi ve iki giriş var. Sonuçlar tabloda.')
  draw(canvas,source,marks)
  const legend=el('p',undefined,'sampleLegend')
  for(const [kind,style] of Object.entries(styles))legend.append(el('span',style.symbol+' '+style.text+' ',kind))
  const table=el('table',undefined,'sampleCounts')
  const head=el('thead'),body=el('tbody'),header=el('tr')
  const th=(text,scope)=>{
    const cell=el('th',text)
    cell.scope=scope
    return cell
  }
  for(const title of ['Nesne','Doğru','Yanlış','Kaçan'])header.append(th(title,'col'))
  head.append(header)
  for(const row of rows){
    const tr=el('tr')
    tr.append(th(row.name,'row'),el('td',row.tp),el('td',row.fp),el('td',row.fn))
    body.append(tr)
  }
  table.append(el('caption','Yapay sahne · Son deneme'),head,body)
  container.replaceChildren(summary,canvas,legend,table)
  return result
}
