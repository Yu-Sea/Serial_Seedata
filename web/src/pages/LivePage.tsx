import {
  useEffect,
  useRef,
  useState,
  type CSSProperties,
  type PointerEvent as ReactPointerEvent,
} from 'react'
import {
  Activity,
  AlertTriangle,
  Download,
  GitCompareArrows,
  PanelBottom,
  Pause,
  Play,
  PlugZap,
  RefreshCw,
  Save,
  ScanLine,
  Trash2,
  Unplug,
  Wifi,
  X,
} from 'lucide-react'
import { useApp } from '../app/AppContext'
import { useLiveData } from '../hooks/useLiveData'
import { usePorts } from '../hooks/usePorts'
import { useHistoryList } from '../hooks/useHistory'
import { ChartCanvas } from '../components/ChartCanvas'
import { ChannelLegend } from '../components/ChannelLegend'
import { RangePanel } from '../components/RangePanel'
import { ErrorDetailPanel } from '../components/ErrorDetailPanel'
import { HistoryComparePanel } from '../components/HistoryComparePanel'
import { InspectorDrawer } from '../components/InspectorDrawer'
import { Button, IconButton } from '../components/ui/Button'
import { Select } from '../components/ui/Select'
import { Modal } from '../components/ui/Modal'
import { cx } from '../lib/cx'
import { readCookie, writeCookie } from '../lib/cookie'
import { formatInt, isTypingTarget } from '../lib/format'
import type { Baseline, ChartData, ErrorMode, RangeSelection } from '../types'

const SERIAL_KEY = 'seedata.serial.v1'
const SERIAL_COOKIE = 'seedata_serial'

function readSerialSettings(): { port: string; baud: string; autoReconnect: boolean } {
  try {
    const raw = readCookie(SERIAL_COOKIE) ?? window.localStorage.getItem(SERIAL_KEY)
    if (raw) {
      const parsed = JSON.parse(raw) as Record<string, unknown>
      return {
        port: typeof parsed.port === 'string' ? parsed.port : '',
        baud: typeof parsed.baud === 'string' ? parsed.baud : '115200',
        autoReconnect: parsed.autoReconnect !== false,
      }
    }
  } catch {
    // ignore malformed local preferences
  }
  return { port: '', baud: '115200', autoReconnect: true }
}

function defaultSessionName(): string {
  const now = new Date()
  const pad = (value: number) => String(value).padStart(2, '0')
  return `调试记录 ${pad(now.getMonth() + 1)}-${pad(now.getDate())} ${pad(now.getHours())}:${pad(now.getMinutes())}:${pad(now.getSeconds())}`
}

interface LivePageProps {
  active: boolean
  onNavigateHistory: () => void
}

