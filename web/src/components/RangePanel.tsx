import { useEffect, useId, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react'
import { ScanLine, Trash2, X } from 'lucide-react'
import type { Baseline, ChartData, RangeSelection } from '../types'
import { computeRangeStats } from '../lib/range'
import { formatInt, formatPercent, formatSignedPercent, formatValue } from '../lib/format'
import { cx } from '../lib/cx'
import { Segmented } from './ui/Segmented'
import { Select } from './ui/Select'
import { IconButton } from './ui/Button'

interface RangePanelProps {
  data: ChartData
  selection: RangeSelection
  onClear: () => void
  compareEnabled?: boolean
  a: number
  b: number
  baseline: Baseline
  onA: (value: number) => void
  onB: (value: number) => void
  onBaseline: (value: Baseline) => void
  onDetail?: () => void
  detailOpen?: boolean
  onDelete?: () => void
}

function Sparkline({ values }: { values: number[] }) {
  const fillId = useId().replace(/:/g, '')
  if (values.length < 2) return <div className="range-spark is-empty" />
  const maxAbs = Math.max(0.001, ...values.map((value) => Math.abs(value)))
  const width = 300
  const height = 42
  const step = width / (values.length - 1)
  const points = values.map((value, index) => {
    const x = index * step
    const y = height / 2 - (value / maxAbs) * (height / 2 - 4)
    return `${x.toFixed(2)},${y.toFixed(2)}`
  })
  return (
    <svg className="range-spark" viewBox={`0 0 ${width} ${height}`} preserveAspectRatio="none" aria-hidden>
      <defs>
        <linearGradient id={fillId} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="var(--ice)" stopOpacity=".22" />
          <stop offset="1" stopColor="var(--ice)" stopOpacity="0" />
        </linearGradient>
      </defs>
      <line x1="0" y1={height / 2} x2={width} y2={height / 2} className="spark-zero" />
      <polyline points={points.join(' ')} className="spark-line" />
      <polygon
        points={`0,${height} ${points.join(' ')} ${width},${height}`}
        fill={`url(#${fillId})`}
        stroke="none"
      />
    </svg>
  )
}

export function RangePanel({
  data,
  selection,
  onClear,
  compareEnabled = true,
  a,
  b,
  baseline,
  onA,
  onB,
  onBaseline,
  onDetail,
  detailOpen,
  onDelete,
}: RangePanelProps) {
  const cardRef = useRef<HTMLDivElement>(null)
  const [position, setPosition] = useState<{ x: number; y: number } | null>(null)
  const names = data.series.map((series) => series.name)
  const hasStart = selection.start !== null
  const hasEnd = selection.end !== null
  const stats = useMemo(
    () => computeRangeStats(data, selection, a, b, baseline),
    [a, b, baseline, data, selection],
  )

  const startDrag = (event: ReactPointerEvent<HTMLDivElement>) => {
    if ((event.target as HTMLElement).closest('button')) return
    if (event.button !== 0 && event.pointerType === 'mouse') return
    const card = cardRef.current
    const parent = card?.parentElement
    if (!card || !parent) return
    event.preventDefault()
    const parentRect = parent.getBoundingClientRect()
    const cardRect = card.getBoundingClientRect()
    const originX = cardRect.left - parentRect.left
    const originY = cardRect.top - parentRect.top
    const startX = event.clientX
    const startY = event.clientY
    const clamp = (x: number, y: number) => ({
      x: Math.min(Math.max(8, x), Math.max(8, parent.clientWidth - card.offsetWidth - 8)),
      y: Math.min(Math.max(8, y), Math.max(8, parent.clientHeight - card.offsetHeight - 8)),
    })
    setPosition({ x: originX, y: originY })
    document.body.classList.add('is-dragging-card')
    const move = (moveEvent: PointerEvent) => {
      if (moveEvent.pointerId !== event.pointerId) return
      setPosition(clamp(originX + moveEvent.clientX - startX, originY + moveEvent.clientY - startY))
    }
    const finish = (upEvent: PointerEvent) => {
      if (upEvent.pointerId !== event.pointerId) return
      document.body.classList.remove('is-dragging-card')
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', finish)
      window.removeEventListener('pointercancel', finish)
    }
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', finish)
    window.addEventListener('pointercancel', finish)
  }

  useEffect(() => {
    const card = cardRef.current
    const parent = card?.parentElement
    if (!card || !parent) return
    const reclamp = () =>
      setPosition((current) => {
        if (!current) return current
        const maxX = Math.max(8, parent.clientWidth - card.offsetWidth - 8)
        const maxY = Math.max(8, parent.clientHeight - card.offsetHeight - 8)
        const next = {
          x: Math.min(Math.max(8, current.x), maxX),
          y: Math.min(Math.max(8, current.y), maxY),
        }
        return next.x === current.x && next.y === current.y ? current : next
      })
    const observer = new ResizeObserver(reclamp)
    observer.observe(parent)
    window.addEventListener('resize', reclamp)
    reclamp()
    return () => {
      observer.disconnect()
      window.removeEventListener('resize', reclamp)
    }
  }, [detailOpen])

  const positionStyle = position
    ? { left: position.x, top: position.y, right: 'auto', bottom: 'auto' }
    : undefined

  if (!hasStart) return null

  if (!hasEnd) {
    return (
      <div className="range-panel is-waiting" ref={cardRef} style={positionStyle}>
        <div className="range-head" onPointerDown={startDrag} title="拖动区间卡片">
          <span className="range-title">
            <ScanLine size={14} />
            区间标记
          </span>
          <IconButton label="清除标记" size="sm" onClick={onClear}>
            <X size={14} />
          </IconButton>
        </div>
        <p className="range-hint">
          起点 <strong>#{formatInt(selection.start)}</strong>
          <span>再点击曲线上的另一处，设置终点并计算区间误差。</span>
        </p>
        <div className="range-mini">
          <span>第三次点击会清除标记，并从新位置重新开始。</span>
        </div>
      </div>
    )
  }

  const options = names.map((name, index) => ({ value: String(index), label: name }))
  const compare = stats?.compare ?? null

  return (
    <div className="range-panel" ref={cardRef} style={positionStyle}>
      <div className="range-head" onPointerDown={startDrag} title="拖动区间卡片">
        <span className="range-title">
          <ScanLine size={14} />
          区间分析
        </span>
        <span className="range-count">
          <i className="range-triangle" />
          {formatInt(stats?.count ?? 0)} 样本
        </span>
        {onDetail && (
          <button
            type="button"
            className={cx('range-detail-btn', detailOpen && 'is-active')}
            onClick={onDetail}
            aria-pressed={Boolean(detailOpen)}
          >
            详细对比
          </button>
        )}
        <IconButton label="清除标记" size="sm" onClick={onClear}>
          <X size={14} />
        </IconButton>
      </div>

      <div className="range-endpoints">
        <span>
          <i className="endpoint-dot endpoint-start" />
          #{formatInt(selection.start)}
        </span>
        <span className="range-arrow">→</span>
        <span>
          <i className="endpoint-dot endpoint-end" />
          #{formatInt(selection.end)}
        </span>
        <strong>
          Δ {formatInt(Math.abs((selection.end ?? 0) - (selection.start ?? 0)))}
        </strong>
      </div>

      {compareEnabled && names.length >= 2 && compare ? (
        <>
          <div className="range-controls">
            <Select
              compact
              label="通道 A"
              value={String(a)}
              onChange={(event) => onA(Number(event.target.value))}
              options={options}
            />
            <span className="range-vs">vs</span>
            <Select
              compact
              label="通道 B"
              value={String(b)}
              onChange={(event) => onB(Number(event.target.value))}
              options={options}
            />
            <Segmented
              label="误差基准"
              value={baseline}
              onChange={onBaseline}
              options={[
                { value: 'A', label: 'A' },
                { value: 'B', label: 'B' },
                { value: 'SYM', label: '对称' },
              ]}
            />
          </div>

          <div className="range-metrics">
            <div>
              <span>平均 |误差|</span>
              <strong>{formatPercent(compare.meanAbsRate)}</strong>
            </div>
            <div>
              <span>最大 |误差|</span>
              <strong>{formatPercent(compare.maxAbsRate)}</strong>
            </div>
            <div>
              <span>当前误差</span>
              <strong>{formatSignedPercent(compare.currentRate)}</strong>
            </div>
          </div>
          <Sparkline values={compare.spark} />
          <div className="range-foot">
            <span>
              {formatValue(compare.currentA)} <i>→</i> {formatValue(compare.currentB)}
            </span>
            <span>{formatInt(compare.valid)} 对有效 · {formatInt(compare.skipped)} 对基准≈0</span>
          </div>
        </>
      ) : (
        <div className="range-channel-stats">
          {stats?.channels.map((channel) => (
            <div key={channel.name}>
              <span>{channel.name}</span>
              <strong>{formatValue(channel.mean)}</strong>
              <small>
                {formatValue(channel.min)} … {formatValue(channel.max)}
              </small>
            </div>
          ))}
        </div>
      )}

      {onDelete && (
        <button
          type="button"
          className="range-delete-btn"
          onClick={onDelete}
          title="删除该区间内的样本（也可在图表区间内右键）"
        >
          <Trash2 size={12} />
          删除该区间数据
        </button>
      )}
    </div>
  )
}
