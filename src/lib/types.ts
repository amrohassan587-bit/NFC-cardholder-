export type ThemeKey = 'obsidian' | 'google' | 'mint' | 'ember' | 'violet' | 'gold'

export type TransKind = 'purchase' | 'refund'

export type Category =
  | 'groceries'
  | 'transport'
  | 'cafe'
  | 'shopping'
  | 'fuel'
  | 'digital'
  | 'other'

export type PassKind = 'loyalty' | 'ticket' | 'gift'

export type CurrencyCode = string

export type CardBrand =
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

export interface WalletCard {
  id: string
  nickname: string
  holder: string
  /** Full number in memory; only the last four digits are written to local storage. */
  number: string
  expiry: string
  /** CVV in memory only; never written to local storage. */
  cvv: string
  /** Brand kept in plain text so a sealed card still shows the right logo. */
  brand?: CardBrand
  /** Issuing bank, detected from the card's first digits or typed by the user. */
  bank?: string
  /** Country the card was issued in. */
  country?: string
  /** ISO 4217 currency the card is denominated in. */
  currency?: string
  /** Credit, debit or prepaid. */
  funding?: 'credit' | 'debit' | 'prepaid'
  theme: ThemeKey
  frozen: boolean
  createdAt: number
  /** Day of the month (1–31) the credit-card bill is due, for reminders. Optional. */
  dueDay?: number
  photo?: string
}

export interface Transaction {
  id: string
  cardId: string
  merchant: string
  amount: number
  category: Category
  date: number
  kind: TransKind
  method: 'nfc' | 'online'
  note?: string
  receiptPhoto?: string
  flagged?: boolean
}

export interface Pass {
  id: string
  kind: PassKind
  title: string
  subtitle: string
  code: string
  theme: ThemeKey
  createdAt: number
  expiry?: string
  balance?: number
  /** Serial number (UID) of the tag this pass was added from. */
  nfcUid?: string
  /** Tag technology, e.g. "MIFARE Classic", for display. */
  nfcTech?: string
}

export interface CategoryBudget {
  category: Category
  limit: number
}

export interface WalletState {
  owner: string
  cards: WalletCard[]
  defaultCardId: string | null
  transactions: Transaction[]
  passes: Pass[]
  theme: 'dark' | 'light'
  requireUnlock: boolean
  appLock: boolean
  currency: string
  monthlyBudget: number | null
  categoryBudgets: CategoryBudget[]
  privacyMode: boolean
  autoLockMinutes: number
  travelMode: boolean
  /** https URL of the Paymob backend (the server/ folder). */
  paymobBackendUrl: string
  /** Bearer session returned by the backend when this device signed in. */
  paymobSessionToken: string
  /** Email of the signed-in wallet account, for display only. */
  paymobAccountEmail: string
  /** Amount to charge, in EGP, kept as typed text. */
  paymobAmount: string
  /** Reference of the last payment started from this device. */
  paymobReference: string
  lastActive: number
  dismissedAlerts: string[]
  notifications: { id: string; title: string; body: string; level: 'info' | 'warning' | 'danger'; createdAt: number; read: boolean }[]
}
