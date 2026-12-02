import type { Baseline, ChartData, RangeSelection } from '../types'
import { lowerBound, upperBound } from '../chart/math'

export interface ChannelRangeStats {
  index: number
  name: string
  min: number | null
  max: number | null
  mean: number | null
  last: number | null
  count: number
}

export interface RangeStats {
  start: number
  end: number
  count: number
  channels: ChannelRangeStats[]
  compare: {
    a: number
    b: number
    baseline: Baseline
    currentRate: number | null
    meanAbsRate: number | null
    maxAbsRate: number | null
    currentA: number | null
    currentB: number | null
    valid: number
    skipped: number
    spark: number[]
  } | null
}

function finiteValues(data: Float32Array, start: number, end: number): number[] {
  const values: number[] = []
  for (let i = start; i < end; i += 1) {
    const value = data[i]
    if (Number.isFinite(value)) values.push(value)
  }
  return values
}

export function computeRangeStats(
  data: ChartData,
  selection: RangeSelection,
  a: number,
  b: number,
  baseline: Baseline,
): RangeStats | null {
  if (selection.start == null || selection.end == null) return null
  const start = Math.min(selection.start, selection.end)
  const end = Math.max(selection.start, selection.end)
  if (end <= start) return null
  const from = lowerBound(data.x, start)
  const to = upperBound(data.x, end)
  if (to <= from) return null

  const channels = data.series.map((series, index) => {
    const values = finiteValues(series.values, from, to)
    if (values.length === 0) {
      return { index, name: series.name, min: null, max: null, mean: null, last: null, count: 0 }
    }
    return {
      index,
      name: series.name,
      min: Math.min(...values),
      max: Math.max(...values),
      mean: values.reduce((sum, value) => sum + value, 0) / values.length,
      last: values[values.length - 1],
      count: values.length,
    }
  })

  let compare: RangeStats['compare'] = null
  const seriesA = data.series[a]
  const seriesB = data.series[b]
  if (seriesA && seriesB) {
    const rates: number[] = []
    let currentRate: number | null = null
    let currentA: number | null = null
    let currentB: number | null = null
    let valid = 0
    let skipped = 0
    let sumAbs = 0
    let maxAbs = 0
    for (let i = from; i < to; i += 1) {
      const av = seriesA.values[i]
      const bv = seriesB.values[i]
      if (!Number.isFinite(av) || !Number.isFinite(bv)) continue
      valid += 1
      const denominator =
        baseline === 'B' ? Math.abs(bv) : baseline === 'SYM' ? Math.max(Math.abs(av), Math.abs(bv)) : Math.abs(av)
      if (denominator <= 1e-12) {
        skipped += 1
        continue
      }
      const rate = ((bv - av) / denominator) * 100
      if (!Number.isFinite(rate)) continue
      rates.push(rate)
      sumAbs += Math.abs(rate)
      maxAbs = Math.max(maxAbs, Math.abs(rate))
      currentRate = rate
      currentA = av
      currentB = bv
    }
    const spark = rates.length > 150 ? rates.filter((_, index) => index % Math.ceil(rates.length / 150) === 0) : rates
    compare = {
      a,
      b,
      baseline,
      currentRate,
      meanAbsRate: rates.length ? sumAbs / rates.length : null,
      maxAbsRate: rates.length ? maxAbs : null,
      currentA,
      currentB,
      valid,
      skipped,
      spark,
    }
  }

  return {
    start,
    end,
    count: Math.max(0, Math.round(end - start)),
    channels,
    compare,
  }
}
