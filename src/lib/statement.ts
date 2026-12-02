import type { Category } from './types'

/**
 * Bank/card statement import.
 *
 * Reads CSV exports (comma, semicolon, tab or pipe separated), finds the date,
 * description and amount columns by name, and understands the common date,
 * number and currency-symbol formats so statements from different countries can
 * be imported. Debits become purchases and credits become refunds.
 */

export interface ImportedTransaction {
  date: number
  merchant: string
  amount: number
  kind: 'purchase' | 'refund'
  category: Category
}

export interface StatementResult {
  transactions: ImportedTransaction[]
  skipped: number
  columns: string[]
}

function parseCsvLine(line: string, delimiter: string): string[] {
  const cells: string[] = []
  let current = ''
  let quoted = false
  for (let i = 0; i < line.length; i += 1) {
    const char = line[i]
    if (quoted) {
      if (char === '"') {
        if (line[i + 1] === '"') {
          current += '"'
          i += 1
        } else {
          quoted = false
        }
      } else {
        current += char
      }
      continue
    }
    if (char === '"') {
      quoted = true
      continue
    }
    if (char === delimiter) {
      cells.push(current.trim())
      current = ''
      continue
    }
    current += char
  }
  cells.push(current.trim())
  return cells
}

function detectDelimiter(header: string): string {
  const options = [',', ';', '\t', '|']
  let best = ','
  let bestCount = -1
  options.forEach((delimiter) => {
    const count = header.split(delimiter).length
    if (count > bestCount) {
      bestCount = count
      best = delimiter
    }
  })
  return best
}

const DATE_HEADER = /^(date|datum|fecha|data|posted|posting|transaction date|booking date|日期)$/i
const MERCHANT_HEADER = /(merchant|description|payee|narrative|details|memo|name|concepto|beschreibung|参考)/i
const AMOUNT_HEADER = /(amount|value|debit|credit|betrag|importe|montant|金额|amount \(.*\))/i

/** Parses a date in ISO, YYYY/MM/DD, DD.MM.YYYY, DD/MM/YYYY or MM/DD/YYYY. */
export function parseStatementDate(value: string): number | null {
  const text = value.trim().replace(/\s+\d{1,2}:\d{2}.*$/, '')
  if (!text) return null
  const iso = /^(\d{4})-(\d{1,2})-(\d{1,2})/.exec(text) ?? /^(\d{4})\/(\d{1,2})\/(\d{1,2})/.exec(text)
  if (iso) {
    const date = new Date(Number(iso[1]), Number(iso[2]) - 1, Number(iso[3]))
    return Number.isNaN(date.getTime()) ? null : date.getTime()
  }
  const dotted = /^(\d{1,2})\.(\d{1,2})\.(\d{4})$/.exec(text)
  if (dotted) {
    const date = new Date(Number(dotted[3]), Number(dotted[2]) - 1, Number(dotted[1]))
    return Number.isNaN(date.getTime()) ? null : date.getTime()
  }
  const slash = /^(\d{1,2})\/(\d{1,2})\/(\d{2,4})$/.exec(text)
  if (slash) {
    let first = Number(slash[1])
    let second = Number(slash[2])
    let year = Number(slash[3])
    if (year < 100) year += 2000
    // Day-first unless the second number cannot be a month.
    if (second > 12) {
      const swap = first
      first = second
      second = swap
    }
    const date = new Date(year, second - 1, first)
    return Number.isNaN(date.getTime()) ? null : date.getTime()
  }
  const parsed = Date.parse(text)
  return Number.isNaN(parsed) ? null : parsed
}

