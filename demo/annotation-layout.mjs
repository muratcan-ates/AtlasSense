// Place each number against one edge of its own box. Prefer free space
// outside the target, especially when a badge is wider than the cone.
function overlap([x,y,w,h],[a,b,s,t]){
  return Math.max(0,Math.min(x+w,a+s)-Math.max(x,a))*
         Math.max(0,Math.min(y+h,b+t)-Math.max(y,b))
}

export function numberLayout(boxes,w,h,bw,bh){
  const pixels=boxes.map(([x,y,dx,dy])=>[x*w,y*h,dx*w,dy*h])
  const labels=[]
  for(const box of pixels){
    const [x,y,s,t]=box
    const cx=x+(s-bw)/2,cy=y+(t-bh)/2
    const options=[[cx,y-bh],[cx,y+t],[x+s,cy],[x-bw,cy],[x,y-bh],[x+s-bw,y-bh],[x,y]]
    let best,lowest=Infinity
    for(const [u,v] of options){
      const a=Math.max(0,Math.min(w-bw,u)),b=Math.max(0,Math.min(h-bh,v))
      const candidate=[a,b,bw,bh]
      let cost=8*overlap(candidate,box)
      for(const target of pixels)cost+=overlap(candidate,target)
      for(const other of labels)cost+=6*overlap(candidate,other)
      if(cost<lowest){best=candidate;lowest=cost}
      if(!cost)break
    }
    labels.push(best)
  }
  return labels
}
