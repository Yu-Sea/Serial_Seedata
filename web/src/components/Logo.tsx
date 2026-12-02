interface OrbitMarkProps {
  size?: number
  className?: string
}

export function OrbitMark({ size = 38, className }: OrbitMarkProps) {
  return (
    <svg
      className={className}
      width={size}
      height={size}
      viewBox="0 0 48 48"
      fill="none"
      aria-hidden
    >
      <defs>
        <linearGradient id="orbit-peach" x1="8" y1="6" x2="36" y2="40" gradientUnits="userSpaceOnUse">
          <stop stopColor="var(--logo-a)" />
          <stop offset="1" stopColor="var(--logo-b)" />
        </linearGradient>
        <linearGradient id="orbit-ice" x1="30" y1="10" x2="44" y2="26" gradientUnits="userSpaceOnUse">
          <stop stopColor="var(--logo-c)" />
          <stop offset="1" stopColor="var(--logo-d)" />
        </linearGradient>
      </defs>
      <rect width="48" height="48" rx="15" fill="#111114" />
      <circle cx="23" cy="24" r="12.2" stroke="url(#orbit-peach)" strokeWidth="2.6" />
      <path
        d="M11 27.5C11 20.6 16.6 15 23.5 15c5.2 0 9.6 3.1 11.5 7.6"
        stroke="currentColor"
        strokeOpacity=".22"
        strokeWidth="1"
        strokeLinecap="round"
      />
      <circle cx="35.5" cy="15" r="4.2" fill="url(#orbit-ice)" />
      <circle cx="35.5" cy="15" r="7" stroke="var(--logo-c)" strokeOpacity=".18" />
      <circle cx="23" cy="24" r="2.4" fill="var(--logo-a)" />
    </svg>
  )
}
