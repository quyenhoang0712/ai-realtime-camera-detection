import * as T from 'three'

type Painter = (ctx: CanvasRenderingContext2D, w: number, h: number) => void

export function texture(w: number, h: number, paint: Painter) {
  const canvas = document.createElement('canvas')
  canvas.width = w
  canvas.height = h
  paint(canvas.getContext('2d')!, w, h)
  const map = new T.CanvasTexture(canvas)
  map.colorSpace = T.SRGBColorSpace
  map.anisotropy = 4
  return map
}

export function seeded(seed: number) {
  return () => {
    seed = (seed * 1664525 + 1013904223) >>> 0
    return seed / 4294967296
  }
}

export function laptopScreen() {
  return texture(384, 240, (ctx, w, h) => {
    ctx.fillStyle = '#1e1915'
    ctx.fillRect(0, 0, w, h)
    ctx.fillStyle = '#29221c'
    ctx.fillRect(0, 0, w, 28)
    ctx.fillStyle = '#a68a64'
    ctx.font = '600 13px ui-monospace, Menlo, monospace'
    ctx.fillText('>_ dev_terminal // softlab', 16, 19)
    ctx.fillStyle = '#87947d'
    ctx.fillText('[ OK ] ssd_01 mounted (/datasets)', 18, 62)
    ctx.fillStyle = '#d8c3a5'
    ctx.fillText('usb-c -> main_monitor active', 18, 88)
    ctx.fillStyle = 'rgba(216, 195, 165, 0.16)'
    ctx.fillRect(18, 110, w - 36, 1)
    ctx.fillStyle = 'rgba(216, 195, 165, 0.35)'
    for (let i = 0; i < 4; i++) {
      ctx.fillRect(18, 128 + i * 20, 140 + ((i * 53) % 150), 7)
    }
  })
}

export function createClockTexture() {
  const canvas = document.createElement('canvas')
  canvas.width = 256
  canvas.height = 112
  const tex = new T.CanvasTexture(canvas)
  tex.colorSpace = T.SRGBColorSpace
  tex.anisotropy = 2

  const update = (use24h = true) => {
    const ctx = canvas.getContext('2d')!
    ctx.fillStyle = '#1b1612'
    ctx.fillRect(0, 0, 256, 112)
    ctx.strokeStyle = 'rgba(166, 138, 100, 0.35)'
    ctx.lineWidth = 3
    ctx.strokeRect(3, 3, 250, 106)

    const now = new Date()
    const timeStr = now.toLocaleTimeString('en-US', {
      hour: '2-digit',
      minute: '2-digit',
      hour12: !use24h,
    })

    // Split flip cards aesthetic
    ctx.fillStyle = '#28211b'
    ctx.fillRect(16, 18, 224, 76)
    ctx.fillStyle = 'rgba(24, 20, 17, 0.65)'
    ctx.fillRect(16, 55, 224, 2)

    ctx.fillStyle = '#f5f0e6'
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    ctx.font = '700 44px ui-monospace, Menlo, monospace'
    ctx.fillText(timeStr, 128, 57)
    tex.needsUpdate = true
  }

  update(true)
  return { texture: tex, update }
}

export function floorboards(rows = 12) {
  return texture(1024, 870, (ctx, w, h) => {
    const next = seeded(461)
    const rowHeight = h / rows
    const tones = ['#d7c2a4', '#decbb0', '#d2bc9c', '#e2d0b6', '#cfb898', '#dac6a9']
    for (let row = 0; row < rows; row++) {
      const y = row * rowHeight
      for (let col = -1; col < 4; col++) {
        const x = (col + ((row * .41) % 1)) * 436
        ctx.fillStyle = tones[Math.floor(next() * tones.length)]
        ctx.fillRect(x, y, 436, rowHeight)
        ctx.strokeStyle = 'rgba(89, 68, 56, 0.24)'
        ctx.lineWidth = 2
        ctx.strokeRect(x, y, 436, rowHeight)
        for (let i = 0; i < 18; i++) {
          const lx = x + next() * 386
          const ly = y + 4 + next() * (rowHeight - 8)
          const length = 5 + next() * 80
          ctx.beginPath()
          ctx.moveTo(lx, ly)
          ctx.bezierCurveTo(lx + length * .4, ly - 1.4, lx + length * .83, ly + 1.7, lx + length, ly)
          ctx.strokeStyle = next() > .4 ? 'rgba(89, 68, 56, 0.14)' : 'rgba(245, 240, 230, 0.28)'
          ctx.lineWidth = .7 + next()
          ctx.stroke()
        }
      }
    }
    const shade = ctx.createLinearGradient(0, 0, w * .34, h)
    shade.addColorStop(0, 'rgba(33, 28, 24, 0.22)')
    shade.addColorStop(.8, 'rgba(33, 28, 24, 0)')
    ctx.fillStyle = shade
    ctx.fillRect(0, 0, w, h)
  })
}

