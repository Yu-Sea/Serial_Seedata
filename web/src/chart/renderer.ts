import type { ChartData, RangeSelection, ThemeMode, Viewport } from '../types'
import { rangeColors } from './palette'
import {
  axisNumber,
  lowerBound,
  makePlotRect,
  nearestIndex,
  niceStep,
  plotPadding,
  upperBound,
  xTicks,
  xToPx,
  yDomain,
  yTicks,
  yToPx,
} from './math'
import type { PlotRect } from './math'

export interface ChartSeriesStyle {
  color: string
  visible: boolean
}

export interface RenderOptions {
  width: number
  height: number
  dpr: number
  theme: ThemeMode
  data: ChartData
  view: Viewport
  styles: ChartSeriesStyle[]
  selection: RangeSelection
  smooth: boolean
  legendInset: number
  bottomInset?: number
  activeChannel: number
}

interface Palette {
  grid: string
  gridStrong: string
  text: string
  faint: string
  card: string
  line: string
  zero: string
  shadow: string
}

function palette(theme: ThemeMode): Palette {
  if (theme === 'light') {
    return {
      grid: 'rgba(25, 28, 32, 0.065)',
      gridStrong: 'rgba(25, 28, 32, 0.11)',
      text: 'rgba(30, 31, 36, 0.7)',
      faint: 'rgba(30, 31, 36, 0.42)',
      card: 'rgba(255, 253, 248, 0.94)',
      line: 'rgba(25, 28, 32, 0.14)',
      zero: 'rgba(25, 28, 32, 0.16)',
      shadow: 'rgba(40, 30, 20, 0.12)',
    }
  }
  return {
    grid: 'rgba(150, 170, 255, 0.062)',
    gridStrong: 'rgba(170, 190, 255, 0.12)',
    text: 'rgba(231, 235, 255, 0.62)',
    faint: 'rgba(220, 226, 255, 0.34)',
    card: 'rgba(12, 13, 24, 0.95)',
    line: 'rgba(180, 195, 255, 0.14)',
    zero: 'rgba(170, 190, 255, 0.14)',
    shadow: 'rgba(0, 0, 0, 0.55)',
  }
}

function crisp(value: number, dpr: number): number {
  return Math.round(value * dpr) / dpr + 0.5 / dpr
}

function withAlpha(hex: string, alpha: number): string {
  const value = hex.replace('#', '')
  if (value.length !== 6) return hex
  const red = parseInt(value.slice(0, 2), 16)
  const green = parseInt(value.slice(2, 4), 16)
  const blue = parseInt(value.slice(4, 6), 16)
  return `rgba(${red}, ${green}, ${blue}, ${alpha})`
}

function roundRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  width: number,
  height: number,
  radius: number,
): void {
  const r = Math.min(radius, width / 2, height / 2)
  ctx.beginPath()
  ctx.moveTo(x + r, y)
  ctx.arcTo(x + width, y, x + width, y + height, r)
  ctx.arcTo(x + width, y + height, x, y + height, r)
  ctx.arcTo(x, y + height, x, y, r)
  ctx.arcTo(x, y, x + width, y, r)
  ctx.closePath()
}

function labelPill(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  text: string,
  color: string,
  p: Palette,
  align: 'left' | 'right' | 'center',
): void {
  ctx.save()
  ctx.font = '600 10px "Manrope Variable", "Microsoft YaHei UI", sans-serif'
  const metrics = ctx.measureText(text)
  const paddingX = 7
  const width = metrics.width + paddingX * 2
  const height = 20
  let left = align === 'left' ? x : align === 'right' ? x - width : x - width / 2
  const top = Math.max(3, y)
  ctx.fillStyle = p.card
  ctx.strokeStyle = color
  ctx.lineWidth = 1
  roundRect(ctx, left, top, width, height, 7)
  ctx.fill()
  ctx.globalAlpha = 0.55
  ctx.stroke()
  ctx.globalAlpha = 1
  ctx.fillStyle = color
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  ctx.fillText(text, left + width / 2, top + height / 2 + 0.5)
  ctx.restore()
}

