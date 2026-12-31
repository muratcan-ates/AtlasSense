import {compareObjects} from './differences.mjs'

// +x right, +y up, +z forward. Camera captures use relative units, never metres.
export const tiers = ['Anlık', 'Değişken', 'Sabit']
const live = new Set(['person','bird','cat','dog','sheep','cow','horse','bear','elephant','giraffe','zebra'])
const structures = new Set(['traffic light','fire hydrant','stop sign','door','building','entrance','storefront','stairs','corner','bridge','bench','parking meter'])
const dictionary = {
  person:'Yaya', bicycle:'Bisiklet', car:'Otomobil', motorcycle:'Motosiklet', bus:'Otobüs', train:'Tren',
  truck:'Kamyon', 'traffic light':'Trafik ışığı', 'fire hydrant':'Yangın musluğu', 'stop sign':'Dur levhası',
  'parking meter':'Parkmetre', bench:'Bank', bird:'Kuş', cat:'Kedi', dog:'Köpek', horse:'At', chair:'Sandalye',
  remote:'Kumanda', bed:'Yatak', airplane:'Uçak', boat:'Tekne', cow:'İnek', sheep:'Koyun',
  bear:'Ayı', elephant:'Fil', zebra:'Zebra', giraffe:'Zürafa', skis:'Kayak', snowboard:'Kar tahtası',
  handbag:'El çantası', tie:'Kravat', frisbee:'Frizbi', 'sports ball':'Top', kite:'Uçurtma',
  'baseball bat':'Beyzbol sopası', 'baseball glove':'Beyzbol eldiveni', skateboard:'Kaykay',
  surfboard:'Sörf tahtası', 'tennis racket':'Tenis raketi', 'wine glass':'Kadeh', fork:'Çatal',
  knife:'Bıçak', spoon:'Kaşık', bowl:'Kâse', banana:'Muz', apple:'Elma', sandwich:'Sandviç',
  orange:'Portakal', broccoli:'Brokoli', carrot:'Havuç', 'hot dog':'Sosisli', pizza:'Pizza', donut:'Donut',
  cake:'Pasta', toilet:'Tuvalet', mouse:'Fare', keyboard:'Klavye', microwave:'Mikrodalga', oven:'Fırın',
  toaster:'Kızartma makinesi', sink:'Lavabo', refrigerator:'Buzdolabı', clock:'Saat', vase:'Vazo',
  scissors:'Makas', 'teddy bear':'Oyuncak ayı', 'hair drier':'Saç kurutma makinesi', toothbrush:'Diş fırçası',
  couch:'Kanepe', backpack:'Sırt çantası', suitcase:'Valiz', umbrella:'Şemsiye', book:'Kitap',
  bottle:'Şişe', 'potted plant':'Saksı', 'cell phone':'Telefon', cup:'Bardak', table:'Masa', 'dining table':'Masa',
  tv:'Televizyon', laptop:'Bilgisayar', 'traffic cone':'Koni', barrier:'Bariyer', 'trash can':'Çöp kutusu', door:'Kapı',
  storefront:'Mağaza cephesi', corner:'Bina köşesi', stairs:'Merdiven', entrance:'Giriş', building:'Bina', bridge:'Köprü'
}
export function classify(label, moving = false, confirmed = false) {
  if (moving || live.has(label)) return 0
  return confirmed && structures.has(label) ? 2 : 1
}
export function location([x,y,z], yaw = 0) {
  const theta = yaw*Math.PI/180
  const right = x*Math.cos(theta)-z*Math.sin(theta)
  const front = z*Math.cos(theta)+x*Math.sin(theta)
  const angle = Math.atan2(right,front)
  const horizontal = Math.hypot(x,z)
  const elevation = Math.atan2(y,horizontal)*180/Math.PI
  return { right, front, angle, horizontal, elevation, distance:Math.hypot(horizontal,y),
    clock:(Math.round(angle*6/Math.PI)+12)%12 || 12 }
}

