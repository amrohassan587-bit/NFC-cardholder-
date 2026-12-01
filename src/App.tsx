import { useEffect, useMemo, useState } from 'react'
import { useWallet } from './lib/store'
import { useBackButton } from './lib/native'
import { currency } from './lib/cards'
import type { Pass, WalletCard } from './lib/types'
import { ToastProvider, useToast } from './components/Toast'
import { ActivityScreen } from './screens/ActivityScreen'
import { SettingsScreen } from './screens/SettingsScreen'
import { WalletScreen } from './screens/WalletScreen'
import { AddCardSheet } from './components/AddCardSheet'
import { CardDetailsSheet } from './components/CardDetailsSheet'
import { PassSheet } from './components/PassSheet'
import { TapToPay } from './components/TapToPay'
import { ActivityIcon, SettingsIcon, WalletIcon } from './components/Icons'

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

  useEffect(() => {
    if (index > state.cards.length - 1) setIndex(Math.max(0, state.cards.length - 1))
  }, [index, state.cards.length])

  useEffect(() => {
    window.scrollTo(0, 0)
  }, [tab])

  // From Activity/Settings, back returns to the wallet instead of leaving the app.
  useBackButton(tab === 'wallet' ? null : () => setTab('wallet'))

  const openCard = state.cards.find((card) => card.id === cardOpenId) ?? null
  const openPass = state.passes.find((pass) => pass.id === passOpenId) ?? null
  const tapCard = state.cards.find((card) => card.id === tapCardId) ?? null
  const defaultCard = state.cards.find((card) => card.id === state.defaultCardId) ?? state.cards[0] ?? null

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
    wallet.addCard(input)
    setIndex(state.cards.length)
    toast('Card added to wallet')
  }

  const savePass = (input: Omit<Pass, 'id' | 'createdAt'>) => {
    wallet.addPass(input)
    toast('Pass added')
  }

  return (
    <div className="app">
      {tab === 'wallet' && (
        <WalletScreen
          state={state}
          index={index}
          onIndexChange={setIndex}
          onOpenCard={(card) => setCardOpenId(card.id)}
          onOpenPass={(pass) => setPassOpenId(pass.id)}
          onTapToPay={() => startTap()}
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
          onRemoveTransaction={wallet.removeTransaction}
          onUpdateTransaction={wallet.updateTransaction}
          monthlyBudget={state.monthlyBudget}
        />
      )}

      {tab === 'settings' && (
        <SettingsScreen
          state={state}
          onChangeName={wallet.setOwner}
          onTheme={wallet.setTheme}
          onRequireUnlock={wallet.setRequireUnlock}
          onSetMonthlyBudget={wallet.setMonthlyBudget}
          onReset={() => {
            wallet.reset()
            setIndex(0)
          }}
          onAddCard={() => setAddCardOpen(true)}
          onImportWallet={(next) => {
            wallet.importState(next)
            setIndex(0)
            toast('Wallet imported')
          }}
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
          monthSpend={monthTotals.get(openCard.id)?.spend ?? 0}
          txnCount={monthTotals.get(openCard.id)?.count ?? 0}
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
        <AddCardSheet owner={state.owner} onClose={() => setAddCardOpen(false)} onSave={saveCard} />
      )}

      {openPass && (
        <PassSheet
          pass={openPass}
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
          requireUnlock={state.requireUnlock}
          onClose={() => setTapCardId(null)}
          onPaid={({ merchant, amount, category, method }) => {
            wallet.addTransaction({
              cardId: tapCard.id,
              merchant,
              amount,
              category,
              kind: 'purchase',
              method,
            })
            toast(`Paid ${currency(amount, state.currency)} at ${merchant}`)
          }}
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