function drawGrid(
  ctx: CanvasRenderingContext2D,
  rect: PlotRect,
  view: Viewport,
  domain: [number, number],
  p: Palette,
  dpr: number,
  compact: boolean,
): void {
  ctx.save()
  ctx.beginPath()
  ctx.rect(rect.x, rect.y, rect.width, rect.height)
  ctx.clip()

  const xt = xTicks(view, Math.max(3, Math.floor(rect.width / (compact ? 90 : 118))))
  const yt = yTicks(domain[0], domain[1], compact ? 4 : 5)
  ctx.lineWidth = 1 / dpr
  ctx.strokeStyle = p.grid
  ctx.beginPath()
  for (const tick of xt) {
    const x = crisp(xToPx(tick, view, rect), dpr)
    if (x < rect.x || x > rect.x + rect.width) continue
    ctx.moveTo(x, rect.y)
    ctx.lineTo(x, rect.y + rect.height)
  }
  for (const tick of yt) {
    const y = crisp(yToPx(tick, domain[0], domain[1], rect), dpr)
    if (y < rect.y || y > rect.y + rect.height) continue
    ctx.moveTo(rect.x, y)
    ctx.lineTo(rect.x + rect.width, y)
  }
  ctx.stroke()

  if (domain[0] < 0 && domain[1] > 0) {
    const zeroY = crisp(yToPx(0, domain[0], domain[1], rect), dpr)
    ctx.strokeStyle = p.zero
    ctx.beginPath()
    ctx.moveTo(rect.x, zeroY)
    ctx.lineTo(rect.x + rect.width, zeroY)
    ctx.stroke()
  }

  ctx.restore()

  ctx.save()
  ctx.font = '500 10px "Manrope Variable", "Microsoft YaHei UI", sans-serif'
  ctx.fillStyle = p.faint
  ctx.textAlign = 'left'
  ctx.textBaseline = 'middle'
  const yStep = yt.length > 1 ? Math.abs(yt[1] - yt[0]) : 1
  for (const tick of yt) {
    const y = yToPx(tick, domain[0], domain[1], rect)
    if (y < rect.y - 2 || y > rect.y + rect.height + 2) continue
    ctx.fillText(axisNumber(tick, yStep), 8, y)
  }

  ctx.textAlign = 'center'
  ctx.textBaseline = 'top'
  for (const tick of xt) {
    if (tick < 0) continue
    const x = xToPx(tick, view, rect)
    if (x < rect.x - 18 || x > rect.x + rect.width + 18) continue
    ctx.fillText(new Intl.NumberFormat('zh-CN').format(Math.round(tick)), x, rect.y + rect.height + 10)
  }
  ctx.textAlign = 'right'
  ctx.fillStyle = p.faint
  ctx.globalAlpha = 0.72
  ctx.fillText('样本', rect.x + rect.width, rect.y + rect.height + (compact ? 26 : 31))
  ctx.restore()
}

function traceSeries(
  ctx: CanvasRenderingContext2D,
  xValues: number[],
  values: Float32Array,
  start: number,
  end: number,
  view: Viewport,
  domain: [number, number],
  rect: PlotRect,
  smooth: boolean,
): number {
  const points: Array<[number, number]> = []
  for (let index = start; index <= end; index += 1) {
    const value = values[index]
    if (!Number.isFinite(value)) {
      if (points.length > 1) drawPoints(ctx, points, smooth)
      points.length = 0
      continue
    }
    points.push([
      xToPx(xValues[index], view, rect),
      yToPx(value, domain[0], domain[1], rect),
    ])
  }
  if (points.length > 1) drawPoints(ctx, points, smooth)
  return points.length
}

