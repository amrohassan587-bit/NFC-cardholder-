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

export interface WalletCard {
  id: string
  nickname: string
  holder: string
  number: string
  expiry: string
  cvv: string
  theme: ThemeKey
  frozen: boolean
  createdAt: number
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
}

export interface WalletState {
  owner: string
  cards: WalletCard[]
  defaultCardId: string | null
  transactions: Transaction[]
  passes: Pass[]
  theme: 'dark' | 'light'
  requireUnlock: boolean
  currency: string
  monthlyBudget: number | null
}
