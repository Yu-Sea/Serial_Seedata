import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { api, streamUrl } from '../api'
import type { ChartData, LiveState, RawWindow, Viewport } from '../types'
import { clampView } from '../chart/math'

const LOCAL_LIMIT = 8000
const STREAM_MARGIN = 2400

function emptyData(): ChartData {
  return { x: [], series: [] }
}

function toChart(raw: RawWindow): ChartData {
  return {
    x: raw.x.slice(),
    series: raw.series.map((series) => ({
      name: series.name,
      values: Float32Array.from(series.values, (value) => (value == null ? NaN : value)),
    })),
  }
}

function trimData(data: ChartData, limit = LOCAL_LIMIT): ChartData {
  if (data.x.length <= limit) return data
  const remove = data.x.length - limit
  return {
    x: data.x.slice(remove),
    series: data.series.map((series) => ({
      name: series.name,
      values: series.values.slice(remove),
    })),
  }
}

function appendData(previous: ChartData, raw: RawWindow): ChartData {
  if (raw.x.length === 0) return previous
  if (previous.x.length === 0) return trimData(toChart(raw))
  if (previous.series.length !== raw.series.length) return trimData(toChart(raw))
  const lastX = previous.x[previous.x.length - 1]
  let keepFrom = 0
  while (keepFrom < raw.x.length && raw.x[keepFrom] <= lastX) keepFrom += 1
  if (keepFrom >= raw.x.length) return previous
  const additions = raw.x.length - keepFrom
  const nextX = previous.x.concat(raw.x.slice(keepFrom))
  const nextSeries = previous.series.map((series, index) => {
    const source = raw.series[index]
    const appended =
      source && source.name === series.name
        ? Float32Array.from(source.values.slice(keepFrom), (value) => (value == null ? NaN : value))
        : new Float32Array(additions).fill(NaN)
    const merged = new Float32Array(series.values.length + appended.length)
    merged.set(series.values, 0)
    merged.set(appended, series.values.length)
    return { name: series.name, values: merged }
  })
  return trimData({ x: nextX, series: nextSeries })
}

function followedView(meta: LiveState, spanSamples: number): Viewport {
  const first = meta.stats.first_index
  const next = meta.stats.next_index
  const span = Math.max(50, Math.min(spanSamples, meta.limits.maxSamples))
  // Empty/short buffers stay right-anchored: the first samples grow leftwards
  // from the newest edge instead of stretching from the left axis.
  if (next - first < span) return { start: next - span, end: next }
  return { start: Math.max(first, next - span), end: Math.max(next, first + span) }
}

export type SocketState = 'connecting' | 'open' | 'closed'

export interface LiveDataApi {
  meta: LiveState | null
  data: ChartData
  view: Viewport
  follow: boolean
  loading: boolean
  error: string | null
  socketState: SocketState
  bounds: { first: number; next: number }
  setViewport: (view: Viewport, kind?: 'pan' | 'zoom') => void
  pauseFollow: () => void
  resumeLive: (preserveView?: boolean) => void
  refresh: () => Promise<void>
  refreshState: () => Promise<void>
  connect: (port: string, baud: number, autoReconnect: boolean) => Promise<void>
  disconnect: () => Promise<void>
  startDemo: () => Promise<void>
  clear: () => Promise<void>
  deleteRange: (start: number, end: number) => Promise<{ deleted: number }>
  save: (name?: string) => Promise<{ id: string; name: string }>
  exportRange: (start?: number, end?: number) => Promise<import('../types').ExportResult>
}

