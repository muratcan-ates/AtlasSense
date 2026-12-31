import {comparisonTable,photoComparison} from './photo-compare.mjs'
import {streetLabels} from './street-head.mjs'

const names=['Trafik konisi','Çöp kutusu','Mağaza cephesi','Bina girişi']
const nameOf=label=>names[streetLabels.indexOf(label)]
const limit=100
const scale=1_000_000

// Quantize edges, not extents. Width and height then fit even at the far edge.
export function reviewBox(x1,y1,x2,y2){
  const values=[x1,y1,x2,y2]
  if(!values.every(n=>Number.isFinite(n)&&n>=0&&n<=1+Number.EPSILON))return null
  const [left,top,right,bottom]=values.map(n=>Math.round(n*scale))
  if(right<=left||bottom<=top)return null
  return [left,top,right-left,bottom-top].map(n=>n/scale)
}

function normalized(box){
  if(!Array.isArray(box)||box.length!==4||!box.every(Number.isFinite))return null
  const [x,y,w,h]=box
  return reviewBox(x,y,x+w,y+h)
}

export class PhotoLabels{
  rows=[]
  reviewed=new Set()
  touched=false

  suggest(results){
    if(this.touched||!Array.isArray(results))return false
    this.rows=[]
    for(const item of results){
      if(!streetLabels.includes(item?.label))continue
      const box=normalized(item.box)
      if(!box)continue
      this.rows.push({label:item.label,box,accepted:false})
      if(this.rows.length===limit)break
    }
    return true
  }

  save(index,label,box){
    const previous=this.rows[index],bounds=normalized(box)
    if(!streetLabels.includes(label)||!bounds)return false
    if(index===null?this.rows.length>=limit:!Number.isInteger(index)||!previous)return false
    if(this.rows.some((r,i)=>i!==index && r.label===label && r.box.every((n,j)=>n===bounds[j])))return false
    const row={label,box:bounds,accepted:true}
    if(previous){
      this.reviewed.delete(previous.label)
      this.rows[index]=row
    }else this.rows.push(row)
    this.reviewed.delete(label)
    this.touched=true
    return true
  }

  remove(index){
    if(!Number.isInteger(index)||!this.rows[index])return false
    this.reviewed.delete(this.rows[index].label)
    this.rows.splice(index,1)
    this.touched=true
    return true
  }

  pending(label){
    return this.rows.some(r=>r.label===label&&!r.accepted)
  }

  check(label,checked){
    if(!streetLabels.includes(label)||this.pending(label))return false
    if(checked)this.reviewed.add(label)
    else this.reviewed.delete(label)
    this.touched=true
    return true
  }

  // An empty annotation list is intentional only for explicitly checked classes.
  document(){
    const reviewed=streetLabels.filter(label=>this.reviewed.has(label))
    if(!reviewed.length||reviewed.some(label=>this.pending(label)))return null
    const boxes=this.rows.filter(r=>r.accepted).map(({label,box})=>({label,box:box.slice()}))
    if(boxes.some(row=>!reviewed.includes(row.label)))return null
    return {version:1,reviewed,boxes}
  }
}

function download(payload){
  const blob=new Blob([JSON.stringify(payload,null,2)+'\n'],{type:'application/json'})
  const url=URL.createObjectURL(blob)
  try{
    const link=document.createElement('a')
    link.href=url
    link.download='AtlasSense-etiketler.json'
    link.click()
  }finally{setTimeout(()=>URL.revokeObjectURL(url),1000)}
}

function corners([x,y,w,h]){
  return [x,y,x+w,y+h].map(n=>Math.round(n*scale)/10000)
}

