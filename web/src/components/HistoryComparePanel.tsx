import { useEffect, useState } from 'react'
import { ArrowUpRight, History, Layers3 } from 'lucide-react'
import type { SessionInfo } from '../types'
import { useHistorySession } from '../hooks/useHistory'
import { ChartCanvas } from './ChartCanvas'
import { Select } from './ui/Select'
import { IconButton } from './ui/Button'
import { formatInt } from '../lib/format'

interface HistoryComparePanelProps {
  sessions: SessionInfo[]
  selectedId: string | null
  onSelect: (id: string) => void
  onManage: () => void
  visible: boolean[]
  activeChannel: number
  smooth: boolean
}

export function HistoryComparePanel({
  sessions,
  selectedId,
  onSelect,
  onManage,
  visible,
  activeChannel,
  smooth,
}: HistoryComparePanelProps) {
  const { session, data, view, loading, error, setViewport } = useHistorySession(selectedId)
  const [localView, setLocalView] = useState(view)

  useEffect(() => {
    setLocalView(view)
  }, [view])

  const options = sessions.map((item) => ({
    value: item.id,
    label: `${item.name} · ${formatInt(item.samples)} 样`,
  }))

  if (sessions.length === 0) {
    return (
      <section className="history-compare-empty">
        <div className="empty-orb small" aria-hidden>
          <History size={20} />
        </div>
        <div>
          <strong>还没有历史记录</strong>
          <span>保存当前缓冲后，就能在这里与实时曲线并排查看。</span>
        </div>
        <button type="button" className="text-link" onClick={onManage}>
          打开历史
          <ArrowUpRight size={13} />
        </button>
      </section>
    )
  }

  return (
    <section className="chart-card history-compare">
      <header className="chart-head compact">
        <div className="chart-head-left">
          <span className="chart-kicker history">
            <Layers3 size={12} />
            历史对照
          </span>
          <Select
            compact
            label="历史会话"
            value={selectedId ?? ''}
            options={options}
            onChange={(event) => onSelect(event.target.value)}
            className="history-select"
          />
          {session && (
            <span className="chart-meta-inline">
              {formatInt(session.samples)} 样本 · {session.channels} 通道
            </span>
          )}
        </div>
        <div className="chart-head-right">
          <IconButton label="打开历史页" onClick={onManage}>
            <ArrowUpRight size={15} />
          </IconButton>
        </div>
      </header>
      <div className="chart-stage-wrap">
        {error ? (
          <div className="chart-empty small">
            <strong>无法读取历史会话</strong>
            <p>{error}</p>
          </div>
        ) : loading && data.x.length === 0 ? (
          <div className="chart-skeleton" aria-label="正在加载历史会话">
            <span />
          </div>
        ) : (
          <ChartCanvas
            data={data}
            view={localView}
            selection={{ start: null, end: null }}
            smooth={smooth}
            bounds={{ first: 0, next: Math.max(1, session?.samples ?? 1) }}
            visible={visible}
            activeChannel={activeChannel}
            onSelect={() => undefined}
            onViewChange={(next) => {
              setLocalView(next)
              setViewport(next)
            }}
            onResume={() => {
              const next = { start: 0, end: Math.max(1, session?.samples ?? 1) }
              setLocalView(next)
              setViewport(next)
            }}
            emptyTitle="历史会话为空"
            emptyHint="这条记录没有可绘制的样本。"
            readonly
          />
        )}
      </div>
    </section>
  )
}
