// Gravity-aligned rigid correction in the WebXR right-handed world frame.
// A positive angle is a rotation around +Y: +Z turns toward +X.
// The translation is in the destination (corrected) map frame.
export function yawPoint([x,y,z],yaw,offset=[0,0,0]){
  const c=Math.cos(yaw),s=Math.sin(yaw)
  return [c*x+s*z+offset[0],y+offset[1],-s*x+c*z+offset[2]]
}

export function inverseYawPoint(point,yaw,offset=[0,0,0]){
  return yawPoint(point.map((v,i)=>v-offset[i]),-yaw)
}

export function yawPose(matrix,yaw,offset=[0,0,0]){
  const result=Array.from(matrix)
  const c=Math.cos(yaw),s=Math.sin(yaw)
  // Premultiply every basis vector, then translate the camera origin.
  for(const i of [0,4,8,12]){
    result[i]=c*matrix[i]+s*matrix[i+2]
    result[i+2]=-s*matrix[i]+c*matrix[i+2]
  }
  for(let i=0;i<3;i++)result[12+i]+=offset[i]
  return result
}
