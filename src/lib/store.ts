import { useCallback, useEffect, useRef, useState } from 'react'
import { syncStatusBar } from './native'
import { deleteWallet, readWallet, writeWallet } from './db'
import type { ImportedTransaction } from './statement'
import { detectBrand, last4 } from './cards'
import {
  clearCardVault,
  forgetCardSecrets,
  lastVaultError,
  readCardDetails,
  sealCardDetails,
  vaultStatus,
  vaultSupported,
} from './secureVault'
import type { Pass, Transaction, WalletCard, WalletState } from './types'
import type { Category } from './types'

const STORAGE_KEY = 'nfc-cardholder.v1'
// Marks that card numbers/CVVs in local storage are only last-four placeholders
// and the real values live in the Keystore-sealed vault.
const VAULT_FLAG_KEY = 'nfc-cardholder.vault.v1'
// Wallet captured just before a restore, so a wrong file can be undone.
const PRE_RESTORE_KEY = 'nfc-cardholder.pre-restore.v1'

/** A card's identity for de-duplicating a merge: number + expiry. */
function cardSignature(card: WalletCard): string {
  return `${card.number.replace(/\D/g, '')}|${card.expiry}`
}

/** Adds the cards, payments and passes from a backup that are not here yet. */
function mergeWallets(current: WalletState, incoming: WalletState): WalletState {
  const known = new Map(current.cards.map((card) => [cardSignature(card), card.id]))
  const idMap = new Map<string, string>()
  const addedCards: WalletCard[] = []
  incoming.cards.forEach((card) => {
    const signature = cardSignature(card)
    const existing = known.get(signature)
    if (existing) {
      idMap.set(card.id, existing)
      return
    }
    const id = uid()
    idMap.set(card.id, id)
    known.set(signature, id)
    addedCards.push({ ...card, id, createdAt: card.createdAt || Date.now() })
  })

  const txnKey = (txn: Transaction) =>
    `${txn.merchant.trim().toLowerCase()}|${txn.amount}|${new Date(txn.date).toDateString()}`
  const seenTransactions = new Set(current.transactions.map(txnKey))
  const addedTransactions: Transaction[] = []
  incoming.transactions.forEach((txn) => {
    const cardId = idMap.get(txn.cardId)
    if (!cardId) return
    const key = txnKey(txn)
    if (seenTransactions.has(key)) return
    seenTransactions.add(key)
    addedTransactions.push({ ...txn, cardId, id: uid() })
  })

  const knownPasses = new Set(current.passes.map((pass) => `${pass.code}|${pass.title}`))
  const addedPasses = incoming.passes.filter((pass) => !knownPasses.has(`${pass.code}|${pass.title}`))

  return {
    ...current,
    owner: current.owner || incoming.owner,
    cards: [...current.cards, ...addedCards],
    transactions: [...current.transactions, ...addedTransactions],
    passes: [...current.passes, ...addedPasses.map((pass) => ({ ...pass, id: uid() }))],
  }
}

/** A card still holds its full number or a CVV, i.e. there is something to seal. */
function hasSensitive(card: WalletCard): boolean {
  return card.number.replace(/\D/g, '').length > 4 || card.cvv.length > 0
}

function sensitiveSignature(cards: WalletCard[]): string {
  return JSON.stringify(
    cards
      .filter(hasSensitive)
      .map((card) => [card.id, card.number, card.cvv])
      .sort(),
  )
}

/** What gets written to local storage: brand and last four only, never the CVV. */
function sealedCard(card: WalletCard): WalletCard {
  return {
    ...card,
    number: last4(card.number),
    cvv: '',
    brand: card.brand ?? detectBrand(card.number),
  }
}

function readVaultFlag(): boolean {
  try {
    return Boolean(window.localStorage.getItem(VAULT_FLAG_KEY))
  } catch {
    return false
  }
}

function uid(): string {
  return Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4)
}

function daysAgo(days: number, hour = 12, minute = 24): number {
  const date = new Date()
  date.setDate(date.getDate() - days)
  date.setHours(hour, minute, 0, 0)
  return date.getTime()
}

