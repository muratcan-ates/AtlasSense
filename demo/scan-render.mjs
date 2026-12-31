import {numberLayout} from './annotation-layout.mjs'
import {testCamera,measure} from './motion.mjs'
import {streetscape} from './motion-view.mjs'
import {SemanticMap,snapshotDepth} from './semantic-map.mjs'
import {imageResults,layerNames} from './live-pipeline.mjs'
import {location} from './space.mjs'
import {conePositions} from './pair-example.mjs'

const paint=['#9fcaff','#ffd292','#9ff4c9']
const ink='#081716'
const m=n=>n.toFixed(1).replace('.',',')+' m'
function rect(c,x,y,w,h,color,radius=0){
  c.fillStyle=color;c.beginPath();c.roundRect(x,y,w,h,radius);c.fill()
}
function circle(c,x,y,r,color){
  c.fillStyle=color;c.beginPath();c.arc(x,y,r,0,Math.PI*2);c.fill()
}
function line(c,x,y,a,b,color,width){
  c.strokeStyle=color;c.lineWidth=width;c.beginPath();c.moveTo(x,y);c.lineTo(a,b);c.stroke()
}

// The offline exercise feeds known observations through the actual projection
// path. It is explicitly labelled as an illustration, never a model result.
const scene=[
  {label:'traffic light',pos:[-1.7,-.04,-4.2],w:.84,h:2.76},
  {label:'car',pos:[1.54,-.71,-3.85],w:1.86,h:1.42},
  {label:'person',pos:[-.17,-.55,-2.93],w:.71,h:1.74}
]
function landmark(c,label){
  c.lineCap='round'
  if(label==='traffic light'){
    rect(c,44,32,12,67,'#092928',2);rect(c,46,32,3,67,'#5b8881')
    rect(c,30,95,40,5,'#092928',2)
    rect(c,16,0,68,48,'#081c20',7)
    for(let i=0;i<3;i++){
      c.save();c.translate(50,9+i*15);c.scale(3.28,1)
      circle(c,0,0,6.7,'#38564c')
      circle(c,0,0,5.4,['#ff7861','#554831','#173e33'][i])
      c.restore()
    }
  }else if(label==='car'){
    rect(c,5,72,16,28,'#091a1d',4);rect(c,79,72,16,28,'#091a1d',4)
    rect(c,12,0,76,70,'#70908c',16)
    rect(c,16,6,68,35,'#102e37',10)
    line(c,25,31,39,13,'#1c4751',6)
    rect(c,0,33,11,8,'#87a59f',3);rect(c,89,33,11,8,'#87a59f',3)
    rect(c,1,39,98,51,'#72908e',11)
    rect(c,3,53,94,31,'#486a68',7)
    rect(c,7,57,16,9,'#ffdf9f',4);rect(c,77,57,16,9,'#ffdf9f',4)
    rect(c,28,56,44,12,'#193638',4);rect(c,33,73,34,8,'#9ab6b3',1)
  }else{
    line(c,39,57,30,94,'#0d2430',17);line(c,61,57,73,94,'#102e3b',17)
    line(c,28,94,17,96,'#092126',9);line(c,71,94,85,95,'#092126',9)
    line(c,25,31,10,58,'#658fbd',15);line(c,74,31,90,58,'#42688f',15)
    rect(c,23,22,54,41,'#608bbc',12)
    rect(c,47,26,5,36,'#a4c3dc')
    c.save();c.translate(50,11);c.scale(2.4,1)
    circle(c,0,0,11,'#d99e72');rect(c,-11,-11,22,10,'#202e38',4);c.restore()
  }
}
export function drawPair(canvas,pose){
  const w=canvas.width=880,h=canvas.height=560
  streetscape({ctx:canvas.getContext('2d'),w,h},pose,false,conePositions)
}

export function example(canvas,offset){
  const w=canvas.width=880,h=canvas.height=560
  const ctx=canvas.getContext('2d')
  const sample={...testCamera({x:offset,aspect:w/h}),time:0}
  streetscape({ctx,w,h},sample,false)
  const detections=scene.map(p=>{
    const [u,v]=measure(p.pos,sample).screen
    const dx=p.w*sample.projection[0]/(-2*p.pos[2]),dy=p.h*sample.projection[5]/(-2*p.pos[2])
    const box=[u-dx/2,v-dy/2,dx,dy]
    ctx.save()
    ctx.translate(box[0]*w,box[1]*h)
    ctx.scale(dx*w/100,dy*h/100)
    landmark(ctx,p.label)
    ctx.restore()
    return {label:p.label,score:1,box}
  })
  const depth={width:192,height:128,getDepthInMeters(u,v){
    const i=detections.findLastIndex(({box:[x,y,dx,dy]})=>u>=x && u<x+dx && v>=y && v<y+dy)
    return i<0?0:-scene[i].pos[2]
  }}
  const map=new SemanticMap()
  const measured=map.ingest(snapshotDepth(sample,depth),detections,0)
  const objects=imageResults(detections,w/h).map(p=>{
    const track=measured.find(t=>t.label===p.label)
    if(!track)return p
    const [x,y,z]=track.xyz
    return {...p,xyz:[x-offset,y,-z]}
  })
  return {objects,sample:true}
}

