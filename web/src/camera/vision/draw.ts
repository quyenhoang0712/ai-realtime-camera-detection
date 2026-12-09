import { clamp, type Hand, type Point } from './hands'
type Brush = CanvasRenderingContext2D
const tau = Math.PI * 2

export function path(ctx: Brush, points: Point[], close = true) {
  ctx.beginPath()
  ctx.moveTo(points[0].x, points[0].y)
  for (const p of points.slice(1)) ctx.lineTo(p.x, p.y)
  if (close) ctx.closePath()
}

export function glow(ctx: Brush, p: Point, radius: number, color: string) {
  const grad = ctx.createRadialGradient(p.x, p.y, 0, p.x, p.y, radius)
  grad.addColorStop(0, '#ffffff')
  grad.addColorStop(.14, color)
  grad.addColorStop(.45, color + '77')
  grad.addColorStop(1, color + '00')
  ctx.fillStyle = grad
  ctx.fillRect(p.x - radius, p.y - radius, 2 * radius, 2 * radius)
}

const chains = [[0, 1, 2, 3, 4], [0, 5, 6, 7, 8], [5, 9, 10, 11, 12], [9, 13, 14, 15, 16], [13, 17, 18, 19, 20], [17, 0]]
export function skeleton(ctx: Brush, hand: Hand, charge?: number) {
  const radius = clamp(hand.palm * .032, .0022, .008)
  const p = hand.p
  const alpha = ctx.globalAlpha
  const dim = charge !== undefined && charge >= .4
  ctx.save()
  if (dim) ctx.globalAlpha = alpha * .15
  ctx.lineJoin = ctx.lineCap = 'round'
  ctx.fillStyle = 'rgba(180, 188, 168, .12)'
  ctx.strokeStyle = 'rgba(180, 188, 168, .3)'
  ctx.lineWidth = radius * .3
  for (const [a, b] of [[1, 5], [5, 9], [9, 13], [13, 17]]) {
    path(ctx, [p[0], p[a], p[b]])
    ctx.fill()
    ctx.stroke()
  }
  // Batch the bones into a single path, including the subtle outer glow.
  ctx.beginPath()
  for (const [first, ...rest] of chains) {
    ctx.moveTo(p[first].x, p[first].y)
    for (const i of rest) ctx.lineTo(p[i].x, p[i].y)
  }
  ctx.strokeStyle = 'rgba(180, 188, 168, .21)'
  ctx.lineWidth = radius * 1.45
  ctx.stroke()
  ctx.strokeStyle = '#DCE3D3'
  ctx.lineWidth = radius * .55
  ctx.stroke()
  if (dim) {
    ctx.globalAlpha = alpha
    path(ctx, chains[1].map(i => p[i]), false)
    ctx.stroke()
  }
  for (const [i, point] of p.entries()) {
    ctx.globalAlpha = dim && (i < 5 || i > 8) ? alpha * .15 : alpha
    ctx.beginPath()
    ctx.arc(point.x, point.y, radius, 0, tau)
    ctx.strokeStyle = i === 8 ? '#FF5252' : '#B4BCA8'
    ctx.stroke()
    ctx.fillStyle = i === 8 ? '#FF5252' : '#EFF5E8'
    ctx.beginPath()
    ctx.arc(point.x, point.y, radius * .48, 0, tau)
    ctx.fill()
  }
  if (charge !== undefined) {
    ctx.globalAlpha = alpha
    const tip = p[8]
    glow(ctx, tip, radius * 4, '#FF5252')
    if (charge >= .2) {
      ctx.strokeStyle = 'rgba(255, 82, 82, .22)'
      ctx.lineWidth = radius * .6
      ctx.beginPath()
      ctx.arc(tip.x, tip.y, radius * 4.7, 0, tau)
      ctx.stroke()
      ctx.strokeStyle = '#FF5252'
      ctx.shadowColor = '#FF5252'
      ctx.shadowBlur = 3
      ctx.beginPath()
      ctx.arc(tip.x, tip.y, radius * 4.7, -Math.PI / 2, -Math.PI / 2 + tau * charge)
      ctx.stroke()
    }
  }
  ctx.restore()
}
