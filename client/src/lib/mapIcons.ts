import type { IconName } from './mapData'

// The checkpoint shapes, drawn onto a canvas so the map can use them as images. They match
// components/RiskIcon.tsx (same shapes and colours), so the legend and the map agree.

const INK = '#20242a'
export const ICON_NAMES: readonly IconName[] = ['LOW', 'MODERATE', 'HIGH', 'SEVERE', 'NO_TRAVEL', 'UNKNOWN']
const PIXEL_RATIO = 2
const SIZE = 14 // viewBox units, as in RiskIcon

function fillAndStroke(ctx: CanvasRenderingContext2D, path: Path2D, fill: string) {
  ctx.fillStyle = fill
  ctx.fill(path)
  ctx.strokeStyle = INK
  ctx.lineWidth = 1.2
  ctx.lineJoin = 'round'
  ctx.stroke(path)
}

/** Draw one risk shape. Returns null where canvas is unavailable (e.g. a test environment). */
export function drawRiskIcon(name: IconName): ImageData | null {
  const canvas = document.createElement('canvas')
  const px = SIZE * PIXEL_RATIO
  canvas.width = px
  canvas.height = px
  const ctx = canvas.getContext('2d')
  if (ctx === null) return null
  ctx.scale(PIXEL_RATIO, PIXEL_RATIO)
  ctx.translate(SIZE / 2, SIZE / 2)

  switch (name) {
    case 'LOW': {
      const p = new Path2D()
      p.arc(0, 0, 5, 0, Math.PI * 2)
      fillAndStroke(ctx, p, '#4f8a6e')
      break
    }
    case 'MODERATE':
      fillAndStroke(ctx, new Path2D('M-4.5 -4.5H4.5V4.5H-4.5Z'), '#e3b341')
      break
    case 'HIGH':
      fillAndStroke(ctx, new Path2D('M0 -5.8L6 4.8H-6Z'), '#d9731f')
      break
    case 'SEVERE':
      fillAndStroke(ctx, new Path2D('M0 -6.2L6.2 0L0 6.2L-6.2 0Z'), '#b3262e')
      break
    case 'NO_TRAVEL': {
      ctx.fillStyle = INK
      ctx.fill(new Path2D('M-2.5 -6H2.5L6 -2.5V2.5L2.5 6H-2.5L-6 2.5V-2.5Z'))
      ctx.strokeStyle = '#fff'
      ctx.lineWidth = 1.6
      ctx.stroke(new Path2D('M-2.4 -2.4L2.4 2.4M2.4 -2.4L-2.4 2.4'))
      break
    }
    case 'UNKNOWN': {
      const p = new Path2D()
      p.arc(0, 0, 4.6, 0, Math.PI * 2)
      ctx.fillStyle = '#fff'
      ctx.fill(p)
      ctx.strokeStyle = '#6a707a'
      ctx.lineWidth = 1.4
      ctx.setLineDash([2, 1.6])
      ctx.stroke(p)
      break
    }
  }
  return ctx.getImageData(0, 0, px, px)
}

export const ICON_PIXEL_RATIO = PIXEL_RATIO
