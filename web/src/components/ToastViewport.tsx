import { AlertTriangle, CheckCircle2, Info, X, XCircle } from 'lucide-react'
import { useApp } from '../app/AppContext'
import { cx } from '../lib/cx'
import { IconButton } from './ui/Button'

const icons = {
  info: Info,
  success: CheckCircle2,
  warning: AlertTriangle,
  danger: XCircle,
}

export function ToastViewport() {
  const { toasts, dismissToast } = useApp()
  return (
    <div className="toast-viewport" aria-live="polite" aria-atomic="false">
      {toasts.map((toast) => {
        const Icon = icons[toast.kind]
        return (
          <div className={cx('toast', `toast-${toast.kind}`)} key={toast.id}>
            <span className="toast-icon">
              <Icon size={17} strokeWidth={1.9} />
            </span>
            <div className="toast-copy">
              <strong>{toast.title}</strong>
              {toast.detail && <span>{toast.detail}</span>}
              {toast.action && (
                <button
                  type="button"
                  className="toast-action"
                  onClick={() => {
                    toast.action?.run()
                    dismissToast(toast.id)
                  }}
                >
                  {toast.action.label}
                </button>
              )}
            </div>
            <IconButton label="关闭提示" size="sm" onClick={() => dismissToast(toast.id)}>
              <X size={13} />
            </IconButton>
          </div>
        )
      })}
    </div>
  )
}
