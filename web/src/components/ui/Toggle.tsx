import { cx } from '../../lib/cx'

interface ToggleProps {
  checked: boolean
  onChange: (checked: boolean) => void
  label?: string
  disabled?: boolean
  compact?: boolean
}

export function Toggle({ checked, onChange, label, disabled = false, compact = false }: ToggleProps) {
  return (
    <label className={cx('toggle-row', compact && 'is-compact', disabled && 'is-disabled')}>
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        aria-label={label}
        className={cx('toggle', checked && 'is-on')}
        onClick={() => onChange(!checked)}
        disabled={disabled}
      >
        <span className="toggle-knob" />
      </button>
      {label && <span>{label}</span>}
    </label>
  )
}