function seed(): WalletState {
  const primaryCard: WalletCard = {
    id: 'card-demo-visa',
    nickname: 'Everyday',
    holder: 'Alex Morgan',
    number: '4242424242424242',
    expiry: '08/29',
    cvv: '123',
    brand: 'visa',
    theme: 'google',
    frozen: false,
    createdAt: daysAgo(140),
  }

  const travelCard: WalletCard = {
    id: 'card-demo-mc',
    nickname: 'Travel',
    holder: 'Alex Morgan',
    number: '5555555555554444',
    expiry: '11/28',
    cvv: '737',
    brand: 'mastercard',
    theme: 'obsidian',
    frozen: false,
    createdAt: daysAgo(62),
  }

  const transactions: Transaction[] = [
    {
      id: 'txn-1',
      cardId: primaryCard.id,
      merchant: 'Whole Foods Market',
      amount: 64.28,
      category: 'groceries',
      date: daysAgo(0, 9, 12),
      kind: 'purchase',
      method: 'nfc',
    },
    {
      id: 'txn-2',
      cardId: primaryCard.id,
      merchant: 'Blue Bottle Coffee',
      amount: 6.75,
      category: 'cafe',
      date: daysAgo(0, 8, 5),
      kind: 'purchase',
      method: 'nfc',
    },
    {
      id: 'txn-3',
      cardId: travelCard.id,
      merchant: 'Uber',
      amount: 18.4,
      category: 'transport',
      date: daysAgo(1, 19, 41),
      kind: 'purchase',
      method: 'nfc',
    },
    {
      id: 'txn-4',
      cardId: primaryCard.id,
      merchant: 'Uniqlo',
      amount: 89.9,
      category: 'shopping',
      date: daysAgo(2, 15, 2),
      kind: 'purchase',
      method: 'online',
    },
    {
      id: 'txn-5',
      cardId: travelCard.id,
      merchant: 'Spotify',
      amount: 11.99,
      category: 'digital',
      date: daysAgo(4, 7, 30),
      kind: 'purchase',
      method: 'online',
    },
    {
      id: 'txn-6',
      cardId: primaryCard.id,
      merchant: 'Shell',
      amount: 52.1,
      category: 'fuel',
      date: daysAgo(5, 18, 22),
      kind: 'purchase',
      method: 'nfc',
    },
  ]

  const passes: Pass[] = [
    {
      id: 'pass-1',
      kind: 'loyalty',
      title: 'Bean Club',
      subtitle: 'Gold member · 340 beans',
      code: 'BC-9930-2214',
      theme: 'mint',
      createdAt: daysAgo(40),
      balance: 340,
    },
    {
      id: 'pass-2',
      kind: 'ticket',
      title: 'Northline Cinema',
      subtitle: 'Screen 4 · Row F · Seat 12',
      code: 'NL-7712-0802',
      theme: 'violet',
      createdAt: daysAgo(6),
    },
  ]

  return {
    owner: 'Alex Morgan',
    cards: [primaryCard, travelCard],
    defaultCardId: primaryCard.id,
    transactions,
    passes,
    theme: 'dark',
    requireUnlock: false,
    appLock: false,
    currency: 'USD',
    monthlyBudget: null,
    categoryBudgets: [],
    privacyMode: false,
    autoLockMinutes: 0,
    travelMode: false,
    paymobBackendUrl: '',
    paymobSessionToken: '',
    paymobAccountEmail: '',
    paymobAmount: '',
    paymobReference: '',
    lastActive: Date.now(),
    dismissedAlerts: [],
    notifications: [],
  }
}

/** A wallet with no user data in it — what "delete all data" leaves behind. */
function emptyWallet(): WalletState {
  return {
    owner: '',
    cards: [],
    defaultCardId: null,
    transactions: [],
    passes: [],
    theme: 'dark',
    requireUnlock: false,
    appLock: false,
    currency: 'USD',
    monthlyBudget: null,
    categoryBudgets: [],
    privacyMode: false,
    autoLockMinutes: 0,
    travelMode: false,
    paymobBackendUrl: '',
    paymobSessionToken: '',
    paymobAccountEmail: '',
    paymobAmount: '',
    paymobReference: '',
    lastActive: Date.now(),
    dismissedAlerts: [],
    notifications: [],
  }
}