function paint(canvas,source,rows,edit,draft,start){
  const {width:w,height:h}=source
  if(canvas.width!==w||canvas.height!==h){canvas.width=w;canvas.height=h}
  const ctx=canvas.getContext('2d')
  if(!ctx)return
  ctx.clearRect(0,0,w,h)
  ctx.drawImage(source,0,0)
  const size=Math.max(16,Math.round(w/28)),dark='#061815'
  ctx.font='bold '+size+'px system-ui'
  ctx.textBaseline='top'
  function rect([x,y,width,height],color,dash,number){
    const bounds=[w*x,h*y,w*width,h*height]
    ctx.strokeStyle=dark
    ctx.lineWidth=5
    ctx.setLineDash([])
    ctx.strokeRect(...bounds)
    ctx.strokeStyle=color
    ctx.lineWidth=2.5
    ctx.setLineDash(dash)
    ctx.strokeRect(...bounds)
    if(!number)return
    const pad=ctx.measureText(number).width+8
    const left=Math.max(0,Math.min(w-pad,x*w)),top=Math.max(0,Math.min(h-size-5,y*h))
    ctx.fillStyle=dark
    ctx.fillRect(left,top,pad,size+5)
    ctx.fillStyle=color
    ctx.fillText(number,left+4,top+2)
  }
  rows.forEach((r,i)=>{
    if(i!==edit)rect(r.box,r.accepted?'#85ffce':'#ffd392',r.accepted?[]:[9,6],String(i+1))
  })
  if(draft)rect(draft,'#fff',[],null)
  if(start){
    const [x,y]=start
    ctx.fillStyle=dark
    ctx.fillRect(w*x-9,h*y-9,18,18)
    ctx.fillStyle='#fff'
    ctx.fillRect(w*x-6,h*y-6,12,12)
  }
}

// No listeners or extra pixel buffer until the user opens the panel.
// The parent owns the source canvas and calls clear() before changing images.
export function photoReview(root){
  const panel=root.closest('details')
  let source=null,labels=null,ui=null
  function clear(){
    panel.hidden=true
    panel.open=false
    ui?.release()
    root.replaceChildren()
    source=labels=ui=null
  }
  function show(){
    if(!source||!panel.open){ui?.release();return}
    ui??=editor(root,labels,()=>source)
    ui.render()
  }
  panel.addEventListener('toggle',show)
  return {
    clear,
    load(canvas){
      clear()
      source=canvas
      labels=new PhotoLabels()
      panel.hidden=false
    },
    suggest(results){
      if(ui?.defer(results))return
      if(labels?.suggest(results))show()
    }
  }
}