// Relative inverse depth is normalized independently per image. Use a bounded
// visualization radius and an assumed focal length. Do not fuse different frames.
export function fromDetection(det, frame, index, aspect) {
  const {label,score,box,depth} = det
  if (!Number.isFinite(score) || score<0.5 || score>1 || typeof label!=='string' ||
      !Array.isArray(box) || box.length!==4 || !box.every(Number.isFinite) ||
      !Number.isFinite(aspect) || aspect<=0) return null
  const [x,y,w,h] = box
  if (x<0 || y<0 || w<=0 || h<=0 || x+w>1.001 || y+h>1.001) return null
  const u=x+w/2, v=y+h/2
  const z = Number.isFinite(depth) && depth>=0 && depth<=1 ? 1-0.84*depth : null
  const xyz = z===null ? null : [(u-.5)*1.3*z,(.5-v)*1.3*z/aspect,z]
  return {id:frame+'-'+index, name:dictionary[label]||label, layer:classify(label), candidate:structures.has(label),
    box, score, xyz, frame, relative:true, u, v}
}

export function sample(step=0, coneZ=2) {
  const points = [
    ['visitor','Yaya',0,[-2.6,0,1.5]],
    ['cone','Koni',1,[1,-1,coneZ]],
    ['arch','Çarşı girişi',2,[-1.2,.35,5.15]],
    ['corner','Bina köşesi',2,[4.6,0,1.45]],
    ['stairs','Merdiven',2,[-3.25,-1,-2.95]],
    ['bin','Çöp kutusu',1,[2.1,-.8,-2.45]]
  ]
  if (step===1) {
    points[0][3]=[.25,0,3.25]
    points[5][3]=[.6,-.8,-2.35]
  }
  if (step===2) {
    points.shift()
    points[4][3]=[.6,-.8,-2.35]
    points.push(['barrier','Bariyer',1,[-1.1,-.4,4.2]])
  }
  const labels=['visitor','cone','arch','corner','stairs','bin','barrier']
  return points.map(([id,name,layer,xyz])=>({id,name,layer,xyz,number:labels.indexOf(id)+1,frame:'sample',relative:false}))
}

// A simulation only. This is never called with independently captured photos.
export function changes(previous, next) {
  if(previous[0]?.frame!=='sample' || next[0]?.frame!=='sample')return []
  return compareObjects(previous,next,{ok:true,dx:0,dy:0})
    .filter(event=>event.after?.layer===1)
    .map(event=>event.name+(event.type==='appeared'?' eklendi.':' yer değiştirdi.'))
}

export function remember(list, point, name, memo) {
  if (point.layer!==2 || !name.trim() || list.some(p=>p.id===point.id) || list.length>=40) return false
  // Rehearsal connects named cues, never coordinates from different camera frames.
  list.push({id:point.id, name:name.trim().slice(0,64), memo:memo.trim().slice(0,160),
    layer:2, relative:point.relative})
  return true
}
export function restore(raw) {
  try {
    const parsed=JSON.parse(raw)
    if (parsed?.version!==1 || !Array.isArray(parsed.loci) || parsed.loci.length>40) return []
    const seen=new Set()
    for(const p of parsed.loci) {
      if(p?.layer!==2 || !['id','name','memo'].every(key=>typeof p[key]==='string') ||
        !p.name.trim() || !p.id || p.name.length>64 || p.memo.length>160 ||
        typeof p.relative!=='boolean' || seen.has(p.id) ||
        Object.keys(p).some(k=>!['id','name','memo','layer','relative'].includes(k))) return []
      seen.add(p.id)
    }
    return parsed.loci
  } catch { return [] }
}

// Move only the number label if targets collide. The small dot stays at the measured point.
// All measurements are in the radar's 380 x 380 viewBox.
export function placeLabel(x,y,occupied,diameter) {
  const fits=(a,b)=>Math.hypot(a,b)<166 &&
    Math.hypot(a,b)>diameter*.52+12 &&
    occupied.every(([u,v])=>Math.max(Math.abs(a-u),Math.abs(b-v))>=diameter)
  const start=Math.atan2(y,x)
  for(let offset=0;offset<=144;offset+=8){
    const count=offset===0?1:20
    for(let i=0;i<count;i++){
      const angle=start+i*Math.PI*2/count
      const a=x+offset*Math.cos(angle), b=y+offset*Math.sin(angle)
      if(fits(a,b)) { occupied.push([a,b]);return [a,b] }
    }
  }
  return null
}