function load(): WalletState {
  const base = seed()
  if (typeof window === 'undefined') return base
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY)
    if (!raw) return base
    const parsed = JSON.parse(raw) as Partial<WalletState>
    const storedCards = parsed.cards ?? base.cards
    return {
      ...base,
      ...parsed,
      cards: storedCards.map((card) => ({ ...card, brand: card.brand ?? detectBrand(card.number) })),
      defaultCardId: parsed.defaultCardId !== undefined ? parsed.defaultCardId : base.defaultCardId,
      transactions: parsed.transactions ?? base.transactions,
      passes: parsed.passes ?? base.passes,
      monthlyBudget: parsed.monthlyBudget ?? base.monthlyBudget,
      categoryBudgets: parsed.categoryBudgets ?? base.categoryBudgets,
      privacyMode: parsed.privacyMode ?? base.privacyMode,
      appLock: parsed.appLock ?? base.appLock,
      autoLockMinutes: parsed.autoLockMinutes ?? base.autoLockMinutes,
      travelMode: parsed.travelMode ?? base.travelMode,
      paymobBackendUrl: parsed.paymobBackendUrl ?? base.paymobBackendUrl,
      paymobSessionToken: parsed.paymobSessionToken ?? base.paymobSessionToken,
      paymobAccountEmail: parsed.paymobAccountEmail ?? base.paymobAccountEmail,
      paymobAmount: parsed.paymobAmount ?? base.paymobAmount,
      paymobReference: parsed.paymobReference ?? base.paymobReference,
      lastActive: parsed.lastActive ?? base.lastActive,
      dismissedAlerts: parsed.dismissedAlerts ?? base.dismissedAlerts,
      notifications: parsed.notifications ?? base.notifications,
    }
  } catch {
    return base
  }
}

export interface WalletApi {
  state: WalletState
  /** Real card numbers/CVVs are not in memory until the user unlocks. */
  vaultLocked: boolean
  /** Card details are stored encrypted on this device. */
  vaultSealed: boolean
  /** Set when the wallet could not be persisted anywhere. */
  storageError: string | null
  /** Prompt for fingerprint/face/PIN and decrypt the stored card details. */
  unlockVault: (reason?: string) => Promise<boolean>
  /** Drop decrypted details from memory again (used by auto-lock). */
  lockVault: () => void
  /** Move the current in-memory card details into the encrypted vault. */
  sealVault: (reason?: string) => Promise<boolean>
  addCard: (card: Omit<WalletCard, 'id' | 'createdAt' | 'frozen'>) => WalletCard
  removeCard: (id: string) => void
  toggleFreeze: (id: string) => void
  setDefaultCard: (id: string) => void
  addPass: (pass: Omit<Pass, 'id' | 'createdAt'>) => void
  removePass: (id: string) => void
  addTransaction: (txn: Omit<Transaction, 'id' | 'date'>) => void
  /** Adds imported statement lines, skipping ones already recorded. */
  importTransactions: (items: ImportedTransaction[], cardId: string) => { added: number; duplicates: number }
  updateTransaction: (id: string, patch: Partial<Omit<Transaction, 'id' | 'date'>>) => void
  removeTransaction: (id: string) => void
  setOwner: (name: string) => void
  setTheme: (theme: 'dark' | 'light') => void
  setRequireUnlock: (value: boolean) => void
  setAppLock: (value: boolean) => void
  setMonthlyBudget: (value: number | null) => void
  setCategoryBudget: (category: Category, limit: number | null) => void
  setPrivacyMode: (value: boolean) => void
  setAutoLockMinutes: (value: number) => void
  setTravelMode: (value: boolean) => void
  setPaymobBackendUrl: (value: string) => void
  setPaymobSessionToken: (value: string) => void
  setPaymobAccountEmail: (value: string) => void
  setPaymobAmount: (value: string) => void
  setPaymobReference: (value: string) => void
  setCurrency: (value: string) => void
  addNotification: (n: { title: string; body: string; level?: 'info' | 'warning' | 'danger' }) => void
  markNotificationRead: (id: string) => void
  clearNotifications: () => void
  touchActive: () => void
  dismissAlert: (id: string) => void
  reset: () => void
  wipe: () => void
  /** Unlocks the vault and returns the wallet with the real numbers, for a backup. */
  collectBackup: () => Promise<WalletState | null>
  /** Restores a decrypted backup (replace, or merge into this wallet). */
  restoreBackup: (next: WalletState, options?: { merge?: boolean }) => Promise<boolean>
  /** True when the wallet from before the last restore can be brought back. */
  canUndoRestore: boolean
  /** Brings back the wallet captured just before the last restore. */
  undoRestore: () => void
  updatePass: (id: string, patch: Partial<Omit<Pass, 'id' | 'createdAt'>>) => void
}

