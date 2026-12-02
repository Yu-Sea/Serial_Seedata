import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
} from 'react'
import { GitCompareArrows, X } from 'lucide-react'
import { useApp } from '../app/AppContext'
import type { ChartData, ErrorMode, RangeSelection, ThemeMode, Viewport } from '../types'
import { rangeColors } from '../chart/palette'
import {
  axisNumber,
  clampView,
  lowerBound,
  makePlotRect,
  nearestIndex,
  pxToX,
  upperBound,
  xTicks,
  xToPx,
  yTicks,
  yToPx,
} from '../chart/math'
import { formatInt, formatValue } from '../lib/format'
import { Select } from './ui/Select'
import { Segmented } from './ui/Segmented'
import { IconButton } from './ui/Button'

interface ErrorDetailPanelProps {
  data: ChartData
  view: Viewport
  bounds: { first: number; next: number }
  selection: RangeSelection
  a: number
  b: number
  mode: ErrorMode
  absolute: boolean
  theme: ThemeMode
  smoothLive?: boolean
  onA: (value: number) => void
  onB: (value: number) => void
  onMode: (value: ErrorMode) => void
  onAbsolute: (value: boolean) => void
  onViewChange: (view: Viewport, kind: 'pan' | 'zoom') => void
  onClose: () => void
}

interface Metrics {
  current: number | null
  meanAbs: number | null
  peakAbs: number | null
  valid: number
}

interface ErrorHover {
  index: number
  x: number
  y: number
}

function errorAt(
  data: ChartData,
  index: number,
  a: number,
  b: number,
  mode: ErrorMode,
  absolute: boolean,
  scale = 0,
): number {
  const left = data.series[a]?.values[index]
  const right = data.series[b]?.values[index]
  if (!Number.isFinite(left) || !Number.isFinite(right)) return Number.NaN
  let value = (right as number) - (left as number)
  if (mode === 'percent') {
    // Near a zero crossing, a relative error explodes to tens of thousands of
    // percent and makes the useful detail curve unreadable. Ignore the very
    // small denominators around the crossing instead.
    const floor = Math.max(1e-9, scale * 0.02)
    if (Math.abs(left as number) < floor) return Number.NaN
    value = (value / Math.abs(left as number)) * 100
  }
  return absolute ? Math.abs(value) : value
}

function makeMetrics(
  data: ChartData,
  a: number,
  b: number,
  mode: ErrorMode,
  absolute: boolean,
  scale: number,
): Metrics {
  let current: number | null = null
  let total = 0
  let peak = 0
  let valid = 0
  for (let index = 0; index < data.x.length; index += 1) {
    const value = errorAt(data, index, a, b, mode, absolute, scale)
    if (!Number.isFinite(value)) continue
    current = value
    total += Math.abs(value)
    peak = Math.max(peak, Math.abs(value))
    valid += 1
  }
  return {
    current,
    meanAbs: valid ? total / valid : null,
    peakAbs: valid ? peak : null,
    valid,
  }
}

function rgba(hex: string, alpha: number): string {
  const value = hex.replace('#', '')
  if (value.length !== 6) return hex
  return `rgba(${parseInt(value.slice(0, 2), 16)}, ${parseInt(value.slice(2, 4), 16)}, ${parseInt(value.slice(4, 6), 16)}, ${alpha})`
}

