import {test} from 'node:test'
import assert from 'node:assert/strict'
import {SemanticMap,snapshotDepth} from './semantic-map.mjs'
import {testCamera} from './motion.mjs'
const depth={width:192,height:144,getDepthInMeters:()=>3}
test('IMU evidence is frozen with capture; stale or invalid supplied samples fail closed',()=>{
  const map=new SemanticMap()
  const sample=(time,imu)=>snapshotDepth({time,...testCamera(),imu},depth)
  const original={time:250,sensorTime:245,up:[0,1,0]}
  const token=sample(250,original)
  original.up.splice(0,3,1,0,0)
  original.time=999
  map.ingest(token,[],250)
  assert.equal(map.correction.fusion,'imu')
  for(const [time,imu] of [[500,{time:499,up:[0,1,0]}],
      [750,{time:750,sensorTime:649,up:[0,1,0]}],
      [1000,{time:1000,sensorTime:1001,up:[0,1,0]}],
      [1250,{time:1250,up:[0,0,0]}]]){
    map.ingest(sample(time,imu),[],time)
    assert.equal(map.correction.fusion,'imu-conflict')
    assert.equal(map.correction.blocked,true)
  }
  map.ingest(sample(1500,null),[],1500)
  assert.equal(map.correction.fusion,'visual')
})
