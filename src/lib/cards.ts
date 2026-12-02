import type { ThemeKey } from './types'

export interface CardTheme {
  key: ThemeKey
  name: string
  bg: string
  glow: string
  fg: string
}

export const CARD_THEMES: CardTheme[] = [
  {
    key: 'obsidian',
    name: 'Obsidian',
    bg: 'linear-gradient(135deg, #3a3f47 0%, #171a1f 55%, #0a0b0d 100%)',
    glow: '#5f6670',
    fg: '#f4f5f7',
  },
  {
    key: 'google',
    name: 'Azure',
    bg: 'linear-gradient(135deg, #7ab0ff 0%, #2b6fe3 45%, #123a8a 100%)',
    glow: '#3b82f6',
    fg: '#ffffff',
  },
  {
    key: 'mint',
    name: 'Mint',
    bg: 'linear-gradient(135deg, #8be6b4 0%, #1e9e63 48%, #0b5137 100%)',
    glow: '#34a853',
    fg: '#062d1d',
  },
  {
    key: 'ember',
    name: 'Ember',
    bg: 'linear-gradient(135deg, #ffb28a 0%, #e2542c 45%, #7a1c0c 100%)',
    glow: '#ea5a35',
    fg: '#2b0b02',
  },
  {
    key: 'violet',
    name: 'Violet',
    bg: 'linear-gradient(135deg, #d3b6ff 0%, #8a4bf0 45%, #3d1a78 100%)',
    glow: '#a142f4',
    fg: '#ffffff',
  },
  {
    key: 'gold',
    name: 'Gold',
    bg: 'linear-gradient(135deg, #fbe08a 0%, #d9a520 46%, #6f4d04 100%)',
    glow: '#f0b429',
    fg: '#241802',
  },
]

export function themeOf(key: ThemeKey): CardTheme {
  return CARD_THEMES.find((t) => t.key === key) ?? CARD_THEMES[0]
}

export type Brand =
  | 'visa'
  | 'mastercard'
  | 'amex'
  | 'discover'
  | 'jcb'
  | 'unionpay'
  | 'maestro'
  | 'mir'
  | 'elo'
  | 'rupay'
  | 'card'

/**
 * Recognises the major schemes from every region. Unknown issuers still fall
 * back to 'card' — the app accepts any card number, wherever it was issued.
 */
export function detectBrand(digits: string): Brand {
  if (/^4/.test(digits)) return 'visa'
  if (/^(5[1-5]|2[2-7])/.test(digits)) return 'mastercard'
  if (/^3[47]/.test(digits)) return 'amex'
  if (/^6(?:011|5)/.test(digits)) return 'discover'
  if (/^35(?:2[89]|[3-8]\d)/.test(digits)) return 'jcb'
  if (/^62/.test(digits)) return 'unionpay'
  if (/^(5018|5020|5038|5893|6304|6759|676[1-3])/.test(digits)) return 'maestro'
  if (/^220[0-4]/.test(digits)) return 'mir'
  if (/^(4011|4312|4389|5041|5066|5090|6277|6362|6363|650|651|655)/.test(digits)) return 'elo'
  if (/^(60|65|81|82|508)/.test(digits)) return 'rupay'
  return 'card'
}

export const brandName: Record<Brand, string> = {
  visa: 'Visa',
  mastercard: 'Mastercard',
  amex: 'American Express',
  discover: 'Discover',
  jcb: 'JCB',
  unionpay: 'UnionPay',
  maestro: 'Maestro',
  mir: 'Mir',
  elo: 'Elo',
  rupay: 'RuPay',
  card: 'Card',
}

export function digitsOnly(value: string): string {
  return value.replace(/\D+/g, '')
}

export function groupNumber(digits: string): string {
  if (!digits) return ''
  if (/^3[47]/.test(digits)) {
    return digits.replace(/(\d{4})(\d{0,6})(\d{0,5}).*/, (_m, a: string, b: string, c: string) =>
      [a, b, c].filter(Boolean).join(' '),
    )
  }
  return digits.replace(/(\d{4})(?=\d)/g, '$1 ').trim()
}

