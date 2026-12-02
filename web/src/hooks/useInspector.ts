import { useCallback, useEffect, useRef, useState } from 'react'
import { api } from '../api'
import type { ChannelStat, SerialMessage } from '../types'

interface InspectorState {
  messages: SerialMessage[]
  stats: ChannelStat[]
  loading: boolean
  messageMax: number
  error: string | null
}

export function useInspector(open: boolean): InspectorState {
  const [messages, setMessages] = useState<SerialMessage[]>([])
  const [stats, setStats] = useState<ChannelStat[]>([])
  const [loading, setLoading] = useState(false)
  const [messageMax, setMessageMax] = useState(300)
  const [error, setError] = useState<string | null>(null)
  const lastId = useRef(0)
  const mounted = useRef(true)

  useEffect(() => {
    mounted.current = true
    return () => {
      mounted.current = false
    }
  }, [])

  const refreshAll = useCallback(async () => {
    try {
      const [messageResult, statResult] = await Promise.all([
        api.messages(0, 300),
        api.channelStats(),
      ])
      if (!mounted.current) return
      setMessages(messageResult.messages)
      setMessageMax(messageResult.max)
      lastId.current = messageResult.messages.length
        ? messageResult.messages[messageResult.messages.length - 1].id
        : messageResult.seq
      setStats(statResult.channels)
      setError(null)
    } catch (caught) {
      if (mounted.current) setError(caught instanceof Error ? caught.message : '无法读取扩展信息')
    } finally {
      if (mounted.current) setLoading(false)
    }
  }, [])

  const refreshIncremental = useCallback(async () => {
    try {
      const [messageResult, statResult] = await Promise.all([
        api.messages(lastId.current, 300),
        api.channelStats(),
      ])
      if (!mounted.current) return
      const seq = messageResult.seq
      if (seq < lastId.current) {
        lastId.current = 0
        const reset = await api.messages(0, 300)
        if (!mounted.current) return
        setMessages(reset.messages)
        lastId.current = reset.messages.length
          ? reset.messages[reset.messages.length - 1].id
          : reset.seq
      } else if (messageResult.messages.length > 0) {
        setMessages((current) => {
          const merged = current.concat(messageResult.messages)
          return merged.length > 300 ? merged.slice(merged.length - 300) : merged
        })
        lastId.current = messageResult.messages[messageResult.messages.length - 1].id
      }
      setMessageMax(messageResult.max)
      setStats(statResult.channels)
      setError(null)
    } catch (caught) {
      if (mounted.current) setError(caught instanceof Error ? caught.message : '无法读取扩展信息')
    }
  }, [])

  useEffect(() => {
    if (!open) return
    setLoading(true)
    void refreshAll()
    const timer = window.setInterval(() => {
      if (document.visibilityState === 'visible') void refreshIncremental()
    }, 900)
    return () => window.clearInterval(timer)
  }, [open, refreshAll, refreshIncremental])

  return { messages, stats, loading, messageMax, error }
}
