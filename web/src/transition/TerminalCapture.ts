export interface CapturedTerminal {
  canvas: HTMLCanvasElement
  rect: { left: number; top: number; width: number; height: number }
  cols: number
  rows: number
  sideColors: Float32Array
}

function parseColor(value: string, fallback = '#211C18'): string {
  if (!value || value === 'rgba(0, 0, 0, 0)' || value === 'transparent') return fallback
  return value
}

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
) {
  const radius = Math.max(0, Math.min(r, w / 2, h / 2))
  ctx.beginPath()
  ctx.roundRect(x, y, w, h, radius)
}

function isElementVisible(el: Element, stopAt: Element): boolean {
  let cur: Element | null = el
  while (cur && cur !== stopAt) {
    const style = window.getComputedStyle(cur)
    if (style.display === 'none' || style.visibility === 'hidden' || Number(style.opacity) === 0) {
      return false
    }
    cur = cur.parentElement
  }
  return true
}

/**
 * Rasterizes the live `.terminal-window` DOM onto an offscreen Canvas with exact
 * layout coordinates, typography, colors, borders, ASCII logo, error flood logs,
 * prompt input, and footer controls—avoiding SVG foreignObject taint/font issues.
 */
export function captureTerminalWindow(
  terminalEl: HTMLElement,
  cols: number,
  rows: number,
  scale = 1.5,
): CapturedTerminal {
  const winRect = terminalEl.getBoundingClientRect()
  const width = Math.max(1, Math.round(winRect.width))
  const height = Math.max(1, Math.round(winRect.height))

  const canvas = document.createElement('canvas')
  canvas.width = Math.max(1, Math.round(width * scale))
  canvas.height = Math.max(1, Math.round(height * scale))

  const ctx = canvas.getContext('2d', { willReadFrequently: true })
  if (!ctx) {
    return {
      canvas,
      rect: { left: winRect.left, top: winRect.top, width, height },
      cols,
      rows,
      sideColors: new Float32Array(cols * rows * 3),
    }
  }

  ctx.save()
  ctx.scale(scale, scale)

  const winStyle = window.getComputedStyle(terminalEl)
  const frameRadius = parseFloat(winStyle.borderRadius) || 12

  // 1. Window base fill & outer rounded clip
  drawRoundedRect(ctx, 0, 0, width, height, frameRadius)
  ctx.save()
  ctx.clip()

  ctx.fillStyle = parseColor(winStyle.backgroundColor, '#181411')
  ctx.fillRect(0, 0, width, height)

  // 2. Chrome bar, footer, cards, buttons, and window dots
  const blockSelectors = [
    '.terminal-chrome',
    '.terminal-footer',
    '.terminal-status',
    '.lang-switch',
    '.lang-btn',
    '.term-ctrl-btn',
    '.terminal-skip',
    '.chip-btn',
    '.enter-node-btn',
    '.terminal-send-btn',
    '.room-card',
    '.room-badge',
    '.term-error-box',
    '.terminal-dots i',
  ]

  const bodyEl = terminalEl.querySelector('.terminal-body') as HTMLElement | null
  const bodyRect = bodyEl ? bodyEl.getBoundingClientRect() : null

  const drawBox = (el: Element) => {
    if (!isElementVisible(el, terminalEl)) return
    const r = el.getBoundingClientRect()
    if (r.width <= 0 || r.height <= 0) return
    const x = r.left - winRect.left
    const y = r.top - winRect.top
    const st = window.getComputedStyle(el)
    const rad = parseFloat(st.borderRadius) || 0

    drawRoundedRect(ctx, x, y, r.width, r.height, rad)
    const bg = st.backgroundColor
    if (bg && bg !== 'rgba(0, 0, 0, 0)' && bg !== 'transparent') {
      ctx.fillStyle = bg
      ctx.fill()
    }

    const bw = parseFloat(st.borderTopWidth) || parseFloat(st.borderBottomWidth) || 0
    if (bw > 0) {
      const topBw = parseFloat(st.borderTopWidth) || 0
      const botBw = parseFloat(st.borderBottomWidth) || 0
      const leftBw = parseFloat(st.borderLeftWidth) || 0
      if (topBw > 0 && leftBw > 0 && botBw > 0) {
        ctx.strokeStyle = parseColor(st.borderTopColor, 'rgba(216,195,165,0.22)')
        ctx.lineWidth = topBw
        ctx.stroke()
      } else {
        if (botBw > 0) {
          ctx.fillStyle = parseColor(st.borderBottomColor, 'rgba(216,195,165,0.18)')
          ctx.fillRect(x, y + r.height - botBw, r.width, botBw)
        }
        if (topBw > 0) {
          ctx.fillStyle = parseColor(st.borderTopColor, 'rgba(216,195,165,0.18)')
          ctx.fillRect(x, y, r.width, topBw)
        }
      }
    }
  }

  for (const sel of blockSelectors) {
    terminalEl.querySelectorAll(sel).forEach(el => {
      if (bodyEl && bodyEl.contains(el) && bodyRect) {
        ctx.save()
        ctx.beginPath()
        ctx.rect(
          bodyRect.left - winRect.left,
          bodyRect.top - winRect.top,
          bodyRect.width,
          bodyRect.height,
        )
        ctx.clip()
        drawBox(el)
        ctx.restore()
      } else {
        drawBox(el)
      }
    })
  }

  // 3. Text nodes via TreeWalker + Range.getClientRects()
  const walker = document.createTreeWalker(terminalEl, NodeFilter.SHOW_TEXT)
  let node: Node | null = walker.nextNode()
  const range = document.createRange()

  while (node) {
    const textContent = node.textContent ?? ''
    const parent = node.parentElement
    if (parent && textContent.trim().length > 0 && isElementVisible(parent, terminalEl)) {
      const inBody = Boolean(bodyEl && bodyRect && bodyEl.contains(parent))
      const st = window.getComputedStyle(parent)
      range.selectNodeContents(node)
      const rects = range.getClientRects()
      if (rects.length > 0) {
        const firstRect = rects[0]
        const lastRect = rects[rects.length - 1]
        const blockTop = firstRect.top
        const blockBottom = lastRect.bottom

        const visibleInBody =
          !inBody ||
          !bodyRect ||
          (blockBottom >= bodyRect.top - 2 && blockTop <= bodyRect.bottom + 2)

        if (visibleInBody) {
          ctx.save()
          if (inBody && bodyRect) {
            ctx.beginPath()
            ctx.rect(
              bodyRect.left - winRect.left,
              bodyRect.top - winRect.top,
              bodyRect.width,
              bodyRect.height,
            )
            ctx.clip()
          }

          ctx.fillStyle = parseColor(st.color, '#F5F0E6')
          ctx.font = `${st.fontStyle} ${st.fontWeight} ${st.fontSize} ${st.fontFamily}`
          ctx.textBaseline = 'middle'

          const normalized =
            st.textTransform === 'uppercase'
              ? textContent.toUpperCase()
              : st.textTransform === 'lowercase'
                ? textContent.toLowerCase()
                : textContent

          if (rects.length === 1) {
            const r = rects[0]
            const tx = r.left - winRect.left
            const ty = r.top - winRect.top + r.height / 2
            ctx.fillText(normalized.replace(/\s+/g, ch => (ch === '\n' ? '' : ch)), tx, ty)
          } else {
            // Handle wrapped text lines cleanly by splitting words across line rects.
            const words = normalized.split(/(\s+)/)
            let lineIdx = 0
            let lineText = ''
            let currentRect = rects[0]
            for (const token of words) {
              const test = lineText + token
              if (ctx.measureText(test).width > currentRect.width + 6 && lineText.trim().length > 0 && lineIdx + 1 < rects.length) {
                ctx.fillText(lineText.trimEnd(), currentRect.left - winRect.left, currentRect.top - winRect.top + currentRect.height / 2)
                lineIdx++
                currentRect = rects[lineIdx]
                lineText = token.trimStart()
              } else {
                lineText = test
              }
            }
            if (lineText.trim().length > 0) {
              ctx.fillText(lineText.trimEnd(), currentRect.left - winRect.left, currentRect.top - winRect.top + currentRect.height / 2)
            }
          }
          ctx.restore()
        }
      }
    }
    node = walker.nextNode()
  }

  // 4. Input value / placeholder text inside `.terminal-prompt-row`
  terminalEl.querySelectorAll('input').forEach(input => {
    if (!isElementVisible(input, terminalEl)) return
    const r = input.getBoundingClientRect()
    if (r.width <= 0 || r.height <= 0) return
    const st = window.getComputedStyle(input)
    const val = input.value || input.placeholder
    if (!val) return
    ctx.save()
    if (bodyRect) {
      ctx.beginPath()
      ctx.rect(
        bodyRect.left - winRect.left,
        bodyRect.top - winRect.top,
        bodyRect.width,
        bodyRect.height,
      )
      ctx.clip()
    }
    ctx.font = `${st.fontStyle} ${st.fontWeight} ${st.fontSize} ${st.fontFamily}`
    ctx.textBaseline = 'middle'
    ctx.fillStyle = input.value ? parseColor(st.color, '#F5F0E6') : 'rgba(166, 138, 100, 0.55)'
    ctx.fillText(val, r.left - winRect.left, r.top - winRect.top + r.height / 2, r.width)
    ctx.restore()
  })

  // 5. Block cursor indicator if visible inside body
  const cursorEl = terminalEl.querySelector('.cursor-block') as HTMLElement | null
  if (cursorEl && isElementVisible(cursorEl, terminalEl)) {
    const r = cursorEl.getBoundingClientRect()
    if (r.width > 0 && r.height > 0) {
      ctx.fillStyle = parseColor(window.getComputedStyle(cursorEl).backgroundColor, '#D8C3A5')
      ctx.fillRect(r.left - winRect.left, r.top - winRect.top, r.width, r.height)
    }
  }

  ctx.restore()

  // 6. Outer crisp frame border
  const borderWidth = parseFloat(winStyle.borderTopWidth) || 1
  drawRoundedRect(ctx, borderWidth / 2, borderWidth / 2, width - borderWidth, height - borderWidth, frameRadius)
  ctx.strokeStyle = parseColor(winStyle.borderTopColor, 'rgba(216, 195, 165, 0.36)')
  ctx.lineWidth = borderWidth
  ctx.stroke()

  ctx.restore()

  // 7. Extract per-voxel side colors from the rasterized image data.
  const sideColors = sampleVoxelSideColors(ctx, canvas.width, canvas.height, cols, rows)

  return {
    canvas,
    rect: { left: winRect.left, top: winRect.top, width, height },
    cols,
    rows,
    sideColors,
  }
}

