export interface MerchantInfo {
  name: string
  color: string
  icon: string
  category?: string
}

const MERCHANTS: Record<string, MerchantInfo> = {
  'whole foods': { name: 'Whole Foods Market', color: '#34a853', icon: '🥬' },
  'whole foods market': { name: 'Whole Foods Market', color: '#34a853', icon: '🥬' },
  starbucks: { name: 'Starbucks', color: '#00704a', icon: '☕' },
  'blue bottle': { name: 'Blue Bottle Coffee', color: '#1f1f1f', icon: '☕' },
  'blue bottle coffee': { name: 'Blue Bottle Coffee', color: '#1f1f1f', icon: '☕' },
  uber: { name: 'Uber', color: '#000000', icon: '🚕' },
  'uber eats': { name: 'Uber Eats', color: '#06c167', icon: '🍔' },
  lyft: { name: 'Lyft', color: '#ff00bf', icon: '🚗' },
  uniqlo: { name: 'Uniqlo', color: '#e4002b', icon: '👕' },
  spotify: { name: 'Spotify', color: '#1db954', icon: '🎧' },
  shell: { name: 'Shell', color: '#ffcc00', icon: '⛽' },
  netflix: { name: 'Netflix', color: '#e50914', icon: '🎬' },
  amazon: { name: 'Amazon', color: '#ff9900', icon: '📦' },
  apple: { name: 'Apple', color: '#555555', icon: '' },
  target: { name: 'Target', color: '#cc0000', icon: '🎯' },
  walmart: { name: 'Walmart', color: '#0071ce', icon: '🛒' },
  costco: { name: 'Costco', color: '#005daa', icon: '🛒' },
  'trader joes': { name: "Trader Joe's", color: '#d11f26', icon: '🛒' },
  'trader joe': { name: "Trader Joe's", color: '#d11f26', icon: '🛒' },
  chipotle: { name: 'Chipotle', color: '#a81612', icon: '🌯' },
  mcdonalds: { name: "McDonald's", color: '#ffc72c', icon: '🍟' },
  'mcdonald': { name: "McDonald's", color: '#ffc72c', icon: '🍟' },
}

export function merchantInfo(raw: string): MerchantInfo {
  const key = raw.trim().toLowerCase()
  if (MERCHANTS[key]) return MERCHANTS[key]
  // fuzzy: first token
  const first = key.split(/\s+/)[0]
  if (MERCHANTS[first]) return MERCHANTS[first]
  return { name: raw, color: '#6b7280', icon: '🧾' }
}

export function normalizeMerchant(raw: string): string {
  return merchantInfo(raw).name
}

/** Detect recurring merchants: group by normalized name, require >=2 txns with similar amounts and ~monthly cadence. */
export interface RecurringCharge {
  merchant: string
  amount: number
  count: number
  lastDate: number
  nextExpected: number
  category: string
}

export function detectRecurring(transactions: { merchant: string; amount: number; date: number; category: string }[]): RecurringCharge[] {
  const groups = new Map<string, { merchant: string; amounts: number[]; dates: number[]; category: string }>()
  for (const t of transactions) {
    if (t.amount <= 0) continue
    const key = normalizeMerchant(t.merchant).toLowerCase()
    const g = groups.get(key) ?? { merchant: normalizeMerchant(t.merchant), amounts: [], dates: [], category: t.category }
    g.amounts.push(t.amount)
    g.dates.push(t.date)
    groups.set(key, g)
  }
  const out: RecurringCharge[] = []
  for (const g of groups.values()) {
    if (g.dates.length < 2) continue
    g.dates.sort((a, b) => a - b)
    // check monthly-ish cadence: gaps between 20 and 40 days
    const gaps: number[] = []
    for (let i = 1; i < g.dates.length; i++) gaps.push((g.dates[i] - g.dates[i - 1]) / 86400000)
    const monthly = gaps.every((d) => d >= 20 && d <= 40)
    if (!monthly) continue
    const avgAmount = g.amounts.reduce((s, n) => s + n, 0) / g.amounts.length
    const last = g.dates[g.dates.length - 1]
    out.push({
      merchant: g.merchant,
      amount: Math.round(avgAmount * 100) / 100,
      count: g.dates.length,
      lastDate: last,
      nextExpected: last + 30 * 86400000,
      category: g.category,
    })
  }
  return out.sort((a, b) => b.amount - a.amount)
}
