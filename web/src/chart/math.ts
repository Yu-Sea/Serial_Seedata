import type { ChartData, Viewport } from '../types'

export interface PlotRect {
  x: number
  y: number
  width: number
  height: number
}

export interface Padding {
  left: number
  right: number
  top: number
  bottom: number
}

export function plotPadding(width: number, hasLegend: boolean): Padding {
  const compact = width < 620
  return {
    left: compact ? 42 : 56,
    right: compact ? 16 : 22,
    top: compact ? 18 : 22,
    bottom: compact ? 30 : 36,
  }
}

export function makePlotRect(width: number, height: number, pad: Padding): PlotRect {
  return {
    x: pad.left,
    y: pad.top,
    width: Math.max(10, width - pad.left - pad.right),
    height: Math.max(10, height - pad.top - pad.bottom),
  }
}

export function xToPx(x: number, view: Viewport, rect: PlotRect): number {
  const span = Math.max(1, view.end - view.start)
  return rect.x + ((x - view.start) / span) * rect.width
}

export function pxToX(px: number, view: Viewport, rect: PlotRect): number {
  const span = Math.max(1, view.end - view.start)
  return view.start + ((px - rect.x) / rect.width) * span
}

export function yToPx(y: number, min: number, max: number, rect: PlotRect): number {
  const span = Math.max(1e-9, max - min)
  return rect.y + (1 - (y - min) / span) * rect.height
}

export function nearestIndex(sorted: number[], value: number): number {
  if (sorted.length === 0) return -1
  let lo = 0
  let hi = sorted.length - 1
  while (lo <= hi) {
    const mid = (lo + hi) >> 1
    if (sorted[mid] < value) lo = mid + 1
    else if (sorted[mid] > value) hi = mid - 1
    else return mid
  }
  const right = Math.min(sorted.length - 1, lo)
  const left = Math.max(0, hi)
  return Math.abs(sorted[right] - value) <= Math.abs(sorted[left] - value) ? right : left
}

export function lowerBound(sorted: number[], value: number): number {
  let lo = 0
  let hi = sorted.length
  while (lo < hi) {
    const mid = (lo + hi) >> 1
    if (sorted[mid] < value) lo = mid + 1
    else hi = mid
  }
  return lo
}

export function upperBound(sorted: number[], value: number): number {
  let lo = 0
  let hi = sorted.length
  while (lo < hi) {
    const mid = (lo + hi) >> 1
    if (sorted[mid] <= value) lo = mid + 1
    else hi = mid
  }
  return lo
}

export function niceStep(raw: number): number {
  if (!Number.isFinite(raw) || raw <= 0) return 1
  const power = Math.pow(10, Math.floor(Math.log10(raw)))
  const fraction = raw / power
  if (fraction <= 1) return power
  if (fraction <= 2) return 2 * power
  if (fraction <= 5) return 5 * power
  return 10 * power
}

export function xTicks(view: Viewport, target = 6): number[] {
  const span = Math.max(1, view.end - view.start)
  const step = Math.max(1, niceStep(span / Math.max(2, target)))
  const first = Math.ceil(view.start / step) * step
  const ticks: number[] = []
  for (let value = first; value <= view.end + step * 0.001; value += step) {
    ticks.push(value)
    if (ticks.length > 20) break
  }
  return ticks
}

export function yDomain(data: ChartData, view: Viewport, visible: boolean[]): [number, number] {
  let min = Number.POSITIVE_INFINITY
  let max = Number.NEGATIVE_INFINITY
  const start = lowerBound(data.x, view.start)
  const end = upperBound(data.x, view.end)
  for (let s = 0; s < data.series.length; s += 1) {
    if (!visible[s]) continue
    const values = data.series[s].values
    for (let i = start; i < end; i += 1) {
      const value = values[i]
      if (!Number.isFinite(value)) continue
      if (value < min) min = value
      if (value > max) max = value
    }
  }
  if (!Number.isFinite(min) || !Number.isFinite(max)) return [-1, 1]
  if (Math.abs(max - min) < 1e-9) {
    const bump = Math.max(0.5, Math.abs(max) * 0.12)
    return [min - bump, max + bump]
  }
  if (min > 0 && min < (max - min) * 0.25) min = 0
  if (max < 0 && -max < (max - min) * 0.25) max = 0
  const padding = (max - min) * 0.1
  return [min - padding, max + padding]
}

export function yTicks(min: number, max: number, target = 5): number[] {
  const span = Math.max(1e-9, max - min)
  const step = niceStep(span / Math.max(2, target))
  const first = Math.ceil(min / step) * step
  const ticks: number[] = []
  for (let value = first; value <= max + step * 0.001; value += step) {
    const rounded = Math.abs(value) < step * 1e-8 ? 0 : value
    ticks.push(rounded)
    if (ticks.length > 18) break
  }
  return ticks
}

export function axisNumber(value: number, step: number): string {
  if (Math.abs(value) < 1e-12) return '0'
  const digits = Math.max(0, Math.min(6, -Math.floor(Math.log10(Math.abs(step) || 1)) + 1))
  if (Math.abs(value) >= 1_000_000) return `${(value / 1_000_000).toFixed(1)}m`
  if (Math.abs(value) >= 10_000) return `${(value / 1_000).toFixed(1)}k`
  if (Math.abs(value) >= 1000) return new Intl.NumberFormat('zh-CN').format(Math.round(value))
  return value.toFixed(digits).replace(/\.?0+$/, '')
}

export function sampleNumber(value: number): string {
  return new Intl.NumberFormat('zh-CN').format(Math.round(value))
}

export function clampView(view: Viewport, first: number, next: number, minimum = 20): Viewport {
  const hardEnd = Math.max(next + 1, first + minimum)
  let span = Math.max(minimum, Math.min(view.end - view.start, hardEnd - first))
  let start = Math.min(Math.max(view.start, first), hardEnd - span)
  if (start < first) start = first
  let end = start + span
  if (end > hardEnd) {
    end = hardEnd
    start = Math.max(first, end - span)
  }
  return { start: Math.round(start), end: Math.round(end) }
}
