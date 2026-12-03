import { detectBrand, type Brand } from './cards'
import { lookupBinSync } from './binLookup'

export type Funding = 'credit' | 'debit' | 'prepaid'

export const FUNDING_LABEL: Record<Funding, string> = {
  credit: 'Credit',
  debit: 'Debit',
  prepaid: 'Prepaid',
}

export interface IssuerGuess {
  /** Bank name, when the card's first digits are in the local BIN table. */
  bank: string | null
  /** Country name. */
  country: string | null
  /** ISO 3166-1 alpha-2 code. */
  countryCode: string | null
  /** ISO 4217 code the card is most likely denominated in. */
  currency: string | null
  funding: Funding | null
}

interface IinEntry {
  prefix: string
  bank: string
  country: string
  code: string
  currency: string
  funding?: Funding
}

/**
 * A small, hand-curated BIN table covering the biggest issuers in each region.
 * It is not a licensed BIN database: it recognises the common prefixes and
 * says nothing for the rest, and every value it suggests can be edited before
 * the card is saved.
 */
const IIN: IinEntry[] = [
  // North America
  { prefix: '414720', bank: 'Chase', country: 'United States', code: 'US', currency: 'USD' },
  { prefix: '424631', bank: 'Chase', country: 'United States', code: 'US', currency: 'USD' },
  { prefix: '426684', bank: 'Chase', country: 'United States', code: 'US', currency: 'USD' },
  { prefix: '428902', bank: 'Chase', country: 'United States', code: 'US', currency: 'USD' },
  { prefix: '480661', bank: 'Bank of America', country: 'United States', code: 'US', currency: 'USD' },
  { prefix: '402768', bank: 'Bank of America', country: 'United States', code: 'US', currency: 'USD' },
  { prefix: '426428', bank: 'Bank of America', country: 'United States', code: 'US', currency: 'USD' },
  { prefix: '461046', bank: 'Wells Fargo', country: 'United States', code: 'US', currency: 'USD' },
  { prefix: '476174', bank: 'Wells Fargo', country: 'United States', code: 'US', currency: 'USD' },
  { prefix: '409135', bank: 'Citibank', country: 'United States', code: 'US', currency: 'USD' },
  { prefix: '438860', bank: 'Citibank', country: 'United States', code: 'US', currency: 'USD' },
  { prefix: '542418', bank: 'Citibank', country: 'United States', code: 'US', currency: 'USD' },
  { prefix: '517805', bank: 'Capital One', country: 'United States', code: 'US', currency: 'USD' },
  { prefix: '525359', bank: 'Capital One', country: 'United States', code: 'US', currency: 'USD' },
  { prefix: '448504', bank: 'U.S. Bank', country: 'United States', code: 'US', currency: 'USD' },
  { prefix: '471646', bank: 'U.S. Bank', country: 'United States', code: 'US', currency: 'USD' },
  { prefix: '450600', bank: 'TD Canada Trust', country: 'Canada', code: 'CA', currency: 'CAD' },
  { prefix: '453276', bank: 'RBC Royal Bank', country: 'Canada', code: 'CA', currency: 'CAD' },
  { prefix: '452000', bank: 'BMO Bank of Montreal', country: 'Canada', code: 'CA', currency: 'CAD' },
  { prefix: '456473', bank: 'Scotiabank', country: 'Canada', code: 'CA', currency: 'CAD' },

  // United Kingdom & Ireland
  { prefix: '465859', bank: 'Barclays', country: 'United Kingdom', code: 'GB', currency: 'GBP' },
  { prefix: '492910', bank: 'Barclays', country: 'United Kingdom', code: 'GB', currency: 'GBP' },
  { prefix: '492919', bank: 'Lloyds Bank', country: 'United Kingdom', code: 'GB', currency: 'GBP' },
  { prefix: '446248', bank: 'Lloyds Bank', country: 'United Kingdom', code: 'GB', currency: 'GBP' },
  { prefix: '402108', bank: 'NatWest', country: 'United Kingdom', code: 'GB', currency: 'GBP' },
  { prefix: '475119', bank: 'NatWest', country: 'United Kingdom', code: 'GB', currency: 'GBP' },
  { prefix: '454313', bank: 'HSBC UK', country: 'United Kingdom', code: 'GB', currency: 'GBP' },
  { prefix: '400011', bank: 'Santander UK', country: 'United Kingdom', code: 'GB', currency: 'GBP' },
  { prefix: '476144', bank: 'Halifax', country: 'United Kingdom', code: 'GB', currency: 'GBP' },
  { prefix: '402231', bank: 'AIB', country: 'Ireland', code: 'IE', currency: 'EUR' },

  // Eurozone
  { prefix: '497010', bank: 'BNP Paribas', country: 'France', code: 'FR', currency: 'EUR' },
  { prefix: '470064', bank: 'BNP Paribas', country: 'France', code: 'FR', currency: 'EUR' },
  { prefix: '497404', bank: 'Société Générale', country: 'France', code: 'FR', currency: 'EUR' },
  { prefix: '471990', bank: 'Crédit Agricole', country: 'France', code: 'FR', currency: 'EUR' },
  { prefix: '492954', bank: 'Deutsche Bank', country: 'Germany', code: 'DE', currency: 'EUR' },
  { prefix: '493023', bank: 'Commerzbank', country: 'Germany', code: 'DE', currency: 'EUR' },
  { prefix: '453842', bank: 'N26', country: 'Germany', code: 'DE', currency: 'EUR', funding: 'debit' },
  { prefix: '495030', bank: 'ING', country: 'Netherlands', code: 'NL', currency: 'EUR' },
  { prefix: '490880', bank: 'BBVA', country: 'Spain', code: 'ES', currency: 'EUR' },
  { prefix: '402360', bank: 'UniCredit', country: 'Italy', code: 'IT', currency: 'EUR' },
  { prefix: '490613', bank: 'Intesa Sanpaolo', country: 'Italy', code: 'IT', currency: 'EUR' },
  { prefix: '402230', bank: 'Caixa Geral de Depósitos', country: 'Portugal', code: 'PT', currency: 'EUR' },
  { prefix: '402250', bank: 'National Bank of Greece', country: 'Greece', code: 'GR', currency: 'EUR' },
  { prefix: '402315', bank: 'Erste Bank', country: 'Austria', code: 'AT', currency: 'EUR' },
  { prefix: '402316', bank: 'KBC', country: 'Belgium', code: 'BE', currency: 'EUR' },

  // Middle East
  { prefix: '405349', bank: 'Emirates NBD', country: 'United Arab Emirates', code: 'AE', currency: 'AED' },
  { prefix: '425564', bank: 'Emirates NBD', country: 'United Arab Emirates', code: 'AE', currency: 'AED' },
  { prefix: '401803', bank: 'Mashreq Bank', country: 'United Arab Emirates', code: 'AE', currency: 'AED' },
  { prefix: '442461', bank: 'First Abu Dhabi Bank', country: 'United Arab Emirates', code: 'AE', currency: 'AED' },
  { prefix: '471256', bank: 'Abu Dhabi Commercial Bank', country: 'United Arab Emirates', code: 'AE', currency: 'AED' },
  { prefix: '411852', bank: 'Al Rajhi Bank', country: 'Saudi Arabia', code: 'SA', currency: 'SAR' },
  { prefix: '454865', bank: 'Riyad Bank', country: 'Saudi Arabia', code: 'SA', currency: 'SAR' },
  { prefix: '401037', bank: 'Qatar National Bank', country: 'Qatar', code: 'QA', currency: 'QAR' },
  { prefix: '409075', bank: 'National Bank of Kuwait', country: 'Kuwait', code: 'KW', currency: 'KWD' },
  { prefix: '402298', bank: 'Arab Bank', country: 'Jordan', code: 'JO', currency: 'JOD' },
  { prefix: '405182', bank: 'National Bank of Egypt', country: 'Egypt', code: 'EG', currency: 'EGP' },
  { prefix: '490502', bank: 'CIB Egypt', country: 'Egypt', code: 'EG', currency: 'EGP' },
  { prefix: '402260', bank: 'Bank Hapoalim', country: 'Israel', code: 'IL', currency: 'ILS' },

  // South & East Asia
  { prefix: '401102', bank: 'HDFC Bank', country: 'India', code: 'IN', currency: 'INR' },
  { prefix: '438628', bank: 'ICICI Bank', country: 'India', code: 'IN', currency: 'INR' },
  { prefix: '400105', bank: 'State Bank of India', country: 'India', code: 'IN', currency: 'INR' },
  { prefix: '472062', bank: 'Kotak Mahindra Bank', country: 'India', code: 'IN', currency: 'INR' },
  { prefix: '421634', bank: 'Habib Bank Limited', country: 'Pakistan', code: 'PK', currency: 'PKR' },
  { prefix: '409169', bank: 'United Bank Limited', country: 'Pakistan', code: 'PK', currency: 'PKR' },
  { prefix: '402302', bank: 'BRAC Bank', country: 'Bangladesh', code: 'BD', currency: 'BDT' },
  { prefix: '402303', bank: 'Commercial Bank of Ceylon', country: 'Sri Lanka', code: 'LK', currency: 'LKR' },
  { prefix: '402304', bank: 'Nabil Bank', country: 'Nepal', code: 'NP', currency: 'NPR' },
  { prefix: '498001', bank: 'MUFG Bank', country: 'Japan', code: 'JP', currency: 'JPY' },
  { prefix: '402505', bank: 'Shinhan Bank', country: 'South Korea', code: 'KR', currency: 'KRW' },
  { prefix: '622202', bank: 'ICBC', country: 'China', code: 'CN', currency: 'CNY' },
  { prefix: '622588', bank: 'China Merchants Bank', country: 'China', code: 'CN', currency: 'CNY' },
  { prefix: '456234', bank: 'HSBC Hong Kong', country: 'Hong Kong', code: 'HK', currency: 'HKD' },
  { prefix: '402118', bank: 'DBS Bank', country: 'Singapore', code: 'SG', currency: 'SGD' },
  { prefix: '421604', bank: 'OCBC Bank', country: 'Singapore', code: 'SG', currency: 'SGD' },
  { prefix: '402199', bank: 'Maybank', country: 'Malaysia', code: 'MY', currency: 'MYR' },
  { prefix: '402133', bank: 'Bank Central Asia', country: 'Indonesia', code: 'ID', currency: 'IDR' },
  { prefix: '402203', bank: 'BDO Unibank', country: 'Philippines', code: 'PH', currency: 'PHP' },
  { prefix: '402300', bank: 'Kasikornbank', country: 'Thailand', code: 'TH', currency: 'THB' },
  { prefix: '402305', bank: 'Vietcombank', country: 'Vietnam', code: 'VN', currency: 'VND' },

  // Africa
  { prefix: '402270', bank: 'Equity Bank', country: 'Kenya', code: 'KE', currency: 'KES' },
  { prefix: '402280', bank: 'Ecobank', country: 'Ghana', code: 'GH', currency: 'GHS' },
  { prefix: '400561', bank: 'Standard Bank', country: 'South Africa', code: 'ZA', currency: 'ZAR' },
  { prefix: '402290', bank: 'Attijariwafa Bank', country: 'Morocco', code: 'MA', currency: 'MAD' },
  { prefix: '402295', bank: 'Banque Nationale d’Algérie', country: 'Algeria', code: 'DZ', currency: 'DZD' },

  // Latin America & Oceania
  { prefix: '401178', bank: 'Banco do Brasil', country: 'Brazil', code: 'BR', currency: 'BRL' },
  { prefix: '451416', bank: 'Itaú Unibanco', country: 'Brazil', code: 'BR', currency: 'BRL' },
  { prefix: '400171', bank: 'BBVA México', country: 'Mexico', code: 'MX', currency: 'MXN' },
  { prefix: '402912', bank: 'Banorte', country: 'Mexico', code: 'MX', currency: 'MXN' },
  { prefix: '402306', bank: 'Banco Nación', country: 'Argentina', code: 'AR', currency: 'ARS' },
  { prefix: '402307', bank: 'Banco de Chile', country: 'Chile', code: 'CL', currency: 'CLP' },
  { prefix: '402308', bank: 'Bancolombia', country: 'Colombia', code: 'CO', currency: 'COP' },
  { prefix: '402310', bank: 'BCP', country: 'Peru', code: 'PE', currency: 'PEN' },
  { prefix: '456489', bank: 'ANZ', country: 'Australia', code: 'AU', currency: 'AUD' },
  { prefix: '498801', bank: 'Commonwealth Bank', country: 'Australia', code: 'AU', currency: 'AUD' },
  { prefix: '402220', bank: 'ANZ New Zealand', country: 'New Zealand', code: 'NZ', currency: 'NZD' },

  // Eastern Europe & Nordics
  { prefix: '427683', bank: 'Sberbank', country: 'Russia', code: 'RU', currency: 'RUB' },
  { prefix: '427616', bank: 'VTB Bank', country: 'Russia', code: 'RU', currency: 'RUB' },
  { prefix: '402311', bank: 'PrivatBank', country: 'Ukraine', code: 'UA', currency: 'UAH' },
  { prefix: '402309', bank: 'PKO Bank Polski', country: 'Poland', code: 'PL', currency: 'PLN' },
  { prefix: '402312', bank: 'Banca Comercială Română', country: 'Romania', code: 'RO', currency: 'RON' },
  { prefix: '402313', bank: 'ČSOB', country: 'Czechia', code: 'CZ', currency: 'CZK' },
  { prefix: '402314', bank: 'OTP Bank', country: 'Hungary', code: 'HU', currency: 'HUF' },
  { prefix: '402317', bank: 'Danske Bank', country: 'Denmark', code: 'DK', currency: 'DKK' },
  { prefix: '402318', bank: 'DNB', country: 'Norway', code: 'NO', currency: 'NOK' },
  { prefix: '402319', bank: 'Nordea', country: 'Finland', code: 'FI', currency: 'EUR' },
  { prefix: '402321', bank: 'UBS', country: 'Switzerland', code: 'CH', currency: 'CHF' },
]

