import { Copy, FolderOpen } from 'lucide-react'
import { useApp } from '../app/AppContext'
import { Modal } from './ui/Modal'
import { Button } from './ui/Button'
import { OrbitMark } from './Logo'

interface AboutDialogProps {
  open: boolean
  onClose: () => void
}

export function AboutDialog({ open, onClose }: AboutDialogProps) {
  const { session, toast, desktop } = useApp()
  const dataDir = session?.dataDir ?? '—'

  const copyPath = async () => {
    try {
      await navigator.clipboard.writeText(dataDir)
      toast('success', '数据目录已复制')
    } catch {
      toast('warning', '无法写入剪贴板', dataDir)
    }
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="关于 Serial Seedata"
      subtitle="串口数据可视化调试台"
      footer={
        <Button variant="primary" onClick={onClose}>
          完成
        </Button>
      }
    >
      <div className="about-hero">
        <OrbitMark size={64} />
        <div>
          <h3>Serial Seedata</h3>
          <p>
            版本 {session?.appVersion ?? '2.0.0'} · {desktop ? '桌面' : 'Web'}
          </p>
        </div>
      </div>

      <div className="about-grid">
        <section>
          <h4>数据存储路径</h4>
          <div className="path-box">
            <code>{dataDir}</code>
            <button type="button" onClick={() => void copyPath()} aria-label="复制数据目录">
              <Copy size={13} />
            </button>
            {window.desktopAPI && (
              <button
                type="button"
                onClick={() => void window.desktopAPI?.showItemInFolder(dataDir)}
                aria-label="打开数据目录"
              >
                <FolderOpen size={13} />
              </button>
            )}
          </div>
        </section>

        <section>
          <h4>快捷键</h4>
          <div className="shortcut-list">
            <span><kbd>F5</kbd> 刷新串口</span>
            <span><kbd>Space</kbd> 按当前缩放跟踪 / 暂停</span>
            <span><kbd>Ctrl</kbd><kbd>S</kbd> 保存历史</span>
            <span><kbd>Ctrl</kbd><kbd>E</kbd> 导出 CSV</span>
            <span><kbd>Ctrl</kbd><kbd>K</kbd> 清空缓冲</span>
            <span><kbd>Ctrl</kbd><kbd>D</kbd> 历史对照</span>
            <span><kbd>Esc</kbd> 清除区间</span>
          </div>
        </section>
      </div>
    </Modal>
  )
}
