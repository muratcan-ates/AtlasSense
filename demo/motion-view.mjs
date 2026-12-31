import {cameraPoint, screenPoint, measure} from './motion.mjs'

export const street=[
  {number:1,layer:2,name:'Çarşı girişi',xyz:[0,0,-5]},
  {number:2,layer:1,name:'Koni',xyz:[-1.05,-.84,-2.55]},
  {number:3,layer:1,name:'Çöp kutusu',xyz:[1.6,-.52,-3.5]}
]
const colors=['#a5d1ff','#ffd090','#97f4c7']
const floor=-1.42
const ink='#0b2222'
const number=n=>n.toFixed(1).replace('.',',')
const tau=Math.PI*2

function canvas2d(canvas){
  const w=canvas.clientWidth,h=canvas.clientHeight
  const ratio=Math.min(2,window.devicePixelRatio||1)
  const width=Math.round(w*ratio),height=Math.round(h*ratio)
  if(canvas.width!==width||canvas.height!==height){
    canvas.width=width
    canvas.height=height
  }
  const ctx=canvas.getContext('2d')
  ctx.setTransform(ratio,0,0,ratio,0,0)
  ctx.clearRect(0,0,w,h)
  ctx.lineJoin='round'
  return {ctx,w,h}
}

function dot(ctx,x,y,r,fill,stroke,width=1){
  ctx.beginPath()
  ctx.arc(x,y,r,0,tau)
  if(fill){ctx.fillStyle=fill;ctx.fill()}
  if(stroke){ctx.lineWidth=width;ctx.strokeStyle=stroke;ctx.stroke()}
}

// Clip camera-space polygons against the near plane before perspective division.
function clipNear(vertices){
  const out=[]
  let a=vertices.at(-1)
  for(const b of vertices){
    if((a[2]<-.06)!==(b[2]<-.06)){
      const t=(-.06-a[2])/(b[2]-a[2])
      out.push(a.map((v,i)=>v+t*(b[i]-v)))
    }
    if(b[2]<-.06)out.push(b)
    a=b
  }
  return out
}

