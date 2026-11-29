import { clamp, lerp, type Hand, type Point } from './hands'
type Brush = CanvasRenderingContext2D
const tau = Math.PI * 2

export function path(ctx: Brush, points: Point[], close = true) {
  ctx.beginPath()
  ctx.moveTo(points[0].x, points[0].y)
  for (const p of points.slice(1)) ctx.lineTo(p.x, p.y)
  if (close) ctx.closePath()
}

export function glow(ctx: Brush, p: Point, radius: number, color: string) {
  const grad = ctx.createRadialGradient(p.x,p.y,0,p.x,p.y,radius)
  grad.addColorStop(0, '#ffffff')
  grad.addColorStop(.14, color)
  grad.addColorStop(.45, color + '77')
  grad.addColorStop(1, color + '00')
  ctx.fillStyle = grad
  ctx.fillRect(p.x-radius,p.y-radius,2*radius,2*radius)
}

const chains = [[0,1,2,3,4],[0,5,6,7,8],[5,9,10,11,12],[9,13,14,15,16],[13,17,18,19,20],[17,0]]
export function skeleton(ctx: Brush, hand: Hand) {
  const color = hand.count === null ? '#d0c6dd' : hand.label === 'Left' ? '#61dcff' : '#77f2c5'
  ctx.lineJoin = ctx.lineCap = 'round'
  ctx.strokeStyle = color
  for (const chain of chains) {
    path(ctx,chain.map(i => hand.p[i]),false)
    ctx.lineWidth = .004
    ctx.stroke()
  }
  for (const p of hand.p) {
    ctx.fillStyle = '#fff'
    ctx.beginPath(); ctx.arc(p.x,p.y,.004,0,tau); ctx.fill()
    ctx.lineWidth = .0018; ctx.stroke()
  }
  const xs = hand.p.map(p => p.x), ys = hand.p.map(p => p.y)
  const left = Math.min(...xs)-.015, right = Math.max(...xs)+.015
  const top = Math.min(...ys)-.018, bottom = Math.max(...ys)+.018
  ctx.lineWidth = .002
  for (const [x,dx] of [[left,1],[right,-1]]) for (const [y,dy] of [[top,1],[bottom,-1]]) {
    path(ctx,[{x:x+dx*.022,y},{x,y},{x,y:y+dy*.022}],false); ctx.stroke()
  }
}

function glass(ctx: Brush, polygon: Point[], video: HTMLVideoElement) {
  // Clip the live image to the hologram before sampling its frosted interior.
  if (!video.videoHeight) return
  ctx.save()
  path(ctx, polygon)
  ctx.clip()
  ctx.globalAlpha *= .58
  ctx.filter = 'blur(3px)'
  ctx.drawImage(video,0,0,video.videoWidth/video.videoHeight,1)
  ctx.restore()
}

function beam(ctx: Brush, points: Point[], color: string, closed: boolean) {
  path(ctx,points,closed)
  ctx.lineJoin = ctx.lineCap = 'round'
  for (const [width, alpha] of [[.016,'30'],[.0074,'9a'],[.003,'ff']] as const) {
    ctx.lineWidth = width
    ctx.strokeStyle = color + alpha
    ctx.stroke()
  }
  ctx.lineWidth = .0011; ctx.strokeStyle = '#efffff'; ctx.stroke()
}

export function triangle(ctx: Brush, video: HTMLVideoElement, origin: Point, tip: Point, thumb: Point, opening: number, t: number) {
  const points = [origin,lerp(origin,tip,opening),lerp(origin,thumb,opening)]
  glow(ctx,origin,.025+.014*(1-opening),'#99b4ff')
  if (opening < .09) return
  glass(ctx, points, video)
  path(ctx,points)
  ctx.fillStyle = 'rgba(119,146,255,.17)'; ctx.fill()
  beam(ctx,[points[1],origin,points[2]],'#71eeff',false)
  if (opening > .4) beam(ctx,[points[1],points[2]],'#c397ff',false)
  for (let i = 0; i < 3; i++) {
    glow(ctx,points[i],.014,'#b7c8ff')
    const travel = (t*1.3 + i*.31) % 1
    glow(ctx,lerp(points[i],points[(i+1)%3],travel),.009,'#87eeff')
  }
}

const faces = [[0,1,3,2],[4,5,7,6],[0,1,5,4],[2,3,7,6],[0,2,6,4],[1,3,7,5]]
const edges = [[0,1],[1,3],[3,2],[2,0],[4,5],[5,7],[7,6],[6,4],[0,4],[1,5],[2,6],[3,7]]
export function cube(ctx: Brush, video: HTMLVideoElement, at: Point, radius: number, age: number) {
  const pitch = (.35 + age * Math.PI / 15), yaw = (.56 + age*Math.PI/9)
  const points = Array.from({length:8},(_,i) => {
    const x = i&1 ? 1 : -1, y = i&2 ? 1 : -1, z = i&4 ? 1 : -1
    const yy = y*Math.cos(pitch) - z*Math.sin(pitch), zz = y*Math.sin(pitch) + z*Math.cos(pitch)
    const depth = -x*Math.sin(yaw) + zz*Math.cos(yaw)
    const perspective = 4.2 / (4.2-depth)
    return { x: at.x + (x*Math.cos(yaw)+zz*Math.sin(yaw))*radius*perspective, y: at.y+yy*radius*perspective, z: depth }
  })
  const sorted = faces.map(f => ({ polygon:f.map(i => points[i]), depth:f.reduce((z,i)=>z+points[i].z,0)/4 })).sort((a,b)=>a.depth-b.depth)
  // All faces in a single clipping path keep blur to one video sample per frame.
  if (video.videoHeight) {
    ctx.save(); ctx.beginPath()
    for (const {polygon} of sorted.slice(3)) {
      ctx.moveTo(polygon[0].x,polygon[0].y)
      for (const p of polygon.slice(1)) ctx.lineTo(p.x,p.y)
      ctx.closePath()
    }
    ctx.clip(); ctx.filter='blur(3px)'; ctx.globalAlpha *= .50
    ctx.drawImage(video,0,0,video.videoWidth/video.videoHeight,1); ctx.restore()
  }
  for (const { polygon,depth } of sorted) {
    path(ctx,polygon)
    ctx.fillStyle = depth > 0 ? 'rgba(111,186,255,.17)' : 'rgba(150,105,255,.12)'
    ctx.fill()
  }
  for (const [i,j] of edges) beam(ctx,[points[i],points[j]],points[i].z+points[j].z>0?'#84f5ff':'#af94fc',false)
  points.forEach(p=>glow(ctx,p,.011,'#b5edff'))
}

export function burst(ctx: Brush, at: Point, progress: number, radius: number) {
  ctx.save()
  ctx.globalAlpha *= 1-clamp(progress)
  const r = (.12 + Math.sqrt(progress)*1.7)*radius
  ctx.strokeStyle = '#afefff'; ctx.lineWidth = .002 + .004*(1-progress)
  ctx.beginPath(); ctx.arc(at.x,at.y,r,0,tau); ctx.stroke()
  glow(ctx,at,.012 + radius*(1-progress)*.7,'#b18eff')
  for (let i=0;i<18;i++) {
    const a=i*2.39996, d=r*(.57+.43*Math.abs(Math.cos(i*1.71)))
    glow(ctx,{x:at.x+d*Math.cos(a),y:at.y+d*Math.sin(a)},.008,'#97eaff')
  }
  ctx.restore()
}