export function ErrorDetailPanel({
  data,
  view,
  bounds,
  selection,
  a,
  b,
  mode,
  absolute,
  theme,
  smoothLive = false,
  onA,
  onB,
  onMode,
  onAbsolute,
  onViewChange,
  onClose,
}: ErrorDetailPanelProps) {
  const { prefs } = useApp()
  const stageRef = useRef<HTMLDivElement>(null)
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const dragRef = useRef<{ pointerId: number; startX: number; startView: Viewport } | null>(null)
  const [size, setSize] = useState({ width: 0, height: 0 })
  const [hover, setHover] = useState<ErrorHover | null>(null)
  const [renderView, setRenderView] = useState<Viewport>(view)
  const renderViewRef = useRef(view)
  const viewChangedAt = useRef(performance.now())
  const viewAnimationRef = useRef(0)
  const lowPower = document.documentElement.dataset.lowPower === '1'
  const dpr = lowPower ? 1 : Math.min(3, Math.max(2, window.devicePixelRatio || 1))
  const names = data.series.map((series) => series.name)
  const colors = rangeColors(theme)
  const scaleA = useMemo(() => {
    let peak = 0
    const values = data.series[a]?.values
    if (!values) return 0
    for (let index = 0; index < values.length; index += 1) {
      const value = values[index]
      if (Number.isFinite(value)) peak = Math.max(peak, Math.abs(value))
    }
    return peak
  }, [a, data])
  const metrics = useMemo(
    () => makeMetrics(data, a, b, mode, absolute, scaleA),
    [a, absolute, b, data, mode, scaleA],
  )
  const nameA = names[a] ?? 'A'
  const nameB = names[b] ?? 'B'
  const valueLabel = (value: number | null) =>
    value === null ? '∅' : `${formatValue(value)}${mode === 'percent' ? '%' : ''}`
  const errorLabel = (value: number) =>
    Number.isFinite(value) ? `${formatValue(value)}${mode === 'percent' ? '%' : ''}` : '—'
  const plotRect = () =>
    makePlotRect(size.width, size.height, { left: 48, right: 18, top: 12, bottom: 24 })
  const hoverA = hover ? data.series[a]?.values[hover.index] : undefined
  const hoverB = hover ? data.series[b]?.values[hover.index] : undefined
  const hoverError = hover ? errorAt(data, hover.index, a, b, mode, absolute, scaleA) : Number.NaN
  const hoverSample = hover ? data.x[hover.index] : 0
  const hoverWidth = 186
  const hoverLeft = hover
    ? Math.min(Math.max(8, hover.x + 12), Math.max(8, size.width - hoverWidth - 8))
    : 0
  const hoverTop = hover ? Math.max(8, Math.min(size.height - 94, hover.y - 16)) : 0

  useEffect(() => {
    const element = stageRef.current
    if (!element) return
    const observer = new ResizeObserver((entries) => {
      const box = entries[0]?.contentRect
      if (box) setSize({ width: Math.max(1, box.width), height: Math.max(1, box.height) })
    })
    observer.observe(element)
    setSize({ width: element.clientWidth, height: element.clientHeight })
    return () => observer.disconnect()
  }, [])

  useEffect(() => {
    const now = performance.now()
    const elapsed = now - viewChangedAt.current
    viewChangedAt.current = now
    const from = renderViewRef.current
    const span = Math.max(1, view.end - view.start)
    const zoomChanged = Math.abs((view.end - view.start) - (from.end - from.start)) > 0.5
    const distance = Math.abs(view.end - from.end)
    const commit = (next: Viewport) => {
      renderViewRef.current = next
      setRenderView(next)
    }
    if (!smoothLive || zoomChanged || distance < 0.25 || distance > span * 0.5 || elapsed > 900) {
      window.cancelAnimationFrame(viewAnimationRef.current)
      commit(view)
      return
    }
    const duration = Math.min(120, Math.max(40, elapsed * 0.9))
    const started = now
    const tick = (timestamp: number) => {
      const progress = Math.min(1, (timestamp - started) / duration)
      const eased = 1 - Math.pow(1 - progress, 3)
      commit({
        start: from.start + (view.start - from.start) * eased,
        end: from.end + (view.end - from.end) * eased,
      })
      if (progress < 1) viewAnimationRef.current = window.requestAnimationFrame(tick)
    }
    viewAnimationRef.current = window.requestAnimationFrame(tick)
    return () => window.cancelAnimationFrame(viewAnimationRef.current)
  }, [smoothLive, view])

  useEffect(
    () => () => {
      window.cancelAnimationFrame(viewAnimationRef.current)
    },
    [],
  )

  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas || size.width <= 0 || size.height <= 0) return
    const ctx = canvas.getContext('2d')
    if (!ctx) return
    const pixelWidth = Math.max(1, Math.round(size.width * dpr))
    const pixelHeight = Math.max(1, Math.round(size.height * dpr))
    if (canvas.width !== pixelWidth) canvas.width = pixelWidth
    if (canvas.height !== pixelHeight) canvas.height = pixelHeight
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
    ctx.clearRect(0, 0, size.width, size.height)

    const light = theme === 'light'
    const grid = light ? 'rgba(25,28,32,.065)' : 'rgba(150,170,255,.07)'
    const text = light ? 'rgba(30,31,36,.62)' : 'rgba(231,235,255,.58)'
    const faint = light ? 'rgba(30,31,36,.38)' : 'rgba(220,226,255,.32)'
    const zeroColor = light ? 'rgba(25,28,32,.18)' : 'rgba(180,195,255,.18)'
    const rect = makePlotRect(size.width, size.height, { left: 48, right: 18, top: 12, bottom: 24 })

    let peak = 1
    for (let index = 0; index < data.x.length; index += 1) {
      const value = errorAt(data, index, a, b, mode, absolute, scaleA)
      if (Number.isFinite(value)) peak = Math.max(peak, Math.abs(value))
    }
    peak *= 1.14
    const min = absolute ? 0 : -peak
    const max = peak
    const toY = (value: number) => yToPx(value, min, max, rect)
    const toX = (value: number) => xToPx(value, renderView, rect)

    ctx.lineWidth = 1
    ctx.strokeStyle = grid
    ctx.beginPath()
    const xt = xTicks(renderView, 5)
    for (const tick of xt) {
      const x = toX(tick)
      if (x < rect.x || x > rect.x + rect.width) continue
      ctx.moveTo(x, rect.y)
      ctx.lineTo(x, rect.y + rect.height)
    }
    const yt = yTicks(min, max, 4)
    for (const tick of yt) {
      const y = toY(tick)
      ctx.moveTo(rect.x, y)
      ctx.lineTo(rect.x + rect.width, y)
    }
    ctx.stroke()

    const zeroY = toY(0)
    ctx.strokeStyle = zeroColor
    ctx.lineWidth = 1.2
    ctx.beginPath()
    ctx.moveTo(rect.x, zeroY)
    ctx.lineTo(rect.x + rect.width, zeroY)
    ctx.stroke()

    const startX = selection.start !== null ? toX(selection.start) : null
    const endX = selection.end !== null ? toX(selection.end) : null
    if (startX !== null && endX !== null) {
      const left = Math.max(rect.x, Math.min(startX, endX))
      const right = Math.min(rect.x + rect.width, Math.max(startX, endX))
      if (right > left) {
        ctx.fillStyle = rgba(colors.end, 0.08)
        ctx.fillRect(left, rect.y, right - left, rect.height)
      }
    }

    const start = Math.max(0, lowerBound(data.x, renderView.start) - 1)
    const end = Math.min(data.x.length - 1, upperBound(data.x, renderView.end))
    const points: Array<[number, number]> = []
    for (let index = start; index <= end; index += 1) {
      const value = errorAt(data, index, a, b, mode, absolute, scaleA)
      if (!Number.isFinite(value)) {
        if (points.length > 1) {
          ctx.beginPath()
          ctx.moveTo(points[0][0], points[0][1])
          for (let point = 1; point < points.length; point += 1) ctx.lineTo(points[point][0], points[point][1])
          ctx.stroke()
        }
        points.length = 0
        continue
      }
      points.push([toX(data.x[index]), toY(value)])
    }
    ctx.save()
    ctx.beginPath()
    ctx.rect(rect.x, rect.y, rect.width, rect.height)
    ctx.clip()
    if (points.length > 1) {
      if (absolute) {
        ctx.beginPath()
        ctx.moveTo(points[0][0], toY(0))
        for (const point of points) ctx.lineTo(point[0], point[1])
        ctx.lineTo(points[points.length - 1][0], toY(0))
        ctx.closePath()
        ctx.fillStyle = rgba(colors.end, 0.07)
        ctx.fill()
      }
      ctx.beginPath()
      ctx.strokeStyle = colors.end
      ctx.lineWidth = 1.7
      ctx.lineJoin = 'round'
      ctx.lineCap = 'round'
      ctx.moveTo(points[0][0], points[0][1])
      for (let point = 1; point < points.length; point += 1) ctx.lineTo(points[point][0], points[point][1])
      ctx.stroke()
    }
    if (points.length > 0) {
      const last = points[points.length - 1]
      ctx.fillStyle = colors.end
      ctx.beginPath()
      ctx.arc(last[0], last[1], 2.4, 0, Math.PI * 2)
      ctx.fill()
    }
    ctx.restore()

    ctx.font = '500 9px "Manrope Variable", "Microsoft YaHei UI", sans-serif'
    ctx.fillStyle = faint
    ctx.textAlign = 'left'
    ctx.textBaseline = 'middle'
    const yStep = yt.length > 1 ? Math.abs(yt[1] - yt[0]) : 1
    for (const tick of yt) {
      const y = toY(tick)
      if (y < rect.y - 2 || y > rect.y + rect.height + 2) continue
      ctx.fillText(`${axisNumber(tick, yStep)}${mode === 'percent' ? '%' : ''}`, 7, y)
    }
    ctx.textAlign = 'center'
    ctx.textBaseline = 'top'
    for (const tick of xt) {
      if (tick < bounds.first) continue
      const x = toX(tick)
      if (x < rect.x - 16 || x > rect.x + rect.width + 16) continue
      ctx.fillText(new Intl.NumberFormat('zh-CN').format(Math.round(tick)), x, rect.y + rect.height + 8)
    }
    ctx.textAlign = 'right'
    ctx.fillStyle = faint
    ctx.fillText(absolute ? '绝对值误差' : mode === 'percent' ? '比例误差' : '数值误差', rect.x + rect.width, rect.y - 3)
  }, [a, absolute, b, bounds.first, colors.end, data, dpr, mode, renderView, scaleA, selection, size, theme])

  const startPan = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (event.button !== 0 && event.pointerType === 'mouse') return
    const stage = stageRef.current
    if (!stage) return
    event.currentTarget.setPointerCapture(event.pointerId)
    dragRef.current = { pointerId: event.pointerId, startX: event.clientX, startView: renderView }
    setHover(null)
  }

  const movePan = (event: ReactPointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current
    if (!drag || drag.pointerId !== event.pointerId) {
      const stage = stageRef.current
      const rect = plotRect()
      if (!stage || data.x.length === 0) return
      const boundsRect = stage.getBoundingClientRect()
      const x = event.clientX - boundsRect.left
      const y = event.clientY - boundsRect.top
      if (x < rect.x || x > rect.x + rect.width || y < rect.y || y > rect.y + rect.height) {
        setHover(null)
        return
      }
      const value = pxToX(x, renderView, rect)
      const index = nearestIndex(data.x, value)
      if (index < 0) return
      setHover({ index, x, y })
      return
    }
    const span = drag.startView.end - drag.startView.start
    const shift = ((event.clientX - drag.startX) / Math.max(1, size.width - 66)) * span
    onViewChange(
      clampView(
        { start: drag.startView.start - shift, end: drag.startView.end - shift },
        bounds.first,
        bounds.next,
        20,
      ),
      'pan',
    )
  }

  const endPan = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (dragRef.current?.pointerId === event.pointerId) dragRef.current = null
  }

  const wheelRef = useRef({ view: renderView, bounds, onViewChange })
  wheelRef.current = { view: renderView, bounds, onViewChange }
  useEffect(() => {
    const element = stageRef.current
    if (!element) return
    const onWheel = (event: WheelEvent) => {
      event.preventDefault()
      const current = wheelRef.current
      const boundsRect = element.getBoundingClientRect()
      const x = event.clientX - boundsRect.left
      const rect = makePlotRect(size.width, size.height, { left: 48, right: 18, top: 12, bottom: 24 })
      if (x < rect.x || x > rect.x + rect.width) return
      const anchor = pxToX(x, current.view, rect)
      let span = (current.view.end - current.view.start) * Math.exp(event.deltaY * 0.0014)
      span = Math.min(Math.max(20, current.bounds.next - current.bounds.first), Math.max(20, span))
      const ratio = (anchor - current.view.start) / Math.max(1, current.view.end - current.view.start)
      current.onViewChange(
        clampView(
          { start: anchor - span * ratio, end: anchor + span * (1 - ratio) },
          current.bounds.first,
          current.bounds.next,
          20,
        ),
        'zoom',
      )
      setHover(null)
    }
    element.addEventListener('wheel', onWheel, { passive: false })
    return () => element.removeEventListener('wheel', onWheel)
  }, [size])

  const options = names.map((name, index) => ({ value: String(index), label: name }))

  return (
    <section className="error-detail" aria-label="实时误差对比">
      <header className="error-detail-head">
        <div className="error-detail-title">
          <span className="error-kicker">
            <GitCompareArrows size={12} />
            实时误差
          </span>
          <strong>
            {nameB} − {nameA}
          </strong>
          <span className="error-current">
            当前 {valueLabel(metrics.current)} · 平均 |e| {valueLabel(metrics.meanAbs)} · 峰值 {valueLabel(metrics.peakAbs)}
          </span>
        </div>
        <div className="error-detail-controls">
          <Select
            compact
            label="通道 A"
            value={String(a)}
            onChange={(event) => onA(Number(event.target.value))}
            options={options}
          />
          <span className="error-vs">−</span>
          <Select
            compact
            label="通道 B"
            value={String(b)}
            onChange={(event) => onB(Number(event.target.value))}
            options={options}
          />
          <Segmented
            label="误差类型"
            value={mode}
            onChange={onMode}
            options={[
              { value: 'value', label: '数值' },
              { value: 'percent', label: '比例' },
            ]}
          />
          <label className="error-absolute">
            <input
              type="checkbox"
              checked={absolute}
              onChange={(event) => onAbsolute(event.target.checked)}
            />
            绝对
          </label>
          <IconButton label="关闭详细对比" size="sm" onClick={onClose}>
            <X size={13} />
          </IconButton>
        </div>
      </header>
      <div
        className="error-stage"
        ref={stageRef}
        onPointerDown={startPan}
        onPointerMove={movePan}
        onPointerUp={endPan}
        onPointerCancel={endPan}
        onPointerLeave={() => {
          if (!dragRef.current) setHover(null)
        }}
      >
        <canvas ref={canvasRef} className="error-canvas" />
        {hover && (
          <>
            <span className="error-hover-line" style={{ left: hover.x }} />
            <div
              className="error-hover-card"
              style={{ left: hoverLeft, top: hoverTop, width: hoverWidth }}
            >
              <div className="error-hover-head">
                <span>样本</span>
                <strong>#{formatInt(hoverSample)}</strong>
              </div>
              <div className="error-hover-row">
                <span>{nameA}</span>
                <strong>{formatValue(hoverA)}</strong>
              </div>
              <div className="error-hover-row">
                <span>{nameB}</span>
                <strong>{formatValue(hoverB)}</strong>
              </div>
              <div className="error-hover-result">
                <span>{absolute ? '|误差|' : '误差'}</span>
                <strong>{errorLabel(hoverError)}</strong>
              </div>
            </div>
          </>
        )}
        {metrics.valid === 0 && (
          <div className="error-empty">
            <GitCompareArrows size={17} />
            <span>还没有可对比的 {nameA} / {nameB} 数据</span>
          </div>
        )}
        <span className="error-axis-label">
          {mode === 'percent' ? '(B − A) / |A| × 100%' : `${nameB} − ${nameA}`}
          {absolute ? ' · 绝对值' : ''}
        </span>
      </div>
      <footer className="error-detail-foot">
        <span>{metrics.valid} 个有效点</span>
        <span>X 轴与上方实时曲线同步</span>
        <span>{prefs.theme === 'dark' ? '深色' : '浅色'} · 拖动/滚轮可同步平移缩放</span>
      </footer>
    </section>
  )
}
