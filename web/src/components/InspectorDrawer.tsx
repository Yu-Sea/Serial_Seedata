import { useEffect, useRef } from 'react'
import { Database, MessageSquare, X } from 'lucide-react'
import { useApp } from '../app/AppContext'
import { useInspector } from '../hooks/useInspector'
import { seriesColor } from '../chart/palette'
import { formatValue } from '../lib/format'
import { cx } from '../lib/cx'
import { IconButton } from './ui/Button'

interface InspectorDrawerProps {
  open: boolean
  onToggle: () => void
}

function clock(value: string): string {
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return ''
  return new Intl.DateTimeFormat('zh-CN', {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  }).format(date)
}

function Arrow() {
  return (
    <svg viewBox="0 0 20 20" width="17" height="17" aria-hidden>
      <path
        d="M4 10h8.2M8.6 5.4 13.2 10l-4.6 4.6"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.4"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path d="M10.8 6.4 14.4 10l-3.6 3.6Z" fill="currentColor" />
    </svg>
  )
}

export function InspectorDrawer({ open, onToggle }: InspectorDrawerProps) {
  const { prefs } = useApp()
  const { messages, stats, loading, messageMax, error } = useInspector(open)
  const listRef = useRef<HTMLDivElement>(null)
  const stickToBottom = useRef(true)

  useEffect(() => {
    if (open) stickToBottom.current = true
  }, [open])

  useEffect(() => {
    const list = listRef.current
    if (!list || !open || !stickToBottom.current) return
    list.scrollTop = list.scrollHeight
  }, [messages, open])

  return (
    <>
      <button
        type="button"
        className={cx('drawer-trigger', open && 'is-open')}
        aria-label={open ? '收起扩展信息' : '展开串口消息与曲线数据'}
        aria-expanded={open}
        aria-controls="inspector-drawer"
        onClick={onToggle}
        title={open ? '收起扩展信息' : '串口消息与曲线数据'}
      >
        <span className="drawer-arrow">
          <Arrow />
        </span>
        <span className="drawer-trigger-label">信息</span>
      </button>

      <aside
        className={cx('info-drawer', open && 'is-open')}
        id="inspector-drawer"
        aria-hidden={!open}
        inert={!open}
      >
        <div className="drawer-shell">
        <header className="drawer-head">
          <div>
            <span className="drawer-eyebrow">INSPECTOR</span>
            <strong>运行信息</strong>
          </div>
          <IconButton label="收起扩展信息" onClick={onToggle}>
            <X size={15} />
          </IconButton>
        </header>

        <section className="drawer-card message-card">
          <header className="drawer-card-head">
            <span>
              <MessageSquare size={13} />
              串口消息
            </span>
            <small>
              {messages.length} / {messageMax}
            </small>
          </header>
          <div
            className="message-list"
            ref={listRef}
            onScroll={(event) => {
              const element = event.currentTarget
              stickToBottom.current =
                element.scrollHeight - element.scrollTop - element.clientHeight < 36
            }}
          >
            {messages.length === 0 && !loading ? (
              <div className="drawer-empty">
                <MessageSquare size={18} />
                <span>还没有收到串口消息</span>
              </div>
            ) : (
              messages.map((message) => (
                <div className="chat-row" key={message.id}>
                  <span className="chat-time">{clock(message.time)}</span>
                  <div className="chat-bubble">{message.text}</div>
                </div>
              ))
            )}
          </div>
        </section>

        <section className="drawer-card data-card">
          <header className="drawer-card-head">
            <span>
              <Database size={13} />
              曲线数据
            </span>
            <small>{stats.length} 通道 · 全缓冲</small>
          </header>
          <div className="data-table">
            <div className="data-scroll">
              {stats.length === 0 ? (
                <div className="drawer-empty">
                  <Database size={18} />
                  <span>{loading ? '正在读取通道数据…' : '还没有曲线数据'}</span>
                </div>
              ) : (
                stats.map((channel) => (
                  <div className="data-row" key={channel.name}>
                    <span className="data-name">
                      <i style={{ background: seriesColor(channel.index, prefs.theme) }} />
                      {channel.name}
                    </span>
                    <span className="data-current">
                      <em>当前</em>
                      {formatValue(channel.current)}
                    </span>
                    <span className="data-extra">
                      <b>最高</b> {formatValue(channel.max)}
                      <b>平均</b> {formatValue(channel.mean)}
                    </span>
                  </div>
                ))
              )}
            </div>
          </div>
        </section>

        {error && <div className="drawer-error">{error}</div>}
        </div>
      </aside>
    </>
  )
}