function drawPoints(
  ctx: CanvasRenderingContext2D,
  points: Array<[number, number]>,
  smooth: boolean,
): void {
  if (points.length < 2) {
    if (points.length === 1) {
      ctx.beginPath()
      ctx.arc(points[0][0], points[0][1], 1.5, 0, Math.PI * 2)
      ctx.fill()
    }
    return
  }
  ctx.beginPath()
  ctx.moveTo(points[0][0], points[0][1])
  if (smooth && points.length <= 320) {
    for (let i = 1; i < points.length - 1; i += 1) {
      const current = points[i]
      const next = points[i + 1]
      const midX = (current[0] + next[0]) / 2
      const midY = (current[1] + next[1]) / 2
      ctx.quadraticCurveTo(current[0], current[1], midX, midY)
    }
    const last = points[points.length - 1]
    ctx.lineTo(last[0], last[1])
  } else {
    for (let i = 1; i < points.length; i += 1) {
      ctx.lineTo(points[i][0], points[i][1])
    }
  }
  ctx.stroke()
}

export function drawChart(
  canvas: HTMLCanvasElement,
  options: RenderOptions,
): { rect: PlotRect; domain: [number, number] } {
  const { width, height, dpr, theme, data, view, styles, selection, smooth, legendInset } = options
  const p = palette(theme)
  const range = rangeColors(theme)
  const ctx = canvas.getContext('2d')
  if (!ctx) return { rect: { x: 0, y: 0, width, height }, domain: [-1, 1] }
  const pixelWidth = Math.max(1, Math.round(width * dpr))
  const pixelHeight = Math.max(1, Math.round(height * dpr))
  if (canvas.width !== pixelWidth) canvas.width = pixelWidth
  if (canvas.height !== pixelHeight) canvas.height = pixelHeight
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
  ctx.clearRect(0, 0, width, height)

  const pad = plotPadding(width, legendInset > 0)
  pad.right += legendInset
  pad.bottom += options.bottomInset ?? 0
  const rect = makePlotRect(width, height, pad)
  const visible = styles.map((style) => style.visible)
  const domain = yDomain(data, view, visible)
  const compact = width < 620

  drawGrid(ctx, rect, view, domain, p, dpr, compact)

  // Selection band goes behind the traces, but remains visible through dense data.
  const hasStart = selection.start !== null
  const hasEnd = selection.end !== null
  const startX = hasStart ? xToPx(selection.start as number, view, rect) : null
  const endX = hasEnd ? xToPx(selection.end as number, view, rect) : null
  if (hasStart && hasEnd && startX !== null && endX !== null) {
    const left = Math.max(rect.x, Math.min(startX, endX))
    const right = Math.min(rect.x + rect.width, Math.max(startX, endX))
    if (right > left) {
      const gradient = ctx.createLinearGradient(left, 0, right, 0)
      gradient.addColorStop(0, withAlpha(range.start, 0.1))
      gradient.addColorStop(1, withAlpha(range.end, 0.09))
      ctx.save()
      ctx.fillStyle = gradient
      ctx.fillRect(left, rect.y, Math.max(1, right - left), rect.height)
      ctx.restore()
    }
  }

  ctx.save()
  ctx.beginPath()
  ctx.rect(rect.x - 1, rect.y - 2, rect.width + 2, rect.height + 4)
  ctx.clip()
  ctx.lineJoin = 'round'
  ctx.lineCap = 'round'

  const startIndex = Math.max(0, lowerBound(data.x, view.start) - 1)
  const endIndex = Math.min(data.x.length - 1, upperBound(data.x, view.end))
  const order = styles
    .map((_, index) => index)
    .filter((index) => styles[index].visible)
    .sort((a, b) => {
      if (a === options.activeChannel) return 1
      if (b === options.activeChannel) return -1
      return a - b
    })

  for (const seriesIndex of order) {
    const style = styles[seriesIndex]
    const series = data.series[seriesIndex]
    if (!series) continue
    const isActive = seriesIndex === options.activeChannel
    ctx.strokeStyle = style.color
    ctx.globalAlpha = isActive ? 1 : 0.9
    ctx.lineWidth = isActive ? 2.1 : 1.65
    if (isActive) {
      ctx.save()
      ctx.globalAlpha = 0.1
      ctx.lineWidth = 7
      ctx.beginPath()
      traceSeries(ctx, data.x, series.values, startIndex, endIndex, view, domain, rect, smooth)
      ctx.restore()
      ctx.beginPath()
      ctx.strokeStyle = style.color
      ctx.globalAlpha = 1
      ctx.lineWidth = 2.1
    }
    traceSeries(ctx, data.x, series.values, startIndex, endIndex, view, domain, rect, smooth)
    // A small terminal bead makes the newest sample easy to read.
    for (let i = endIndex; i >= startIndex; i -= 1) {
      const value = series.values[i]
      if (!Number.isFinite(value)) continue
      const x = xToPx(data.x[i], view, rect)
      const y = yToPx(value, domain[0], domain[1], rect)
      if (x >= rect.x && x <= rect.x + rect.width) {
        ctx.beginPath()
        ctx.fillStyle = style.color
        ctx.arc(x, y, isActive ? 2.8 : 2, 0, Math.PI * 2)
        ctx.fill()
        if (isActive) {
          ctx.beginPath()
          ctx.strokeStyle = theme === 'light' ? 'rgba(255,255,255,0.95)' : 'rgba(10,10,12,0.9)'
          ctx.lineWidth = 1.2
          ctx.arc(x, y, 2.8, 0, Math.PI * 2)
          ctx.stroke()
        }
      }
      break
    }
  }
  ctx.restore()

  // Vertical range markers sit above the traces and never look like data.
  const startVisible = startX !== null && startX >= rect.x - 1 && startX <= rect.x + rect.width + 1
  const endVisible = endX !== null && endX >= rect.x - 1 && endX <= rect.x + rect.width + 1
  if (hasStart && startX !== null && startVisible) {
    const x = crisp(startX, dpr)
    ctx.save()
    ctx.strokeStyle = range.start
    ctx.lineWidth = 1.5
    ctx.shadowColor = range.start
    ctx.shadowBlur = 9
    ctx.beginPath()
    ctx.moveTo(x, rect.y)
    ctx.lineTo(x, rect.y + rect.height)
    ctx.stroke()
    ctx.shadowBlur = 0
    ctx.fillStyle = range.start
    ctx.beginPath()
    ctx.arc(x, rect.y + 0.5, 3.4, 0, Math.PI * 2)
    ctx.fill()
    ctx.restore()
    const index = nearestIndex(data.x, selection.start as number)
    labelPill(
      ctx,
      Math.min(Math.max(x + 7, rect.x + 4), rect.x + rect.width - 4),
      rect.y + 7,
      `起点 #${new Intl.NumberFormat('zh-CN').format(data.x[index] ?? (selection.start as number))}`,
      range.start,
      p,
      'left',
    )
  }

  if (hasEnd && endX !== null && endVisible) {
    const x = crisp(endX, dpr)
    ctx.save()
    ctx.strokeStyle = range.end
    ctx.lineWidth = 1.5
    ctx.shadowColor = range.end
    ctx.shadowBlur = 9
    ctx.beginPath()
    ctx.moveTo(x, rect.y)
    ctx.lineTo(x, rect.y + rect.height)
    ctx.stroke()
    ctx.shadowBlur = 0
    ctx.fillStyle = range.end
    ctx.beginPath()
    ctx.arc(x, rect.y + 0.5, 3.4, 0, Math.PI * 2)
    ctx.fill()
    ctx.restore()
    const index = nearestIndex(data.x, selection.end as number)
    labelPill(
      ctx,
      Math.min(Math.max(x - 7, rect.x + 4), rect.x + rect.width - 4),
      rect.y + 7,
      `终点 #${new Intl.NumberFormat('zh-CN').format(data.x[index] ?? (selection.end as number))}`,
      range.end,
      p,
      'right',
    )
  }

  if (hasStart && hasEnd && startX !== null && endX !== null && startVisible && endVisible) {
    const left = Math.min(startX, endX)
    const right = Math.max(startX, endX)
    if (right - left > 80) {
      const y = rect.y + 7
      ctx.save()
      ctx.strokeStyle = p.line
      ctx.lineWidth = 1
      ctx.beginPath()
      ctx.moveTo(left, y + 2)
      ctx.lineTo(right, y + 2)
      ctx.stroke()
      const text = `Δ ${new Intl.NumberFormat('zh-CN').format(Math.abs((selection.end as number) - (selection.start as number)))}`
      const metrics = ctx.measureText(text)
      ctx.fillStyle = p.card
      ctx.fillRect((left + right) / 2 - metrics.width / 2 - 6, y - 6, metrics.width + 12, 16)
      ctx.fillStyle = p.text
      ctx.font = '600 9px "Manrope Variable", sans-serif'
      ctx.textAlign = 'center'
      ctx.textBaseline = 'middle'
      ctx.fillText(text, (left + right) / 2, y + 2)
      ctx.restore()
    }
  }

  return { rect, domain }
}

