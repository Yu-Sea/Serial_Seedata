import { useCallback, useEffect, useRef, useState } from 'react'
import { api } from '../api'
import type { ChartData, HistoryList, HistoryWindowResponse, SessionInfo, Viewport } from '../types'
import { clampView } from '../chart/math'

function toChart(raw: HistoryWindowResponse): ChartData {
  return {
    x: raw.x.slice(),
    series: raw.series.map((series) => ({
      name: series.name,
      values: Float32Array.from(series.values, (value) => (value == null ? NaN : value)),
    })),
  }
}

export function useHistoryList() {
  const [list, setList] = useState<HistoryList | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  const refresh = useCallback(async () => {
    setLoading(true)
    try {
      const result = await api.history()
      setList(result)
      setError(null)
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : '无法读取历史记录')
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    void refresh()
  }, [refresh])

  const rename = useCallback(async (id: string, name: string) => {
    const result = await api.renameHistory(id, name)
    setList((current) =>
      current
        ? {
            ...current,
            sessions: current.sessions.map((session) =>
              session.id === id ? result.session : session,
            ),
          }
        : current,
    )
    return result.session
  }, [])

  const remove = useCallback(async (id: string) => {
    await api.deleteHistory(id)
    setList((current) =>
      current
        ? {
            ...current,
            sessions: current.sessions.filter((session) => session.id !== id),
            count: Math.max(0, current.count - 1),
          }
        : current,
    )
  }, [])

  return { list, loading, error, refresh, rename, remove }
}

export function useHistorySession(sessionId: string | null) {
  const [session, setSession] = useState<SessionInfo | null>(null)
  const [data, setData] = useState<ChartData>({ x: [], series: [] })
  const [view, setView] = useState<Viewport>({ start: 0, end: 1 })
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [socketKey, setSocketKey] = useState(0)
  const sessionRef = useRef<SessionInfo | null>(null)
  const dataRef = useRef<ChartData>({ x: [], series: [] })
  const fetchTimer = useRef<number | null>(null)
  const requestGeneration = useRef(0)

  const load = useCallback(
    async (id: string) => {
      const generation = ++requestGeneration.current
      setLoading(true)
      setError(null)
      try {
        const [raw, details] = await Promise.all([
          api.historySamples(id, { maxPoints: 4000 }),
          api.historySession(id),
        ])
        if (generation !== requestGeneration.current) return
        const chart = toChart(raw)
        const total = raw.nextIndex
        setData(chart)
        dataRef.current = chart
        setSession(details.session)
        sessionRef.current = details.session
        setView({ start: 0, end: Math.max(1, total) })
      } catch (caught) {
        if (generation !== requestGeneration.current) return
        setError(caught instanceof Error ? caught.message : '无法读取历史会话')
        setData({ x: [], series: [] })
        dataRef.current = { x: [], series: [] }
      } finally {
        if (generation === requestGeneration.current) setLoading(false)
      }
    },
    [],
  )

  useEffect(() => {
    if (!sessionId) {
      setSession(null)
      sessionRef.current = null
      setData({ x: [], series: [] })
      dataRef.current = { x: [], series: [] }
      setView({ start: 0, end: 1 })
      return
    }
    void load(sessionId)
  }, [load, sessionId, socketKey])

  useEffect(() => {
    return () => {
      if (fetchTimer.current) window.clearTimeout(fetchTimer.current)
    }
  }, [])

  const setViewport = useCallback(
    (next: Viewport) => {
      const total = sessionRef.current?.samples ?? dataRef.current.x[dataRef.current.x.length - 1] ?? 1
      const clamped = clampView(next, 0, Math.max(1, total), 10)
      setView(clamped)
      if (!sessionId) return
      if (fetchTimer.current) window.clearTimeout(fetchTimer.current)
      fetchTimer.current = window.setTimeout(async () => {
        try {
          const margin = Math.max(40, Math.round((clamped.end - clamped.start) * 0.7))
          const raw = await api.historySamples(sessionId, {
            start: Math.max(0, Math.floor(clamped.start - margin)),
            end: Math.min(total, Math.ceil(clamped.end + margin)),
            maxPoints: 4000,
          })
          const chart = toChart(raw)
          dataRef.current = chart
          setData(chart)
        } catch (caught) {
          setError(caught instanceof Error ? caught.message : '无法读取历史区间')
        }
      }, 140)
    },
    [sessionId],
  )

  const reload = useCallback(() => setSocketKey((value) => value + 1), [])

  return { session, data, view, loading, error, setViewport, reload }
}
