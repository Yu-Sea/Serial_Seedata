import type { ThemeMode } from '../types'

const darkPalette = [
  '#66A3FF',
  '#C08CFF',
  '#5FE8D5',
  '#8FD4FF',
  '#E39BFF',
  '#4F86FF',
  '#A7F3D0',
  '#B7A4FF',
  '#6BC5FF',
  '#D8B4FE',
  '#72E0C1',
  '#9C8CFF',
  '#C7DEFF',
  '#C6A9D9',
  '#54B8E8',
  '#D3A3FF',
]

const lightPalette = [
  '#B96F32',
  '#2A8FA8',
  '#3F8D63',
  '#7259AE',
  '#B65B40',
  '#2E74B5',
  '#B54E6C',
  '#6C802C',
  '#8C6A25',
  '#4F60A8',
  '#277F76',
  '#9E4F70',
  '#95701D',
  '#347F6C',
  '#675494',
  '#A64640',
]

export function curvePalette(theme: ThemeMode): string[] {
  return theme === 'light' ? lightPalette : darkPalette
}

export function seriesColor(index: number, theme: ThemeMode): string {
  const palette = curvePalette(theme)
  return palette[index % palette.length]
}

export const accent = {
  peach: '#66A3FF',
  peachStrong: '#4F86FF',
  ice: '#C08CFF',
  iceStrong: '#A98BFF',
  mint: '#5FE8D5',
  rose: '#FF9FB8',
}

export function rangeColors(theme: ThemeMode): { start: string; end: string } {
  return theme === 'light'
    ? { start: '#B96F32', end: '#2A8FA8' }
    : { start: '#66A3FF', end: '#C08CFF' }
}