export function LivePage({ active, onNavigateHistory }: LivePageProps) {
  const { desktop, readOnly, prefs, toast } = useApp()
  const live = useLiveData(prefs.viewSamples)
  const ports = usePorts(desktop)
  const history = useHistoryList()
  const [visible, setVisible] = useState<boolean[]>([])
  const [activeChannel, setActiveChannel] = useState(-1)
  const [selection, setSelection] = useState<RangeSelection>({ start: null, end: null })
  const [rangeSnapshot, setRangeSnapshot] = useState<ChartData | null>(null)
  const [compareA, setCompareA] = useState(0)
  const [compareB, setCompareB] = useState(1)
  const [baseline, setBaseline] = useState<Baseline>('A')
  const [detailOpen, setDetailOpen] = useState(false)
  const [errorMode, setErrorMode] = useState<ErrorMode>('value')
  const [absoluteError, setAbsoluteError] = useState(false)
  const [split, setSplit] = useState(false)
  const [splitRatio, setSplitRatio] = useState(0.5)
  const [drawerOpen, setDrawerOpen] = useState(false)
  const [selectedHistoryId, setSelectedHistoryId] = useState<string | null>(null)
  const stackRef = useRef<HTMLDivElement>(null)
  const splitGhostRef = useRef<HTMLDivElement>(null)
  const lastError = useRef<string | null>(null)
  const serial = useRef(readSerialSettings())
  const [port, setPort] = useState(serial.current.port)
  const [baud, setBaud] = useState(serial.current.baud)
  const [autoReconnect, setAutoReconnect] = useState(serial.current.autoReconnect)
  const [saveOpen, setSaveOpen] = useState(false)
  const [exportOpen, setExportOpen] = useState(false)
  const [exportScope, setExportScope] = useState<'all' | 'range'>('all')
  const [clearOpen, setClearOpen] = useState(false)
  const [deleteRangeOpen, setDeleteRangeOpen] = useState(false)
  const [saveName, setSaveName] = useState(defaultSessionName())
  const [busy, setBusy] = useState<string | null>(null)
  const [exporting, setExporting] = useState(false)
  const shortcuts = useRef({ refreshPorts: ports.refresh, exportData: () => {} })

  const channelNames = live.meta?.channelNames ?? []
  const channelCount = channelNames.length
  const stats = live.meta?.stats
  const status = live.meta?.status ?? 'disconnected'
  const connected = Boolean(live.meta?.connected)

  useEffect(() => {
    setVisible((current) => {
      const next = channelNames.map((_, index) => current[index] ?? true)
      if (next.length === current.length && next.every((value, index) => value === current[index])) {
        return current
      }
      return next
    })
    if (activeChannel >= channelCount) setActiveChannel(-1)
  }, [activeChannel, channelCount, channelNames])

  useEffect(() => {
    if (channelCount === 0) return
    setCompareA((current) => Math.min(Math.max(0, current), channelCount - 1))
    setCompareB((current) => {
      const bounded = Math.min(Math.max(0, current), channelCount - 1)
      return channelCount > 1 && bounded === compareA ? (compareA === 0 ? 1 : 0) : bounded
    })
  }, [channelCount, compareA])

  useEffect(() => {
    if (port) return
    if (ports.ports.length > 0) setPort(ports.ports[0].device)
  }, [port, ports.ports])

  useEffect(() => {
    const serialized = JSON.stringify({ port, baud, autoReconnect })
    writeCookie(SERIAL_COOKIE, serialized)
    try {
      window.localStorage.setItem(SERIAL_KEY, serialized)
    } catch {
      // Private browsing may reject storage; the cookie still carries it.
    }
  }, [autoReconnect, baud, port])

  useEffect(() => {
    if (!split) return
    void history.refresh()
    if (selectedHistoryId && history.list?.sessions.some((item) => item.id === selectedHistoryId)) return
    setSelectedHistoryId(history.list?.sessions[0]?.id ?? null)
  }, [split]) // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!split) return
    if (selectedHistoryId && history.list?.sessions.some((item) => item.id === selectedHistoryId)) return
    setSelectedHistoryId(history.list?.sessions[0]?.id ?? null)
  }, [history.list, selectedHistoryId, split])

  useEffect(() => {
    if (selection.start !== null && selection.end !== null) {
      setRangeSnapshot(live.data)
    } else {
      setRangeSnapshot(null)
    }
    // Deliberately only react to the marker pair: a completed range should be
    // a stable analysis snapshot while streaming continues.
  }, [selection.start, selection.end]) // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!live.error) return
    if (lastError.current === live.error) return
    lastError.current = live.error
    toast('danger', '数据连接异常', live.error)
  }, [live.error, toast])

  useEffect(() => {
    if (!active) return
    const onKeyDown = (event: KeyboardEvent) => {
      if (isTypingTarget(event.target)) return
      if (event.code === 'Space' && !event.repeat) {
        const target = event.target
        const interactive =
          target instanceof HTMLElement &&
          Boolean(target.closest('button, a, [role="button"]'))
        if (interactive) return
        event.preventDefault()
        if (live.follow) live.pauseFollow()
        else void live.resumeLive(true)
      } else if (event.key === 'F5') {
        event.preventDefault()
        void shortcuts.current.refreshPorts(true)
      } else if (event.key === 'Escape') {
        if (drawerOpen) setDrawerOpen(false)
        else setSelection({ start: null, end: null })
      } else if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 's' && !readOnly) {
        event.preventDefault()
        setSaveName(defaultSessionName())
        setSaveOpen(true)
      } else if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'e' && !readOnly) {
        event.preventDefault()
        void shortcuts.current.exportData()
      } else if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k' && !readOnly) {
        event.preventDefault()
        setClearOpen(true)
      } else if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'd') {
        event.preventDefault()
        setSplit((value) => !value)
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [active, readOnly, drawerOpen, live.follow, live.pauseFollow, live.resumeLive])

  const selectSample = (sample: number) => {
    // Freeze the viewport while measuring so the selected band cannot drift
    // away under the right-anchored live stream.
    live.pauseFollow()
    setSelection((current) => {
      if (current.start === null) return { start: sample, end: null }
      if (current.end === null) {
        if (sample === current.start) return { start: current.start, end: current.start + 1 }
        return { start: Math.min(sample, current.start), end: Math.max(sample, current.start) }
      }
      return { start: sample, end: null }
    })
  }

  const updateRange = (next: RangeSelection) => {
    live.pauseFollow()
    setSelection(next)
  }

  const toggleChannel = (index: number) => {
    setVisible((current) => current.map((value, item) => (item === index ? !value : value)))
  }

  const connect = async () => {
    if (busy) return
    setBusy('connect')
    try {
      if (connected) {
        await live.disconnect()
        toast('info', '串口已断开')
      } else {
        const numeric = Number(baud)
        if (!port) {
          toast('warning', '请选择串口', '请检查设备连接。')
          return
        }
        if (!Number.isFinite(numeric) || numeric < 300 || numeric > 4_000_000) {
          toast('warning', '波特率无效', '请输入 300 – 4,000,000 之间的数值。')
          return
        }
        await live.connect(port, numeric, autoReconnect)
        toast('success', '串口已连接', `${port} · ${numeric} baud`)
      }
    } catch (error) {
      toast('danger', '串口操作失败', error instanceof Error ? error.message : '未知错误')
    } finally {
      setBusy(null)
    }
  }

  const openSave = () => {
    if (!stats?.used) {
      toast('warning', '当前没有可保存的数据')
      return
    }
    setSaveName(defaultSessionName())
    setSaveOpen(true)
  }

  const confirmSave = async () => {
    if (busy) return
    setBusy('save')
    try {
      const saved = await live.save(saveName.trim() || undefined)
      setSaveOpen(false)
      toast('success', '已保存到历史', saved.name)
      await history.refresh()
      setSelectedHistoryId(saved.id)
    } catch (error) {
      toast('danger', '保存失败', error instanceof Error ? error.message : '未知错误')
    } finally {
      setBusy(null)
    }
  }

  const hasRange = selection.start !== null && selection.end !== null

  function openExport() {
    if (exporting || readOnly) return
    if (!stats?.used) {
      toast('warning', '当前没有可导出的数据')
      return
    }
    setExportScope(hasRange ? 'range' : 'all')
    setExportOpen(true)
  }

  async function confirmExport() {
    if (exporting || readOnly) return
    setExporting(true)
    try {
      const useRange = exportScope === 'range' && hasRange
      const result = await live.exportRange(
        useRange ? (selection.start as number) : undefined,
        useRange ? (selection.end as number) : undefined,
      )
      toast(
        'success',
        `已导出 ${formatInt(result.rows)} 行`,
        `${result.filename}${useRange ? ' · 当前区间' : ' · 当前缓冲'}`,
        window.desktopAPI
          ? {
              label: '在文件夹中显示',
              run: () => void window.desktopAPI?.showItemInFolder(result.path),
            }
          : undefined,
      )
      setExportOpen(false)
    } catch (error) {
      toast('danger', '导出失败', error instanceof Error ? error.message : '未知错误')
    } finally {
      setExporting(false)
    }
  }

  const confirmClear = async () => {
    if (busy) return
    setBusy('clear')
    try {
      await live.clear()
      setSelection({ start: null, end: null })
      setClearOpen(false)
      toast('info', '数据已清空')
    } catch (error) {
      toast('danger', '清空失败', error instanceof Error ? error.message : '未知错误')
    } finally {
      setBusy(null)
    }
  }

  const confirmDeleteRange = async () => {
    if (busy || selection.start === null || selection.end === null) return
    const start = selection.start
    const end = selection.end
    setBusy('delete-range')
    try {
      const result = await live.deleteRange(start, end)
      setDeleteRangeOpen(false)
      setSelection({ start: null, end: null })
      toast(
        'success',
        `已删除 ${formatInt(result.deleted)} 个样本`,
        `区间 #${formatInt(start)} – #${formatInt(end)}`,
      )
    } catch (error) {
      toast('danger', '删除区间失败', error instanceof Error ? error.message : '未知错误')
    } finally {
      setBusy(null)
    }
  }

  const startSplitDrag = (event: ReactPointerEvent<HTMLDivElement>) => {
    event.preventDefault()
    const element = stackRef.current
    const ghost = splitGhostRef.current
    if (!element || !ghost) return
    const rect = element.getBoundingClientRect()
    const dividerRect = event.currentTarget.getBoundingClientRect()
    let pendingRatio = splitRatio
    let pendingTop = dividerRect.top + dividerRect.height / 2 - rect.top
    let frame = 0
    ghost.style.display = 'block'
    ghost.style.top = `${pendingTop}px`
    document.body.classList.add('is-resizing-split')

    const paint = () => {
      frame = 0
      ghost.style.top = `${pendingTop}px`
    }
    const move = (moveEvent: PointerEvent) => {
      pendingTop = Math.max(8, Math.min(rect.height - 8, moveEvent.clientY - rect.top))
      const ratio = pendingTop / Math.max(1, rect.height)
      pendingRatio = Math.min(0.72, Math.max(0.28, ratio))
      if (!frame) frame = window.requestAnimationFrame(paint)
    }
    const finish = () => {
      if (frame) window.cancelAnimationFrame(frame)
      ghost.style.display = 'none'
      document.body.classList.remove('is-resizing-split')
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', finish)
      window.removeEventListener('pointercancel', finish)
      setSplitRatio(pendingRatio)
    }
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', finish)
    window.addEventListener('pointercancel', finish)
  }

  shortcuts.current = { refreshPorts: ports.refresh, exportData: openExport }

  const rangeSamples = hasRange
    ? Math.abs((selection.end as number) - (selection.start as number))
    : 0
  const exportRows =
    exportScope === 'range'
      ? Math.min(100000, rangeSamples)
      : Math.min(100000, stats?.used ?? 0)

  const portOptions = ports.ports.map((item) => ({ value: item.device, label: item.label }))
  if (port && !ports.ports.some((item) => item.device === port)) {
    portOptions.unshift({ value: port, label: `${port}（未检测到）` })
  }
  if (portOptions.length === 0) {
    portOptions.push({ value: '', label: '未发现串口' })
  }

  const statusLabel =
    status === 'connected' || status === 'demo'
      ? '已连接'
      : status === 'waiting'
        ? '等待设备'
        : status === 'connecting'
          ? '正在连接'
          : '未连接'

  const chartValues = live.meta?.lastValues ?? []
  const historySessions = history.list?.sessions ?? []
  const rangeSelection = selection
  const viewText = `${formatInt(Math.max(live.bounds.first, live.view.start))} – ${formatInt(live.view.end)}`

  const splitStyle = split
    ? ({ '--top-grow': splitRatio, '--bottom-grow': 1 - splitRatio } as CSSProperties)
    : undefined

  return (
    <div className="page live-page">
      <header className="page-topbar">
        <div className="page-heading">
          <div className="heading-line">
            <h1>调试</h1>
            <span className={cx('status-pill', `status-${status}`)}>
              <i />
              {statusLabel}
            </span>
            {readOnly && <span className="readonly-badge">只读</span>}
          </div>
          {connected && live.meta?.port && live.meta.port !== 'DEMO' && (
            <p className="page-subtitle">
              {live.meta.port} · {live.meta.baud ?? ''} baud
            </p>
          )}
        </div>

        <div className="page-toolbar">
          {!readOnly && (
            <div className="conn-cluster">
              <IconButton
                label={ports.loading ? '正在刷新串口' : '刷新串口 (F5)'}
                onClick={() => void ports.refresh(true)}
                disabled={connected || ports.loading}
              >
                <RefreshCw size={15} className={ports.loading ? 'spin' : undefined} />
              </IconButton>
              <Select
                compact
                label="串口"
                value={port}
                options={portOptions}
                onChange={(event) => setPort(event.target.value)}
                disabled={connected}
                className="port-select"
              />
              <div className="baud-field" data-disabled={connected}>
                <input
                  aria-label="波特率"
                  value={baud}
                  list="baud-rates"
                  onChange={(event) => setBaud(event.target.value)}
                  disabled={connected}
                  inputMode="numeric"
                />
                <datalist id="baud-rates">
                  {(live.meta?.limits.baudRates ?? [9600, 19200, 38400, 57600, 115200, 230400, 460800, 921600]).map(
                    (rate) => (
                      <option value={rate} key={rate} />
                    ),
                  )}
                </datalist>
              </div>
              <IconButton
                label={`自动重连${autoReconnect ? '已开启' : '已关闭'}`}
                active={autoReconnect}
                onClick={() => setAutoReconnect((value) => !value)}
                disabled={connected}
              >
                <Wifi size={15} />
              </IconButton>
              <Button
                variant={connected ? 'secondary' : 'primary'}
                size="sm"
                icon={connected ? <Unplug size={14} /> : <PlugZap size={14} />}
                loading={busy === 'connect'}
                onClick={() => void connect()}
              >
                {connected ? '断开' : '连接'}
              </Button>
            </div>
          )}

          {readOnly && (
            <div className="readonly-tools">
              <IconButton label="刷新" onClick={() => void live.refresh()}>
                <RefreshCw size={15} />
              </IconButton>
            </div>
          )}

          <div className="action-cluster">
            <Button
              variant={split ? 'soft' : 'ghost'}
              size="sm"
              icon={<PanelBottom size={14} />}
              onClick={() => setSplit((value) => !value)}
              title="上下分屏查看历史记录 (Ctrl+D)"
              className="label-collapse"
            >
              历史对照
            </Button>
            {!readOnly && (
              <>
                <Button
                  variant="ghost"
                  size="sm"
                  icon={<Save size={14} />}
                  onClick={openSave}
                  title="保存到历史 (Ctrl+S)"
                  className="label-collapse"
                >
                  保存
                </Button>
                <Button
                  variant="ghost"
                  size="sm"
                  icon={<Download size={14} />}
                  onClick={openExport}
                  title="导出 CSV (Ctrl+E)"
                  className="label-collapse"
                >
                  导出
                </Button>
                <IconButton
                  label="清空缓冲 (Ctrl+K)"
                  variant="danger"
                  onClick={() => setClearOpen(true)}
                  disabled={!stats?.used}
                >
                  <Trash2 size={15} />
                </IconButton>
              </>
            )}
          </div>
        </div>
      </header>

      <div
        ref={stackRef}
        className={cx('live-stack', split && 'is-split')}
        style={splitStyle}
      >
        <div className={cx('live-content-row', split && 'is-top-row')}>
          <section className={cx('chart-card live-chart', split && 'is-top')}>
          <header className="chart-head">
            <div className="chart-head-left">
              <span className={cx('chart-kicker', status === 'connected' || status === 'demo' ? 'live' : 'idle')}>
                {status === 'connected' || status === 'demo' ? <Activity size={12} /> : <Pause size={12} />}
                {status === 'connected' || status === 'demo' ? 'LIVE' : 'IDLE'}
              </span>
              <strong className="chart-title">实时曲线</strong>
              <span className="chart-meta-inline">
                {prefs.viewSamples} 点窗口 · {channelCount} 通道
              </span>
              <span className="chart-meta-inline hide-narrow">
                {formatInt(stats?.used ?? 0)} / {formatInt(stats?.capacity ?? 100000)} 样本
              </span>
            </div>
            <div className="chart-head-right">
              <span className="view-range" title={`当前视窗 ${viewText}`}>
                {viewText}
              </span>
              {!live.follow ? (
                <Button
                  variant="soft"
                  size="sm"
                  icon={<Play size={13} />}
                  onClick={() => void live.resumeLive(true)}
                  title="回到实时跟随"
                >
                  回到实时
                </Button>
              ) : (
                <span className="follow-chip">
                  <i />
                  跟随中
                </span>
              )}
              <Button
                variant={detailOpen ? 'soft' : 'ghost'}
                size="sm"
                icon={<GitCompareArrows size={13} />}
                onClick={() => setDetailOpen((value) => !value)}
                title="在曲线下方打开实时误差对比"
                aria-pressed={detailOpen}
              >
                详细对比
              </Button>
              {selection.start !== null && selection.end !== null && (
                <span className="range-chip">
                  <ScanLine size={12} />
                  {formatInt(Math.abs(selection.end - selection.start))} 样本
                  <button type="button" onClick={() => setSelection({ start: null, end: null })} aria-label="清除区间">
                    <X size={11} />
                  </button>
                </span>
              )}
            </div>
          </header>

          <div className="chart-stage-wrap">
            {live.error && live.meta === null ? (
              <div className="chart-empty">
                <AlertTriangle size={20} />
                <strong>无法连接后端</strong>
                <p>{live.error}</p>
                <Button size="sm" onClick={() => void live.refresh()}>
                  重试
                </Button>
              </div>
            ) : (
              <ChartCanvas
                data={live.data}
                view={live.view}
                selection={rangeSelection}
                smooth={prefs.smoothLines}
                bounds={live.bounds}
                visible={visible}
                activeChannel={activeChannel}
                onSelect={selectSample}
                onViewChange={live.setViewport}
                onResume={() => void live.resumeLive(true)}
                onRangeChange={updateRange}
                onClearRange={() => setSelection({ start: null, end: null })}
                smoothLive={live.follow}
                emptyTitle={connected ? '等待第一行数据' : '等待串口数据'}
                emptyHint={readOnly ? '等待主机数据' : '连接串口后开始接收数据'}
              />
            )}
            {prefs.showLegend && channelCount > 0 && (
              <ChannelLegend
                names={channelNames}
                visible={visible}
                values={chartValues}
                theme={prefs.theme}
                active={activeChannel}
                onActive={(index) => setActiveChannel(index === activeChannel ? -1 : index)}
                onToggle={toggleChannel}
              />
            )}
            <RangePanel
              data={rangeSnapshot ?? live.data}
              selection={rangeSelection}
              onClear={() => setSelection({ start: null, end: null })}
              a={compareA}
              b={compareB}
              baseline={baseline}
              onA={setCompareA}
              onB={setCompareB}
              onBaseline={setBaseline}
              onDetail={() => setDetailOpen((value) => !value)}
              detailOpen={detailOpen}
              onDelete={readOnly ? undefined : () => setDeleteRangeOpen(true)}
            />
          </div>
          {detailOpen && (
            <ErrorDetailPanel
              data={live.data}
              view={live.view}
              bounds={live.bounds}
              selection={rangeSelection}
              a={compareA}
              b={compareB}
              mode={errorMode}
              absolute={absoluteError}
              theme={prefs.theme}
              smoothLive={live.follow}
              onA={setCompareA}
              onB={setCompareB}
              onMode={setErrorMode}
              onAbsolute={setAbsoluteError}
              onViewChange={live.setViewport}
              onClose={() => setDetailOpen(false)}
            />
          )}
          <footer className="chart-foot">
            <span className="foot-live">
              <i className={cx('dot', connected && 'is-live')} />
              {connected ? '运行中' : '空闲'}
            </span>
            <span>接收 {formatInt(stats?.total ?? 0)} 行</span>
            {(stats?.parse_errors ?? 0) > 0 && (
              <span className="text-danger">
                解析错误 {formatInt(stats?.parse_errors ?? 0)}
              </span>
            )}
            <span className="foot-spacer" />

          </footer>
          </section>
          <InspectorDrawer open={drawerOpen} onToggle={() => setDrawerOpen((value) => !value)} />
        </div>

        {split && (
          <>
            <div className="split-ghost" ref={splitGhostRef} aria-hidden>
              <span />
            </div>
            <div
              className="split-divider"
              onPointerDown={startSplitDrag}
              role="separator"
              aria-label="调整上下分屏比例"
            >
              <span />
            </div>
            <HistoryComparePanel
              sessions={historySessions}
              selectedId={selectedHistoryId}
              onSelect={setSelectedHistoryId}
              onManage={onNavigateHistory}
              visible={visible}
              activeChannel={activeChannel}
              smooth={prefs.smoothLines}
            />
          </>
        )}
      </div>

      <Modal
        open={saveOpen}
        onClose={() => setSaveOpen(false)}
        title="确认保存到历史？"
        subtitle="确认后会写入程序目录 data/history，并占用一个历史会话名额。"
        footer={
          <>
            <Button variant="ghost" onClick={() => setSaveOpen(false)}>
              取消
            </Button>
            <Button variant="primary" loading={busy === 'save'} onClick={() => void confirmSave()}>
              确认保存
            </Button>
          </>
        }
      >
        <label className="field">
          <span>会话名称</span>
          <input
            value={saveName}
            maxLength={60}
            onChange={(event) => setSaveName(event.target.value)}
            onKeyDown={(event) => event.key === 'Enter' && void confirmSave()}
            placeholder="例如：PID 阶跃响应"
            autoFocus
          />
        </label>
        <div className="save-summary">
          <span>{formatInt(stats?.used ?? 0)} 样本</span>
          <span>{channelCount} 通道</span>
          <span>
            历史 {history.list?.count ?? 0} / {history.list?.max ?? 30}
          </span>
        </div>
        <p className="modal-copy">保存后可在历史页重新打开、对照或导出。</p>
      </Modal>

      <Modal
        open={exportOpen}
        onClose={() => setExportOpen(false)}
        title="确认导出 CSV？"
        subtitle="确认后才会写入文件；导出内容不会上传。"
        footer={
          <>
            <Button variant="ghost" onClick={() => setExportOpen(false)}>
              取消
            </Button>
            <Button variant="primary" loading={exporting} onClick={() => void confirmExport()}>
              确认导出
            </Button>
          </>
        }
      >
        <div className="export-choice" role="radiogroup" aria-label="导出范围">
          <button
            type="button"
            role="radio"
            aria-checked={exportScope === 'all'}
            className={cx(exportScope === 'all' && 'is-active')}
            onClick={() => setExportScope('all')}
          >
            <strong>当前缓冲</strong>
            <small>{formatInt(stats?.used ?? 0)} 样本</small>
          </button>
          <button
            type="button"
            role="radio"
            aria-checked={exportScope === 'range'}
            className={cx(exportScope === 'range' && 'is-active')}
            onClick={() => hasRange && setExportScope('range')}
            disabled={!hasRange}
          >
            <strong>当前区间</strong>
            <small>{hasRange ? `${formatInt(rangeSamples)} 样本` : '先在图表上设置起点和终点'}</small>
          </button>
        </div>
        <div className="save-summary">
          <span>{channelCount} 通道</span>
          <span>{formatInt(exportRows)} 行（上限 100,000）</span>
          <span>UTF-8 CSV</span>
        </div>
        <div className="export-path">
          写入 <code>data/exports/</code>，文件名由时间戳自动生成。
        </div>
        <p className="modal-copy">
          <code>sample</code> 列使用绝对样本号。导出完成后可以点击提示里的“在文件夹中显示”。
        </p>
      </Modal>

      <Modal
        open={clearOpen}
        onClose={() => setClearOpen(false)}
        title="清空数据？"
        subtitle="这不会删除已经保存的历史记录。"
        size="sm"
        footer={
          <>
            <Button variant="ghost" onClick={() => setClearOpen(false)}>
              取消
            </Button>
            <Button variant="danger" loading={busy === 'clear'} onClick={() => void confirmClear()}>
              清空
            </Button>
          </>
        }
      >
        <p className="modal-copy">
          将释放 {formatInt(stats?.used ?? 0)} 个样本。清空后曲线从 0 重新开始，串口连接不会中断。
        </p>
      </Modal>

      <Modal
        open={deleteRangeOpen}
        onClose={() => setDeleteRangeOpen(false)}
        title="删除该区间数据？"
        subtitle="只删除当前实时缓冲中的选中区间，不会删除已经保存的历史记录。"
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
          区间 <strong>#{formatInt(selection.start ?? 0)} – #{formatInt(selection.end ?? 0)}</strong>
          ，共 <strong>{formatInt(rangeSamples)}</strong> 个样本。删除后剩余样本会重新连续编号，无法恢复。
        </p>
        <div className="save-summary">
          <span>
            {formatInt(stats?.used ?? 0)} → {formatInt(Math.max(0, (stats?.used ?? 0) - rangeSamples))} 样本
          </span>
          <span>串口连接不会中断</span>
        </div>
      </Modal>
    </div>
  )
}