export function streetscape({ctx,w,h},pose,props=true,cones=[]){
  const sky=ctx.createLinearGradient(0,0,0,h)
  sky.addColorStop(0,'#1d4b51')
  sky.addColorStop(1,'#a5c7b0')
  ctx.fillStyle=sky
  ctx.fillRect(0,0,w,h)
  const poly=(vertices,fill,outline=null)=>{
    const camera=vertices.map(v=>cameraPoint(v,pose.worldFromCamera))
    const clipped=clipNear(camera)
    if(clipped.length<3)return
    ctx.beginPath()
    for(const v of clipped){
      const [x,y]=screenPoint(v,pose.projection,false)
      ctx.lineTo(x*w,y*h)
    }
    ctx.closePath()
    ctx.fillStyle=fill
    ctx.fill()
    if(outline){
      ctx.strokeStyle=outline
      ctx.lineWidth=.95
      ctx.stroke()
    }
  }
  const front=(x,y,z,dx,dy,fill,outline)=>poly([[x,y,z],[x+dx,y,z],[x+dx,y+dy,z],[x,y+dy,z]],fill,outline)
  const flat=(x,z,dx,dz,y,fill,outline)=>poly([[x,y,z],[x+dx,y,z],[x+dx,y,z+dz],[x,y,z+dz]],fill,outline)
  flat(-26,-26,52,52,floor,'#183736')
  for(let i=-10;i<=10;i++){
    flat(i,-14,.013,28,floor,'#345351')
    flat(-14,i,28,.013,floor,'#345351')
  }
  // Repeated rows are real geometry, so turning around reveals a second facade.
  for(const sign of [-1,1]){
    for(let j=-3;j<=3;j++){
      const x=3*j-1.5,z=sign*7, shade=j%2===0?'#234a47':'#1b383d'
      front(x,floor,z,3,4.1+(Math.abs(j)%3)*.35,shade,ink)
      for(let i=0;i<2;i++){
        front(x+.28+1.33*i,1,z,1.07,.97,(i+j)%3?'#112f32':'#dfbc78','#557b70')
        front(x+.8+1.33*i,1,z,.04,.97,shade)
      }
      front(x+.3,floor+.14,z,2.4,1.9,'#132e31','#63817a')
      front(x+.3,floor+.9,z,2.4,.04,shade)
      front(x+1.45,floor+.14,z,.06,1.9,shade)
      front(x+.14,.54,z,2.72,.21,'#638a81')
    }
  }
  // Entry, brushed metal uprights, glazed doors and illuminated canopy.
  front(-2.25,floor,-5.08,4.5,3.3,'#34615c','#87bba0')
  for(const x of [-2.02,1.16]){
    front(x,floor+.33,-5.07,.86,1.87,'#173a3c','#739b91')
    for(let j=0;j<6;j++)front(x+.06,floor+.42+.29*j,-5.06,.74,.035,'#305a56')
  }
  front(-1,floor,-5.05,2,2.54,'#102f30')
  for(const x of [-.9,.028]){
    front(x,floor+.06,-5,.87,2.37,'#22504e','#afd6ac')
    front(x+.08,floor+.18,-4.99,.71,.44,'#193e3c')
    front(x+.08,floor+.78,-4.99,.71,1.54,'#183c3a')
  }
  for(const x of [-.15,.11])front(x,-.54,-4.95,.04,.37,'#edcb85')
  flat(-1.32,-5.2,2.64,.64,floor+.04,'#758a72','#acc6a3')
  flat(-2.36,-5.1,4.72,.73,1.19,'#1b4542','#96c1ab')
  for(let i=0;i<14;i++){
    const x=-2.36+i*4.72/14
    const fabric=i%2?'#78b792':'#f1dbac'
    poly([[x,1.59,-5.06],[x+.337,1.59,-5.06],[x+.337,1.2,-4.37],[x,1.2,-4.37]],fabric)
    front(x,1.075,-4.37,.338,.125,i%2?'#4e9179':'#c4af87')
  }
  if(!props&&!cones.length)return
  const box=(x,y,z,dx,dy,dz,fill,side,top)=>{
    const edge=pose.worldFromCamera[12]>x+dx ? x+dx : x
    if(pose.worldFromCamera[12]<x || edge>x)
      poly([[edge,y,z],[edge,y,z-dz],[edge,y+dy,z-dz],[edge,y+dy,z]],side)
    front(x,y,z,dx,dy,fill,'#6d9e8b')
    flat(x,z,dx,-dz,y+dy,top,'#7ca994')
  }
  function cone(x,z,s=1,t=1){
    flat(x-.34*s,z-.29*s,.76*s,.65*s,floor,'#0a2525')
    box(x-.26*s,floor,z+.26*s,.52*s,.052*t,.52*s,'#b66738','#894e2b','#f69c57')
    const bands=[.05,.2,.31,.44,.54,.65]
    const ring=(height,angle)=>{
      const r=.207-height*.245
      return [x+r*s*Math.cos(angle),floor+height*t,z+r*s*Math.sin(angle)]
    }
    for(let j=0;j<5;j++)for(let i=0;i<18;i++){
      const a=i*tau/18,b=(i+1)*tau/18
      if(Math.cos(a)* (pose.worldFromCamera[12]-x)+Math.sin(a)*(pose.worldFromCamera[14]-z)<-.55*s)continue
      const warm=Math.cos(a)>.55
      poly([ring(bands[j],a),ring(bands[j],b),ring(bands[j+1],b),ring(bands[j+1],a)],
        j%2?(warm?'#bfa47e':'#ffe5b5'):(warm?'#c96836':'#ff994d'))
    }
  }
  if(!props){
    for(const x of cones)cone(x,-2.55,.34/.52,.58/.65)
    return
  }
  flat(1.18,-3.77,.92,.77,floor,'#0c2728')
  box(1.32,floor,-3.36,.56,.89,.45,'#2e6a5d','#194236','#729e78')
  for(let i=0;i<5;i++)front(1.39+i*.096,floor+.12,-3.35,.035,.55,'#153e36')
  box(1.26,floor+.82,-3.31,.68,.125,.56,'#568a74','#396352','#8fb69a')
  front(1.4,floor+.82,-3.3,.41,.055,'#173337')
  cone(-1.05,-2.55)
}

