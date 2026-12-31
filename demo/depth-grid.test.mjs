import assert from 'node:assert/strict'
import {test} from 'node:test'
import {DepthGrid} from './depth-grid.mjs'
import {testCamera,cameraPoint,screenPoint} from './motion.mjs'

const origin=testCamera()
const plane=(z=2,width=1,height=1)=>({width,height,getDepthInMeters(){return z}})
const add=(g,t,depth,camera=origin)=>g.integrate(t,camera.worldFromCamera,camera.projection,depth)
const near=(a,b)=>assert.ok(Math.hypot(...a.map((n,i)=>n-b[i]))<1e-5,a+' != '+b)

test('unprojects top-left normalized view coordinates with asymmetric axial depth',()=>{
  const grid=new DepthGrid()
  const camera=testCamera(), p=camera.projection
  p[0]=2;p[5]=4;p[8]=.25;p[9]=-.25
  const uv=[]
  const depth={
    width:2,height:2,rawValueToMeters:.001,
    get normDepthBufferFromNormView(){throw Error('the API already applies this transform')},
    getDepthInMeters(u,v){uv.push([u,v]);return u<.5 && v<.5?4:0}
  }
  assert.ok(add(grid,0,depth,camera))
  assert.deepEqual(uv,[[.25,.25],[.75,.25],[.25,.75],[.75,.75]])
  assert.deepEqual([...grid.surface(0)],[])
  assert.ok(add(grid,100,depth,camera))
  const [point]=grid.surface(100)
  near(point,[-.5,.25,-4])
  near(screenPoint(point,p),[.25,.25])
})

test('a world surface stays fixed across translation and a 90 degree phone turn',()=>{
  const grid=new DepthGrid()
  assert.ok(add(grid,0,plane(3)))
  const turned=testCamera({x:-2,forward:3,yaw:90})
  assert.ok(add(grid,100,plane(2),turned))
  const points=[...grid.surface(100)]
  assert.equal(points.length,1)
  near(points[0],[0,0,-3])
  near(cameraPoint(points[0],turned.worldFromCamera),[0,0,-2])
  assert.throws(()=>{points[0][1]=12},TypeError)
})

test('roll, pitch and independent sensor matrix copies preserve a stationary point',()=>{
  const grid=new DepthGrid(), target=[0,0,-3]
  assert.ok(add(grid,0,plane(3)))
  for(let i=1;i<=30;i++){
    const camera=testCamera({x:-i/50,y:i/40,yaw:i/2,pitch:-i/3,roll:3*i,aspect:1.5})
    const {worldFromCamera:m,projection:p}=camera
    const [x,y,z]=cameraPoint(target,m)
    // Pick an off-axis projection whose centre sample lands on the known target.
    p[8]=-p[0]*x/z
    p[9]=-p[5]*y/z
    const depth={...plane(-z),transform:{matrix:Float32Array.from(m)},projectionMatrix:Float32Array.from(p)}
    assert.ok(add(grid,i*100,depth,camera))
    depth.transform.matrix.fill(NaN)
    depth.projectionMatrix.fill(NaN)
    const points=[...grid.surface(i*100)]
    assert.equal(points.length,1)
    near(points[0],target)
  }
})

test('dense pixels and repeated timestamps cannot independently confirm a voxel',()=>{
  const grid=new DepthGrid(), camera=testCamera()
  camera.projection[0]=camera.projection[5]=100
  const depth=plane(2,320,240)
  assert.ok(add(grid,1,depth,camera))
  assert.equal(add(grid,1,depth,camera),false)
  assert.equal(add(grid,0,depth,camera),false)
  assert.deepEqual([...grid.surface(1)],[])
  assert.ok(add(grid,101,depth,camera))
  assert.equal([...grid.surface(101)].length,1)
  assert.equal([...grid.surface(2100)].length,1)
  assert.deepEqual([...grid.surface(2101)],[])
  assert.equal(add(grid,2100,depth,camera),false)
  assert.ok(add(grid,2101,depth,camera))
  assert.deepEqual([...grid.surface(2101)],[])
  grid.clear()
  assert.ok(add(grid,0,depth,camera))
  assert.deepEqual([...grid.surface(0)],[])
})

test('no invalid range, expired XRFrame or partial read confirms a surface',()=>{
  const grid=new DepthGrid()
  const all=plane(2,4,4)
  assert.ok(add(grid,0,all))
  for(const z of [0,-1,.29,5.001,NaN,Infinity,'2',null])
    assert.equal(add(grid,10,plane(z,4,4)),false)
  let calls=0
  const lost={...all,getDepthInMeters(){if(++calls===12)throw Error('inactive frame');return 2}}
  assert.equal(add(grid,100,lost),false)
  assert.equal(calls,12)
  assert.deepEqual([...grid.surface(100)],[])
  assert.ok(add(grid,2000,all))
  assert.deepEqual([...grid.surface(2000)],[])
  assert.ok(add(grid,2100,all))
  assert.equal([...grid.surface(2100)].length,16)
})

test('malformed poses, unsupported projections and divergent sensor geometry fail closed',()=>{
  const grid=new DepthGrid()
  const {worldFromCamera:m,projection:p}=origin
  for(const i of [0,2,3,6,9,10,11,14,15]){
    const bad=[...p]
    bad[i]=i===9?NaN:bad[i]===0?1:0
    assert.equal(grid.integrate(0,m,bad,plane()),false)
  }
  for(const bad of [null,[],m.map((n,i)=>i===0?-1:n),m.map((n,i)=>i===13?Infinity:n)])
    assert.equal(grid.integrate(0,bad,p,plane()),false)
  for(const depth of [null,{},plane(2,0),plane(2,1,.4),
    {...plane(),transform:{matrix:testCamera({x:.1}).worldFromCamera},projectionMatrix:p},
    {...plane(),transform:{matrix:m},projectionMatrix:testCamera({aspect:2}).projection},
    {...plane(),get transform(){throw Error('inactive')}}]){
    assert.equal(add(grid,0,depth),false)
  }
  for(const t of [-1,NaN,Infinity])assert.equal(add(grid,t,plane()),false)
  assert.deepEqual([...grid.surface(0)],[])
})

test('only 300 samples per pass, newest 384 confirmed points and bounded history',()=>{
  const grid=new DepthGrid()
  let calls=0
  const depth={width:640,height:480,getDepthInMeters(){calls++;return 4}}
  for(let i=0;i<40;i++){
    const view=testCamera({forward:Math.floor(i/2)*.25})
    assert.ok(add(grid,i*100,depth,view))
    assert.equal(calls,(i+1)*300)
    const visible=[...grid.surface(i*100)]
    if(i===1)assert.equal(visible.length,300)
    if(i>=3){
      assert.equal(visible.length,384)
      assert.ok(visible.every(([,,z])=>z<=-4-.25*(Math.floor((i-1)/2)-1)))
    }
  }
  assert.deepEqual([...grid.surface(5900)],[])
})
