// Prototype thresholds in fractions of the frame. Never compare per-image depth.
const minScore = .7
const border = .01
const jitter = .055

function inOverlap(p, dx, dy) {
  if (!p.manual && !(Number.isFinite(p.score) && p.score >= minScore && p.score <= 1)) return false
  if (!Array.isArray(p.box) || p.box.length !== 4 || !p.box.every(Number.isFinite)) return false
  const [x,y,w,h] = p.box
  // Require the entire box to be visible in both views, including after registration.
  return w > 0 && h > 0 && p.u >= x && p.u <= x+w && p.v >= y && p.v <= y+h &&
    x+Math.min(dx,0) >= border && y+Math.min(dy,0) >= border &&
    x+w+Math.max(dx,0) <= 1-border && y+h+Math.max(dy,0) <= 1-border
}

function compareLabel(old, current, simulation, dx, dy) {
  const before = old[0] ?? null
  const after = current[0] ?? null
  const change = type => ({type, name:(after ?? before).name, before, after})
  if (simulation) {
    if (old.length > 1 || current.length > 1 || (before && after && before.name !== after.name)) return
    if (!before) return change('appeared')
    if (!after) return change('unseen')
    const distance = Math.hypot(after.xyz[0]-before.xyz[0], after.xyz[2]-before.xyz[2])
    if (distance >= .75) return change('shifted')
    return
  }

  const distance = (a,b) => Math.hypot(b.u-a.u-dx,b.v-a.v-dy)
  if (old.length > 1 || current.length > 1) {
    // A repeated class has no reliable identity. Ignore reorderings/near duplicates.
    if (old.every(a => current.some(b => distance(a,b) < jitter)) &&
        current.every(b => old.some(a => distance(a,b) < jitter))) return
    // Do not draw a displacement vector between arbitrary instances of the class.
    return {...change('uncertain'), before:null, after:null}
  }
  if (!before) return change('appeared')
  if (!after) return change('unseen')
  const delta = distance(before,after)
  if (delta < jitter) return
  const areaRatio = (before.box[2]*before.box[3])/(after.box[2]*after.box[3])
  if (delta > .35 || areaRatio < .5 || areaRatio > 2 || before.layer === 2 || after.layer === 2) {
    return change('uncertain')
  }
  return change('shifted')
}

// Report observation differences only. "unseen" does not imply physical removal.
// Callers supply two independently captured frames and a verified old→new translation.
// For the scripted street, use the identity alignment and the shared XZ coordinate frame.
function* comparisonGroups(before, after, alignment) {
  if (alignment?.ok !== true || !Array.isArray(before) || !Array.isArray(after)) return
  const {dx,dy} = alignment
  if (![dx,dy].every(Number.isFinite) || Math.max(Math.abs(dx),Math.abs(dy)) > .25) return
  const tracked = p => p?.layer === 1 || p?.layer === 2
  const a = before.filter(tracked), b = after.filter(tracked)
  if (!a.length || !b.length) return
  const simulation = a[0].frame === 'sample'
  if (simulation ? dx !== 0 || dy !== 0 : a[0].frame === b[0].frame) return
  for (const points of [a,b]) {
    if (!points.every(p => p.frame && p.frame === points[0].frame && typeof p.name === 'string' &&
      p.name.trim() && (simulation
        ? p.frame === 'sample' && p.id && Array.isArray(p.xyz) && p.xyz.length === 3 && p.xyz.every(Number.isFinite)
        : p.frame !== 'sample' && Number.isFinite(p.u) && Number.isFinite(p.v)))) return
  }

  const key = p => simulation ? p.id : p.name
  for (const manual of [false,true]) {
    const left = a.filter(p => Boolean(p.manual) === manual)
    const right = b.filter(p => Boolean(p.manual) === manual)
    // An unrun detector or unmarked image is not negative evidence.
    if (!left.length || !right.length) continue
    const groups = []
    for (const id of [...new Set([...left,...right].map(key))].sort()) {
      const old = left.filter(p => key(p) === id), current = right.filter(p => key(p) === id)
      // Reject an entire label with a weak or cropped instance. Otherwise removing
      // the weak side alone can create false evidence of a new or missing object.
      if (!simulation && (!old.every(p => inOverlap(p,dx,dy)) ||
          !current.every(p => inOverlap(p,-dx,-dy)))) continue
      groups.push({old,current,simulation})
    }
    if (groups.some(g => g.old.length) && groups.some(g => g.current.length)) yield* groups
  }
}

export function compareObservations(before, after, alignment) {
  const events = [], landmarks = []
  let comparable = false
  for (const {old,current,simulation} of comparisonGroups(before,after,alignment)) {
    comparable = true
    const change = compareLabel(old,current,simulation,alignment.dx,alignment.dy)
    if (change) events.push(change)
    // Only an unambiguous, previously confirmed reference that still aligns can
    // relate a new mark to a saved stop. Never infer physical distance from this.
    if (!simulation && !change && old.length === 1 && current.length === 1 &&
        old[0].layer === 2 && old[0].id) {
      const scale = old[0].box[2]*old[0].box[3]/(current[0].box[2]*current[0].box[3])
      if (scale >= .5 && scale <= 2) landmarks.push({id:old[0].id,point:current[0]})
    }
  }
  for (const event of events) {
    const p = event.after
    if (p?.layer !== 1 || !['appeared','shifted'].includes(event.type)) continue
    const nearby = landmarks.filter(({point}) => Math.hypot(point.u-p.u,point.v-p.v) <= .15)
    if (nearby.length === 1) event.imageAnchorId = nearby[0].id
  }
  return {comparable,events}
}

export function compareObjects(before, after, alignment) {
  return compareObservations(before,after,alignment).events
}
