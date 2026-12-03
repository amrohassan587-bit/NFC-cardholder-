import type { BinRange } from './binData'

export interface BinInfo {
  issuer: string
  scheme: string
  type: string
  country: string
}

let cache: BinRange[] | null = null
let loading: Promise<BinRange[]> | null = null

export function loadBins(): Promise<BinRange[]> {
  if (cache) return Promise.resolve(cache)
  if (loading) return loading
  loading = import('./binData').then((m) => {
    cache = m.BIN_RANGES
    return cache
  })
  return loading
}

export function lookupBinSync(pan: string): BinInfo | null {
  if (!cache) return null
  const digits = pan.replace(/\D/g, '')
  if (digits.length < 6) return null
  const prefix = parseInt(digits.slice(0, 6), 10)
  if (Number.isNaN(prefix)) return null
  let lo = 0
  let hi = cache.length - 1
  let candidate = -1
  while (lo <= hi) {
    const mid = (lo + hi) >> 1
    if (cache[mid][0] <= prefix) {
      candidate = mid
      lo = mid + 1
    } else {
      hi = mid - 1
    }
  }
  for (let i = candidate; i >= 0 && i >= candidate - 4; i--) {
    const [start, end, bank, scheme, type, country] = cache[i]
    if (prefix >= start && prefix <= end) {
      return { issuer: bank, scheme, type, country }
    }
  }
  return null
}

export async function lookupBin(pan: string): Promise<BinInfo | null> {
  await loadBins()
  return lookupBinSync(pan)
}