export function useLiveData(viewSamples: number): LiveDataApi {
  const [meta, setMeta] = useState<LiveState | null>(null)
  const [data, setData] = useState<ChartData>(emptyData)
  const [view, setView] = useState<Viewport>({ start: 0, end: viewSamples })
  const [follow, setFollow] = useState(true)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [socketState, setSocketState] = useState<SocketState>('connecting')

  const metaRef = useRef<LiveState | null>(null)
  const dataRef = useRef<ChartData>(emptyData())
  const followRef = useRef(true)
  const viewSamplesRef = useRef(viewSamples)
  const viewRef = useRef(view)
  const followSpanRef = useRef(viewSamples)
  const fetchTimer = useRef<number | null>(null)
  const socketRef = useRef<WebSocket | null>(null)
  const reconnectTimer = useRef<number | null>(null)
  const generation = useRef(0)
  const stopped = useRef(false)

  viewSamplesRef.current = viewSamples
  viewRef.current = view
  followRef.current = follow

  const commitData = useCallback((next: ChartData) => {
    dataRef.current = next
    setData(next)
  }, [])

  const commitMeta = useCallback((next: LiveState) => {
    metaRef.current = next
    setMeta(next)
    if (followRef.current) {
      setView(followedView(next, followSpanRef.current))
    }
  }, [])

  const fetchWindow = useCallback(
    async (nextView: Viewport, immediate = false) => {
      if (fetchTimer.current) window.clearTimeout(fetchTimer.current)
      const run = async () => {
        if (stopped.current || followRef.current) return
        const currentMeta = metaRef.current
        if (!currentMeta) return
        const span = Math.max(20, nextView.end - nextView.start)
        const margin = Math.max(600, Math.round(span * 0.8))
        const first = currentMeta.stats.first_index
        const last = Math.max(currentMeta.stats.next_index, first + 1)
        const start = Math.max(first, Math.floor(nextView.start - margin))
        const end = Math.min(last, Math.ceil(nextView.end + margin))
        try {
          const raw = await api.liveSamples({ start, end, maxPoints: 4000 })
          if (stopped.current || followRef.current) return
          commitData(toChart(raw))
          if (raw.firstIndex !== currentMeta.stats.first_index || raw.nextIndex !== currentMeta.stats.next_index) {
            commitMeta({ ...currentMeta, stats: { ...currentMeta.stats, first_index: raw.firstIndex, next_index: raw.nextIndex } })
          }
        } catch (caught) {
          setError(caught instanceof Error ? caught.message : '读取数据窗口失败')
        }
      }
      if (immediate) {
        await run()
      } else {
        fetchTimer.current = window.setTimeout(() => void run(), 130)
      }
    },
    [commitData, commitMeta],
  )

  const resumeLive = useCallback(async (preserveView = false) => {
    if (fetchTimer.current) window.clearTimeout(fetchTimer.current)
    const span = preserveView
      ? Math.max(20, viewRef.current.end - viewRef.current.start)
      : viewSamplesRef.current
    followSpanRef.current = span
    setFollow(true)
    followRef.current = true
    const current = metaRef.current
    if (current) setView(followedView(current, span))
    try {
      const raw = await api.liveSamples({ limit: STREAM_MARGIN, maxPoints: 4000 })
      commitData(toChart(raw))
      if (current && (raw.firstIndex !== current.stats.first_index || raw.nextIndex !== current.stats.next_index)) {
        commitMeta({
          ...current,
          stats: {
            ...current.stats,
            first_index: raw.firstIndex,
            next_index: raw.nextIndex,
            used: Math.max(0, raw.nextIndex - raw.firstIndex),
          },
        })
      }
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : '无法回到实时数据')
    }
  }, [commitData, commitMeta])

  const setViewport = useCallback(
    (next: Viewport, kind: 'pan' | 'zoom' = 'pan') => {
      const currentMeta = metaRef.current
      if (!currentMeta) return
      const first = currentMeta.stats.first_index
      const nextIndex = Math.max(currentMeta.stats.next_index, first + 1)
      const clamped = clampView(next, first, nextIndex, 20)
      setFollow(false)
      followRef.current = false
      setView(clamped)
      viewRef.current = clamped
      if (kind === 'pan' && clamped.end >= nextIndex - 1) {
        void resumeLive(true)
        return
      }
      void fetchWindow(clamped)
    },
    [fetchWindow, resumeLive],
  )

  const pauseFollow = useCallback(() => {
    setFollow(false)
    followRef.current = false
  }, [])

  const refreshState = useCallback(async () => {
    try {
      const next = await api.liveState()
      commitMeta(next)
      setError(null)
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : '无法获取实时状态')
    }
  }, [commitMeta])

  const refresh = useCallback(async () => {
    setLoading(true)
    try {
      const [state, raw] = await Promise.all([
        api.liveState(),
        api.liveSamples({ limit: STREAM_MARGIN, maxPoints: 4000 }),
      ])
      commitMeta(state)
      commitData(toChart(raw))
      setError(null)
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : '无法连接后端服务')
    } finally {
      setLoading(false)
    }
  }, [commitData, commitMeta])

  useEffect(() => {
    stopped.current = false
    void refresh()
    return () => {
      stopped.current = true
      if (fetchTimer.current) window.clearTimeout(fetchTimer.current)
    }
  }, [refresh])

  useEffect(() => {
    if (!followRef.current) return
    followSpanRef.current = viewSamples
    if (metaRef.current) setView(followedView(metaRef.current, viewSamples))
  }, [viewSamples])

  useEffect(() => {
    if (!meta) return
    const timer = window.setInterval(() => {
      if (document.visibilityState === 'visible') void refreshState()
    }, 3000)
    return () => window.clearInterval(timer)
  }, [meta, refreshState])

  useEffect(() => {
    let closedByUs = false
    let pingTimer: number | null = null

    const connect = () => {
      if (stopped.current) return
      setSocketState('connecting')
      const ws = new WebSocket(streamUrl())
      socketRef.current = ws
      ws.onopen = () => {
        setSocketState('open')
        pingTimer = window.setInterval(() => {
          if (ws.readyState === WebSocket.OPEN) ws.send('ping')
        }, 20000)
      }
      ws.onmessage = (event) => {
        if (typeof event.data !== 'string') return
        let payload: unknown
        try {
          payload = JSON.parse(event.data)
        } catch {
          return
        }
        if (!payload || typeof payload !== 'object') return
        const message = payload as Record<string, unknown>
        if (message.type === 'snapshot' && message.state && message.window) {
          const state = message.state as LiveState
          const raw = message.window as RawWindow
          commitMeta(state)
          if (followRef.current) commitData(toChart(raw))
        } else if (message.type === 'append' && message.state) {
          const state = message.state as LiveState
          commitMeta(state)
          if (followRef.current && Array.isArray(message.x)) {
            const raw: RawWindow = {
              x: message.x as number[],
              series: (message.series as RawWindow['series']) ?? [],
              start: 0,
              end: 0,
              firstIndex: state.stats.first_index,
              nextIndex: state.stats.next_index,
              revision: state.stats.revision,
              channels: state.channels,
            }
            if (raw.x.length > 0) {
              const current = dataRef.current
              const next = appendData(current, raw)
              if (next.series.length !== current.series.length || next.x.length === 0) {
                void refresh()
              } else {
                commitData(next)
              }
            }
          }
        } else if (message.type === 'state' && message.state) {
          commitMeta(message.state as LiveState)
        }
      }
      ws.onerror = () => {
        setSocketState('closed')
      }
      ws.onclose = () => {
        setSocketState('closed')
        if (pingTimer) window.clearInterval(pingTimer)
        pingTimer = null
        if (!closedByUs && !stopped.current) {
          reconnectTimer.current = window.setTimeout(connect, 1800)
        }
      }
    }

    connect()
    return () => {
      closedByUs = true
      if (pingTimer) window.clearInterval(pingTimer)
      if (reconnectTimer.current) window.clearTimeout(reconnectTimer.current)
      socketRef.current?.close()
      socketRef.current = null
    }
  }, [commitData, commitMeta, refresh])

  const connect = useCallback(
    async (port: string, baud: number, autoReconnect: boolean) => {
      const next = await api.connect(port, baud, autoReconnect)
      commitMeta(next)
      await resumeLive()
    },
    [commitMeta, resumeLive],
  )

  const disconnect = useCallback(async () => {
    const next = await api.disconnect()
    commitMeta(next)
  }, [commitMeta])

  const startDemo = useCallback(async () => {
    const next = await api.startDemo()
    commitMeta(next)
    await resumeLive()
  }, [commitMeta, resumeLive])

  const clear = useCallback(async () => {
    const next = await api.clearLive()
    commitMeta(next)
    commitData(emptyData())
    followSpanRef.current = viewSamplesRef.current
    setFollow(true)
    followRef.current = true
    setView({ start: 0, end: viewSamplesRef.current })
  }, [commitData, commitMeta])

  const deleteRange = useCallback(
    async (start: number, end: number) => {
      const result = await api.deleteLiveRange(start, end)
      commitMeta(result.state)
      if (followRef.current) {
        await refresh()
      } else {
        const first = result.state.stats.first_index
        const last = result.state.stats.next_index
        const current = viewRef.current
        const span = Math.max(20, current.end - current.start)
        const next = clampView(
          { start: current.start, end: current.start + span },
          first,
          last,
          20,
        )
        setView(next)
        viewRef.current = next
        await fetchWindow(next, true)
      }
      return { deleted: result.deleted }
    },
    [commitMeta, fetchWindow, refresh],
  )

  const save = useCallback(async (name?: string) => {
    const result = await api.saveLive(name)
    return result.session
  }, [])

  const exportRange = useCallback(
    async (start?: number, end?: number) => api.exportLive({ start, end }),
    [],
  )

  const bounds = useMemo(() => {
    const first = meta?.stats.first_index ?? 0
    const next = Math.max(first + 1, meta?.stats.next_index ?? first + 1)
    return { first, next }
  }, [meta])

  return {
    meta,
    data,
    view,
    follow,
    loading,
    error,
    socketState,
    bounds,
    setViewport,
    pauseFollow,
    resumeLive,
    refresh,
    refreshState,
    connect,
    disconnect,
    startDemo,
    clear,
    deleteRange,
    save,
    exportRange,
  }
}
