// This pass owns the session's private WebGL 1 context between transparent
// clears. Never attach, modify, delete or keep the browser-owned XR texture.
// Raw Camera Access §4 guarantees the current view's pose and viewing frustum.
// Camera UV and readPixels both start at bottom left, ImageData at top left.
// Invert just once, while drawing into a separate, bounded RGBA framebuffer.
const vertexSource=`
  attribute vec2 position;
  varying mediump vec2 uv;
  void main(){
    gl_Position=vec4(position,0.,1.);
    uv=vec2(.5+.5*position.x,.5-.5*position.y);
  }`
const fragmentSource=`
  precision mediump float;
  varying mediump vec2 uv;
  uniform sampler2D rgb;
  void main(){gl_FragColor=vec4(texture2D(rgb,uv).rgb,1.);}`

function check(value){
  if(!value)throw new Error('Kamera görüntüsü okunamadı.')
  return value
}

function program(gl){
  const result=check(gl.createProgram())
  try{
    for(const [type,source] of [[gl.VERTEX_SHADER,vertexSource],[gl.FRAGMENT_SHADER,fragmentSource]]){
      const shader=check(gl.createShader(type))
      try{
        gl.shaderSource(shader,source)
        gl.compileShader(shader)
        check(gl.getShaderParameter(shader,gl.COMPILE_STATUS))
        gl.attachShader(result,shader)
      }finally{gl.deleteShader(shader)}
    }
    gl.bindAttribLocation(result,0,'position')
    gl.linkProgram(result)
    check(gl.getProgramParameter(result,gl.LINK_STATUS))
    return result
  }catch(error){
    gl.deleteProgram(result)
    throw error
  }
}

export function cameraReader(session,gl){
  const binding=new XRWebGLBinding(session,gl)
  const output=document.createElement('canvas')
  const context=check(output.getContext('2d',{willReadFrequently:true}))
  let shader,buffer,texture,framebuffer,image,pixels,closed=false

  function allocate(){
    shader=program(gl)
    buffer=check(gl.createBuffer())
    gl.bindBuffer(gl.ARRAY_BUFFER,buffer)
    gl.bufferData(gl.ARRAY_BUFFER,new Float32Array([-1,-1, 3,-1, -1,3]),gl.STATIC_DRAW)
    framebuffer=check(gl.createFramebuffer())
    texture=check(gl.createTexture())
    gl.bindTexture(gl.TEXTURE_2D,texture)
    gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.NEAREST)
    gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_S,gl.CLAMP_TO_EDGE)
    gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_T,gl.CLAMP_TO_EDGE)
    gl.useProgram(shader)
    gl.uniform1i(check(gl.getUniformLocation(shader,'rgb')),0)
  }

  function resize(width,height){
    pixels?.fill(0)
    output.width=width
    output.height=height
    image=context.createImageData(width,height)
    pixels=new Uint8Array(image.data.buffer,image.data.byteOffset,image.data.byteLength)
    gl.bindTexture(gl.TEXTURE_2D,texture)
    gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,width,height,0,gl.RGBA,gl.UNSIGNED_BYTE,null)
    gl.framebufferTexture2D(gl.FRAMEBUFFER,gl.COLOR_ATTACHMENT0,gl.TEXTURE_2D,texture,0)
    check(gl.checkFramebufferStatus(gl.FRAMEBUFFER)===gl.FRAMEBUFFER_COMPLETE)
  }

  function read(view,xrFramebuffer){
    if(closed)return null
    // A failed read must never deliver the previous image under a new pose.
    if(image)context.clearRect(0,0,output.width,output.height)
    const camera=view.camera
    if(!camera || ![camera.width,camera.height].every(n=>Number.isInteger(n) && n>0))return null
    const scale=Math.min(1,640/Math.max(camera.width,camera.height))
    const w=Math.round(camera.width*scale), h=Math.round(camera.height*scale)
    if(!w || !h)return null
    const source=binding.getCameraImage(camera)
    if(!source)return null
    let ready=false
    try{
      if(!shader)allocate()
      gl.bindFramebuffer(gl.FRAMEBUFFER,framebuffer)
      if(!image || w!==output.width || h!==output.height)resize(w,h)
      ready=true
      gl.viewport(0,0,w,h)
      gl.useProgram(shader)
      gl.bindBuffer(gl.ARRAY_BUFFER,buffer)
      gl.enableVertexAttribArray(0)
      gl.vertexAttribPointer(0,2,gl.FLOAT,false,0,0)
      gl.bindTexture(gl.TEXTURE_2D,source)
      gl.drawArrays(gl.TRIANGLES,0,3)
      gl.readPixels(0,0,w,h,gl.RGBA,gl.UNSIGNED_BYTE,pixels)
      check(gl.getError()===gl.NO_ERROR)
      // Unsupported/incomplete external textures can sample as opaque black.
      for(let n=0;n<pixels.length;n+=4){
        if(pixels[n] || pixels[n+1] || pixels[n+2]){
          context.putImageData(image,0,0)
          return output
        }
      }
      return null
    }finally{
      pixels?.fill(0)
      gl.bindTexture(gl.TEXTURE_2D,null)
      if(ready)gl.clear(gl.COLOR_BUFFER_BIT)
      gl.disableVertexAttribArray(0)
      gl.bindBuffer(gl.ARRAY_BUFFER,null)
      gl.useProgram(null)
      gl.bindFramebuffer(gl.FRAMEBUFFER,xrFramebuffer)
      gl.viewport(0,0,gl.drawingBufferWidth,gl.drawingBufferHeight)
    }
  }

  function dispose(){
    if(closed)return
    closed=true
    output.width=output.height=1
    pixels?.fill(0)
    if(texture)gl.deleteTexture(texture)
    if(framebuffer)gl.deleteFramebuffer(framebuffer)
    if(buffer)gl.deleteBuffer(buffer)
    if(shader)gl.deleteProgram(shader)
  }
  return {read,dispose}
}
