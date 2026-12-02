import { useCallback, useEffect, useState } from 'react'
import { api } from '../api'
import type { PortInfo } from '../types'

export function usePorts(enabled: boolean) {
  const [ports, setPorts] = useState<PortInfo[]>([])
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const refresh = useCallback(async (force = true) => {
    if (!enabled) return
    setLoading(true)
    try {
      const result = await api.ports(force)
      setPorts(result.ports)
      setError(null)
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : '无法扫描串口')
    } finally {
      setLoading(false)
    }
  }, [enabled])

  useEffect(() => {
    if (!enabled) return
    void refresh(false)
    const timer = window.setInterval(() => {
      if (document.visibilityState === 'visible') void refresh(false)
    }, 4000)
    return () => window.clearInterval(timer)
  }, [enabled, refresh])

  return { ports, loading, error, refresh }
}
