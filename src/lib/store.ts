import { useCallback, useEffect, useState } from 'react'
import { syncStatusBar } from './native'
import type { Pass, Transaction, WalletCard, WalletState } from './types'
import type { Category } from './types'

const STORAGE_KEY = 'nfc-cardholder.v1'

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
    currency: 'USD',
    monthlyBudget: null,
    categoryBudgets: [],
    privacyMode: false,
    autoLockMinutes: 0,
    travelMode: false,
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
    currency: 'USD',
    monthlyBudget: null,
    categoryBudgets: [],
    privacyMode: false,
    autoLockMinutes: 0,
    travelMode: false,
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
    return {
      ...base,
      ...parsed,
      cards: parsed.cards ?? base.cards,
      defaultCardId: parsed.defaultCardId !== undefined ? parsed.defaultCardId : base.defaultCardId,
      transactions: parsed.transactions ?? base.transactions,
      passes: parsed.passes ?? base.passes,
      monthlyBudget: parsed.monthlyBudget ?? base.monthlyBudget,
      categoryBudgets: parsed.categoryBudgets ?? base.categoryBudgets,
      privacyMode: parsed.privacyMode ?? base.privacyMode,
      autoLockMinutes: parsed.autoLockMinutes ?? base.autoLockMinutes,
      travelMode: parsed.travelMode ?? base.travelMode,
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
  addCard: (card: Omit<WalletCard, 'id' | 'createdAt' | 'frozen'>) => WalletCard
  removeCard: (id: string) => void
  toggleFreeze: (id: string) => void
  setDefaultCard: (id: string) => void
  addPass: (pass: Omit<Pass, 'id' | 'createdAt'>) => void
  removePass: (id: string) => void
  addTransaction: (txn: Omit<Transaction, 'id' | 'date'>) => void
  updateTransaction: (id: string, patch: Partial<Omit<Transaction, 'id' | 'date'>>) => void
  removeTransaction: (id: string) => void
  setOwner: (name: string) => void
  setTheme: (theme: 'dark' | 'light') => void
  setRequireUnlock: (value: boolean) => void
  setMonthlyBudget: (value: number | null) => void
  setCategoryBudget: (category: Category, limit: number | null) => void
  setPrivacyMode: (value: boolean) => void
  setAutoLockMinutes: (value: number) => void
  setTravelMode: (value: boolean) => void
  setCurrency: (value: string) => void
  addNotification: (n: { title: string; body: string; level?: 'info' | 'warning' | 'danger' }) => void
  markNotificationRead: (id: string) => void
  clearNotifications: () => void
  touchActive: () => void
  dismissAlert: (id: string) => void
  reset: () => void
  wipe: () => void
  importState: (next: WalletState) => void
  updatePass: (id: string, patch: Partial<Omit<Pass, 'id' | 'createdAt'>>) => void
}

export function useWallet(): WalletApi {
  const [state, setState] = useState<WalletState>(load)

  useEffect(() => {
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(state))
    } catch {
      /* storage can be unavailable in private mode */
    }
  }, [state])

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
      id: uid(),
      frozen: false,
      createdAt: Date.now(),
    }
    setState((prev) => ({
      ...prev,
      cards: [...prev.cards, card],
      defaultCardId: prev.defaultCardId ?? card.id,
    }))
    return card
  }, [])

  const removeCard = useCallback((id: string) => {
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

  const reset = useCallback(() => {
    setState(seed())
  }, [])

  // Delete every trace of the user's data and leave a blank wallet behind.
  // Dropping the stored copy first means an interrupted session cannot restore it.
  const wipe = useCallback(() => {
    try {
      window.localStorage.removeItem(STORAGE_KEY)
    } catch {
      /* storage can be unavailable in private mode */
    }
    setState((prev) => ({ ...emptyWallet(), theme: prev.theme, currency: prev.currency }))
  }, [])

  const importState = useCallback((next: WalletState) => {
    const base = seed()
    setState({ ...base, ...next, defaultCardId: next.defaultCardId !== undefined ? next.defaultCardId : base.defaultCardId })
  }, [])

  return {
    state,
    addCard,
    removeCard,
    toggleFreeze,
    setDefaultCard,
    addPass,
    removePass,
    updatePass,
    addTransaction,
    removeTransaction,
    updateTransaction,
    setOwner,
    setTheme,
    setRequireUnlock,
    setMonthlyBudget,
    setCategoryBudget,
    setPrivacyMode,
    setAutoLockMinutes,
    setTravelMode,
    setCurrency,
    addNotification,
    markNotificationRead,
    clearNotifications,
    touchActive,
    dismissAlert,
    reset,
    wipe,
    importState,
  }
}
