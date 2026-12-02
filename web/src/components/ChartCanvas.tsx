import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type MouseEvent as ReactMouseEvent,
  type PointerEvent as ReactPointerEvent,
} from 'react'
import type { ChartData, RangeSelection, ThemeMode, Viewport } from '../types'
import { nearestIndex, pxToX, clampView, makePlotRect, plotPadding, xToPx } from '../chart/math'
import type { PlotRect } from '../chart/math'
import { drawChart, drawHover, type ChartSeriesStyle, type HoverState } from '../chart/renderer'
import { seriesColor } from '../chart/palette'
import { formatInt, formatValue } from '../lib/format'
import { cx } from '../lib/cx'
import { useApp } from '../app/AppContext'

interface ChartCanvasProps {
  data: ChartData
  view: Viewport
  selection: RangeSelection
  smooth: boolean
  bounds: { first: number; next: number }
  theme?: ThemeMode
  visible: boolean[]
  activeChannel?: number
  onSelect: (sample: number) => void
  onViewChange: (view: Viewport, kind: 'pan' | 'zoom') => void
  onResume: () => void
  onRangeChange?: (selection: RangeSelection) => void
  onClearRange?: () => void
  smoothLive?: boolean
  emptyTitle?: string
  emptyHint?: string
  readonly?: boolean
}

interface HoverCard {
  index: number
  sample: number
  px: number
  py: number
}

interface HandleDrag {
  pointerId: number
  kind: 'start' | 'end'
  startPointX: number
  startPointY: number
  initialSample: number
  moved: boolean
  active: boolean
  timer: number
}

interface DragState {
  pointerId: number
  startX: number
  startY: number
  startView: Viewport
  moved: boolean
}

