import { angle, clamp, cross, dist, dot, lerp, longFingers, sub, type Hand, type Point } from './hands'

export const switches = [
  { id: 'tracking', key: 'H', label: 'Hand Tracking' },
  { id: 'skeleton', key: 'L', label: 'Hand Skeleton' },
  { id: 'heart', key: 'E', label: 'Heart' },
  { id: 'cube', key: 'G', label: 'Energy Cube' },
  { id: 'portal', key: 'P', label: 'Portal' },
] as const
export type Settings = Record<typeof switches[number]['id'], boolean>
export const defaults: Settings = { tracking: true, skeleton: true, heart: true, cube: true, portal: true }

export type Gesture =
  | { kind: 'cube'; at: Point; gap: number; scale: number; open: boolean; close: boolean }
  | { kind: 'heart' | 'heartPair'; at: Point; palm: number }
  | { kind: 'portal'; at: Point; index: Point; thumb: Point; openness: number }

function fingerHeart({ p, palm }: Hand) {
  const axis = sub(p[8], p[5]), thumb = sub(p[4], p[2])
  const length = dist(p[5], p[8]), bend = angle(p[5], p[6], p[7])
  const separation = dist(p[4], p[8]) / palm
  const reach = (dist(p[0], p[4]) - dist(p[0], p[5])) / palm
  if (length < .4 * palm || bend < 110 || angle(p[6], p[7], p[8]) < 125 || dist(p[0], p[8]) < 1.04 * palm
    || separation < .05 || separation > .71 || reach < .06) return false
  const other = [9,13,17].map(i => (dist(p[0], p[i+3]) - dist(p[0], p[i+1])) / palm)
  if (other.filter(v => v <= -.08).length < 2 || Math.max(...other) > .24) return false
  const det = cross(thumb, axis), offset = sub(p[5], p[2])
  if (Math.abs(det) > .015 * palm * palm) {
    const t = cross(offset, axis) / det, u = cross(offset, thumb) / det
    if (t >= .10 && t <= .98 && u >= .12 && u <= .91) return true
  }
  const projection = dot(sub(p[4], p[5]), axis) / (length * length)
  return projection >= .46 && projection <= 1.18 && reach >= .23 && bend >= 124
    && (separation >= .13 || (bend >= 150 && projection <= .94))
}

function heartPair(a: Hand, b: Hand) {
  const palm = (a.palm + b.palm) / 2
  if (Math.min(a.palm, b.palm) < .57 * Math.max(a.palm, b.palm)
    || Math.max(dist(a.p[4], b.p[4]), dist(a.p[8], b.p[8])) > .35 * palm) return null
  const bottom = lerp(a.p[4], b.p[4], .5), top = lerp(a.p[8], b.p[8], .5)
  const axis = sub(top, bottom), height = dist(top, bottom)
  if (height < .31 * palm || height > 1.70 * palm) return null
  const side = (p: Point) => cross(axis, sub(p, bottom)) / height
  if (side(a.p[0]) * side(b.p[0]) >= 0) return null
  for (const { p } of [a, b]) {
    const sign = Math.sign(side(p[0]))
    if (Math.abs(side(p[0])) < .55 * palm || Math.min(side(p[6]) * sign, side(p[2]) * sign) < .16 * palm
      || angle(p[5], p[6], p[7]) > 169) return null
  }
  return { kind: 'heartPair', at: top, palm } as const
}