/** Parses 1,234.56 / 1.234,56 / -12,50 / "$ 42.00" / "(19.99)". */
export function parseStatementAmount(value: string): number | null {
  let text = value.trim().replace(/[^\d.,()\-+]/g, '')
  if (!text) return null
  let negative = false
  if (/^\(.*\)$/.test(text)) {
    negative = true
    text = text.slice(1, -1)
  }
  if (text.startsWith('-')) {
    negative = true
    text = text.slice(1)
  }
  text = text.replace(/^\+/, '')
  const lastComma = text.lastIndexOf(',')
  const lastDot = text.lastIndexOf('.')
  if (lastComma >= 0 && lastDot >= 0) {
    if (lastComma > lastDot) {
      text = text.replace(/\./g, '').replace(',', '.')
    } else {
      text = text.replace(/,/g, '')
    }
  } else if (lastComma >= 0) {
    const decimals = text.length - lastComma - 1
    const commas = (text.match(/,/g) ?? []).length
    text = commas === 1 && decimals > 0 && decimals <= 2 ? text.replace(',', '.') : text.replace(/,/g, '')
  }
  const amount = Number(text)
  if (!Number.isFinite(amount)) return null
  return negative ? -Math.abs(amount) : amount
}

const CATEGORY_RULES: [RegExp, Category][] = [
  [/grocer|supermarket|market|food|lidl|aldi|tesco|carrefour|walmart|kaufland|mercado/i, 'groceries'],
  [/cafe|coffee|starbucks|restaurant|bar\b|pizza|dining|bakery/i, 'cafe'],
  [/fuel|petrol|gas station|shell|esso\b|\bbp\b/i, 'fuel'],
  [/uber|lyft|taxi|transit|metro|rail|\bbus\b|airline|flight|train/i, 'transport'],
  [/amazon|shop|store|mall|clothes|uniqlo|zara|ikea|ebay/i, 'shopping'],
  [/spotify|netflix|apple|google|subscription|digital|steam|microsoft/i, 'digital'],
]

export function categorizeStatementMerchant(merchant: string): Category {
  for (const [pattern, category] of CATEGORY_RULES) {
    if (pattern.test(merchant)) return category
  }
  return 'other'
}

export function parseStatement(text: string): StatementResult {
  const lines = text
    .replace(/^\uFEFF/, '')
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.length > 0)
  if (lines.length === 0) return { transactions: [], skipped: 0, columns: [] }

  const delimiter = detectDelimiter(lines[0])
  const first = parseCsvLine(lines[0], delimiter)
  let dateIndex = first.findIndex((cell) => DATE_HEADER.test(cell))
  let merchantIndex = first.findIndex((cell) => MERCHANT_HEADER.test(cell))
  let amountIndex = first.findIndex((cell) => AMOUNT_HEADER.test(cell))
  const hasHeader = dateIndex >= 0 && amountIndex >= 0
  if (!hasHeader) {
    dateIndex = 0
    merchantIndex = 1
    amountIndex = 2
  }

  const transactions: ImportedTransaction[] = []
  let skipped = 0
  const rows = hasHeader ? lines.slice(1) : lines
  // A file with unfamiliar column names still has a header line: do not count
  // that line as a skipped payment.
  const skipFirstRow =
    !hasHeader &&
    rows.length > 0 &&
    parseStatementDate(parseCsvLine(rows[0], delimiter)[dateIndex] ?? '') === null
  const amounts = rows.map((line) => parseStatementAmount(parseCsvLine(line, delimiter)[amountIndex] ?? ''))
  const anyNegative = amounts.some((value) => value !== null && value < 0)

  rows.forEach((line, index) => {
    if (index === 0 && skipFirstRow) return
    const cells = parseCsvLine(line, delimiter)
    const date = parseStatementDate(cells[dateIndex] ?? '')
    const merchant = (cells[merchantIndex] ?? '').replace(/\s{2,}/g, ' ').trim()
    const rawAmount = amounts[index]
    if (date === null || rawAmount === null || !merchant) {
      skipped += 1
      return
    }
    const refund = anyNegative ? rawAmount > 0 : false
    transactions.push({
      date,
      merchant,
      amount: Math.abs(rawAmount),
      kind: refund ? 'refund' : 'purchase',
      category: categorizeStatementMerchant(merchant),
    })
  })

  return {
    transactions,
    skipped,
    columns: hasHeader ? first : ['date', 'description', 'amount'],
  }
}