export interface HoverState {
  pointerX: number
  pointerY: number
  sampleIndex: number
}

export function drawHover(
  canvas: HTMLCanvasElement,
  options: RenderOptions,
  rect: PlotRect,
  domain: [number, number],
  hover: HoverState | null,
): void {
  const { width, height, dpr, view, data, styles, theme } = options
  const p = palette(theme)
  const ctx = canvas.getContext('2d')
  if (!ctx) return
  const pixelWidth = Math.max(1, Math.round(width * dpr))
  const pixelHeight = Math.max(1, Math.round(height * dpr))
  if (canvas.width !== pixelWidth) canvas.width = pixelWidth
  if (canvas.height !== pixelHeight) canvas.height = pixelHeight
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
  ctx.clearRect(0, 0, width, height)
  if (!hover || hover.sampleIndex < 0 || hover.sampleIndex >= data.x.length) return
  if (hover.pointerX < rect.x || hover.pointerX > rect.x + rect.width) return
  if (hover.pointerY < rect.y || hover.pointerY > rect.y + rect.height) return

  const x = xToPx(data.x[hover.sampleIndex], view, rect)
  ctx.save()
  ctx.beginPath()
  ctx.rect(rect.x, rect.y, rect.width, rect.height)
  ctx.clip()
  ctx.strokeStyle = p.gridStrong
  ctx.lineWidth = 1
  ctx.setLineDash([3, 4])
  ctx.beginPath()
  ctx.moveTo(crisp(x, dpr), rect.y)
  ctx.lineTo(crisp(x, dpr), rect.y + rect.height)
  ctx.stroke()
  ctx.strokeStyle = p.grid
  ctx.beginPath()
  ctx.moveTo(rect.x, crisp(hover.pointerY, dpr))
  ctx.lineTo(rect.x + rect.width, crisp(hover.pointerY, dpr))
  ctx.stroke()
  ctx.setLineDash([])

  for (let index = 0; index < data.series.length; index += 1) {
    if (!styles[index]?.visible) continue
    const value = data.series[index].values[hover.sampleIndex]
    if (!Number.isFinite(value)) continue
    const y = yToPx(value, domain[0], domain[1], rect)
    ctx.beginPath()
    ctx.fillStyle = p.card
    ctx.strokeStyle = styles[index].color
    ctx.lineWidth = 1.5
    ctx.arc(x, y, 4.2, 0, Math.PI * 2)
    ctx.fill()
    ctx.stroke()
  }

  ctx.restore()
}