/** Networks that are issued inside one country and default to its currency. */
const NETWORK_DEFAULT: Partial<Record<Brand, { country: string; code: string; currency: string }>> = {
  unionpay: { country: 'China', code: 'CN', currency: 'CNY' },
  mir: { country: 'Russia', code: 'RU', currency: 'RUB' },
  rupay: { country: 'India', code: 'IN', currency: 'INR' },
  elo: { country: 'Brazil', code: 'BR', currency: 'BRL' },
  jcb: { country: 'Japan', code: 'JP', currency: 'JPY' },
  discover: { country: 'United States', code: 'US', currency: 'USD' },
  amex: { country: 'United States', code: 'US', currency: 'USD' },
}

const EMPTY: IssuerGuess = {
  bank: null,
  country: null,
  countryCode: null,
  currency: null,
  funding: null,
}

/**
 * Best-effort issuer lookup from the card's leading digits (the BIN). Returns
 * nulls rather than guessing when a prefix is not in the table, so the add-card
 * form can ask the user instead of inventing a bank.
 */
export function detectIssuer(digits: string): IssuerGuess {
  if (digits.length < 4) return EMPTY

  const match = IIN.find((entry) => digits.startsWith(entry.prefix) && digits.length >= entry.prefix.length)
  if (match) {
    return {
      bank: match.bank,
      country: match.country,
      countryCode: match.code,
      currency: match.currency,
      funding: match.funding ?? null,
    }
  }

  // Broader offline lookup from the bundled binlist/data ranges (CC BY 4.0).
  // This recognises thousands of issuers the hand-curated table above does not;
  // every value it suggests can still be edited before the card is saved.
  const bin = lookupBinSync(digits)
  if (bin) {
    const fundingFromType =
      bin.type === 'CREDIT' ? 'credit' : bin.type === 'DEBIT' ? 'debit' : bin.type === 'PREPAID' ? 'prepaid' : null
    let countryName = bin.country
    try {
      if (REGION_NAMES) countryName = REGION_NAMES.of(bin.country) ?? bin.country
    } catch {
      /* keep the code */
    }
    return {
      bank: bin.issuer,
      country: countryName,
      countryCode: bin.country,
      currency: bin.currency,
      funding: fundingFromType,
    }
  }

  const brand = detectBrand(digits)
  const fallback = NETWORK_DEFAULT[brand]
  if (fallback) {
    return { ...EMPTY, country: fallback.country, countryCode: fallback.code, currency: fallback.currency }
  }
  return EMPTY
}

/** Cached region-name formatter (Intl.DisplayNames is not always available). */
const REGION_NAMES = (() => {
  try {
    return new Intl.DisplayNames(['en'], { type: 'region' })
  } catch {
    return null
  }
})()

/** True when the lookup recognised the bank (not just the network's home country). */
export function issuerKnown(guess: IssuerGuess): boolean {
  return Boolean(guess.bank)
}