function tag(ctx,x,y,value,layer,selected,side=13){
  ctx.save()
  const color=colors[layer]
  ctx.translate(x,y)
  if(selected)dot(ctx,0,0,side+5,null,'white',2)
  if(!layer)dot(ctx,0,0,side,color,ink,2)
  else {
    if(layer===1){ctx.rotate(Math.PI/4);side*=.85}
    ctx.beginPath()
    ctx.roundRect(-side,-side,side*2,side*2,side*.3)
    ctx.fillStyle=color;ctx.fill()
    ctx.lineWidth=2;ctx.strokeStyle=ink;ctx.stroke()
    if(layer===1)ctx.rotate(-Math.PI/4)
  }
  ctx.fillStyle=ink
  ctx.font='bold '+(side<11?11:14)+'px system-ui'
  ctx.textAlign='center'
  ctx.textBaseline='middle'
  ctx.fillText(String(value),0,0)
  ctx.restore()
}

export function drawView(canvas,pose,pins,selected,{simulation=false,surface=[],target=null}={}){
  const view=canvas2d(canvas)
  const {ctx,w,h}=view
  if(!pose||!w||!h)return
  if(simulation)streetscape(view,pose)
  for(const point of surface){
    const at=screenPoint(cameraPoint(point,pose.worldFromCamera),pose.projection)
    if(at)dot(ctx,at[0]*w,at[1]*h,2,'#a6fddd','#104038')
  }
  for(const pin of pins){
    const {screen,distance}=measure(pin.xyz,pose)
    if(!screen)continue
    const x=screen[0]*w,y=screen[1]*h
    const cx=Math.min(w-21,Math.max(21,x)),cy=Math.min(h-22,Math.max(48,y-43))
    ctx.beginPath();ctx.moveTo(x,y);ctx.lineTo(cx,cy)
    for(const [color,width] of [[ink,4],[colors[pin.layer],2]]){
      ctx.strokeStyle=color;ctx.lineWidth=width;ctx.stroke()
    }
    dot(ctx,x,y,4,colors[pin.layer],ink,2)
    tag(ctx,cx,cy,pin.number,pin.layer,selected===pin.number)
    if(!simulation){
      const left=Math.max(2,Math.min(w-62,cx-30))
      ctx.fillStyle=ink;ctx.fillRect(left,cy-39,60,20)
      ctx.font='bold 13px system-ui';ctx.textAlign='center';ctx.fillStyle='white'
      ctx.fillText(number(distance)+' m',left+30,cy-24)
    }
  }
  if(!simulation){
    const uv=target && measure(target,pose).screen
    const x=(uv?.[0]??.5)*w,y=(uv?.[1]??.5)*h
    dot(ctx,x,y,17,null,'#0b2222',6)
    dot(ctx,x,y,17,null,uv?'#9ff4c9':'white',3)
    dot(ctx,x,y,3,uv?'#9ff4c9':'white',ink,1)
  }
}

export function drawRadar(canvas,pose,pins,selected,small=false){
  const {ctx,w,h}=canvas2d(canvas)
  if(!pose||!w||!h)return
  const x=w/2,y=h/2,r=Math.min(x,y)-(small?4:17)
  const measured=pins.map(p=>({...p,...measure(p.xyz,pose)}))
  const range=Math.max(6,2*Math.ceil(Math.max(0,...measured.map(p=>p.horizontal))/2))
  dot(ctx,x,y,r,'#092221e8','#53887e')
  if(Math.hypot(pose.worldFromCamera[8],pose.worldFromCamera[10])<.1){
    ctx.textAlign='center';ctx.fillStyle='white';ctx.font='600 12px system-ui'
    ctx.fillText('Yön yok',x,y+4)
    return range
  }
  const field=Math.atan(1/pose.projection[0])
  ctx.beginPath();ctx.moveTo(x,y)
  ctx.arc(x,y,r,-Math.PI/2-field,-Math.PI/2+field)
  ctx.fillStyle='#61e3ae22';ctx.fill()
  for(let i=1;i<3;i++)dot(ctx,x,y,i*r/3,null,'#38625b')
  if(!small){
    ctx.textAlign='center';ctx.font='600 13px system-ui';ctx.fillStyle='#add2c8'
    ctx.fillText('12',x,12);ctx.fillText('6',x,h-3);ctx.fillText('3',w-8,y+4);ctx.fillText('9',8,y+4)
  }
  for(const p of measured){
    if(!p.clock)continue
    tag(ctx,x+r*p.right/range,y-r*p.front/range,p.number,p.layer,p.number===selected,small?8:11)
  }
  ctx.beginPath()
  ctx.moveTo(x,y-9);ctx.lineTo(x-7,y+7);ctx.lineTo(x,y+4);ctx.lineTo(x+7,y+7);ctx.closePath()
  ctx.fillStyle='white';ctx.fill()
  return range
}