function badge(ctx,p,x,y,radius){
  ctx.save();ctx.translate(x,y)
  const color=paint[p.layer]
  if(!p.layer){circle(ctx,0,0,radius+2,ink);circle(ctx,0,0,radius,color)}
  else {
    if(p.layer===1)ctx.rotate(Math.PI/4)
    const r=p.layer===1?radius*.86:radius
    rect(ctx,-r-2,-r-2,2*r+4,2*r+4,ink,5)
    rect(ctx,-r,-r,2*r,2*r,color,4)
    if(p.layer===1)ctx.rotate(-Math.PI/4)
  }
  ctx.fillStyle=ink;ctx.font='700 '+Math.floor(radius*1.1)+'px system-ui'
  ctx.textAlign='center';ctx.textBaseline='middle';ctx.fillText(p.number,0,0)
  ctx.restore()
}
function radar(canvas,points,sample){
  const w=canvas.width=640,h=canvas.height=400
  const c=canvas.getContext('2d')
  const x=w/2,y=h*.845
  const scale=sample?56:242
  const projected=points.filter(p=>p.xyz)
  for(let i=1;i<=3;i++){
    c.beginPath()
    c.ellipse(x,y,i*99,i*81,0,Math.PI,Math.PI*2)
    c.lineWidth=2;c.strokeStyle='#427067';c.stroke()
  }
  for(const t of [-1,-.5,0,.5,1])line(c,x,y,x+t*280,y-242*Math.sqrt(1-t*t*.85),'#2b4c46',2)
  circle(c,x,y,14,'#e2fff0');circle(c,x,y,7,'#0c2421')
  const places=[]
  for(const p of projected.sort((a,b)=>b.xyz[2]-a.xyz[2])){
    const [right,rise,front]=p.xyz
    const u=x+right*scale*1.37,v=y-front*scale
    const lift=Math.max(-50,Math.min(56,rise*scale*.65))
    let a=u,b=v-lift
    for(let i=0;i<40 && places.some(([h,k])=>Math.hypot(h-a,k-b)<59);i++){
      a=Math.max(35,Math.min(605,u+Math.cos(i*2.4)*Math.sqrt(i+1)*35))
      b=Math.max(35,Math.min(365,v-lift+Math.sin(i*2.4)*Math.sqrt(i+1)*35))
    }
    places.push([a,b])
    line(c,u,v,u,v-lift,paint[p.layer],3)
    line(c,u,v-lift,a,b,paint[p.layer],2)
    circle(c,u,v,6,paint[p.layer])
    badge(c,p,a,b,24)
  }
  c.fillStyle='#c4e1d7';c.font='600 24px system-ui';c.textAlign='center'
  c.fillText('Ön',x,38);c.fillText('Sol',50,373);c.fillText('Sağ',590,373)
}
export function drawScan(canvas,source,plot,list,frame,visible){
  const items=frame.objects.filter(p=>visible.has(p.layer))
  if(source.width>1){
    const w=canvas.width=source.width,h=canvas.height=source.height
    const ctx=canvas.getContext('2d')
    ctx.drawImage(source,0,0)
    const r=Math.max(11,Math.min(w,h)*.041)
    const padding=r*1.25+2
    const labels=numberLayout(items.map(p=>p.box),w,h,2*padding,2*padding)
    for(const [i,p] of items.entries()){
      const [x,y,bw,bh]=p.box
      for(const [color,width] of [[ink,5],[paint[p.layer],2.5]]){
        ctx.lineWidth=width;ctx.strokeStyle=color;ctx.strokeRect(x*w,y*h,bw*w,bh*h)
      }
      badge(ctx,p,labels[i][0]+padding,labels[i][1]+padding,r)
    }
  }
  radar(plot,items,frame.sample)
  list.replaceChildren()
  for(const p of items){
    const li=document.createElement('li'),icon=document.createElement('i'),n=document.createElement('span')
    n.textContent=p.number;icon.append(n)
    li.dataset.layer=p.layer
    const title=document.createElement('strong'),sub=document.createElement('span'),words=document.createElement('div')
    title.textContent=p.name+' · '+layerNames[p.layer]
    sub.className='sub'
    if(p.xyz){
      const d=location(p.xyz)
      const depth=frame.sample?m(d.distance):p.xyz[2]<.4?'Görece yakın':p.xyz[2]<.7?'Orta':'Görece uzak'
      const level=d.elevation>5?'yukarıda':d.elevation< -5?'aşağıda':'hizada'
      sub.textContent='Saat '+d.clock+' · '+depth+' · '+level
      if(frame.sample&&frame.showLateral){
        const cm=Math.round(p.xyz[0]*100)
        const lateral=cm===0?'Telefonun tam karşısında':'Telefonun '+Math.abs(cm)+' cm '+(cm<0?'solunda':'sağında')
        sub.textContent=lateral+' · '+sub.textContent
      }
    }else sub.textContent=(p.u<.4?'Sol':p.u>.6?'Sağ':'Orta')+' · Derinlik yok'
    words.append(title,sub);li.append(icon,words)
    if(!frame.sample){
      const score=document.createElement('span')
      score.className='score'
      score.textContent='%'+Math.round(p.score*100)
      score.setAttribute('aria-label','Model skoru yüzde '+Math.round(p.score*100))
      li.append(score)
    }
    list.append(li)
  }
  if(!items.length){
    const empty=document.createElement('li')
    empty.textContent=visible.size?'Gösterilecek tespit yok.':'Görmek istediğin katmanı aç.'
    list.append(empty)
  }
}