export function ChartCanvas({
  data,
  view,
  selection,
  smooth,
  bounds,
  theme: themeProp,
  visible,
  activeChannel = -1,
  onSelect,
  onViewChange,
  onResume,
  onRangeChange,
  onClearRange,
  smoothLive = false,
  emptyTitle = '等待串口数据',
  emptyHint = '连接串口后，曲线会在这里展开。',
  readonly = false,
}: ChartCanvasProps) {
  const { prefs } = useApp()
  const theme = themeProp ?? prefs.theme
  const stageRef = useRef<HTMLDivElement>(null)
  const baseRef = useRef<HTMLCanvasElement>(null)
  const overlayRef = useRef<HTMLCanvasElement>(null)
  const plotRef = useRef<PlotRect>({ x: 0, y: 0, width: 0, height: 0 })
  const domainRef = useRef<[number, number]>([-1, 1])
  const hoverRef = useRef<HoverState | null>(null)
  const dragRef = useRef<DragState | null>(null)
  const handleDragRef = useRef<HandleDrag | null>(null)
  const selectionRef = useRef(selection)
  selectionRef.current = selection
  const pointersRef = useRef(new Map<number, { x: number; y: number }>())
  const pinchRef = useRef<{ distance: number; center: number; view: Viewport } | null>(null)
  const [size, setSize] = useState({ width: 0, height: 0 })
  const [hover, setHover] = useState<HoverCard | null>(null)
  const [dragging, setDragging] = useState(false)
  const [handleActive, setHandleActive] = useState<'start' | 'end' | null>(null)
  const [renderView, setRenderView] = useState<Viewport>(view)
  const renderViewRef = useRef(view)
  const viewChangedAt = useRef(performance.now())
  const viewAnimationRef = useRef(0)
  const viewFrameRef = useRef(0)
  const pendingViewRef = useRef<Viewport | null>(null)
  const pendingViewKindRef = useRef<'pan' | 'zoom'>('pan')

  // A 2x minimum backing store removes the stair-stepping visible on 1x
  // displays without changing the CSS layout or hit targets. The canvas is
  // downscaled by the compositor, so the 1.65px curves stay optically smooth.
  // Software-composited Linux/ARM boards cannot afford a 2x backing store
  // while also redrawing during a drag. Windows/desktop keeps the crisp 2x
  // canvas; low-power Linux gets a native-resolution canvas and cheaper CSS.
  const lowPower =
    typeof document !== 'undefined' && document.documentElement.dataset.lowPower === '1'
  const dpr =
    typeof window === 'undefined'
      ? 1
      : lowPower
        ? 1
        : Math.min(3, Math.max(2, window.devicePixelRatio || 1))
  const legendInset = 0
  const bottomInset = 0
  const plotRect = useMemo(
    () => makePlotRect(size.width, size.height, plotPadding(size.width, false)),
    [size.height, size.width],
  )

  useEffect(() => {
    const now = performance.now()
    const elapsed = now - viewChangedAt.current
    viewChangedAt.current = now
    const from = renderViewRef.current
    const span = Math.max(1, view.end - view.start)
    const zoomChanged =
      Math.abs((view.end - view.start) - (from.end - from.start)) > 0.5
    const distance = Math.abs(view.end - from.end)
    const commit = (next: Viewport) => {
      renderViewRef.current = next
      setRenderView(next)
    }
    if (
      !smoothLive ||
      zoomChanged ||
      distance < 0.25 ||
      distance > span * 0.5 ||
      elapsed > 900
    ) {
      window.cancelAnimationFrame(viewAnimationRef.current)
      commit(view)
      return
    }
    // Keep the animation shorter than the incoming stream interval. If data
    // arrives faster, the next target replaces the current tween and the curve
    // keeps up; a large gap snaps to avoid permanent lag.
    const duration = Math.min(120, Math.max(40, elapsed * 0.9))
    const started = now
    const tick = (timestamp: number) => {
      const progress = Math.min(1, (timestamp - started) / duration)
      const eased = 1 - Math.pow(1 - progress, 3)
      const next = {
        start: from.start + (view.start - from.start) * eased,
        end: from.end + (view.end - from.end) * eased,
      }
      commit(next)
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

  const styles = useMemo<ChartSeriesStyle[]>(
    () =>
      data.series.map((series, index) => ({
        color: seriesColor(index, theme),
        visible: visible[index] ?? true,
      })),
    [data.series, theme, visible],
  )

  useEffect(() => {
    const element = stageRef.current
    if (!element) return
    const observer = new ResizeObserver((entries) => {
      const box = entries[0]?.contentRect
      if (!box) return
      setSize({ width: Math.max(1, box.width), height: Math.max(1, box.height) })
    })
    observer.observe(element)
    setSize({ width: element.clientWidth, height: element.clientHeight })
    return () => observer.disconnect()
  }, [])

  const drawBase = useCallback(() => {
    const canvas = baseRef.current
    if (!canvas || size.width <= 0 || size.height <= 0) return
    const result = drawChart(canvas, {
      width: size.width,
      height: size.height,
      dpr,
      theme,
      data,
      view: renderView,
      styles,
      selection,
      smooth,
      legendInset,
      bottomInset,
      activeChannel,
    })
    plotRef.current = result.rect
    domainRef.current = result.domain
    const overlay = overlayRef.current
    if (overlay && hoverRef.current) {
      drawHover(overlay, {
        width: size.width,
        height: size.height,
        dpr,
        theme,
        data,
        view: renderView,
        styles,
        selection,
        smooth,
        legendInset,
        bottomInset,
        activeChannel,
      }, result.rect, result.domain, hoverRef.current)
    } else if (overlay) {
      const ctx = overlay.getContext('2d')
      if (ctx) ctx.clearRect(0, 0, overlay.width, overlay.height)
    }
  }, [
    activeChannel,
    data,
    dpr,
    selection,
    size.height,
    size.width,
    smooth,
    styles,
    theme,
    renderView,
  ])

  useEffect(() => {
    drawBase()
  }, [drawBase])

  const setHoverState = useCallback(
    (next: HoverCard | null) => {
      setHover(next)
      if (!next) {
        hoverRef.current = null
      } else {
        hoverRef.current = {
          pointerX: next.px,
          pointerY: next.py,
          sampleIndex: next.index,
        }
      }
      const overlay = overlayRef.current
      if (!overlay) return
      drawHover(
        overlay,
        {
          width: size.width,
          height: size.height,
          dpr,
          theme,
          data,
          view: renderView,
          styles,
          selection,
          smooth,
          legendInset,
          bottomInset,
          activeChannel,
        },
        plotRef.current,
        domainRef.current,
        hoverRef.current,
      )
    },
    [activeChannel, data, dpr, renderView, selection, size, smooth, styles, theme],
  )

  const pointerPosition = (event: ReactPointerEvent): { x: number; y: number } => {
    const boundsRect = stageRef.current?.getBoundingClientRect()
    return {
      x: event.clientX - (boundsRect?.left ?? 0),
      y: event.clientY - (boundsRect?.top ?? 0),
    }
  }

  const flushView = useCallback(() => {
    if (viewFrameRef.current) {
      window.cancelAnimationFrame(viewFrameRef.current)
      viewFrameRef.current = 0
    }
    const pending = pendingViewRef.current
    pendingViewRef.current = null
    if (pending) onViewChange(pending, pendingViewKindRef.current)
  }, [onViewChange])

  const queueView = useCallback(
    (next: Viewport, kind: 'pan' | 'zoom') => {
      pendingViewRef.current = next
      pendingViewKindRef.current = kind
      if (viewFrameRef.current) return
      viewFrameRef.current = window.requestAnimationFrame(() => {
        viewFrameRef.current = 0
        const pending = pendingViewRef.current
        pendingViewRef.current = null
        if (pending) onViewChange(pending, pendingViewKindRef.current)
      })
    },
    [onViewChange],
  )

  useEffect(
    () => () => {
      if (viewFrameRef.current) window.cancelAnimationFrame(viewFrameRef.current)
    },
    [],
  )

  const sampleAt = useCallback(
    (px: number): number | null => {
      const rect = plotRect
      if (px < rect.x || px > rect.x + rect.width) return null
      const value = pxToX(px, renderView, rect)
      if (data.x.length === 0) return Math.round(value)
      const index = nearestIndex(data.x, value)
      return data.x[index] ?? Math.round(value)
    },
    [data.x, plotRect, renderView],
  )

  const startHandleDrag = (
    event: ReactPointerEvent<HTMLDivElement>,
    kind: 'start' | 'end',
  ) => {
    if (event.button !== 0 && event.pointerType === 'mouse') return
    if (!onRangeChange) return
    const current = selectionRef.current
    if (current.start === null || current.end === null) return
    const point = pointerPosition(event)
    const clampedStartX = Math.min(Math.max(point.x, plotRect.x), plotRect.x + plotRect.width)
    const initialSample = sampleAt(clampedStartX)
    if (initialSample === null) return

    event.preventDefault()
    event.stopPropagation()
    const target = event.currentTarget
    try {
      target.setPointerCapture(event.pointerId)
    } catch {
      // pointer capture is best-effort; window listeners still handle the drag
    }
    const drag: HandleDrag = {
      pointerId: event.pointerId,
      kind,
      startPointX: point.x,
      startPointY: point.y,
      initialSample,
      moved: false,
      active: false,
      timer: 0,
    }
    const activate = () => {
      if (drag.active) return
      drag.active = true
      setHandleActive(kind)
    }
    drag.timer = window.setTimeout(activate, 160)
    handleDragRef.current = drag
    setHoverState(null)

    const finish = (upEvent: PointerEvent, cancelled = false) => {
      if (upEvent.pointerId !== drag.pointerId) return
      window.clearTimeout(drag.timer)
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', up)
      window.removeEventListener('pointercancel', cancel)
      handleDragRef.current = null
      setHandleActive(null)
      try {
        target.releasePointerCapture(drag.pointerId)
      } catch {
        // already released
      }
      if (!cancelled && !drag.moved && !drag.active) onSelect(drag.initialSample)
    }
    const move = (moveEvent: PointerEvent) => {
      if (moveEvent.pointerId !== drag.pointerId) return
      const stage = stageRef.current?.getBoundingClientRect()
      const x = moveEvent.clientX - (stage?.left ?? 0)
      const y = moveEvent.clientY - (stage?.top ?? 0)
      if (!drag.moved && Math.hypot(x - drag.startPointX, y - drag.startPointY) > 3) {
        drag.moved = true
        activate()
      }
      if (!drag.active) return
      const rect = plotRect
      const clampedX = Math.min(Math.max(x, rect.x), rect.x + rect.width)
      const sample = sampleAt(clampedX)
      if (sample === null) return
      const selectionNow = selectionRef.current
      if (selectionNow.start === null || selectionNow.end === null) return
      if (kind === 'start') {
        const nextStart = Math.max(bounds.first, Math.min(sample, selectionNow.end - 1))
        if (nextStart !== selectionNow.start) {
          onRangeChange({ start: nextStart, end: selectionNow.end })
        }
      } else {
        const nextEnd = Math.min(bounds.next, Math.max(sample, selectionNow.start + 1))
        if (nextEnd !== selectionNow.end) {
          onRangeChange({ start: selectionNow.start, end: nextEnd })
        }
      }
    }
    const up = (upEvent: PointerEvent) => finish(upEvent)
    const cancel = (cancelEvent: PointerEvent) => finish(cancelEvent, true)
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', up)
    window.addEventListener('pointercancel', cancel)
  }

  const handleContextMenu = (event: ReactMouseEvent<HTMLDivElement>) => {
    event.preventDefault()
    onClearRange?.()
  }

  const handlePointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (handleDragRef.current?.pointerId === event.pointerId) return
    if (event.button !== 0 && event.pointerType === 'mouse') return
    const point = pointerPosition(event)
    pointersRef.current.set(event.pointerId, point)
    if (pointersRef.current.size === 2) {
      const values = Array.from(pointersRef.current.values())
      pinchRef.current = {
        distance: Math.hypot(values[0].x - values[1].x, values[0].y - values[1].y),
        center: (values[0].x + values[1].x) / 2,
        view: renderView,
      }
      dragRef.current = null
      setDragging(true)
      return
    }
    if (pointersRef.current.size > 2) return
    event.currentTarget.setPointerCapture(event.pointerId)
    dragRef.current = {
      pointerId: event.pointerId,
      startX: point.x,
      startY: point.y,
      startView: renderView,
      moved: false,
    }
  }

  const handlePointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (handleDragRef.current?.pointerId === event.pointerId) return
    const point = pointerPosition(event)
    if (pointersRef.current.has(event.pointerId)) {
      pointersRef.current.set(event.pointerId, point)
    }

    if (pointersRef.current.size === 2 && pinchRef.current) {
      const values = Array.from(pointersRef.current.values())
      const distance = Math.hypot(values[0].x - values[1].x, values[0].y - values[1].y)
      const center = (values[0].x + values[1].x) / 2
      const start = pinchRef.current
      if (distance > 4 && start.distance > 4) {
        const factor = start.distance / distance
        const rect = plotRef.current
        const anchor = Math.max(
          start.view.start,
          Math.min(start.view.end, pxToX(start.center, start.view, rect)),
        )
        const span = Math.max(20, (start.view.end - start.view.start) * factor)
        const ratio = (anchor - start.view.start) / Math.max(1, start.view.end - start.view.start)
        const next = clampView(
          { start: anchor - span * ratio, end: anchor + span * (1 - ratio) },
          bounds.first,
          bounds.next,
          20,
        )
        queueView(next, 'zoom')
      }
      setDragging(true)
      return
    }

    const drag = dragRef.current
    if (drag && drag.pointerId === event.pointerId) {
      const dx = point.x - drag.startX
      const dy = point.y - drag.startY
      if (!drag.moved && Math.hypot(dx, dy) > 3) {
        drag.moved = true
        setDragging(true)
        setHoverState(null)
      }
      if (drag.moved) {
        const span = drag.startView.end - drag.startView.start
        const shift = (dx / Math.max(1, plotRef.current.width)) * span
        const next = clampView(
          {
            start: drag.startView.start - shift,
            end: drag.startView.end - shift,
          },
          bounds.first,
          bounds.next,
          20,
        )
        queueView(next, 'pan')
      }
      return
    }

    if (event.pointerType !== 'mouse' && event.pointerType !== 'pen') return
    const index = nearestIndex(data.x, pxToX(point.x, renderView, plotRef.current))
    if (index < 0) {
      setHoverState(null)
      return
    }
    const sample = data.x[index]
    const next: HoverCard = {
      index,
      sample,
      px: point.x,
      py: point.y,
    }
    setHoverState(next)
  }

  const handlePointerUp = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (handleDragRef.current?.pointerId === event.pointerId) return
    const point = pointerPosition(event)
    pointersRef.current.delete(event.pointerId)
    if (pointersRef.current.size < 2) pinchRef.current = null
    const drag = dragRef.current
    dragRef.current = null
    setDragging(false)
    if (!drag || drag.pointerId !== event.pointerId) {
      if (pointersRef.current.size === 0) setHoverState(null)
      return
    }
    flushView()
    if (drag.moved) {
      setHoverState(null)
      return
    }
    const sample = sampleAt(point.x)
    if (sample !== null) onSelect(sample)
  }

  const handlePointerLeave = () => {
    if (!dragging) setHoverState(null)
  }

  const wheelInput = useRef({ view: renderView, bounds, onViewChange, setHoverState })
  wheelInput.current = { view: renderView, bounds, onViewChange, setHoverState }

  useEffect(() => {
    const element = stageRef.current
    if (!element) return
    const onWheel = (event: WheelEvent) => {
      event.preventDefault()
      const current = wheelInput.current
      const boundsRect = element.getBoundingClientRect()
      const x = event.clientX - boundsRect.left
      const rect = plotRef.current
      if (x < rect.x || x > rect.x + rect.width) return
      const anchor = pxToX(x, current.view, rect)
      const factor = Math.exp(event.deltaY * 0.0014)
      let span = (current.view.end - current.view.start) * factor
      const maxSpan = Math.max(20, current.bounds.next - current.bounds.first)
      span = Math.min(maxSpan, Math.max(20, span))
      const ratio =
        (anchor - current.view.start) / Math.max(1, current.view.end - current.view.start)
      const next = clampView(
        { start: anchor - span * ratio, end: anchor + span * (1 - ratio) },
        current.bounds.first,
        current.bounds.next,
        20,
      )
      current.onViewChange(next, 'zoom')
      current.setHoverState(null)
    }
    element.addEventListener('wheel', onWheel, { passive: false })
    return () => element.removeEventListener('wheel', onWheel)
  }, [])

  const showEmpty = data.x.length === 0 || data.series.length === 0
  const hoverWidth = 228
  const cardHeight = hover ? Math.min(268, 58 + Math.min(data.series.length, 8) * 21) : 0
  const cardLeft = hover
    ? hover.px + 18 + hoverWidth > size.width
      ? hover.px - hoverWidth - 16
      : hover.px + 18
    : 0
  const cardTop = hover
    ? Math.max(12, Math.min(size.height - cardHeight - 16, hover.py - 28))
    : 0

  const hoverRows = hover
    ? data.series
        .map((series, index) => ({
          name: series.name,
          value: series.values[hover.index],
          color: seriesColor(index, theme),
          visible: visible[index] ?? true,
        }))
        .filter((row) => row.visible)
    : []

  const hasRange = selection.start !== null && selection.end !== null
  const startHandleX =
    selection.start !== null ? xToPx(selection.start, renderView, plotRect) : null
  const endHandleX = selection.end !== null ? xToPx(selection.end, renderView, plotRect) : null
  const showStartHandle =
    hasRange &&
    startHandleX !== null &&
    startHandleX >= plotRect.x - 10 &&
    startHandleX <= plotRect.x + plotRect.width + 10
  const showEndHandle =
    hasRange &&
    endHandleX !== null &&
    endHandleX >= plotRect.x - 10 &&
    endHandleX <= plotRect.x + plotRect.width + 10

  return (
    <div
      className={`chart-stage ${dragging ? 'is-dragging' : ''} ${readonly ? 'is-readonly' : ''}`}
      ref={stageRef}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      onPointerCancel={handlePointerUp}
      onPointerLeave={handlePointerLeave}
      onDoubleClick={onResume}
      onContextMenu={handleContextMenu}
      role="img"
      aria-label="串口数据曲线图"
    >
      <canvas className="chart-canvas chart-base" ref={baseRef} />
      <canvas className="chart-canvas chart-overlay" ref={overlayRef} />
      {showStartHandle && (
        <div
          className={cx('range-handle', 'range-handle-start', handleActive === 'start' && 'is-active')}
          style={{ left: startHandleX, top: plotRect.y, height: plotRect.height }}
          onPointerDown={(event) => startHandleDrag(event, 'start')}
          title="拖动区间起点；单击重新选区"
          aria-label="拖动区间起点"
        >
          <span className="range-handle-grip" />
        </div>
      )}
      {showEndHandle && (
        <div
          className={cx('range-handle', 'range-handle-end', handleActive === 'end' && 'is-active')}
          style={{ left: endHandleX, top: plotRect.y, height: plotRect.height }}
          onPointerDown={(event) => startHandleDrag(event, 'end')}
          title="拖动区间终点；单击重新选区"
          aria-label="拖动区间终点"
        >
          <span className="range-handle-grip" />
        </div>
      )}
      {hover && hoverRows.length > 0 && (
        <div
          className="hover-card"
          style={{ left: cardLeft, top: cardTop, width: hoverWidth }}
          aria-hidden
        >
          <div className="hover-card-head">
            <span>样本</span>
            <strong>#{formatInt(hover.sample)}</strong>
          </div>
          <div className="hover-card-body">
            {hoverRows.map((row) => (
              <div className="hover-row" key={row.name}>
                <span className="legend-dot" style={{ background: row.color }} />
                <span className="hover-name">{row.name}</span>
                <span className="hover-value">{formatValue(row.value)}</span>
              </div>
            ))}
          </div>
          {data.series.length > 8 && <div className="hover-more">滚动图例查看全部通道</div>}
        </div>
      )}
      {showEmpty && (
        <div className="chart-empty">
          <div className="empty-orbit" aria-hidden>
            <span />
          </div>
          <strong>{emptyTitle}</strong>
          <p>{emptyHint}</p>
        </div>
      )}
    </div>
  )
}