function sampleVoxelSideColors(
  ctx: CanvasRenderingContext2D,
  imgW: number,
  imgH: number,
  cols: number,
  rows: number,
): Float32Array {
  const out = new Float32Array(cols * rows * 3)
  let pixels: Uint8ClampedArray
  try {
    pixels = ctx.getImageData(0, 0, imgW, imgH).data
  } catch {
    for (let i = 0; i < cols * rows; i++) {
      out[i * 3] = 0.16
      out[i * 3 + 1] = 0.13
      out[i * 3 + 2] = 0.11
    }
    return out
  }

  const cellW = imgW / cols
  const cellH = imgH / rows

  for (let row = 0; row < rows; row++) {
    for (let col = 0; col < cols; col++) {
      let rSum = 0
      let gSum = 0
      let bSum = 0
      let weightSum = 0

      // Sample 3x3 points per cell, weighting brighter/accent pixels slightly higher
      // so text/border voxels get distinct warm walnut/cream/terracotta sides.
      for (let sy = 0; sy < 3; sy++) {
        for (let sx = 0; sx < 3; sx++) {
          const px = Math.min(imgW - 1, Math.max(0, Math.floor((col + (sx + 0.5) / 3) * cellW)))
          const py = Math.min(imgH - 1, Math.max(0, Math.floor((row + (sy + 0.5) / 3) * cellH)))
          const idx = (py * imgW + px) * 4
          const r = pixels[idx] / 255
          const g = pixels[idx + 1] / 255
          const b = pixels[idx + 2] / 255
          const lum = 0.299 * r + 0.587 * g + 0.114 * b
          const w = lum > 0.24 ? 1.8 : 1.0
          rSum += r * w
          gSum += g * w
          bSum += b * w
          weightSum += w
        }
      }

      const cellIdx = (row * cols + col) * 3
      // Slightly darken side walls relative to front face for strong 3D depth separation.
      out[cellIdx] = Math.max(0.06, (rSum / weightSum) * 0.78)
      out[cellIdx + 1] = Math.max(0.05, (gSum / weightSum) * 0.76)
      out[cellIdx + 2] = Math.max(0.04, (bSum / weightSum) * 0.74)
    }
  }

  return out
}
