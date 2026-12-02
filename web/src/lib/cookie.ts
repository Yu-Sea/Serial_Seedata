export function readCookie(name: string): string | null {
  if (typeof document === 'undefined') return null
  const prefix = `${name}=`
  let source = ''
  try {
    source = document.cookie
  } catch {
    return null
  }
  for (const chunk of source.split(';')) {
    const value = chunk.trim()
    if (value.startsWith(prefix)) {
      try {
        return decodeURIComponent(value.slice(prefix.length))
      } catch {
        return null
      }
    }
  }
  return null
}

export function writeCookie(name: string, value: string, maxAge = 60 * 60 * 24 * 365): void {
  if (typeof document === 'undefined') return
  try {
    document.cookie = `${name}=${encodeURIComponent(value)}; path=/; max-age=${maxAge}; SameSite=Lax`
  } catch {
    // Storage can be blocked; the in-memory preference still works.
  }
}