export function maskNumber(digits: string): string {
  const last4 = digits.slice(-4)
  return `•••• •••• •••• ${last4 || '••••'}`
}

export function last4(digits: string): string {
  return digits.slice(-4) || '••••'
}

export function luhnValid(digits: string): boolean {
  if (digits.length < 12 || digits.length > 19) return false
  let sum = 0
  let double = false
  for (let i = digits.length - 1; i >= 0; i -= 1) {
    let n = Number(digits[i])
    if (double) {
      n *= 2
      if (n > 9) n -= 9
    }
    sum += n
    double = !double
  }
  return sum % 10 === 0
}

/** Accepts MM/YY and MM/YYYY. Anything the user types is grouped as they go. */
export function formatExpiryInput(value: string): string {
  const digits = digitsOnly(value).slice(0, 6)
  if (digits.length <= 2) return digits
  if (digits.length <= 4) return `${digits.slice(0, 2)}/${digits.slice(2)}`
  return `${digits.slice(0, 2)}/${digits.slice(2)}`
}

export function parseExpiry(value: string): { month: number; year: number } | null {
  const match = /^(\d{1,2})\s*\/\s*(\d{2}|\d{4})$/.exec(value.trim())
  if (!match) return null
  const month = Number(match[1])
  if (month < 1 || month > 12) return null
  const year = match[2].length === 2 ? 2000 + Number(match[2]) : Number(match[2])
  return { month, year }
}

/** Days from today until this month's (or next month's) due day; negative if overdue. */
export function daysUntilDue(dueDay: number): number {
  const now = new Date()
  const today = now.getDate()
  let due = new Date(now.getFullYear(), now.getMonth(), dueDay)
  if (dueDay < today) due = new Date(now.getFullYear(), now.getMonth() + 1, dueDay)
  return Math.round((due.getTime() - new Date(now.getFullYear(), now.getMonth(), today).getTime()) / (1000 * 60 * 60 * 24))
}

export function dueSoon(dueDay: number | undefined, withinDays = 5): boolean {
  if (!dueDay) return false
  const d = daysUntilDue(dueDay)
  return d >= 0 && d <= withinDays
}

export function dueOverdue(dueDay: number | undefined): boolean {
  if (!dueDay) return false
  return daysUntilDue(dueDay) < 0
}

export function expirySoon(value: string, withinDays = 60): boolean {
  const parsed = parseExpiry(value)
  if (!parsed) return false
  const { month, year } = parsed
  const end = new Date(year, month, 0)
  const now = new Date()
  const diff = (end.getTime() - now.getTime()) / (1000 * 60 * 60 * 24)
  return diff >= 0 && diff <= withinDays
}

export function expiryExpired(value: string): boolean {
  const parsed = parseExpiry(value)
  if (!parsed) return false
  const { month, year } = parsed
  const end = new Date(year, month, 0)
  return end.getTime() < new Date().getTime()
}

export function expiryValid(value: string): boolean {
  const parsed = parseExpiry(value)
  if (!parsed) return false
  const { month, year } = parsed
  const now = new Date()
  const end = new Date(year, month, 1)
  return end > new Date(now.getFullYear(), now.getMonth(), 1)
}

/** Cards are 12–19 digits worldwide; some domestic schemes skip the Luhn checksum. */
export function numberLengthOk(digits: string): boolean {
  return /^\d{12,19}$/.test(digits)
}

export function cardLabel(card: { nickname: string; number: string }): string {
  return card.nickname.trim() || `Card ending ${last4(card.number)}`
}

export function currency(value: number, currencyCode = 'USD'): string {
  try {
    // Device locale + the currency's own decimals (JPY 0, KWD 3, most 2).
    return new Intl.NumberFormat(undefined, { style: 'currency', currency: currencyCode }).format(value)
  } catch {
    return `${currencyCode} ${value.toFixed(2)}`
  }
}

export function nfcSupported(): boolean {
  return typeof window !== 'undefined' && 'NDEFReader' in window
}
