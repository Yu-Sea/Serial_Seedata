import { cx } from '../../lib/cx'

interface SegmentedProps<T extends string> {
  value: T
  options: Array<{ value: T; label: string }>
  onChange: (value: T) => void
  size?: 'sm' | 'md'
  label?: string
}

export function Segmented<T extends string>({
  value,
  options,
  onChange,
  size = 'sm',
  label,
}: SegmentedProps<T>) {
  return (
    <div className={cx('segmented', size === 'sm' && 'is-sm')} role="group" aria-label={label}>
      {options.map((option) => (
        <button
          key={option.value}
          type="button"
          className={cx('segmented-item', option.value === value && 'is-active')}
          aria-pressed={option.value === value}
          onClick={() => onChange(option.value)}
        >
          {option.label}
        </button>
      ))}
    </div>
  )
}
