import { useEffect, useState } from 'react'
import { Check, Copy, Moon, Network, RotateCcw, Sun } from 'lucide-react'
import { api } from '../api'
import { useApp } from '../app/AppContext'
import { Modal } from './ui/Modal'
import { Button } from './ui/Button'
import { Segmented } from './ui/Segmented'
import { Toggle } from './ui/Toggle'
import type { LanShareStatus, ThemeMode } from '../types'

interface SettingsDialogProps {
  open: boolean
  onClose: () => void
}

const sampleOptions = [
  { value: '250', label: '250' },
  { value: '500', label: '500' },
  { value: '1000', label: '1,000' },
  { value: '2000', label: '2,000' },
]

export function SettingsDialog({ open, onClose }: SettingsDialogProps) {
  const { prefs, setPrefs, desktop, readOnly, session, toast } = useApp()
  const [lan, setLan] = useState<LanShareStatus | null>(null)
  const [lanBusy, setLanBusy] = useState(false)
  const [copied, setCopied] = useState(false)

  useEffect(() => {
    if (!open || !desktop || !session?.capabilities.lanShare) return
    let cancelled = false
    setLanBusy(true)
    api
      .lanStatus()
      .then((status) => {
        if (!cancelled) setLan(status)
      })
      .catch((error) => {
        if (!cancelled) {
          toast('danger', '读取局域网设置失败', error instanceof Error ? error.message : '未知错误')
        }
      })
      .finally(() => {
        if (!cancelled) setLanBusy(false)
      })
    return () => {
      cancelled = true
    }
  }, [open, desktop, session?.capabilities.lanShare, toast])

  const toggleLan = async (enabled: boolean) => {
    setLanBusy(true)
    try {
      const status = await api.setLanShare(enabled)
      setLan(status)
      if (status.error) {
        toast('warning', enabled ? '局域网共享未能开启' : '局域网共享已关闭', status.error)
      } else {
        toast(
          'success',
          enabled ? '局域网共享已开启' : '局域网共享已关闭',
          enabled && status.url ? status.url : undefined,
        )
      }
    } catch (error) {
      toast('danger', '局域网共享操作失败', error instanceof Error ? error.message : '未知错误')
    } finally {
      setLanBusy(false)
    }
  }

  const copyLanUrl = async () => {
    if (!lan?.url) return
    try {
      await navigator.clipboard.writeText(lan.url)
      setCopied(true)
      window.setTimeout(() => setCopied(false), 1600)
    } catch {
      toast('warning', '无法复制地址', lan.url)
    }
  }
  return (
    <Modal
      open={open}
      onClose={onClose}
      title="界面设置"
      subtitle="界面偏好与局域网共享保存在本机。"
      footer={
        <>
          <Button
            variant="ghost"
            icon={<RotateCcw size={14} />}
            onClick={() =>
              setPrefs({ theme: 'light', viewSamples: 500, showLegend: true, smoothLines: true })
            }
          >
            恢复默认
          </Button>
          <Button variant="primary" onClick={onClose}>
            完成
          </Button>
        </>
      }
    >
      <section className="settings-section">
        <div className="settings-label">
          <span>外观</span>
          <small>浅色为默认，深色使用蓝紫黑曜石质感。</small>
        </div>
        <div className="theme-cards">
          {(
            [
              { value: 'dark' as ThemeMode, label: '曜石深色', icon: Moon },
              { value: 'light' as ThemeMode, label: '暖纸浅色', icon: Sun },
            ] as const
          ).map((option) => {
            const Icon = option.icon
            return (
              <button
                type="button"
                key={option.value}
                className={`theme-card ${prefs.theme === option.value ? 'is-active' : ''}`}
                onClick={() => setPrefs({ theme: option.value })}
              >
                <span className={`theme-preview ${option.value}`}>
                  <span />
                  <span />
                  <i />
                </span>
                <span className="theme-card-label">
                  <Icon size={14} />
                  {option.label}
                </span>
              </button>
            )
          })}
        </div>
      </section>

      <section className="settings-section">
        <div className="settings-row">
          <div className="settings-label">
            <span>默认时间窗</span>
            <small>实时曲线显示的样本数。数据仍会保留 100,000 行。</small>
          </div>
          <Segmented
            value={String(prefs.viewSamples)}
            options={sampleOptions}
            onChange={(value) => setPrefs({ viewSamples: Number(value) })}
            label="默认时间窗"
          />
        </div>
        <div className="settings-row">
          <div className="settings-label">
            <span>通道浮层</span>
            <small>在图表右侧显示 S1…Sn 的值与显隐开关。</small>
          </div>
          <Toggle
            checked={prefs.showLegend}
            onChange={(value) => setPrefs({ showLegend: value })}
            label={prefs.showLegend ? '显示' : '隐藏'}
          />
        </div>
        <div className="settings-row">
          <div className="settings-label">
            <span>曲线平滑</span>
            <small>放大到低密度时使用柔和插值；高密度仍保留原始采样点。</small>
          </div>
          <Toggle
            checked={prefs.smoothLines}
            onChange={(value) => setPrefs({ smoothLines: value })}
            label={prefs.smoothLines ? '开启' : '关闭'}
          />
        </div>
      </section>

      {desktop && session?.capabilities.lanShare && (
        <section className="settings-section">
          <div className="settings-row">
            <div className="settings-label">
              <span>局域网共享</span>
              <small>
                {readOnly ? '只读视图不能修改此开关。' : '在同一局域网内提供只读页面。'}
              </small>
            </div>
            <Toggle
              checked={Boolean(lan?.enabled)}
              onChange={(value) => void toggleLan(value)}
              disabled={lanBusy}
              label={lanBusy ? '处理中' : lan?.enabled ? '已开启' : '已关闭'}
            />
          </div>
          {(lan?.enabled || lan?.error) && (
            <div className={`lan-url-box ${lan.error ? 'has-error' : ''}`}>
              <div className="lan-url-main">
                <Network size={14} />
                <code>
                  {lan.running
                    ? lan.url ?? '正在分配地址…'
                    : lan.enabled
                      ? '正在启动服务…'
                      : '服务未运行'}
                </code>
                <button
                  type="button"
                  className="lan-copy"
                  onClick={() => void copyLanUrl()}
                  disabled={!lan.url}
                  title="复制局域网地址"
                  aria-label="复制局域网地址"
                >
                  {copied ? <Check size={13} /> : <Copy size={13} />}
                </button>
              </div>
              <div className="lan-url-note">
                只读 · 同一局域网可访问
              </div>
              {lan.error && <div className="lan-error">{lan.error}</div>}
            </div>
          )}
        </section>
      )}

    </Modal>
  )
}
