import { ChevronDown } from 'lucide-react'
import type { ReactNode, SelectHTMLAttributes } from 'react'
import { cx } from '../../lib/cx'

export interface SelectOption {
  value: string
  label: string
  disabled?: boolean
}

interface SelectProps extends Omit<SelectHTMLAttributes<HTMLSelectElement>, 'children'> {
  options: SelectOption[]
  label?: string
  compact?: boolean
  icon?: ReactNode
}

export function Select({
  options,
  label,
  compact = false,
  icon,
  className,
  ...rest
}: SelectProps) {
  return (
    <label className={cx('select-shell', compact && 'is-compact', className)}>
      {icon && <span className="select-icon">{icon}</span>}
      {label && <span className="sr-only">{label}</span>}
      <select className="select-input" aria-label={label} {...rest}>
        {options.map((option) => (
          <option key={option.value} value={option.value} disabled={option.disabled}>
            {option.label}
          </option>
        ))}
      </select>
      <ChevronDown size={13} strokeWidth={1.8} className="select-chevron" aria-hidden />
    </label>
  )
}