function cubePose(a: Hand, b: Hand, alreadyActive: boolean): Gesture | null {
  const palm = (a.palm + b.palm) / 2
  if (Math.min(a.palm, b.palm) < .45 * Math.max(a.palm, b.palm)) return null
  const framing = (h: Hand) => longFingers.filter(i => dist(h.p[0], h.p[i+3]) > dist(h.p[0], h.p[i+1]) + .08 * h.palm).length >= 2
    || dist(h.p[4], h.p[8]) >= .42 * h.palm
  const gap = dist(a.center, b.center), dx = Math.abs(a.center.x - b.center.x)
  const spread = Math.max(.17, 1.10 * palm)
  const open = gap >= spread && dx >= .8 * spread
  if (!alreadyActive && (!framing(a) || !framing(b) || Math.abs(a.center.y - b.center.y) > Math.max(.36, 2.3 * palm)
    || !(open || (gap >= .055 && gap < spread)))) return null
  const threshold = Math.max(.125, .78 * palm)
  return { kind: 'cube', at: lerp(a.center, b.center, .5), gap, open, close: gap <= threshold || dx <= threshold * .78, scale: clamp(gap * .32, .045, .22) }
}

function portal({ p, palm, width }: Hand): Gesture | null {
  const reach = (i: number) => (dist(p[0], p[i+3]) - dist(p[0], p[i+1])) / palm
  if ([9,13,17].some(i => reach(i) > .14 || (angle(p[i], p[i+1], p[i+2]) >= 145 && reach(i) > .06))) return null
  const index = sub(p[8], p[5]), thumb = sub(p[4], p[2])
  const il = dist(p[8], p[5]), tl = dist(p[4], p[2])
  const base = dist(p[4], p[5]) / palm
  if (il < .30 * palm || tl < .22 * palm || reach(5) < .02 || angle(p[5], p[6], p[7]) < 115 || -index.y / il < .58
    || dist(p[4], p[17]) - dist(p[3], p[17]) <= .02 * width || base < .22) return null
  const degrees = Math.acos(clamp(dot(index, thumb) / (il * tl), -1, 1)) * 180 / Math.PI
  if (degrees > 130) return null
  const openness = clamp(.35 * clamp((dist(p[4],p[8])/palm - .45)/.5) + .45 * clamp((degrees-24)/58) + .20 * clamp((base-.25)/.42), .05, 1)
  const axis = { x: index.x/il, y: index.y/il }
  const sign = Math.sign(cross(index,thumb)) || 1
  const across = { x: -.84 * axis.y * sign + .16 * thumb.x/tl, y: .84 * axis.x * sign + .16 * thumb.y/tl }
  const norm = Math.hypot(across.x, across.y)
  across.x /= norm
  across.y /= norm
  const at = lerp(p[5], p[2], .42)
  at.x += .045 * palm * (axis.x + across.x)
  at.y += .045 * palm * (axis.y + across.y)
  const along = (v: Point, length: number) => ({ x: at.x + length*v.x, y: at.y + length*v.y })
  return { kind: 'portal', at, openness, index: along(axis, clamp(.95*dist(at,p[8]),.48*palm,1.18*palm)), thumb: along(across, clamp(.95*dist(at,p[4]),.44*palm,1.12*palm)) }
}

export function recognize(hands: Hand[], aspect: number, settings: Settings, cubeActive: boolean): Gesture | null {
  if (!settings.tracking) return null
  const usable = hands.filter(h => h.palm >= .035 && dist(h.p[0],h.p[9]) >= .02 &&
    [0,4,5,8,9,17].every(i => h.p[i].x >= -.05*aspect && h.p[i].x <= 1.05*aspect && h.p[i].y >= -.05 && h.p[i].y <= 1.05))
  if (usable.length === 2) {
    const pair = heartPair(usable[0], usable[1])
    if (pair) return settings.heart ? pair : null
  }
  const heart = usable.find(fingerHeart)
  if (heart && settings.heart) return { kind: 'heart', at: lerp(heart.p[4],heart.p[8],.5), palm: heart.palm }
  if (!heart && usable.length === 2 && settings.cube) {
    const cube = cubePose(usable[0], usable[1], cubeActive)
    if (cube) return cube
  }
  if (settings.portal) for (const hand of usable) {
    const shape = portal(hand)
    if (shape) return shape
  }
  return null
}
