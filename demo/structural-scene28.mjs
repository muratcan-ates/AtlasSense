// Deterministic, analytic *illustration* of textured structural planes. No
// photographs, real detector outputs, or XR hardware observations are used.
// Pixels are rendered from world-fixed quadrants, not translated 2-D crops.
const width=640,height=480,Z=-3.7,period=300
const f=1.54,projection=[f/(width/height),0,0,0,0,f,0,0,0,0,-50.05/49.95,-1,0,0,-5/49.95,0]
const templates=[
  {label:'storefront',xyz:[-.86,1.39,Z],half:[.87,.99]},
  {label:'entrance',xyz:[.86,1.39,Z],half:[.79,.99]}
]
const patterns=[
  [25,225,70,145],[225,55,160,40],[30,60,225,120],[40,180,70,245],
  [190,20,100,100],[230,160,40,75],[60,220,180,24],[175,35,225,84]
]
const alternate=[
  [240,110,40,170],[55,210,140,20],[180,65,190,35],[24,115,205,72],
  [70,195,40,230],[225,25,120,160],[105,45,240,175],[20,170,85,225]
]
export const structuralSceneModes=Object.freeze(['clean','shift','rotation','repeat','occlusion','moved','bias','missing','duplicate','reset'])
export const sceneLength=10
const cameraX=[-.48,-.24,0,.24,.48,.24,0,-.24,-.48,.24]
function pose(x,y,z,yaw,time){
  const c=Math.cos(yaw),s=Math.sin(yaw)
  return {time,worldFromCamera:[c,0,s,0,0,1,0,0,-s,0,c,0,x,y,z,1],projection:[...projection]}
}
function project([x,y,z],{worldFromCamera:m,projection:p}){
  x-=m[12];y-=m[13];z-=m[14]
  const axial=-(m[8]*x+m[10]*z)
  return [.5+p[0]*(m[0]*x+m[2]*z)/(2*axial),.5-p[5]*y/(2*axial)]
}
function depthAt(sample,u,z=Z){
  const {worldFromCamera:m,projection:p}=sample
  const x=(2*u-1)/p[0]
  return (m[14]-z)/(m[10]-x*m[2])
}
function unproject(sample,u,v,depth){
  const {worldFromCamera:m,projection:p}=sample
  const x=(2*u-1)*depth/p[0],y=(1-2*v)*depth/p[5]
  return [0,1,2].map(i=>m[12+i]+x*m[i]+y*m[i+4]-depth*m[i+8])
}
export function sceneTruthAt(scene,u,v){return unproject(scene.sample,u,v,depthAt(scene.sample,u))}
export function sceneCenterAt(scene,label){return scene.truth.find(t=>t.label===label)?.xyz.slice()??null}
function projectedBox(sample,xyz,half){
  const corners=[-1,1].flatMap(i=>[-1,1].map(j=>project([xyz[0]+i*half[0],xyz[1]+j*half[1],xyz[2]],sample)))
  const l=Math.min(...corners.map(v=>v[0])),r=Math.max(...corners.map(v=>v[0]))
  const t=Math.min(...corners.map(v=>v[1])),b=Math.max(...corners.map(v=>v[1]))
  return [l,t,r-l,b-t]
}
function motifImage(sample,motifs,exposure,occ){
  const data=new Uint8ClampedArray(width*height*4)
  for(let i=0;i<data.length;i+=4){
    data[i]=data[i+1]=data[i+2]=120*exposure;data[i+3]=255
  }
  const radius=.18,inner=.105
  for(const motif of motifs){
    if(occ&&motif.label==='storefront')continue
    const rect=projectedBox(sample,motif.xyz,[radius,radius])
    const [l,t,w,h]=rect
    const x0=Math.max(0,Math.floor(l*width)),x1=Math.min(width,Math.ceil((l+w)*width))
    const y0=Math.max(0,Math.floor(t*height)),y1=Math.min(height,Math.ceil((t+h)*height))
    for(let x=x0;x<x1;x++){
      const u=(x+.5)/width,z=depthAt(sample,u)
      const dx=unproject(sample,u,.5,z)[0]-motif.xyz[0]
      for(let y=y0;y<y1;y++){
        const dy=unproject(sample,u,(y+.5)/height,z)[1]-motif.xyz[1]
        const edge=Math.max(Math.abs(dx),Math.abs(dy))
        if(edge>radius)continue
        const a=Math.min(1,(radius-edge)/(radius-inner))
        const q=motif.pattern[(dy<0?2:0)+(dx<0?0:1)]
        const level=(a*q+(1-a)*120)*exposure
        const k=4*(y*width+x)
        data[k]=data[k+1]=data[k+2]=level
      }
    }
  }
  return {data,width,height}
}
export function makeStructuralScene(mode,index,split='development'){
  if(!structuralSceneModes.includes(mode)||!Number.isInteger(index)||index<0||index>=sceneLength||
     !['development','alternate'].includes(split))throw new TypeError('Unknown structural scene')
  const other=split==='alternate'
  const pure=mode==='rotation',x=pure?0:cameraX[index]*(other?-1:1)
  const yaw=pure ? .03*(index-4.5) : .009*Math.sin(index*.85+(other ? .7 : 0))
  const sample=pose(x,1.38,-.025*(pure?0:Math.sin(index*.41)),yaw,period*index)
  const moved=mode==='moved'&&index>=5,occ=mode==='occlusion'&&index>=5&&index<=6
  const truth=[],detections=[],motifs=[]
  for(const [j,obj] of templates.entries()){
    const xyz=obj.xyz.slice()
    if(other)xyz[1]+=.035
    if(moved&&j===0)xyz[0]+=.32
    const box=projectedBox(sample,xyz,obj.half)
    truth.push({label:obj.label,xyz,box})
    // Fake detector centres wander independently of the physical facade.
    // Keep all rectangles inside the image and avoid frame-edge clipping.
    const change=(mode==='shift'||mode==='bias'||mode==='moved') ? .021*Math.sin(index*1.6+j*.7+(other ? .9 : 0)) : 0
    const shift=box.slice();shift[0]+=change;shift[2]-=.45*change
    if(shift[0]<.01||shift[0]+shift[2]>.99||shift[1]<.01||shift[1]+shift[3]>.99)
      throw new Error('Synthetic detector exited image')
    detections.push({label:obj.label,score:.94,box:shift})
    if(mode==='duplicate')detections.push({label:obj.label,score:.93,box:shift.map((v,k)=>v+(k===0?.003:0))})
    for(let i=0;i<4;i++){
      const pattern=(other?alternate:patterns)[mode==='repeat'?0:j*4+i]
      motifs.push({label:obj.label,xyz:[xyz[0]+(i%2?1:-1)*.34,xyz[1]+(i>=2?.38:-.38),Z],pattern})
    }
  }
  const frame=motifImage(sample,motifs,other ? .88+.05*Math.sin(index*.7) : .94+.05*Math.cos(index*.9),occ)
  const missing=mode==='missing'&&(index===5||index===6)
  const depth=missing?null:{width:192,height:144,getDepthInMeters(u,v){
    return depthAt(sample,u)+(mode==='bias' ? .047+.004*Math.sin(index*.8+u*6+v*4) : .002*Math.sin(index*.7+u*8+v*7))
  }}
  return {mode,index,split,sample,depth,frame,truth,detections,motifs:motifs.map(m=>({label:m.label,xyz:m.xyz})),reset:mode==='reset'&&index===6,interrupt:missing}
}
