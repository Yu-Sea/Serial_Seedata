import { useEffect, useMemo, useRef, useState, type ChangeEvent } from 'react'
import {
  Archive,
  CalendarDays,
  Download,
  FileClock,
  Pencil,
  RefreshCw,
  Search,
  Trash2,
  Upload,
  X,
} from 'lucide-react'
import { useApp } from '../app/AppContext'
import { api } from '../api'
import { useHistoryList, useHistorySession } from '../hooks/useHistory'
import { ChartCanvas } from '../components/ChartCanvas'
import { ChannelLegend } from '../components/ChannelLegend'
import { RangePanel } from '../components/RangePanel'
import { Button, IconButton } from '../components/ui/Button'
import { Modal } from '../components/ui/Modal'
import { cx } from '../lib/cx'
import { formatBytes, formatFullDate, formatInt } from '../lib/format'
import type { Baseline, ChartData, RangeSelection } from '../types'

interface HistoryPageProps {
  active: boolean
  onNavigateLive: () => void
}

export function HistoryPage({ active, onNavigateLive }: HistoryPageProps) {
  const { prefs, readOnly, toast } = useApp()
  const history = useHistoryList()
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [search, setSearch] = useState('')
  const [visible, setVisible] = useState<boolean[]>([])
  const [activeChannel, setActiveChannel] = useState(-1)
  const [selection, setSelection] = useState<RangeSelection>({ start: null, end: null })
  const [rangeSnapshot, setRangeSnapshot] = useState<ChartData | null>(null)
  const [rangeA, setRangeA] = useState(0)
  const [rangeB, setRangeB] = useState(1)
  const [baseline, setBaseline] = useState<Baseline>('A')
  const [renameOpen, setRenameOpen] = useState(false)
  const [deleteOpen, setDeleteOpen] = useState(false)
  const [deleteRangeOpen, setDeleteRangeOpen] = useState(false)
  const [renameValue, setRenameValue] = useState('')
  const [busy, setBusy] = useState<string | null>(null)
  const [exporting, setExporting] = useState(false)
  const [exportOpen, setExportOpen] = useState(false)
  const [importing, setImporting] = useState(false)
  const importRef = useRef<HTMLInputElement>(null)
  const errorRef = useRef<string | null>(null)
  const sessions = history.list?.sessions ?? []
  const selected = useMemo(
    () => sessions.find((item) => item.id === selectedId) ?? null,
    [selectedId, sessions],
  )
  const detail = useHistorySession(selectedId)
  const names = detail.session?.channelNames ?? detail.data.series.map((series) => series.name)

  useEffect(() => {
    if (!active) return
    void history.refresh()
  }, [active]) // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (sessions.length === 0) {
      setSelectedId(null)
      return
    }
    if (!selectedId || !sessions.some((item) => item.id === selectedId)) {
      setSelectedId(sessions[0].id)
    }
  }, [selectedId, sessions])

  useEffect(() => {
    setSelection({ start: null, end: null })
    setActiveChannel(-1)
  }, [selectedId])

  useEffect(() => {
    if (selection.start !== null && selection.end !== null) {
      setRangeSnapshot(detail.data)
    } else {
      setRangeSnapshot(null)
    }
  }, [selection.start, selection.end]) // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    setVisible((current) => {
      const next = names.map((_, index) => current[index] ?? true)
      if (next.length === current.length && next.every((value, index) => value === current[index])) {
        return current
      }
      return next
    })
    if (activeChannel >= names.length) setActiveChannel(-1)
  }, [activeChannel, names])

  useEffect(() => {
    if (names.length === 0) return
    setRangeA((current) => Math.min(Math.max(0, current), names.length - 1))
    setRangeB((current) => {
      const bounded = Math.min(Math.max(0, current), names.length - 1)
      return names.length > 1 && bounded === rangeA ? (rangeA === 0 ? 1 : 0) : bounded
    })
  }, [names.length, rangeA])

  useEffect(() => {
    if (!history.error) return
    if (errorRef.current === history.error) return
    errorRef.current = history.error
    toast('danger', '无法读取历史记录', history.error)
  }, [history.error, toast])

  useEffect(() => {
    if (!detail.error) return
    if (errorRef.current === detail.error) return
    errorRef.current = detail.error
    toast('danger', '无法打开历史会话', detail.error)
  }, [detail.error, toast])

  const filtered = useMemo(() => {
    const term = search.trim().toLowerCase()
    if (!term) return sessions
    return sessions.filter(
      (item) =>
        item.name.toLowerCase().includes(term) ||
        item.port.toLowerCase().includes(term) ||
        item.channelNames.join(' ').toLowerCase().includes(term),
    )
  }, [search, sessions])

  const values = useMemo(() => {
    return detail.data.series.map((series) => {
      for (let index = series.values.length - 1; index >= 0; index -= 1) {
        if (Number.isFinite(series.values[index])) return series.values[index]
      }
      return null
    })
  }, [detail.data])

  const selectSample = (sample: number) => {
    setSelection((current) => {
      if (current.start === null) return { start: sample, end: null }
      if (current.end === null) {
        if (sample === current.start) return { start: current.start, end: current.start + 1 }
        return { start: Math.min(sample, current.start), end: Math.max(sample, current.start) }
      }
      return { start: sample, end: null }
    })
  }

  const hasRange = selection.start !== null && selection.end !== null
  const rangeSamples = hasRange
    ? Math.abs((selection.end as number) - (selection.start as number))
    : 0

  const confirmDeleteRange = async () => {
    if (!selected || busy || selection.start === null || selection.end === null) return
    const start = selection.start
    const end = selection.end
    setBusy('delete-range')
    try {
      const result = await api.deleteHistoryRange(selected.id, start, end)
      setDeleteRangeOpen(false)
      setSelection({ start: null, end: null })
      await history.refresh()
      detail.reload()
      toast(
        'success',
        `已删除 ${formatInt(result.deleted)} 个样本`,
        `${result.session.name} · 剩余 ${formatInt(result.session.samples)} 样本`,
      )
    } catch (error) {
      toast('danger', '删除区间失败', error instanceof Error ? error.message : '未知错误')
    } finally {
      setBusy(null)
    }
  }

  const handleImportFile = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0]
    event.target.value = ''
    if (!file || readOnly) return
    if (file.size > 32 * 1024 * 1024) {
      toast('warning', 'CSV 文件过大', '导入上限为 32 MB。')
      return
    }
    setImporting(true)
    try {
      const text = await file.text()
      const name = file.name.replace(/\.csv$/i, '').trim() || '导入会话'
      const result = await api.importHistory(text, name)
      await history.refresh()
      setSelectedId(result.session.id)
      toast(
        'success',
        `已导入 ${formatInt(result.rows)} 行`,
        `${result.session.name} · ${result.session.channels} 通道${result.truncated ? ` · 已忽略前 ${formatInt(result.truncated)} 行` : ''}`,
      )
    } catch (error) {
      toast('danger', '导入失败', error instanceof Error ? error.message : '未知错误')
    } finally {
      setImporting(false)
    }
  }

  const openRename = () => {
    if (!selected) return
    setRenameValue(selected.name)
    setRenameOpen(true)
  }

  const confirmRename = async () => {
    if (!selected || busy) return
    const name = renameValue.trim()
    if (!name) {
      toast('warning', '名称不能为空')
      return
    }
    setBusy('rename')
    try {
      await history.rename(selected.id, name)
      setRenameOpen(false)
      toast('success', '已重命名', name)
    } catch (error) {
      toast('danger', '重命名失败', error instanceof Error ? error.message : '未知错误')
    } finally {
      setBusy(null)
    }
  }

  const confirmDelete = async () => {
    if (!selected || busy) return
    setBusy('delete')
    try {
      await history.remove(selected.id)
      setDeleteOpen(false)
      const remaining = sessions.filter((item) => item.id !== selected.id)
      setSelectedId(remaining[0]?.id ?? null)
      toast('info', '历史会话已删除', selected.name)
    } catch (error) {
      toast('danger', '删除失败', error instanceof Error ? error.message : '未知错误')
    } finally {
      setBusy(null)
    }
  }

  const exportSession = async () => {
    if (!selected || exporting || readOnly) return
    setExporting(true)
    try {
      const result = await api.exportHistory(selected.id)
      toast('success', `已导出 ${formatInt(result.rows)} 行`, result.filename, window.desktopAPI
        ? { label: '在文件夹中显示', run: () => void window.desktopAPI?.showItemInFolder(result.path) }
        : undefined)
      setExportOpen(false)
    } catch (error) {
      toast('danger', '导出失败', error instanceof Error ? error.message : '未知错误')
    } finally {
      setExporting(false)
    }
  }

  return (
    <div className="page history-page">
      <header className="page-topbar">
        <div className="page-heading">
          <div className="heading-line">
            <h1>历史</h1>
            <span className="count-badge">
              {history.list?.count ?? 0} / {history.list?.max ?? 30}
            </span>
            {readOnly && <span className="readonly-badge">只读</span>}
          </div>
          <p className="page-subtitle">
            已保存 {formatBytes(history.list?.totalBytes ?? 0)} · 最多保留 {history.list?.max ?? 30} 条会话
          </p>
        </div>
        <div className="page-toolbar history-toolbar">
          <div className="search-field">
            <Search size={14} />
            <input
              placeholder="搜索名称、串口或通道"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              aria-label="搜索历史会话"
            />
            {search && (
              <button type="button" onClick={() => setSearch('')} aria-label="清除搜索">
                <X size={12} />
              </button>
            )}
          </div>
          <IconButton label="刷新历史列表" onClick={() => void history.refresh()}>
            <RefreshCw size={15} className={history.loading ? 'spin' : undefined} />
          </IconButton>
          {!readOnly && (
            <Button
              variant="ghost"
              size="sm"
              icon={<Upload size={14} />}
              loading={importing}
              onClick={() => importRef.current?.click()}
              title="导入导出的 CSV 格式"
            >
              导入
            </Button>
          )}
          {!readOnly && selected && (
            <>
              <Button variant="ghost" size="sm" icon={<Pencil size={14} />} onClick={openRename}>
                重命名
              </Button>
              <Button
                variant="ghost"
                size="sm"
                icon={<Download size={14} />}
                onClick={() => setExportOpen(true)}
              >
                导出
              </Button>
              <IconButton label="删除会话" variant="danger" onClick={() => setDeleteOpen(true)}>
                <Trash2 size={15} />
              </IconButton>
            </>
          )}
        </div>
        <input
          ref={importRef}
          type="file"
          accept=".csv,text/csv"
          hidden
          onChange={(event) => void handleImportFile(event)}
        />
      </header>

      <div className="history-layout">
        <aside className="session-panel">
          <div className="session-panel-head">
            <span>会话</span>
            <span>{filtered.length}</span>
          </div>
          <div className="session-list">
            {history.loading && sessions.length === 0 && (
              <div className="session-skeletons">
                {[0, 1, 2].map((index) => (
                  <div className="session-skeleton" key={index}>
                    <span />
                    <span />
                  </div>
                ))}
              </div>
            )}
            {!history.loading && sessions.length === 0 && (
              <div className="session-empty">
                <div className="empty-orb small" aria-hidden>
                  <Archive size={20} />
                </div>
                <strong>还没有历史会话</strong>
                <span>在调试页保存当前缓冲后，会话会出现在这里。</span>
                <button type="button" className="text-link" onClick={onNavigateLive}>
                  去调试页
                </button>
              </div>
            )}
            {sessions.length > 0 && filtered.length === 0 && (
              <div className="session-empty small">
                <strong>没有匹配的会话</strong>
                <span>试试名称、串口或通道号。</span>
              </div>
            )}
            {filtered.map((item) => (
              <button
                type="button"
                key={item.id}
                className={cx('session-row', item.id === selectedId && 'is-active')}
                onClick={() => setSelectedId(item.id)}
              >
                <span className="session-icon">
                  <FileClock size={16} />
                </span>
                <span className="session-copy">
                  <strong>{item.name}</strong>
                  <span className="session-meta">
                    <span>
                      <CalendarDays size={11} />
                      {formatFullDate(item.createdAt)}
                    </span>
                    <span>{formatInt(item.samples)} 样 · {item.channels} 通道</span>
                  </span>
                </span>
                <span className="session-size">{item.sizeLabel}</span>
              </button>
            ))}
          </div>
        </aside>

        <section className="chart-card history-chart">
          {selected ? (
            <>
              <header className="chart-head">
                <div className="chart-head-left">
                  <span className="chart-kicker history">
                    <Archive size={12} />
                    历史
                  </span>
                  <strong className="chart-title">{selected.name}</strong>
                  <span className="chart-meta-inline hide-narrow">
                    {formatFullDate(selected.createdAt)}
                  </span>
                  <span className="chart-meta-inline">
                    {formatInt(selected.samples)} 样本 · {selected.channels} 通道
                  </span>
                  {selected.port && (
                    <span className="chart-meta-inline hide-narrow">{selected.port} · {selected.baud} baud</span>
                  )}
                </div>
                <div className="chart-head-right">
                  <span className="view-range">
                    {formatInt(detail.view.start)} – {formatInt(detail.view.end)}
                  </span>
                  <Button
                    variant="ghost"
                    size="sm"
                    icon={<RefreshCw size={13} />}
                    onClick={() => {
                      const total = Math.max(1, selected.samples)
                      detail.setViewport({ start: 0, end: total })
                    }}
                    title="显示完整会话"
                  >
                    全览
                  </Button>
                </div>
              </header>
              <div className="chart-stage-wrap">
                <ChartCanvas
                  data={detail.data}
                  view={detail.view}
                  selection={selection}
                  smooth={prefs.smoothLines}
                  bounds={{ first: 0, next: Math.max(1, selected.samples) }}
                  visible={visible}
                  activeChannel={activeChannel}
                  onSelect={selectSample}
                  onViewChange={detail.setViewport}
                  onResume={() => detail.setViewport({ start: 0, end: Math.max(1, selected.samples) })}
                  onRangeChange={setSelection}
                  onClearRange={() => setSelection({ start: null, end: null })}
                  emptyTitle={detail.loading ? '正在载入会话' : '会话没有可绘制的数据'}
                  emptyHint={detail.loading ? '压缩会话正在读取…' : '这条历史记录可能是空的。'}
                />
                {prefs.showLegend && names.length > 0 && (
                  <ChannelLegend
                    names={names}
                    visible={visible}
                    values={values}
                    theme={prefs.theme}
                    active={activeChannel}
                    onActive={(index) => setActiveChannel(index === activeChannel ? -1 : index)}
                    onToggle={(index) =>
                      setVisible((current) => current.map((value, item) => (item === index ? !value : value)))
                    }
                  />
                )}
                <RangePanel
                  data={rangeSnapshot ?? detail.data}
                  selection={selection}
                  onClear={() => setSelection({ start: null, end: null })}
                  a={rangeA}
                  b={rangeB}
                  baseline={baseline}
                  onA={setRangeA}
                  onB={setRangeB}
                  onBaseline={setBaseline}
                  onDelete={readOnly ? undefined : () => setDeleteRangeOpen(true)}
                />
                {detail.loading && <div className="chart-loading-line" />}
              </div>
              <footer className="chart-foot">
                <span className="foot-live">
                  <i className="dot" />
                  {selected.sizeLabel} · 压缩存储
                </span>
                <span>{formatInt(selected.samples)} 样本</span>
                <span>{selected.channels} 通道</span>
                <span className="foot-spacer" />
              </footer>
            </>
          ) : (
            <div className="history-placeholder">
              <div className="empty-orb" aria-hidden>
                <Archive size={24} />
              </div>
              <strong>{sessions.length ? '选择一条会话' : '保存第一条历史会话'}</strong>
              <p>
                {sessions.length
                  ? '从左侧选择会话，查看完整曲线、区间统计与误差比。'
                  : '调试页的缓冲区可以保存为压缩会话，随时重新打开对照。'}
              </p>
              <Button variant="soft" size="sm" onClick={onNavigateLive}>
                去调试页
              </Button>
            </div>
          )}
        </section>
      </div>

      <Modal
        open={exportOpen}
        onClose={() => setExportOpen(false)}
        title="确认导出历史会话？"
        subtitle="确认后会写入程序目录 data/exports，导出内容不会上传。"
        size="sm"
        footer={
          <>
            <Button variant="ghost" onClick={() => setExportOpen(false)}>
              取消
            </Button>
            <Button variant="primary" loading={exporting} onClick={() => void exportSession()}>
              确认导出
            </Button>
          </>
        }
      >
        <p className="modal-copy">
          <strong>{selected?.name}</strong>
          <br />
          {selected
            ? `${formatInt(selected.samples)} 样本 · ${selected.channels} 通道 · ${selected.sizeLabel}`
            : ''}
        </p>
        <div className="save-summary">
          <span>{formatInt(Math.min(selected?.samples ?? 0, 100000))} 行</span>
          <span>UTF-8 CSV</span>
          <span>sample + 各通道</span>
        </div>
      </Modal>

      <Modal
        open={renameOpen}
        onClose={() => setRenameOpen(false)}
        title="重命名会话"
        subtitle="只修改显示名称，不会改动保存的样本。"
        size="sm"
        footer={
          <>
            <Button variant="ghost" onClick={() => setRenameOpen(false)}>
              取消
            </Button>
            <Button variant="primary" loading={busy === 'rename'} onClick={() => void confirmRename()}>
              保存
            </Button>
          </>
        }
      >
        <label className="field">
          <span>会话名称</span>
          <input
            value={renameValue}
            maxLength={60}
            onChange={(event) => setRenameValue(event.target.value)}
            onKeyDown={(event) => event.key === 'Enter' && void confirmRename()}
            autoFocus
          />
        </label>
      </Modal>

      <Modal
        open={deleteOpen}
        onClose={() => setDeleteOpen(false)}
        title="删除这条历史会话？"
        subtitle="删除后无法恢复。"
        size="sm"
        footer={
          <>
            <Button variant="ghost" onClick={() => setDeleteOpen(false)}>
              取消
            </Button>
            <Button variant="danger" loading={busy === 'delete'} onClick={() => void confirmDelete()}>
              删除
            </Button>
          </>
        }
      >
        <p className="modal-copy">
          <strong>{selected?.name}</strong>
          <br />
          {selected ? `${formatInt(selected.samples)} 样本 · ${selected.channels} 通道 · ${selected.sizeLabel}` : ''}
        </p>
      </Modal>

      <Modal
        open={deleteRangeOpen}
        onClose={() => setDeleteRangeOpen(false)}
        title="删除该区间数据？"
        subtitle="只删除这条历史会话中选中的区间，删除后无法恢复。"
        size="sm"
        footer={
          <>
            <Button variant="ghost" onClick={() => setDeleteRangeOpen(false)}>
              取消
            </Button>
            <Button
              variant="danger"
              loading={busy === 'delete-range'}
              onClick={() => void confirmDeleteRange()}
            >
              删除区间
            </Button>
          </>
        }
      >
        <p className="modal-copy">
          <strong>{selected?.name}</strong>
          <br />
          区间 <strong>#{formatInt(selection.start ?? 0)} – #{formatInt(selection.end ?? 0)}</strong>
          ，共 <strong>{formatInt(rangeSamples)}</strong> 个样本。删除后剩余样本会重新连续编号。
        </p>
        <div className="save-summary">
          <span>
            {formatInt(selected?.samples ?? 0)} → {formatInt(Math.max(0, (selected?.samples ?? 0) - rangeSamples))} 样本
          </span>
          <span>不会删除其他会话</span>
        </div>
      </Modal>
    </div>
  )
}
