export interface Currency {
  code: string
  name: string
  symbol: string
  rate: number // relative to USD
}

export const CURRENCIES: Currency[] = [
  { code: 'USD', name: 'US Dollar', symbol: '$', rate: 1 },
  { code: 'EUR', name: 'Euro', symbol: '€', rate: 0.92 },
  { code: 'GBP', name: 'British Pound', symbol: '£', rate: 0.79 },
  { code: 'JPY', name: 'Japanese Yen', symbol: '¥', rate: 150 },
  { code: 'CAD', name: 'Canadian Dollar', symbol: 'C$', rate: 1.36 },
  { code: 'AUD', name: 'Australian Dollar', symbol: 'A$', rate: 1.52 },
  { code: 'CHF', name: 'Swiss Franc', symbol: 'Fr', rate: 0.88 },
  { code: 'INR', name: 'Indian Rupee', symbol: '₹', rate: 83 },
]

export function currencyInfo(code: string): Currency {
  return CURRENCIES.find((c) => c.code === code) ?? CURRENCIES[0]
}

export function convertAmount(amount: number, from: string, to: string): number {
  const f = currencyInfo(from)
  const t = currencyInfo(to)
  return (amount / f.rate) * t.rate
}

export function formatCurrency(value: number, code: string): string {
  const c = currencyInfo(code)
  try {
    return new Intl.NumberFormat('en-US', { style: 'currency', currency: c.code, minimumFractionDigits: c.code === 'JPY' ? 0 : 2 }).format(value)
  } catch {
    return `${c.symbol}${value.toFixed(2)}`
  }
}