export function shadowMap() {
  return texture(128, 128, (ctx, w, h) => {
    const g = ctx.createRadialGradient(w / 2, h / 2, 1, w / 2, h / 2, w / 2)
    g.addColorStop(0, 'rgba(33, 28, 24, 0.56)')
    g.addColorStop(.45, 'rgba(54, 42, 34, 0.28)')
    g.addColorStop(1, 'rgba(54, 42, 34, 0)')
    ctx.fillStyle = g
    ctx.fillRect(0, 0, w, h)
  })
}

export function wallFinish(_left: boolean) {
  return wallPlasterTextures().map
}

export function wallPlasterTextures() {
  // Neutral grayscale micro-mineral plaster grain (tints cleanly with #B9AD9C without adding yellow dye).
  const albedo = texture(256, 256, (ctx, w, h) => {
    const next = seeded(917)
    ctx.fillStyle = '#faf9f7'
    ctx.fillRect(0, 0, w, h)

    // Ultra-soft seamless trowel mottling (wrapped across edges for clean tiling)
    for (let i = 0; i < 42; i++) {
      const cx = next() * w
      const cy = next() * h
      const r = 24 + next() * 54
      const v = next() > 0.5 ? 255 : 226
      const alpha = 0.025 + next() * 0.025
      for (const ox of [-w, 0, w]) {
        for (const oy of [-h, 0, h]) {
          const g = ctx.createRadialGradient(cx + ox, cy + oy, 0, cx + ox, cy + oy, r)
          g.addColorStop(0, `rgba(${v}, ${v}, ${v}, ${alpha})`)
          g.addColorStop(1, `rgba(${v}, ${v}, ${v}, 0)`)
          ctx.fillStyle = g
          ctx.fillRect(0, 0, w, h)
        }
      }
    }

    // Subtle limestone pore stipple
    for (let i = 0; i < 1600; i++) {
      const x = next() * w
      const y = next() * h
      const lum = next() > 0.45 ? 236 : 254
      ctx.fillStyle = `rgba(${lum}, ${lum}, ${lum}, ${0.04 + next() * 0.04})`
      ctx.fillRect(x, y, 1 + (next() > 0.7 ? 1 : 0), 1)
    }
  })
  albedo.wrapS = albedo.wrapT = T.RepeatWrapping
  albedo.repeat.set(0.45, 0.45)

  const bump = texture(256, 256, (ctx, w, h) => {
    const next = seeded(409)
    ctx.fillStyle = '#808080'
    ctx.fillRect(0, 0, w, h)

    for (let i = 0; i < 2200; i++) {
      const x = next() * w
      const y = next() * h
      const v = Math.round(118 + next() * 20)
      ctx.fillStyle = `rgb(${v}, ${v}, ${v})`
      ctx.fillRect(x, y, 1 + (next() > 0.6 ? 1 : 0), 1 + (next() > 0.7 ? 1 : 0))
    }
  })
  bump.colorSpace = T.NoColorSpace
  bump.wrapS = bump.wrapT = T.RepeatWrapping
  bump.repeat.set(0.45, 0.45)

  return { map: albedo, bumpMap: bump }
}

export function deskGrain() {
  return texture(768, 256, (ctx, w, h) => {
    const next = seeded(313)
    ctx.fillStyle = '#594438'
    ctx.fillRect(0, 0, w, h)
    for (let i = 0; i < 150; i++) {
      const x = next() * w
      const y = next() * h
      const len = 30 + next() * 280
      ctx.strokeStyle = i % 3 === 0 ? 'rgba(33, 28, 24, 0.28)' : 'rgba(166, 138, 100, 0.22)'
      ctx.lineWidth = .6 + next() * 1.2
      ctx.beginPath()
      ctx.moveTo(x, y)
      ctx.bezierCurveTo(x + len * .35, y - 3, x + len * .7, y + 3, x + len, y)
      ctx.stroke()
    }
  })
}