export function useWallet(): WalletApi {
  const [state, setState] = useState<WalletState>(load)
  const [vaultSealed, setVaultSealed] = useState(() => vaultSupported() && readVaultFlag())
  const [vaultLocked, setVaultLocked] = useState(() => vaultSupported() && readVaultFlag())
  const [vaultRevision, setVaultRevision] = useState(0)
  const [storageError, setStorageError] = useState<string | null>(null)
  const [canUndoRestore, setCanUndoRestore] = useState(() => {
    try {
      return Boolean(window.localStorage.getItem(PRE_RESTORE_KEY))
    } catch {
      return false
    }
  })

  const cardsRef = useRef(state.cards)
  cardsRef.current = state.cards
  const stateRef = useRef(state)
  stateRef.current = state
  const sealedRef = useRef(vaultSealed)
  sealedRef.current = vaultSealed
  // Signature of the details already encrypted in the vault, so the app does not
  // ask for a fingerprint again when nothing sensitive changed.
  const savedSignature = useRef<string | null>(null)
  const vaultReady = useRef(false)
  const sealAttempted = useRef(false)

  const pushNotification = useCallback(
    (title: string, body: string, level: 'info' | 'warning' | 'danger' = 'info') => {
      setState((prev) => ({
        ...prev,
        notifications: [
          { id: uid(), title, body, level, createdAt: Date.now(), read: false },
          ...prev.notifications,
        ].slice(0, 50),
      }))
    },
    [],
  )

  // Persist. Once the vault is sealed, only brand + last four digits reach local
  // storage; the full number and CVV stay in the Keystore-encrypted vault.
  useEffect(() => {
    const shouldSeal = vaultSupported() && sealedRef.current
    const next: WalletState = shouldSeal ? { ...state, cards: state.cards.map(sealedCard) } : state
    let mirrorOk = true
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(next))
      if (shouldSeal) window.localStorage.setItem(VAULT_FLAG_KEY, '1')
      else window.localStorage.removeItem(VAULT_FLAG_KEY)
    } catch {
      mirrorOk = false
      // A full local mirror must not block the app: keep a slim version for the
      // next boot, while IndexedDB gets the complete wallet below.
      try {
        window.localStorage.setItem(
          STORAGE_KEY,
          JSON.stringify({
            ...next,
            transactions: next.transactions.slice(0, 200).map((txn) => ({ ...txn, receiptPhoto: undefined })),
          }),
        )
      } catch {
        /* IndexedDB is still the source of truth */
      }
    }
    const timer = window.setTimeout(() => {
      void writeWallet(next).then((ok) => {
        if (ok) setStorageError(null)
        else if (!mirrorOk) setStorageError('This device is not saving your wallet. Free up storage or reinstall the app.')
      })
    }, 250)
    return () => window.clearTimeout(timer)
  }, [state, vaultSealed, vaultRevision])

  // Adopt the IndexedDB copy when it is newer than the synchronous mirror (for
  // example when local storage ran out of space and only the database got the
  // latest payments).
  useEffect(() => {
    let cancelled = false
    void readWallet().then((stored) => {
      if (cancelled || !stored || typeof stored !== 'object') return
      const snapshot = stored as Partial<WalletState>
      if (!Array.isArray(snapshot.cards)) return
      if ((snapshot.lastActive ?? 0) <= (stateRef.current.lastActive ?? 0)) return
      setState((prev) => ({ ...prev, ...snapshot, cards: snapshot.cards as WalletCard[] }))
    })
    return () => {
      cancelled = true
    }
  }, [])

  // On launch: if the vault already holds card details, keep numbers hidden.
  // If it is empty (first run after this update), move any plain-text card
  // details from local storage into the Keystore vault with one prompt.
  useEffect(() => {
    if (!vaultSupported()) return
    let cancelled = false
    void (async () => {
      const status = await vaultStatus()
      if (cancelled || !status.available) return
      vaultReady.current = true
      if (status.hasData) {
        if (!sealedRef.current) setVaultSealed(true)
        setVaultLocked(true)
        setState((prev) =>
          prev.cards.some(hasSensitive)
            ? { ...prev, cards: prev.cards.map(sealedCard) }
            : prev,
        )
        return
      }
      if (sealAttempted.current) return
      sealAttempted.current = true
      const cards = cardsRef.current
      if (!cards.some(hasSensitive)) return
      const ok = await sealCardDetails(cards, 'Protect your saved card details')
      if (cancelled || !ok) return
      savedSignature.current = sensitiveSignature(cards)
      setVaultSealed(true)
      setVaultLocked(false)
      setVaultRevision((n) => n + 1)
    })()
    return () => {
      cancelled = true
    }
  }, [])

  /** Encrypt changed card details (prompts once) without changing what is on screen. */
  const sealNow = useCallback(async (cards: WalletCard[], reason: string): Promise<boolean> => {
    if (!vaultSupported() || !sealedRef.current) return true
    const withDetails = cards.filter(hasSensitive)
    if (withDetails.length === 0) return true
    const signature = sensitiveSignature(withDetails)
    if (signature === savedSignature.current) return true
    const ok = await sealCardDetails(withDetails, reason)
    if (ok) {
      savedSignature.current = signature
      setVaultRevision((n) => n + 1)
    }
    return ok
  }, [])

  const unlockVault = useCallback(async (reason = 'Unlock your card details') => {
    if (!vaultSupported()) {
      setVaultLocked(false)
      return true
    }
    const details = await readCardDetails(reason)
    if (!details) {
      if (lastVaultError() === 'KEY_INVALIDATED') {
        pushNotification(
          'Card details need to be saved again',
          'The phone reset its security key (for example after a new fingerprint was added), so the saved numbers and CVVs can no longer be decrypted. Restore an encrypted backup, or remove and re-add the cards.',
          'danger',
        )
      }
      return false
    }
    const merge = (cards: WalletCard[]) =>
      cards.map((card) => {
        const secret = details[card.id]
        if (!secret) return card
        return {
          ...card,
          number: secret.number,
          cvv: secret.cvv,
          brand: detectBrand(secret.number),
        }
      })
    savedSignature.current = sensitiveSignature(merge(cardsRef.current))
    setState((prev) => ({ ...prev, cards: merge(prev.cards) }))
    setVaultLocked(false)
    setVaultSealed(true)
    return true
  }, [])

  const lockVault = useCallback(() => {
    if (!vaultSupported() || !sealedRef.current) return
    setState((prev) => ({ ...prev, cards: prev.cards.map(sealedCard) }))
    setVaultLocked(true)
  }, [])

  const sealVault = useCallback(async (reason = 'Protect your card details') => {
    if (!vaultSupported()) return false
    const cards = cardsRef.current
    if (!cards.some(hasSensitive)) {
      setVaultSealed(true)
      return true
    }
    const ok = await sealCardDetails(cards, reason)
    if (ok) {
      savedSignature.current = sensitiveSignature(cards)
      setVaultSealed(true)
      setVaultRevision((n) => n + 1)
    }
    return ok
  }, [])

  useEffect(() => {
    document.documentElement.dataset.theme = state.theme
    document
      .querySelector('meta[name="theme-color"]')
      ?.setAttribute('content', state.theme === 'dark' ? '#0f1115' : '#f4f5f7')
    void syncStatusBar(state.theme)
  }, [state.theme])

  const addCard = useCallback<WalletApi['addCard']>((input) => {
    const card: WalletCard = {
      ...input,
      brand: input.brand ?? detectBrand(input.number),
      id: uid(),
      frozen: false,
      createdAt: Date.now(),
    }
    setState((prev) => ({
      ...prev,
      cards: [...prev.cards, card],
      defaultCardId: prev.defaultCardId ?? card.id,
    }))
    if (sealedRef.current) {
      void sealNow([...cardsRef.current, card], 'Save the new card securely').then((ok) => {
        if (!ok) {
          pushNotification(
            'Card details not encrypted',
            `${card.nickname || 'The new card'} was added, but its number and CVV were not saved to the secure vault.`,
            'warning',
          )
        }
      })
    }
    return card
  }, [sealNow, pushNotification])

  const removeCard = useCallback((id: string) => {
    // Drop the encrypted number and CVV too, so the vault does not keep secrets
    // for a card that is no longer in the wallet.
    void forgetCardSecrets([id])
    setState((prev) => {
      const cards = prev.cards.filter((card) => card.id !== id)
      return {
        ...prev,
        cards,
        defaultCardId:
          prev.defaultCardId === id ? (cards[0]?.id ?? null) : prev.defaultCardId,
        transactions: prev.transactions.filter((txn) => txn.cardId !== id),
      }
    })
  }, [])

  const toggleFreeze = useCallback((id: string) => {
    setState((prev) => ({
      ...prev,
      cards: prev.cards.map((card) =>
        card.id === id ? { ...card, frozen: !card.frozen } : card,
      ),
    }))
  }, [])

  const setDefaultCard = useCallback((id: string) => {
    setState((prev) => ({ ...prev, defaultCardId: id }))
  }, [])

  const addPass = useCallback<WalletApi['addPass']>((input) => {
    setState((prev) => ({
      ...prev,
      passes: [...prev.passes, { ...input, id: uid(), createdAt: Date.now() }],
    }))
  }, [])

  const removePass = useCallback((id: string) => {
    setState((prev) => ({ ...prev, passes: prev.passes.filter((p) => p.id !== id) }))
  }, [])

  const updatePass = useCallback((id: string, patch: Partial<Omit<Pass, 'id' | 'createdAt'>>) => {
    setState((prev) => ({
      ...prev,
      passes: prev.passes.map((p) => (p.id === id ? { ...p, ...patch } : p)),
    }))
  }, [])

  const addTransaction = useCallback<WalletApi['addTransaction']>((input) => {
    setState((prev) => ({
      ...prev,
      transactions: [{ ...input, id: uid(), date: Date.now() }, ...prev.transactions],
    }))
  }, [])

  const importTransactions = useCallback<WalletApi['importTransactions']>((items, cardId) => {
    const current = stateRef.current
    const keyOf = (txn: Pick<Transaction, 'merchant' | 'amount' | 'date'>) =>
      `${txn.merchant.trim().toLowerCase()}|${txn.amount}|${new Date(txn.date).toDateString()}`
    const seen = new Set(current.transactions.map(keyOf))
    const fresh: Transaction[] = []
    let duplicates = 0
    items.forEach((item) => {
      const transaction: Transaction = {
        id: uid(),
        cardId,
        merchant: item.merchant,
        amount: item.amount,
        category: item.category,
        date: item.date,
        kind: item.kind,
        method: 'online',
      }
      const key = keyOf(transaction)
      if (seen.has(key)) {
        duplicates += 1
        return
      }
      seen.add(key)
      fresh.push(transaction)
    })
    if (fresh.length > 0) {
      setState({ ...current, transactions: [...current.transactions, ...fresh] })
    }
    return { added: fresh.length, duplicates }
  }, [])

  const removeTransaction = useCallback((id: string) => {
    setState((prev) => ({
      ...prev,
      transactions: prev.transactions.filter((txn) => txn.id !== id),
    }))
  }, [])

  const updateTransaction = useCallback((id: string, patch: Partial<Omit<Transaction, 'id' | 'date'>>) => {
    setState((prev) => ({
      ...prev,
      transactions: prev.transactions.map((txn) => (txn.id === id ? { ...txn, ...patch } : txn)),
    }))
  }, [])

  const setOwner = useCallback((name: string) => {
    setState((prev) => ({ ...prev, owner: name }))
  }, [])

  const setTheme = useCallback((theme: 'dark' | 'light') => {
    setState((prev) => ({ ...prev, theme }))
  }, [])

  const setRequireUnlock = useCallback((value: boolean) => {
    setState((prev) => ({ ...prev, requireUnlock: value }))
  }, [])

  const setAppLock = useCallback((value: boolean) => {
    setState((prev) => ({ ...prev, appLock: value }))
  }, [])

  const setMonthlyBudget = useCallback((value: number | null) => {
    setState((prev) => ({ ...prev, monthlyBudget: value }))
  }, [])

  const setCategoryBudget = useCallback((category: Category, limit: number | null) => {
    setState((prev) => {
      const others = prev.categoryBudgets.filter((b) => b.category !== category)
      if (limit === null) return { ...prev, categoryBudgets: others }
      return { ...prev, categoryBudgets: [...others, { category, limit }] }
    })
  }, [])

  const setPrivacyMode = useCallback((value: boolean) => {
    setState((prev) => ({ ...prev, privacyMode: value }))
  }, [])

  const setAutoLockMinutes = useCallback((value: number) => {
    setState((prev) => ({ ...prev, autoLockMinutes: value }))
  }, [])

  const setTravelMode = useCallback((value: boolean) => {
    setState((prev) => ({ ...prev, travelMode: value }))
  }, [])

  const setPaymobBackendUrl = useCallback((value: string) => {
    setState((prev) => ({ ...prev, paymobBackendUrl: value }))
  }, [])

  const setPaymobSessionToken = useCallback((value: string) => {
    setState((prev) => ({ ...prev, paymobSessionToken: value }))
  }, [])

  const setPaymobAccountEmail = useCallback((value: string) => {
    setState((prev) => ({ ...prev, paymobAccountEmail: value }))
  }, [])

  const setPaymobAmount = useCallback((value: string) => {
    setState((prev) => ({ ...prev, paymobAmount: value }))
  }, [])

  const setPaymobReference = useCallback((value: string) => {
    setState((prev) => ({ ...prev, paymobReference: value }))
  }, [])

  const setCurrency = useCallback((value: string) => {
    setState((prev) => ({ ...prev, currency: value }))
  }, [])

  const addNotification = useCallback((n: { title: string; body: string; level?: 'info' | 'warning' | 'danger' }) => {
    setState((prev) => {
      const recent = prev.notifications[0]
      if (recent && recent.title === n.title && recent.body === n.body && Date.now() - recent.createdAt < 5000) {
        return prev
      }
      return {
        ...prev,
        notifications: [
          { id: uid(), title: n.title, body: n.body, level: n.level ?? 'info', createdAt: Date.now(), read: false },
          ...prev.notifications,
        ].slice(0, 50),
      }
    })
  }, [])

  const markNotificationRead = useCallback((id: string) => {
    setState((prev) => ({
      ...prev,
      notifications: prev.notifications.map((n) => (n.id === id ? { ...n, read: true } : n)),
    }))
  }, [])

  const clearNotifications = useCallback(() => {
    setState((prev) => ({ ...prev, notifications: [] }))
  }, [])

  const touchActive = useCallback(() => {
    setState((prev) => ({ ...prev, lastActive: Date.now() }))
  }, [])

  const dismissAlert = useCallback((id: string) => {
    setState((prev) => ({
      ...prev,
      dismissedAlerts: prev.dismissedAlerts.includes(id)
        ? prev.dismissedAlerts
        : [...prev.dismissedAlerts, id],
    }))
  }, [])

  /** Brings back the wallet from just before the last restore. */
  const undoRestore = useCallback(() => {
    try {
      const raw = window.localStorage.getItem(PRE_RESTORE_KEY)
      if (!raw) return
      const parsed = JSON.parse(raw) as { state?: WalletState }
      if (!parsed.state || !Array.isArray(parsed.state.cards)) return
      setState(parsed.state)
      if (vaultSupported() && sealedRef.current) setVaultLocked(true)
      window.localStorage.removeItem(PRE_RESTORE_KEY)
    } catch {
      /* leave the current wallet alone */
    }
    setCanUndoRestore(false)
  }, [])

  const reset = useCallback(() => {
    const next = seed()
    setState(next)
    setVaultLocked(false)
    if (sealedRef.current) void sealNow(next.cards, 'Protect the demo card details')
  }, [sealNow])

  // Delete every trace of the user's data and leave a blank wallet behind.
  // Dropping the stored copy first means an interrupted session cannot restore it.
  const wipe = useCallback(() => {
    try {
      window.localStorage.removeItem(STORAGE_KEY)
      window.localStorage.removeItem(VAULT_FLAG_KEY)
      window.localStorage.removeItem(PRE_RESTORE_KEY)
    } catch {
      /* storage can be unavailable in private mode */
    }
    savedSignature.current = null
    setVaultSealed(false)
    setVaultLocked(false)
    void clearCardVault()
    void deleteWallet()
    setState((prev) => ({ ...emptyWallet(), theme: prev.theme, currency: prev.currency }))
  }, [])

  /** Backup snapshot: prompts once when the vault holds the real card details. */
  const collectBackup = useCallback(async (): Promise<WalletState | null> => {
    const current = stateRef.current
    if (!vaultSupported() || !sealedRef.current) return current
    const details = await readCardDetails('Unlock your card details to back them up')
    if (!details) return null
    const cards = current.cards.map((card) => {
      const secret = details[card.id]
      if (!secret) return card
      return {
        ...card,
        number: secret.number || card.number,
        cvv: secret.cvv || card.cvv,
        brand: detectBrand(secret.number || card.number),
      }
    })
    return { ...current, cards }
  }, [])

  /**
   * Restores a decrypted backup. Card details are encrypted in the Keystore vault
   * before the restored wallet is written, so a restored card is never left in
   * plain local storage. Resolves false when the user cancels the prompt.
   */
  const restoreBackup = useCallback(
    async (next: WalletState, options?: { merge?: boolean }): Promise<boolean> => {
    const base = seed()
    const incomingCards = (next.cards ?? []).map((card) => ({
      ...card,
      brand: card.brand ?? detectBrand(card.number),
    }))
    const mergedIncoming: WalletState = {
      ...next,
      cards: incomingCards,
      transactions: next.transactions ?? [],
      passes: next.passes ?? [],
    }
    const source = options?.merge ? mergeWallets(stateRef.current, mergedIncoming) : mergedIncoming
    const cards = source.cards.map((card) => ({
      ...card,
      brand: card.brand ?? detectBrand(card.number),
    }))
    const ids = new Set(cards.map((card) => card.id))
    const merged: WalletState = {
      ...base,
      ...source,
      cards,
      defaultCardId: ids.has(source.defaultCardId ?? '')
        ? source.defaultCardId
        : (stateRef.current.defaultCardId && ids.has(stateRef.current.defaultCardId)
            ? stateRef.current.defaultCardId
            : (cards[0]?.id ?? null)),
      transactions: source.transactions.filter((txn) => ids.has(txn.cardId)),
      passes: source.passes,
      categoryBudgets: source.categoryBudgets,
      dismissedAlerts: source.dismissedAlerts,
      notifications: source.notifications,
    }
    // Keep the current wallet so an accidental restore can be undone. Only the
    // last four digits are stored here; the vault still holds the ciphertext.
    try {
      window.localStorage.setItem(
        PRE_RESTORE_KEY,
        JSON.stringify({ at: Date.now(), state: { ...stateRef.current, cards: stateRef.current.cards.map(sealedCard) } }),
      )
      setCanUndoRestore(true)
    } catch {
      /* no snapshot if storage is full; the restore still runs */
    }
    if (vaultSupported()) {
      const ok = await sealCardDetails(cards, 'Encrypt the card details in this backup')
      if (!ok) return false
      savedSignature.current = sensitiveSignature(cards)
      setVaultSealed(true)
      setVaultLocked(false)
      setVaultRevision((n) => n + 1)
    }
    setState(merged)
    return true
  }, [])

  return {
    state,
    vaultLocked,
    vaultSealed,
    storageError,
    unlockVault,
    lockVault,
    sealVault,
    addCard,
    removeCard,
    toggleFreeze,
    setDefaultCard,
    addPass,
    removePass,
    updatePass,
    addTransaction,
    importTransactions,
    removeTransaction,
    updateTransaction,
    setOwner,
    setTheme,
    setRequireUnlock,
    setAppLock,
    setMonthlyBudget,
    setCategoryBudget,
    setPrivacyMode,
    setAutoLockMinutes,
    setTravelMode,
    setPaymobBackendUrl,
    setPaymobSessionToken,
    setPaymobAccountEmail,
    setPaymobAmount,
    setPaymobReference,
    setCurrency,
    addNotification,
    markNotificationRead,
    clearNotifications,
    touchActive,
    dismissAlert,
    reset,
    wipe,
    collectBackup,
    restoreBackup,
    canUndoRestore,
    undoRestore,
  }
}
