// Small translations only. This compares picture coordinates, never world positions.
// The returned pixels are still a low resolution image. Keep them in memory only.
const LIMIT = 192
const R = 5
const AREA = (2 * R + 1) ** 2
const bytes = data => data instanceof Uint8Array || data instanceof Uint8ClampedArray

export function createFrame(image) {
  const {data, width:w, height:h} = image ?? {}
  if (!bytes(data) || !Number.isInteger(w) || !Number.isInteger(h) ||
      w <= 0 || h <= 0 || data.length !== w*h*4) return null
  const scale = Math.min(1, LIMIT / Math.max(w,h))
  const width = Math.round(w*scale), height = Math.round(h*scale)
  if (Math.min(width,height) < 64) return null

  // Average each source cell instead of keeping a single, potentially aliased pixel.
  const gray = new Uint8Array(width*height)
  for (let y=0; y<height; y++) {
    const top = Math.floor(y*h/height), bottom = Math.floor((y+1)*h/height)
    for (let x=0; x<width; x++) {
      const left = Math.floor(x*w/width), right = Math.floor((x+1)*w/width)
      let sum = 0
      for (let v=top; v<bottom; v++) {
        for (let i=(v*w+left)*4; i<(v*w+right)*4; i+=4) {
          sum += (77*data[i] + 150*data[i+1] + 29*data[i+2]) * data[i+3]
        }
      }
      gray[y*width+x] = Math.round(sum / (256*255*(right-left)*(bottom-top)))
    }
  }
  return {data:gray, width, height}
}

function valid(frame) {
  return frame && bytes(frame.data) &&
    [frame.width,frame.height].every(v=>Number.isInteger(v) && v>=64 && v<=LIMIT) &&
    frame.data.length === frame.width * frame.height
}

// Pick one corner in each cell. A long edge alone cannot constrain both axes.
function corner(data,w,cx,cy,rx,ry) {
  let best = 0, point
  for (let y=cy-ry; y<=cy+ry; y+=3) {
    for (let x=cx-rx; x<=cx+rx; x+=3) {
      let xx=0, xy=0, yy=0
      for (let v=y-3; v<=y+3; v++) {
        for (let i=v*w+x-3; i<=v*w+x+3; i++) {
          const a=data[i+1]-data[i-1], b=data[i+w]-data[i-w]
          xx+=a*a; xy+=a*b; yy+=b*b
        }
      }
      const strength=(xx*yy-xy*xy)/(xx+yy+1)
      if (strength>best) { best=strength; point={x,y} }
    }
  }
  return best > 49*25 ? point : null
}

// Zero-mean normalized correlation tolerates a brightness/contrast shift.
function match(before,after,w,h,{x,y}) {
  const dx = Math.ceil(.12*w), dy = Math.ceil(.12*h)
  const left = Math.max(-dx,R-x), right = Math.min(dx,w-R-1-x)
  const top = Math.max(-dy,R-y), bottom = Math.min(dy,h-R-1-y)
  const scores = new Float32Array((right-left+1)*(bottom-top+1))
  let aa=0, a=0
  for(let v=y-R; v<=y+R; v++){
    for(let i=v*w+x-R; i<=v*w+x+R; i++){
      a+=before[i]; aa+=before[i]*before[i]
    }
  }
  const variance=AREA*aa-a*a
  if(variance < 36*AREA*AREA) return null
  let peak=-1, sx=0, sy=0, index=0
  for(let j=top; j<=bottom; j++){
    for(let k=left; k<=right; k++){
      const offset=j*w+k
      let b=0, bb=0, ab=0
      for(let v=y-R; v<=y+R; v++){
        for(let i=v*w+x-R; i<=v*w+x+R; i++){
          const value=after[i+offset]
          b+=value; bb+=value*value; ab+=before[i]*value
        }
      }
      const other=AREA*bb-b*b
      const score=other<36*AREA*AREA ? 0 : (AREA*ab-a*b)/Math.sqrt(variance*other)
      scores[index++]=score
      if(score>peak){peak=score; sx=k; sy=j}
    }
  }
  if(peak<.82)return null
  // Reject repeated patterns, but ignore neighbours of the same local peak.
  index=0
  for(let j=top; j<=bottom; j++){
    for(let k=left; k<=right; k++){
      if(scores[index++]>peak-.055 && (Math.abs(j-sy)>2 || Math.abs(k-sx)>2))return null
    }
  }
  return {x,y,sx,sy}
}

function median(values){
  values.sort((a,b)=>a-b)
  return (values[Math.floor(values.length/2)]+values[Math.floor((values.length-1)/2)])/2
}

const failure = (reason,matches=0) => ({ok:false,reason,dx:0,dy:0,matches})

// Current image (u,v) = previous image (u+dx,v+dy), with the origin at top left.
export function registerFrames(before,after){
  if(!valid(before) || !valid(after) ||
     before.width!==after.width || before.height!==after.height)return failure('format')
  const {width:w,height:h}=before
  const tiles=5, cw=w/tiles, ch=h/tiles
  const rx=Math.floor((cw-2*R)/3), ry=Math.floor((ch-2*R)/3)
  const pairs=[]
  let textured=0
  for(let j=0;j<tiles;j++)for(let i=0;i<tiles;i++){
    const point=corner(before.data,w,Math.floor((i+.5)*cw),Math.floor((j+.5)*ch),rx,ry)
    if(!point)continue
    textured++
    const pair=match(before.data,after.data,w,h,point)
    if(pair)pairs.push(pair)
  }
  if(textured<7)return failure('texture')
  if(pairs.length<7)return failure('ambiguous',pairs.length)
  const dx=median(pairs.map(p=>p.sx)),dy=median(pairs.map(p=>p.sy))
  const agreed=pairs.filter(p=>Math.hypot(p.sx-dx,p.sy-dy)<=1.5)
  const count=agreed.length
  const quarters=new Set(agreed.map(p=>2*Number(p.x>=w/2)+Number(p.y>=h/2)))
  const spread=list=>Math.max(...list)-Math.min(...list)
  if(count<7 || count<.72*pairs.length || count<.45*textured ||
     quarters.size<3 || spread(agreed.map(p=>p.x))<.4*w || spread(agreed.map(p=>p.y))<.4*h){
    return failure('inconsistent',count)
  }
  if(Math.abs(dx)>.08*w || Math.abs(dy)>.08*h)return failure('shift',count)
  return {ok:true, reason:'ok', dx:dx/w, dy:dy/h, matches:count}
}
