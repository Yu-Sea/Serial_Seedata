import { useEffect, useMemo, useState } from 'react'
import {
  Activity,
  Archive,
  Info,
  Minus,
  Moon,
  Settings2,
  Sun,
  X,
} from 'lucide-react'
import { useApp } from './app/AppContext'
import { LivePage } from './pages/LivePage'
import { HistoryPage } from './pages/HistoryPage'
import { OrbitMark } from './components/Logo'
import { ToastViewport } from './components/ToastViewport'
import { SettingsDialog } from './components/SettingsDialog'
import { AboutDialog } from './components/AboutDialog'
import { IconButton } from './components/ui/Button'
import { cx } from './lib/cx'

type PageKey = 'live' | 'history'

function readPage(): PageKey {
  return window.location.hash.replace('#', '') === 'history' ? 'history' : 'live'
}

function BootScreen() {
  return (
    <div className="boot-screen">
      <div className="boot-mark">
        <OrbitMark size={56} />
        <span className="boot-ring" />
      </div>
      <strong>Serial Seedata</strong>
      <p>正在启动本地波形工作台…</p>
      <div className="boot-progress">
        <span />
      </div>
    </div>
  )
}

function BackendError({ message, onRetry }: { message: string; onRetry: () => void }) {
  return (
    <div className="boot-screen error">
      <OrbitMark size={48} />
      <strong>无法连接本地服务</strong>
      <p>{message}</p>
      <code>npm run dev:backend</code>
      <button type="button" className="btn btn-primary btn-md" onClick={onRetry}>
        重试连接
      </button>
    </div>
  )
}

function WindowTitlebar() {
  const bridge = window.desktopAPI
  const [maximized, setMaximized] = useState(false)

  useEffect(() => {
    if (!bridge) return
    return bridge.onMaximized(setMaximized)
  }, [bridge])

  if (!bridge) return null

  return (
    <div className="window-titlebar">
      <div className="titlebar-brand">
        <OrbitMark size={20} />
        <span>Serial Seedata</span>
        <i />
      </div>
      <div className="titlebar-drag" onDoubleClick={() => bridge.toggleMaximize()} />
      <div className="window-controls">
        <button type="button" aria-label="最小化" onClick={() => bridge.minimize()}>
          <Minus size={14} />
        </button>
        <button type="button" aria-label={maximized ? '还原' : '最大化'} onClick={() => bridge.toggleMaximize()}>
          <span className={cx('max-icon', maximized && 'is-restore')} />
        </button>
        <button type="button" className="close" aria-label="关闭" onClick={() => bridge.close()}>
          <X size={14} />
        </button>
      </div>
    </div>
  )
}

function Rail({
  page,
  onNavigate,
  onSettings,
  onAbout,
}: {
  page: PageKey
  onNavigate: (page: PageKey) => void
  onSettings: () => void
  onAbout: () => void
}) {
  const { prefs, toggleTheme, session } = useApp()
  return (
    <nav className="rail" aria-label="主导航">
      <div className="rail-brand" title="Serial Seedata">
        <OrbitMark size={38} />
      </div>
      <div className="rail-nav">
        <button
          type="button"
          className={cx('rail-item', page === 'live' && 'is-active')}
          onClick={() => onNavigate('live')}
          aria-current={page === 'live' ? 'page' : undefined}
        >
          <span className="rail-icon">
            <Activity size={19} strokeWidth={1.8} />
          </span>
          <span>调试</span>
        </button>
        <button
          type="button"
          className={cx('rail-item', page === 'history' && 'is-active')}
          onClick={() => onNavigate('history')}
          aria-current={page === 'history' ? 'page' : undefined}
        >
          <span className="rail-icon">
            <Archive size={19} strokeWidth={1.8} />
          </span>
          <span>历史</span>
          {Boolean(session && session.capabilities.historyView) && <i className="rail-dot" />}
        </button>
      </div>
      <div className="rail-bottom">
        <IconButton
          label={prefs.theme === 'dark' ? '切换到浅色主题' : '切换到深色主题'}
          onClick={toggleTheme}
        >
          {prefs.theme === 'dark' ? <Sun size={17} /> : <Moon size={17} />}
        </IconButton>
        <IconButton label="界面设置" onClick={onSettings}>
          <Settings2 size={17} />
        </IconButton>
        <IconButton label="关于 Serial Seedata" onClick={onAbout}>
          <Info size={17} />
        </IconButton>
        <span className="rail-version">v2</span>
      </div>
    </nav>
  )
}

export default function App() {
  const { booting, session, sessionError, refreshSession, toast } = useApp()
  const isDesktop = Boolean(window.desktopAPI?.isDesktop)
  const [page, setPage] = useState<PageKey>(readPage)
  const [settingsOpen, setSettingsOpen] = useState(false)
  const [aboutOpen, setAboutOpen] = useState(false)

  useEffect(() => {
    if (isDesktop) document.body.classList.add('is-desktop')
    return () => document.body.classList.remove('is-desktop')
  }, [isDesktop])

  useEffect(() => {
    const sync = () => setPage(readPage())
    window.addEventListener('hashchange', sync)
    window.addEventListener('popstate', sync)
    return () => {
      window.removeEventListener('hashchange', sync)
      window.removeEventListener('popstate', sync)
    }
  }, [])

  const navigate = (next: PageKey) => {
    if (next === page) return
    setPage(next)
    const url = next === 'history' ? '#history' : '#live'
    window.history.replaceState({}, '', url)
  }

  useEffect(() => {
    if (!sessionError) return
    toast('danger', '后端服务未响应', sessionError)
  }, [sessionError, toast])

  const content = useMemo(() => {
    if (booting) return <BootScreen />
    if (!session) {
      return (
        <BackendError
          message={sessionError ?? '本地服务尚未就绪。'}
          onRetry={() => void refreshSession()}
        />
      )
    }
    return (
      <div className="app-body">
        <Rail
          page={page}
          onNavigate={navigate}
          onSettings={() => setSettingsOpen(true)}
          onAbout={() => setAboutOpen(true)}
        />
        <main className="workbench">
          <div className={cx('page-slot', page === 'live' && 'is-active')} aria-hidden={page !== 'live'}>
            <LivePage active={page === 'live'} onNavigateHistory={() => navigate('history')} />
          </div>
          <div className={cx('page-slot', page === 'history' && 'is-active')} aria-hidden={page !== 'history'}>
            <HistoryPage active={page === 'history'} onNavigateLive={() => navigate('live')} />
          </div>
        </main>
      </div>
    )
  }, [booting, page, refreshSession, session, sessionError])

  return (
    <div className={cx('app-shell', isDesktop && 'has-titlebar')}>
      <WindowTitlebar />
      {content}
      <ToastViewport />
      <SettingsDialog open={settingsOpen} onClose={() => setSettingsOpen(false)} />
      <AboutDialog open={aboutOpen} onClose={() => setAboutOpen(false)} />
    </div>
  )
}
