import { useEffect, useRef, useState } from 'react'
import { Eye, EyeOff, GripVertical, Maximize2, Minimize2 } from 'lucide-react'
import type { ThemeMode } from '../types'
import { seriesColor } from '../chart/palette'
import { formatValue } from '../lib/format'
import { cx } from '../lib/cx'

interface ChannelLegendProps {
  names: string[]
  visible: boolean[]
  values: Array<number | null>
  theme: ThemeMode
  active: number
  onActive: (index: number) => void
  onToggle: (index: number) => void
}

interface LegendPosition {
  x: number
  y: number
}

const STORAGE_KEY = 'seedata.legend.v1'

function readStored(): { position: LegendPosition | null; collapsed: boolean } {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY)
    if (!raw) return { position: null, collapsed: false }
    const parsed = JSON.parse(raw) as Record<string, unknown>
    const position =
      parsed.position &&
      typeof parsed.position === 'object' &&
      Number.isFinite((parsed.position as Record<string, unknown>).x) &&
      Number.isFinite((parsed.position as Record<string, unknown>).y)
        ? {
            x: Number((parsed.position as Record<string, unknown>).x),
            y: Number((parsed.position as Record<string, unknown>).y),
          }
        : null
    return { position, collapsed: parsed.collapsed === true }
  } catch {
    return { position: null, collapsed: false }
  }
}

export function ChannelLegend({
  names,
  visible,
  values,
  theme,
  active,
  onActive,
  onToggle,
}: ChannelLegendProps) {
  const stored = useRef(readStored())
  const cardRef = useRef<HTMLElement>(null)
  const dragRef = useRef<{
    pointerId: number
    startX: number
    startY: number
    originX: number
    originY: number
  } | null>(null)
  const [position, setPosition] = useState<LegendPosition | null>(stored.current.position)
  const [collapsed, setCollapsed] = useState(stored.current.collapsed)

  const clampPosition = (x: number, y: number): LegendPosition => {
    const card = cardRef.current
    const parent = card?.parentElement
    if (!card || !parent) return { x, y }
    const maxX = Math.max(8, parent.clientWidth - card.offsetWidth - 8)
    const maxY = Math.max(8, parent.clientHeight - card.offsetHeight - 8)
    return {
      x: Math.min(Math.max(8, x), maxX),
      y: Math.min(Math.max(8, y), maxY),
    }
  }

  useEffect(() => {
    const timer = window.setTimeout(() => {
      try {
        window.localStorage.setItem(
          STORAGE_KEY,
          JSON.stringify({ position, collapsed }),
        )
      } catch {
        // Private mode can reject storage; the card still works for this session.
      }
    }, 220)
    return () => window.clearTimeout(timer)
  }, [collapsed, position])

  useEffect(() => {
    const onResize = () =>
      setPosition((current) => {
        if (!current) return current
        const next = clampPosition(current.x, current.y)
        return next.x === current.x && next.y === current.y ? current : next
      })
    const parent = cardRef.current?.parentElement
    const observer = parent ? new ResizeObserver(onResize) : null
    if (parent) observer?.observe(parent)
    window.addEventListener('resize', onResize)
    onResize()
    return () => {
      observer?.disconnect()
      window.removeEventListener('resize', onResize)
    }
  }, [collapsed])

  const startDrag = (event: React.PointerEvent<HTMLDivElement>) => {
    if (event.button !== 0 && event.pointerType === 'mouse') return
    const target = event.target as HTMLElement
    if (target.closest('button')) return
    const card = cardRef.current
    const parent = card?.parentElement
    if (!card || !parent) return
    event.preventDefault()
    const parentRect = parent.getBoundingClientRect()
    const cardRect = card.getBoundingClientRect()
    const originX = cardRect.left - parentRect.left
    const originY = cardRect.top - parentRect.top
    dragRef.current = {
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      originX,
      originY,
    }
    setPosition({ x: originX, y: originY })
    document.body.classList.add('is-dragging-legend')

    const move = (moveEvent: PointerEvent) => {
      if (moveEvent.pointerId !== dragRef.current?.pointerId) return
      const next = clampPosition(
        originX + moveEvent.clientX - dragRef.current.startX,
        originY + moveEvent.clientY - dragRef.current.startY,
      )
      setPosition(next)
    }
    const finish = (upEvent: PointerEvent) => {
      if (upEvent.pointerId !== dragRef.current?.pointerId) return
      dragRef.current = null
      document.body.classList.remove('is-dragging-legend')
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', finish)
      window.removeEventListener('pointercancel', finish)
    }
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', finish)
    window.addEventListener('pointercancel', finish)
  }

  if (names.length === 0) return null

  return (
    <aside
      ref={cardRef}
      className={cx('channel-legend', collapsed && 'is-collapsed')}
      style={position ? { left: position.x, top: position.y, right: 'auto' } : undefined}
      aria-label="通道列表"
    >
      <div className="legend-head" onPointerDown={startDrag} title="拖动通道卡片">
        <span className="legend-grip">
          <GripVertical size={11} />
          通道
        </span>
        <button
          type="button"
          className="legend-collapse"
          onClick={(event) => {
            event.stopPropagation()
            setCollapsed((value) => !value)
          }}
          aria-label={collapsed ? '展开通道卡片' : '收起通道卡片'}
          aria-expanded={!collapsed}
          title={collapsed ? '展开' : '收起'}
        >
          {collapsed ? <Maximize2 size={12} /> : <Minimize2 size={12} />}
        </button>
      </div>
      {!collapsed && (
        <div className="legend-list">
          {names.map((name, index) => {
            const color = seriesColor(index, theme)
            const isVisible = visible[index] ?? true
            return (
              <div
                className={cx(
                  'legend-row',
                  active === index && 'is-active',
                  !isVisible && 'is-hidden',
                )}
                key={name}
              >
                <button
                  type="button"
                  className="legend-toggle"
                  aria-label={`${isVisible ? '隐藏' : '显示'} ${name}`}
                  onClick={() => onToggle(index)}
                >
                  {isVisible ? <Eye size={12} /> : <EyeOff size={12} />}
                </button>
                <button
                  type="button"
                  className="legend-main"
                  onClick={() => onActive(index)}
                  title={`聚焦 ${name}`}
                >
                  <span className="legend-dot" style={{ background: color }} />
                  <span className="legend-name">{name}</span>
                  <span className="legend-value">{formatValue(values[index])}</span>
                </button>
              </div>
            )
          })}
        </div>
      )}
    </aside>
  )
}
