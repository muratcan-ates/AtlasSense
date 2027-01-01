import assert from 'node:assert/strict'
import {test} from 'node:test'
import {facadePoint} from './facade-center.mjs'
import {testCamera,cameraPoint,screenPoint} from './motion.mjs'
import {SemanticMap,snapshotDepth} from './semantic-map.mjs'

const range=(a,b)=>Math.hypot(...a.map((v,i)=>v-b[i]))

function fixture({offset=.22,width=2.7,height=1.8,depth=3.5,sides=true,
  angle=0,x=0,y=.2,shift=0,shiftY=0,noise=.008,leftStep=true,rightStep=true,
  foreground=false}={}){
  const {worldFromCamera:m,projection:p}=testCamera({x,y,yaw:angle,aspect:1.25})
  const location=[shift,shiftY,-depth],n=48
  function at(u,v,z){
    const ax=(2*u-1+p[8])/p[0],ay=(1-2*v+p[9])/p[5]
    return [0,1,2].map(i=>m[12+i]+z*(ax*m[i]+ay*m[i+4]-m[i+8]))
  }
  function rayDepth(u,v){
    const dir=at(u,v,1).map((x,i)=>x-m[12+i])
    const z=(-depth-m[14])/dir[2],hit=at(u,v,z)
    if(sides&&(leftStep&&hit[0]<shift-width/2||rightStep&&hit[0]>shift+width/2)){
      return (-depth-(foreground?-.5:.7)-m[14])/dir[2]
    }
    return z
  }
  const grid={width:n,height:n,cols:n,rows:n,x0:0,y0:0,m,p,data:Float32Array.from({length:n*n},(_,i)=>{
    const u=(i%n+.5)/n,v=(Math.floor(i/n)+.5)/n
    return rayDepth(u,v)+noise*Math.sin(13*u+31*v)
  })}
  function measured(_grid,{u,v,box:[l,t,w,h]}){
    const c=Math.floor(u*n),r=Math.floor(v*n)
    const samples=[]
    for(let j=r-1;j<=r+1;j++)for(let i=c-1;i<=c+1;i++){
      const a=(i+.5)/n,b=(j+.5)/n
      if(a<l||a>l+w||b<t||b>t+h)return null
      const z=grid.data[j*n+i]
      if(!Number.isFinite(z)||z<=.3)return null
      samples.push(z)
    }
    samples.sort((a,b)=>a-b)
    if(samples[8]-samples[0]>.12)return null
    return Object.freeze(at(u,v,samples[4]))
  }
  const items=[0,offset].map((dx,i)=>{
    const pos=cameraPoint([shift+dx,shiftY,-depth],m)
    const z=-pos[2],[u,v]=screenPoint(pos,p),w=width*p[0]/(2*z),h=height*p[5]/(2*z)
    const box=[u-w/2,v-h/2,w,h]
    const xyz=measured(grid,{u,v,box})
    return {label:'storefront',xyz,z:-cameraPoint(xyz,m)[2],score:.92-.04*i,box,look:[3,1,2,3,4,5,6]}
  })
  return {grid,items,location,measured,rayDepth}
}

test('deep measured edges recover a broad facade centre from both score orders and camera directions',()=>{
  for(const offset of [-.23,.23])for(const [x,angle,shift,shiftY] of [[0,0,0,0],[-.25,5,-.2,.1],[.29,-4,.23,-.07]]){
    const {grid,items,measured,location}=fixture({x,angle,offset,shift,shiftY})
    for(const order of [items,[...items].reverse()]){
      const refined=facadePoint(grid,...order,measured)
      assert.ok(refined&&refined.combined&&refined.facade,JSON.stringify({offset,x,angle,shift,shiftY,order}))
      assert.ok(Object.isFrozen(refined.xyz)&&!('look' in refined))
      assert.ok(range(refined.xyz,location)<.085,JSON.stringify({order,location,xyz:refined.xyz}))
    }
  }
})

test('an unbounded plane or one unverified edge stays near a symmetric midpoint',()=>{
  for(const options of [{sides:false},{leftStep:false},{rightStep:false},{foreground:true}]){
    const {grid,items,location,measured}=fixture(options)
    const p=facadePoint(grid,...items,measured)
    if(options.foreground && !p)continue // nearer surface mixed into common crop
    assert.ok(p)
    assert.ok(range(p.xyz,[location[0]+.11,...location.slice(1)])<.025,p.xyz)
    const reversed=facadePoint(grid,items[1],items[0],measured)
    assert.ok(range(p.xyz,reversed.xyz)<1e-7)
  }
})

test('unsupported, contradictory, poorly intersecting and non-facade observations cannot refine',()=>{
  for(const mode of ['missing','curved','depthMismatch','badRead','narrow','nested','label','partial']){
    const f=fixture(mode==='narrow'?{width:1.1}:{})
    const {grid,items,measured}=f
    if(mode==='missing')grid.data.fill(0,0,grid.data.length)
    if(mode==='curved'){
      for(let i=0;i<grid.data.length;i++)grid.data[i]+=.12*Math.cos(i%48*.7)
    }
    if(mode==='depthMismatch')items[1].z+=.25
    if(mode==='nested')items[1].box[2]*=.6
    if(mode==='label')items[1].label='entrance'
    if(mode==='partial')items[1].box[0]=0
    assert.equal(facadePoint(grid,...items,mode==='badRead'?()=>null:measured),null,mode)
  }
})


test('live geometric replay retains one uncertain facade and requires independent clean observations',()=>{
  for(const offset of [-.22,.22]){
    const map=new SemanticMap()
    const frames=24,truth=[.1,.18,-3.5]
    for(let i=0;i<frames;i++){
      const f=fixture({offset,shift:truth[0],shiftY:truth[1],
        x:.38*Math.sin(i*.29),angle:-5*Math.sin(i*.45),y:.1*Math.cos(i*.3)})
      const {m,p}=f.grid,time=i*250
      const snap=snapshotDepth({time,worldFromCamera:m,projection:p},{
        width:192,height:144,getDepthInMeters:(u,v)=>f.rayDepth(u,v)+.008*Math.sin(13*u+31*v)
      })
      assert.ok(snap)
      let detections=f.items.map(({label,box,score},j)=>({label,box,score:i%2?.92-.04*j:.88+.04*j}))
      if(i===frames-2||i===frames-1)detections=detections.slice(0,1)
      if(i%2)detections.reverse()
      const updates=map.ingest(snap,detections,time+20)
      const pins=map.visible(time+20)
      if(!i){assert.equal(pins.length,0);continue}
      assert.ok(pins.length===1&&updates.length===1&&pins[0].number===25)
      assert.ok(range(pins[0].xyz,truth)<.10,JSON.stringify({i,offset,point:pins[0].xyz}))
      if(i<frames-2)assert.ok(pins[0].competing&&!pins[0].repeated)
      if(i===frames-2)assert.ok(!pins[0].competing&&!pins[0].repeated)
      if(i===frames-1)assert.ok(!pins[0].competing&&pins[0].repeated)
    }
  }
})
