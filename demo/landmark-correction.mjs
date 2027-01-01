// Session-local translational drift estimate. All reference positions and
// histories are ephemeral, independent of saved memory-palace stops.
const distance=(a,b)=>Math.hypot(...a.map((v,i)=>v-b[i]))
const add=(a,b)=>a.map((v,i)=>v+b[i])
const subtract=(a,b)=>a.map((v,i)=>v-b[i])
const mean=rows=>[0,1,2].map(i=>rows.reduce((sum,row)=>sum+row[i],0)/rows.length)
const zero=()=>Object.freeze([0,0,0])
const separation=.8,age=20000,window=1500
const isRef=p=>p.label==='entrance'||p.label==='storefront'
const clean=p=>isRef(p)&&p.score>=.72&&!p.combined&&!p.duplicateStreet&&!p.visualMatch
const bothKinds=items=>new Set(items.map(a=>a.label)).size>=2
const diag=(offset,state,support,blocked=false)=>Object.freeze({offset,state,support,blocked})

// Labels inside one facade cannot form two votes.
function independent(points){
  return points.filter(p=>clean(p)&&!points.some(q=>q!==p&&isRef(q)&&distance(p.xyz,q.xyz)<separation))
}
export class LandmarkCorrection{
  #offset=zero()
  #status=diag(this.#offset,'collecting',0)
  #bank=[]
  #learning=[]
  #candidate=null
  #time=-Infinity

  get status(){return this.#status}
  clear(){
    this.#offset=zero()
    this.#status=diag(this.#offset,'collecting',0)
    this.#bank=[]
    this.#learning=[]
    this.#candidate=null
    this.#time=-Infinity
  }
  interrupt(){
    this.#candidate=null
    this.#learning=[]
    this.#status=diag(this.#offset,bothKinds(this.#bank)?'waiting':'collecting',0)
  }
  correctedPose(pose){
    if(!pose?.worldFromCamera||!this.#offset.some(Boolean))return pose
    const matrix=Array.from(pose.worldFromCamera)
    for(let i=0;i<3;i++)matrix[i+12]+=this.#offset[i]
    return {...pose,worldFromCamera:matrix}
  }

  #learn(points,time){
    const next=[]
    for(const p of points){
      if(this.#bank.some(a=>distance(a.xyz,p.xyz)<separation))continue
      const eligible=this.#learning.filter(a=>a.label===p.label&&time-a.last<=window&&
        a.samples.every(s=>distance(s.xyz,p.xyz)<=.06))
      const prev=eligible.length===1?eligible[0]:null
      const samples=[...(prev?.samples??[]),{xyz:p.xyz,time}].slice(-8)
      if(samples.length>=4&&time-samples[0].time>=750&&this.#bank.length<12){
        // Retain a measured position nearest the short-history mean.
        const center=mean(samples.map(s=>s.xyz))
        const xyz=samples.reduce((a,b)=>distance(a.xyz,center)<=distance(b.xyz,center)?a:b).xyz
        this.#bank.push({label:p.label,xyz,seen:time})
      }else next.push({label:p.label,samples,last:time})
    }
    this.#learning=next
  }

  // Input positions already include the previous correction. Hold means
  // a measurement conflicts and should not update any map object.
  update(points,time){
    if(time<=this.#time)return {hold:true,changed:false}
    if(time-this.#time>window)this.interrupt()
    this.#time=time
    this.#bank=this.#bank.filter(a=>time-a.seen<age)
    const current=independent(points)
    if(!bothKinds(this.#bank)){
      this.#learn(current,time)
      this.#status=diag(this.#offset,'collecting',0)
      return {hold:false,changed:false}
    }

    // Unique bidirectional pairing with a bounded same-class distance.
    const proposals=[]
    for(const a of this.#bank){
      const choices=current.filter(p=>a.label===p.label&&distance(a.xyz,p.xyz)<=.4)
      if(choices.length!==1)continue
      const p=choices[0]
      if(this.#bank.filter(b=>b.label===p.label&&distance(b.xyz,p.xyz)<=.4).length!==1)continue
      proposals.push({a,p,delta:subtract(a.xyz,p.xyz)})
    }
    const support=proposals.length
    const finish=(state,hold,changed=false)=>{
      this.#status=diag(this.#offset,state,support,hold)
      return {hold,changed}
    }
    const large=proposals.some(({delta})=>distance(delta,[0,0,0])>.075)
    if(support<2||!bothKinds(proposals.map(p=>p.a))){
      this.#candidate=null
      this.#learning=[]
      return finish('waiting',large)
    }

    const shifts=proposals.map(p=>p.delta),step=mean(shifts)
    // Rotation or scale error changes the separation of the reference
    // measurements. Check agreement of the displacement vectors.
    const consensus=shifts.every(a=>shifts.every(b=>distance(a,b)<=.028))
    const absolute=add(this.#offset,step)
    if(!consensus || distance(absolute,[0,0,0])>.600001 || distance(step,[0,0,0])>.35){
      this.#candidate=null
      this.#learning=[]
      return finish('conflict',true)
    }
    // Jitter must not constantly rebake a map.
    const magnitude=distance(step,[0,0,0])
    if(magnitude<.035){
      this.#candidate=null
      for(const {a} of proposals)a.seen=time
      this.#learn(current,time)
      return finish('corrected',false)
    }

    const matched=proposals.map(p=>p.a)
    const prior=this.#candidate
    this.#candidate={offset:absolute,time,refs:matched}
    this.#learning=[]
    // Two different captures and at least two of the same physical anchors.
    if(!prior||time-prior.time>window||distance(prior.offset,absolute)>.075||
       !bothKinds(matched.filter(a=>prior.refs.includes(a))))return finish('waiting',true)
    // A confirmed larger shift takes multiple bounded increments. Do not
    // publish new map positions until the remaining offset is small.
    const scale=Math.min(1,.15/magnitude)
    this.#offset=Object.freeze(add(this.#offset,step.map(n=>n*scale)))
    for(const {a} of proposals)a.seen=time
    return finish(scale<1?'waiting':'corrected',scale<1,true)
  }
}