function editor(root,labels,source){
  const el=(tag,text,id)=>{
    const node=document.createElement(tag)
    if(id)node.id=id
    if(text)node.textContent=text
    return node
  }
  const button=(text,id)=>{
    const node=el('button',text,id)
    node.type='button'
    return node
  }
  const wrap=(control,text)=>{
    const label=el('label',text)
    label.append(control)
    return label
  }
  const scene=el('canvas',null,'reviewScene')
  scene.setAttribute('role','img')
  scene.setAttribute('aria-label','Fotoğraf ve numaralı kutular. Konumları tablodan inceleyebilirsin.')
  const info=el('p','Kesik çizgili tahminleri kontrol et. Düz çizgili kutular onaylandı. Eksik bir nesnenin iki karşı köşesine dokunabilir veya yüzdelerini girebilirsin.')
  const add=button('Nesne ekle','reviewAdd')
  const status=el('p',null,'reviewStatus')
  status.setAttribute('role','status')
  const form=el('form')
  form.autocomplete='off'
  const kind=el('select',null,'reviewLabel')
  kind.add(new Option('Tür seç',''))
  streetLabels.forEach(label=>kind.add(new Option(nameOf(label),label)))
  const coords=el('div')
  coords.className='reviewCoords'
  const fields=['Left','Top','Right','Bottom'].map((suffix,i)=>{
    const input=el('input',null,'review'+suffix)
    Object.assign(input,{type:'number',min:'0',max:'100',step:'any',inputMode:'decimal'})
    coords.append(wrap(input,['Sol (%)','Üst (%)','Sağ (%)','Alt (%)'][i]))
    return input
  })
  const save=button('Kutuyu kaydet','reviewSave')
  save.type='submit'
  save.className='primary'
  const cancel=button('Vazgeç','reviewCancel')
  const actions=el('div')
  actions.className='row'
  actions.append(save,cancel)
  form.append(wrap(kind,'Nesne türü'),coords,actions)
  const table=el('table')
  table.className='reviewTable'
  const body=el('tbody')
  table.append(el('caption','Kutular ve görüntüdeki konumları'),body)
  const group=el('fieldset')
  group.append(el('legend','Fotoğrafın tamamında kontrol ettiğim türler'),
    el('p','Kutu eklemeden bir türü işaretlersen o türün fotoğrafta olmadığını onaylarsın.'))
  const checks=streetLabels.map(label=>{
    const input=el('input')
    Object.assign(input,{type:'checkbox',value:label,autocomplete:'off'})
    const description=el('span')
    const wrapper=el('label')
    wrapper.className='check'
    wrapper.append(input,description)
    group.append(wrapper)
    input.onchange=()=>{
      labels.check(label,input.checked)
      summary()
    }
    return {label,input,description}
  })
  const out=button('Etiketleri indir (JSON)','reviewDownload')
  const note=el('p')
  note.id='reviewNote'
  out.setAttribute('aria-describedby',note.id)
  root.append(info,scene,add,status,form,table,group,note,out,
    el('p','Yalnızca seçtiğin türler ve onayladığın kutular dosyaya girer.'))
  const profile=el('select',null,'reviewProfile')
  profile.autocomplete='off'
  profile.add(new Option('Mobil 0.10 · Tek tarama','compact'))
  profile.add(new Option('Mobil 0.11 · Koni yakın taraması','cones'))
  const compare=button('İki mobil modeli karşılaştır','reviewCompare')
  const comparison=el('div',null,'reviewComparison')
  const result=el('p',null,'reviewComparisonStatus')
  const help=el('p','İki model aynı fotoğrafı cihazda sırayla inceler. İlk kullanımda model ve çalışma dosyaları indirilir. Fotoğraf gönderilmez. Yalnız kontrol ettiğin türler sayılır.','reviewComparisonHelp')
  compare.setAttribute('aria-describedby',help.id)
  result.setAttribute('role','status')
  const section=el('section')
  section.append(el('h3','Kendi etiketlerinle dene'),help,
    wrap(profile,'Mobil 0.9 ile karşılaştırılacak model'),compare,result,comparison)
  root.append(section)
  const comparisonRun=photoComparison({
    notify(message,busy){result.textContent=message;compare.disabled=busy},
    report(scores,mode){comparisonTable(comparison,scores,mode)}
  })
  function resetComparison(){
    comparisonRun.cancel()
    comparison.replaceChildren()
    result.textContent=''
  }
  profile.onchange=()=>{resetComparison();compare.disabled=out.disabled}
  compare.onclick=()=>{
    if(!editing&&!compare.disabled){
      comparison.replaceChildren()
      comparisonRun.run(source(),labels.document(),profile.value)
    }
  }
  let editing=false,index=null,start=null,deferred=null
  const announce=message=>{status.textContent=message}
  function summary(){
    for(const {label,input,description} of checks){
      const count=labels.rows.filter(r=>r.label===label&&r.accepted).length
      const pending=labels.pending(label)
      input.checked=labels.reviewed.has(label)
      input.disabled=editing||pending
      description.textContent=nameOf(label)+' · '+(pending?'Tahminleri incele':count?count+' kutu':input.checked?'Fotoğrafta yok':'Kutu yok')
    }
    out.disabled=editing||!labels.document()
    resetComparison()
    compare.disabled=out.disabled
    note.textContent=editing?'Önce kutuyu kaydet veya düzenlemeden vazgeç.':
      out.disabled?'En az bir tür seç. Onayladığın her kutunun türünü işaretle.':
      'Seçmediğin türler dosyaya girmez.'
  }
  function read(){
    return reviewBox(...fields.map(f=>f.valueAsNumber/100))
  }
  function draw(){
    if(source()&&scene.closest('details')?.open)paint(scene,source(),labels.rows,index,editing?read():null,start)
  }
  function begin(i){
    editing=true
    index=i
    const row=labels.rows[i]
    kind.value=row?.label??''
    const values=row?corners(row.box):[]
    fields.forEach((f,j)=>{f.value=values[j]??''})
    announce(row?'Kutu '+(i+1)+' düzenleniyor.':'Yeni kutu için tür ve sınırları seç.')
    render()
  }
  function finish(message){
    editing=false
    start=index=null
    if(deferred)labels.suggest(deferred)
    deferred=null
    render()
    announce(message)
    add.focus()
  }
  add.onclick=()=>{begin(null);kind.focus()}
  cancel.onclick=()=>finish('Düzenlemeden vazgeçtin.')
  scene.onclick=event=>{
    const rect=scene.getBoundingClientRect()
    if(!rect.width||!rect.height)return
    if(!editing)begin(null)
    const clamp=n=>Math.max(0,Math.min(1,n))
    const x=clamp((event.clientX-rect.left)/rect.width),y=clamp((event.clientY-rect.top)/rect.height)
    if(!start){
      start=[x,y]
      fields.forEach(f=>{f.value=''})
      announce('İlk köşe seçildi. Karşı köşeye dokun.')
    }else{
      const [a,b]=start
      const box=reviewBox(Math.min(a,x),Math.min(b,y),Math.max(a,x),Math.max(b,y))
      if(!box){announce('Karşı köşeyi farklı bir satır ve sütundan seç.');return}
      start=null
      corners(box).forEach((n,i)=>{fields[i].value=n})
      announce('Köşeleri seçtin. Türü kontrol edip kutuyu kaydet.')
    }
    draw()
  }
  form.oninput=event=>{if(event.target!==kind)start=null;draw()}
  form.onsubmit=event=>{
    event.preventDefault()
    if(!editing)return
    if(!kind.value){announce('Nesne türünü seç.');kind.focus();return}
    if(!read()){announce('Sağ değer soldan, alt değer üstten büyük olmalı. Dört yüzdeyi de kontrol et.');fields[0].focus();return}
    if(!labels.save(index,kind.value,read())){
      announce('Aynı kutu zaten var veya 100 kutu sınırına ulaştın.')
      return
    }
    finish('Kutu kaydedildi. İlgili türü yeniden kontrol et.')
  }
  function render(){
    form.hidden=!editing
    add.hidden=editing
    table.hidden=!labels.rows.length||editing
    body.replaceChildren()
    labels.rows.forEach(({label,box,accepted},i)=>{
      const row=el('tr'),title=el('th',(i+1)+'. '+nameOf(label))
      title.scope='row'
      const [l,t,r,b]=corners(box).map(n=>Number(n.toFixed(2)).toLocaleString('tr-TR'))
      title.append(el('br'),el('small',(accepted?'Onaylandı':'Tahmin')+' · Sol %'+l+', üst %'+t+', sağ %'+r+', alt %'+b))
      const cell=el('td'),buttons=el('div')
      buttons.className='row'
      function action(text,run){
        const node=button(text)
        node.setAttribute('aria-label',text+' · '+(i+1)+'. '+nameOf(label))
        node.onclick=run
        buttons.append(node)
      }
      if(!accepted)action('Onayla',()=>{
        if(!labels.save(i,label,box)){announce('Bu kutu zaten eklenmiş. Yinelenen tahmini sil.');return}
        finish(nameOf(label)+' onaylandı.')
      })
      action('Düzelt',()=>{begin(i);kind.focus()})
      action('Sil',()=>{labels.remove(i);finish(nameOf(label)+' silindi.')})
      cell.append(buttons)
      row.append(title,cell)
      body.append(row)
    })
    draw()
    summary()
  }
  out.onclick=()=>{
    const data=labels.document()
    if(editing||!data||!source())return
    try{download(data);announce('JSON indirme isteği tarayıcıya iletildi.')}
    catch{announce('Dosya oluşturulamadı. Başka bir tarayıcı deneyebilirsin.')}
  }
  return {
    render,
    defer(results){
      if(!editing)return false
      deferred=results
      return true
    },
    release(){resetComparison();scene.width=scene.height=0}
  }
}
