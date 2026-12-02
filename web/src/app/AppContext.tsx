import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react'
import { api, exchangeDesktopToken } from '../api'
import { readCookie, writeCookie } from '../lib/cookie'
import type { AppPreferences, SessionInfoResponse, ThemeMode, ToastKind, ToastMessage } from '../types'

const STORAGE_KEY = 'seedata.preferences.v2'
const COOKIE_KEY = 'seedata_prefs'

const defaultPreferences: AppPreferences = {
  theme: 'light',
  viewSamples: 500,
  showLegend: true,
  smoothLines: true,
}

interface AppContextValue {
  session: SessionInfoResponse | null
  sessionError: string | null
  booting: boolean
  desktop: boolean
  readOnly: boolean
  prefs: AppPreferences
  setPrefs: (patch: Partial<AppPreferences>) => void
  setTheme: (theme: ThemeMode) => void
  toggleTheme: () => void
  toast: (kind: ToastKind, title: string, detail?: string, action?: ToastMessage['action']) => void
  toasts: ToastMessage[]
  dismissToast: (id: number) => void
  refreshSession: () => Promise<void>
}

const AppContext = createContext<AppContextValue | null>(null)

function readPreferences(): AppPreferences {
  try {
    // Cookies are shared across ports. Electron picks an ephemeral backend
    // port, so localStorage alone would reset the theme on every launch.
    const raw = readCookie(COOKIE_KEY) ?? window.localStorage.getItem(STORAGE_KEY)
    if (!raw) return defaultPreferences
    const parsed = JSON.parse(raw) as Partial<AppPreferences>
    return {
      theme: parsed.theme === 'dark' ? 'dark' : 'light',
      viewSamples:
        typeof parsed.viewSamples === 'number' && parsed.viewSamples >= 100 && parsed.viewSamples <= 4000
          ? parsed.viewSamples
          : 500,
      showLegend: parsed.showLegend !== false,
      smoothLines: parsed.smoothLines !== false,
    }
  } catch {
    return defaultPreferences
  }
}

function applyTheme(theme: ThemeMode) {
  document.documentElement.dataset.theme = theme
  document.documentElement.style.colorScheme = theme
  const meta = document.querySelector('meta[name="theme-color"]')
  if (meta) meta.setAttribute('content', theme === 'dark' ? '#0b0b0d' : '#f2efe8')
}

export function AppProvider({ children }: { children: ReactNode }) {
  const [prefs, setPrefsState] = useState<AppPreferences>(() => {
    if (typeof window === 'undefined') return defaultPreferences
    return readPreferences()
  })
  const [session, setSession] = useState<SessionInfoResponse | null>(null)
  const [sessionError, setSessionError] = useState<string | null>(null)
  const [booting, setBooting] = useState(true)
  const [toasts, setToasts] = useState<ToastMessage[]>([])
  const toastId = useRef(1)
  const timers = useRef(new Map<number, number>())

  useEffect(() => {
    applyTheme(prefs.theme)
    const serialized = JSON.stringify(prefs)
    writeCookie(COOKIE_KEY, serialized)
    try {
      window.localStorage.setItem(STORAGE_KEY, serialized)
    } catch {
      // storage can be unavailable in private windows
    }
  }, [prefs])

  const dismissToast = useCallback((id: number) => {
    setToasts((current) => current.filter((item) => item.id !== id))
    const timer = timers.current.get(id)
    if (timer) window.clearTimeout(timer)
    timers.current.delete(id)
  }, [])

  const toast = useCallback(
    (kind: ToastKind, title: string, detail?: string, action?: ToastMessage['action']) => {
      const id = toastId.current++
      setToasts((current) => [...current.slice(-3), { id, kind, title, detail, action }])
      const timer = window.setTimeout(() => dismissToast(id), kind === 'danger' ? 7000 : 4200)
      timers.current.set(id, timer)
    },
    [dismissToast],
  )

  const refreshSession = useCallback(async () => {
    try {
      const info = await api.session()
      setSession(info)
      setSessionError(null)
    } catch (error) {
      setSessionError(error instanceof Error ? error.message : '无法连接后端服务')
    } finally {
      setBooting(false)
    }
  }, [])

  useEffect(() => {
    let cancelled = false
    const boot = async () => {
      try {
        await exchangeDesktopToken()
      } catch {
        // a present but stale token simply falls back to read-only
      }
      if (cancelled) return
      await refreshSession()
    }
    void boot()
    return () => {
      cancelled = true
    }
  }, [refreshSession])

  useEffect(() => {
    return () => {
      for (const timer of timers.current.values()) window.clearTimeout(timer)
      timers.current.clear()
    }
  }, [])

  const setPrefs = useCallback((patch: Partial<AppPreferences>) => {
    setPrefsState((current) => ({ ...current, ...patch }))
  }, [])

  const setTheme = useCallback((theme: ThemeMode) => setPrefs({ theme }), [setPrefs])
  const toggleTheme = useCallback(
    () => setPrefsState((current) => ({ ...current, theme: current.theme === 'dark' ? 'light' : 'dark' })),
    [],
  )

  const value = useMemo<AppContextValue>(
    () => ({
      session,
      sessionError,
      booting,
      desktop: Boolean(session?.desktop),
      readOnly: session ? session.readOnly : true,
      prefs,
      setPrefs,
      setTheme,
      toggleTheme,
      toast,
      toasts,
      dismissToast,
      refreshSession,
    }),
    [
      session,
      sessionError,
      booting,
      prefs,
      setPrefs,
      setTheme,
      toggleTheme,
      toast,
      toasts,
      dismissToast,
      refreshSession,
    ],
  )

  return <AppContext.Provider value={value}>{children}</AppContext.Provider>
}

export function useApp(): AppContextValue {
  const context = useContext(AppContext)
  if (!context) throw new Error('useApp must be used inside AppProvider')
  return context
}
