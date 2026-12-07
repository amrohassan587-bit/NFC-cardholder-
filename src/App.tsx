import { useEffect, useMemo, useRef, useState } from 'react'
import { useWallet } from './lib/store'
import { useBackButton } from './lib/native'
import { currency, dueSoon, daysUntilDue, expirySoon } from './lib/cards'
import { nativeNotify, notify, requestNativeNotificationPermission } from './lib/notifications'
import type { Category, Pass, WalletCard } from './lib/types'
import { ToastProvider, useToast } from './components/Toast'
import { ActivityScreen } from './screens/ActivityScreen'
import { SettingsScreen } from './screens/SettingsScreen'
import { WalletScreen } from './screens/WalletScreen'
import { AddCardSheet } from './components/AddCardSheet'
import { CardDetailsSheet } from './components/CardDetailsSheet'
import { PassSheet } from './components/PassSheet'
import { TapToPay } from './components/TapToPay'
import { ActivityIcon, SettingsIcon, WalletIcon } from './components/Icons'
import { UnlockGate } from './components/UnlockGate'

type Tab = 'wallet' | 'activity' | 'settings'

function WalletApp() {
  const wallet = useWallet()
  const { state } = wallet
  const toast = useToast()

  const [tab, setTab] = useState<Tab>('wallet')
  const [index, setIndex] = useState(0)
  const [cardOpenId, setCardOpenId] = useState<string | null>(null)
  const [passOpenId, setPassOpenId] = useState<string | null>(null)
  const [addCardOpen, setAddCardOpen] = useState(false)
  const [tapCardId, setTapCardId] = useState<string | null>(null)
  const [locked, setLocked] = useState<boolean>(state.appLock)

  // Handle PWA shortcut query params.
  useEffect(() => {
    const params = new URLSearchParams(window.location.search)
    const t = params.get('tab')
    if (t === 'activity' || t === 'settings' || t === 'wallet') setTab(t as Tab)
    if (params.get('action') === 'pay') {
      // defer tap until cards ready
      setTimeout(() => startTap(), 100)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  useEffect(() => {
    if (index > state.cards.length - 1) setIndex(Math.max(0, state.cards.length - 1))
  }, [index, state.cards.length])

  useEffect(() => {
    window.scrollTo(0, 0)
  }, [tab])

  const lastActiveRef = useRef(state.lastActive)
  lastActiveRef.current = state.lastActive
  const walletRef = useRef(wallet)
  walletRef.current = wallet

  // Auto-lock: if idle too long, require unlock.
  useEffect(() => {
    if (!state.autoLockMinutes || state.autoLockMinutes <= 0) return
    const check = () => {
      if (Date.now() - lastActiveRef.current > state.autoLockMinutes * 60000) {
        setLocked(true)
        // Drop decrypted numbers from memory too, so the vault is locked again.
        walletRef.current.lockVault()
      }
    }
    const id = window.setInterval(check, 15000)
    const onVis = () => { if (document.visibilityState === 'visible') check() }
    document.addEventListener('visibilitychange', onVis)
    return () => { window.clearInterval(id); document.removeEventListener('visibilitychange', onVis) }
  }, [state.autoLockMinutes])

  // Coming back from the background: lock the wallet again after a short grace
  // period, so card details are not left on screen for anyone who picks the
  // phone up. The grace period covers the system biometric prompt.
  useEffect(() => {
    if (!state.appLock && !state.requireUnlock && !wallet.vaultSealed) return
    let hiddenAt = 0
    const onVisibility = () => {
      if (document.visibilityState === 'hidden') {
        hiddenAt = Date.now()
        return
      }
      if (hiddenAt && Date.now() - hiddenAt > 20000) {
        walletRef.current.lockVault()
        setLocked(true)
      }
      hiddenAt = 0
    }
    document.addEventListener('visibilitychange', onVisibility)
    return () => document.removeEventListener('visibilitychange', onVisibility)
  }, [state.appLock, state.requireUnlock, wallet.vaultSealed])

  // App lock: lock the wallet and show the unlock gate whenever the toggle
  // is turned on (or on first launch with it enabled).
  useEffect(() => {
    if (!state.appLock) return
    walletRef.current.lockVault()
    setLocked(true)
  }, [state.appLock])

  // Touch active on any user interaction.
  useEffect(() => {
    const touch = () => walletRef.current.touchActive()
    window.addEventListener('pointerdown', touch, { passive: true })
    window.addEventListener('keydown', touch)
    return () => { window.removeEventListener('pointerdown', touch); window.removeEventListener('keydown', touch) }
  }, [])

  // Expiry alerts once per session-ish (guarded by dismissedAlerts).
  useEffect(() => {
    state.cards.forEach((c) => {
      if (c.expiry && expirySoon(c.expiry) && !state.dismissedAlerts.includes(`card-expiry-${c.id}`)) {
        wallet.addNotification({ title: 'Card expiring soon', body: `${c.nickname || 'Card'} expires ${c.expiry}.`, level: 'warning' })
        notify('Card expiring soon', `${c.nickname || 'Card'} expires ${c.expiry}.`)
        wallet.dismissAlert(`card-expiry-${c.id}`)
      }
      if (c.dueDay && dueSoon(c.dueDay) && !state.dismissedAlerts.includes(`card-due-${c.id}`)) {
        const d = daysUntilDue(c.dueDay)
        const when = d === 0 ? 'today' : d === 1 ? 'tomorrow' : `in ${d} days`
        wallet.addNotification({ title: 'Bill due soon', body: `${c.nickname || 'Card'} bill is due ${when}.`, level: 'info' })
        notify('Bill due soon', `${c.nickname || 'Card'} bill is due ${when}.`)
        wallet.dismissAlert(`card-due-${c.id}`)
      }
    })
    state.passes.forEach((p) => {
      if (p.expiry && expirySoon(p.expiry, 30) && !state.dismissedAlerts.includes(`pass-expiry-${p.id}`)) {
        wallet.addNotification({ title: 'Pass expiring soon', body: `${p.title} expires ${p.expiry}.`, level: 'warning' })
        notify('Pass expiring soon', `${p.title} expires ${p.expiry}.`)
        wallet.dismissAlert(`pass-expiry-${p.id}`)
      }
    })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  useBackButton(tab === 'wallet' && !locked ? null : () => {
    if (locked) return
    if (tab !== 'wallet') setTab('wallet')
  })

  const openCard = state.cards.find((card) => card.id === cardOpenId) ?? null
  const openPass = state.passes.find((pass) => pass.id === passOpenId) ?? null
  const tapCard = state.cards.find((card) => card.id === tapCardId) ?? null
  // travel mode prefers travel-named card, else default
  const defaultCard = state.travelMode
    ? (state.cards.find((c) => /travel/i.test(c.nickname)) ?? state.cards.find((c) => c.id === state.defaultCardId) ?? state.cards[0] ?? null)
    : (state.cards.find((c) => c.id === state.defaultCardId) ?? state.cards[0] ?? null)

  const monthTotals = useMemo(() => {
    const start = new Date()
    start.setDate(1)
    start.setHours(0, 0, 0, 0)
    const totals = new Map<string, { spend: number; count: number }>()
    state.transactions.forEach((txn) => {
      if (txn.date < start.getTime() || txn.kind !== 'purchase') return
      const current = totals.get(txn.cardId) ?? { spend: 0, count: 0 }
      totals.set(txn.cardId, { spend: current.spend + txn.amount, count: current.count + 1 })
    })
    return totals
  }, [state.transactions])

  const startTap = (card?: WalletCard | null) => {
    // Ask here: a tap is a user gesture, which browsers require before they
    // allow notifications (the APK asks for the POST_NOTIFICATIONS permission).
    void requestNativeNotificationPermission()
    const target = card ?? defaultCard
    if (!target) {
      toast('Add a card to start paying')
      setAddCardOpen(true)
      return
    }
    if (target.frozen) {
      toast('This card is frozen — unfreeze it first')
      return
    }
    setTapCardId(target.id)
  }

  const saveCard = (input: Omit<WalletCard, 'id' | 'createdAt' | 'frozen'>) => {
    const card = wallet.addCard(input)
    setIndex(state.cards.length)
    // A freshly added card becomes the one swiped into place and paid with.
    wallet.setDefaultCard(card.id)
    toast(`${card.nickname || 'Card'} added and selected to pay`)
  }

  // Swiping the carousel selects that card for payment.
  const selectCard = (next: number) => {
    setIndex(next)
    const card = state.cards[next]
    if (card && card.id !== state.defaultCardId) wallet.setDefaultCard(card.id)
  }

  const savePass = (input: Omit<Pass, 'id' | 'createdAt'>) => {
    wallet.addPass(input)
    toast('Pass added')
  }

  const handleUnlocked = () => {
    setLocked(false)
    wallet.touchActive()
  }

  // Record a completed tap payment and raise the usual budget alerts.
  const handlePaid = (payment: {
    merchant: string
    amount: number
    category: Category
    method: 'nfc'
    receiptPhoto?: string
  }) => {
    if (!tapCard) return
    const { merchant, amount, category, method, receiptPhoto } = payment
    const paidWith = `${tapCard.nickname || 'Card'} ••${tapCard.number.slice(-4)}${
      tapCard.currency ? ` (${tapCard.currency})` : ''
    }`

    void nativeNotify(
      'Payment successful',
      `${currency(amount, state.currency)} at ${merchant} · ${paidWith}`,
    )
    wallet.addTransaction({
      cardId: tapCard.id,
      merchant,
      amount,
      category,
      kind: 'purchase',
      method,
      receiptPhoto,
    })

    if (state.monthlyBudget && amount > 0) {
      const start = new Date()
      start.setDate(1)
      start.setHours(0, 0, 0, 0)
      const monthTotal =
        state.transactions
          .filter((txn) => txn.date >= start.getTime() && txn.kind === 'purchase')
          .reduce((sum, txn) => sum + txn.amount, 0) + amount
      const budgetKey = `budget-exceeded-${start.getFullYear()}-${start.getMonth() + 1}`
      if (monthTotal > state.monthlyBudget && !state.dismissedAlerts.includes(budgetKey)) {
        wallet.addNotification({
          title: 'Budget exceeded',
          body: `You've passed your monthly budget of ${currency(state.monthlyBudget, state.currency)}.`,
          level: 'danger',
        })
        notify('Budget exceeded', `Monthly spend is now ${currency(monthTotal, state.currency)}.`)
        wallet.dismissAlert(budgetKey)
      }
    }
    if (amount >= 100) {
      wallet.addNotification({
        title: 'Large payment',
        body: `${currency(amount, state.currency)} at ${merchant}.`,
        level: 'warning',
      })
    }
    toast(`Paid ${currency(amount, state.currency)} at ${merchant}`)
  }

  return (
    <div className="app">
      {locked && (
        <div className="lock-overlay" role="dialog" aria-modal="true" aria-label="Wallet locked">
          <div className="lock-card">
            <h2>Wallet locked</h2>
            <UnlockGate reason="Unlock your wallet" onUnlocked={handleUnlocked} />
          </div>
        </div>
      )}

      {tab === 'wallet' && (
        <WalletScreen
          state={state}
          privacyMode={state.privacyMode}
          index={index}
          onIndexChange={selectCard}
          onOpenCard={(card) => setCardOpenId(card.id)}
          onOpenPass={(pass) => setPassOpenId(pass.id)}
          onTapToPay={() => startTap(state.cards[Math.min(index, state.cards.length - 1)])}
          onAddCard={() => setAddCardOpen(true)}
          onAddPass={savePass}
          onOpenSettings={() => setTab('settings')}
          onSeeAll={() => setTab('activity')}
        />
      )}

      {tab === 'activity' && (
        <ActivityScreen
          transactions={state.transactions}
          cards={state.cards}
          currencyCode={state.currency}
          privacyMode={state.privacyMode}
          monthlyBudget={state.monthlyBudget}
          categoryBudgets={state.categoryBudgets}
          onRemoveTransaction={wallet.removeTransaction}
          onUpdateTransaction={wallet.updateTransaction}
        />
      )}

      {tab === 'settings' && (
        <SettingsScreen
          state={state}
          onChangeName={wallet.setOwner}
          onTheme={wallet.setTheme}
          onRequireUnlock={wallet.setRequireUnlock}
          onSetAppLock={wallet.setAppLock}
          onSetMonthlyBudget={wallet.setMonthlyBudget}
          onSetCategoryBudget={wallet.setCategoryBudget}
          onSetPrivacyMode={wallet.setPrivacyMode}
          onSetAutoLockMinutes={wallet.setAutoLockMinutes}
          onSetTravelMode={wallet.setTravelMode}
          onSetPaymobBackendUrl={wallet.setPaymobBackendUrl}
          onSetPaymobSessionToken={wallet.setPaymobSessionToken}
          onSetPaymobAccountEmail={wallet.setPaymobAccountEmail}
          onSetPaymobAmount={wallet.setPaymobAmount}
          onSetPaymobReference={wallet.setPaymobReference}
          onSetCurrency={wallet.setCurrency}
          vaultLocked={wallet.vaultLocked}
          vaultSealed={wallet.vaultSealed}
          onLockVault={wallet.lockVault}
          onSealVault={wallet.sealVault}
          onReset={() => {
            wallet.reset()
            setIndex(0)
          }}
          onWipe={() => {
            wallet.wipe()
            setIndex(0)
            setCardOpenId(null)
            setPassOpenId(null)
            setAddCardOpen(false)
            setTapCardId(null)
            setTab('wallet')
            toast('All data deleted — you can start over')
          }}
          onAddCard={() => setAddCardOpen(true)}
          onCreateBackup={wallet.collectBackup}
          onRestoreWallet={async (next, options) => {
            const ok = await wallet.restoreBackup(next, options)
            if (ok) {
              setIndex(0)
              setCardOpenId(null)
              setPassOpenId(null)
            }
            return ok
          }}
          canUndoRestore={wallet.canUndoRestore}
          onUndoRestore={() => {
            wallet.undoRestore()
            setIndex(0)
            setCardOpenId(null)
          }}
          storageError={wallet.storageError}
          onImportStatement={wallet.importTransactions}
          onClearNotifications={wallet.clearNotifications}
          onMarkNotificationRead={wallet.markNotificationRead}
        />
      )}

      <nav className="tabbar" aria-label="Main navigation">
        <button
          type="button"
          className={`tab${tab === 'wallet' ? ' active' : ''}`}
          onClick={() => setTab('wallet')}
          aria-current={tab === 'wallet'}
        >
          <WalletIcon size={22} />
          Wallet
        </button>
        <button
          type="button"
          className={`tab${tab === 'activity' ? ' active' : ''}`}
          onClick={() => setTab('activity')}
          aria-current={tab === 'activity'}
        >
          <ActivityIcon size={22} />
          Activity
        </button>
        <button
          type="button"
          className={`tab${tab === 'settings' ? ' active' : ''}`}
          onClick={() => setTab('settings')}
          aria-current={tab === 'settings'}
        >
          <SettingsIcon size={22} />
          Settings
        </button>
      </nav>

      {openCard && (
        <CardDetailsSheet
          card={openCard}
          isDefault={openCard.id === state.defaultCardId}
          currencyCode={state.currency}
          privacyMode={state.privacyMode}
          monthSpend={monthTotals.get(openCard.id)?.spend ?? 0}
          txnCount={monthTotals.get(openCard.id)?.count ?? 0}
          vaultLocked={wallet.vaultLocked}
          onUnlockVault={wallet.unlockVault}
          onClose={() => setCardOpenId(null)}
          onFreeze={() => {
            wallet.toggleFreeze(openCard.id)
            toast(openCard.frozen ? 'Card unfrozen' : 'Card frozen')
          }}
          onSetDefault={() => {
            wallet.setDefaultCard(openCard.id)
            toast('Default card updated')
          }}
          onRemove={() => {
            wallet.removeCard(openCard.id)
            setCardOpenId(null)
            toast('Card removed')
          }}
          onTap={() => {
            setCardOpenId(null)
            startTap(openCard)
          }}
        />
      )}

      {addCardOpen && (
        <AddCardSheet
          owner={state.owner}
          defaultCurrency={state.currency}
          onClose={() => setAddCardOpen(false)}
          onSave={saveCard}
        />
      )}

      {openPass && (
        <PassSheet
          pass={openPass}
          currencyCode={state.currency}
          onClose={() => setPassOpenId(null)}
          onRemove={() => {
            wallet.removePass(openPass.id)
            toast('Pass removed')
          }}
        />
      )}

      {tapCard && (
        <TapToPay
          card={tapCard}
          currencyCode={state.currency}
          privacyMode={state.privacyMode}
          requireUnlock={state.requireUnlock}
          onClose={() => setTapCardId(null)}
          onPaid={handlePaid}
        />
      )}
    </div>
  )
}


export default function App() {
  return (
    <ToastProvider>
      <WalletApp />
    </ToastProvider>
  )
}
