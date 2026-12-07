import { categoryEmoji, initials, timeLabel } from '../lib/ui'
import { currency, last4 } from '../lib/cards'
import type { Pass, WalletCard, WalletState } from '../lib/types'
import { Barcode } from '../components/Barcode'
import { CardCarousel } from '../components/CardCarousel'
import { AddPassSheet } from '../components/AddPassSheet'
import { CardFace } from '../components/CardFace'
import {
  BarcodeIcon,
  ContactlessIcon,
  PlusIcon,
  WalletIcon,
} from '../components/Icons'
import { useMemo, useState } from 'react'

interface Props {
  state: WalletState
  privacyMode?: boolean
  index: number
  onIndexChange: (index: number) => void
  onOpenCard: (card: WalletCard) => void
  onOpenPass: (pass: Pass) => void
  onTapToPay: () => void
  onAddCard: () => void
  onAddPass: (pass: Omit<Pass, 'id' | 'createdAt'>) => void
  onOpenSettings: () => void
  onSeeAll: () => void
}

export function WalletScreen({
  state,
  privacyMode,
  index,
  onIndexChange,
  onOpenCard,
  onOpenPass,
  onTapToPay,
  onAddCard,
  onAddPass,
  onOpenSettings,
  onSeeAll,
}: Props) {
  const [passSheet, setPassSheet] = useState(false)
  const { cards, passes, transactions, owner, defaultCardId, currency: currencyCode } = state
  const recent = transactions.slice(0, 4)

  const monthStart = useMemo(() => {
    const start = new Date()
    start.setDate(1)
    start.setHours(0, 0, 0, 0)
    return start.getTime()
  }, [])
  const monthTxns = useMemo(
    () => transactions.filter((txn) => txn.kind === 'purchase' && txn.date >= monthStart),
    [transactions, monthStart],
  )
  const monthSpend = monthTxns.reduce((sum, txn) => sum + txn.amount, 0)
  const budget = state.monthlyBudget ?? null
  const budgetLeft = budget === null ? null : budget - monthSpend
  const budgetPct = budget && budget > 0 ? Math.min(100, Math.round((monthSpend / budget) * 100)) : 0

  return (
    <div className="screen">
      <header className="topbar">
        <div>
          <p className="eyebrow">
            <span className="brand-dot" />
            NFC Cardholder
          </p>
          <h1 className="page-title">{greeting(owner)}</h1>
          <p className="page-sub">
            {cards.length} {cards.length === 1 ? 'card' : 'cards'} · {passes.length}{' '}
            {passes.length === 1 ? 'pass' : 'passes'} in your wallet
          </p>
        </div>
        <button
          className="avatar avatar-ring"
          type="button"
          onClick={onOpenSettings}
          aria-label="Open settings"
        >
          {initials(owner) || 'W'}
        </button>
      </header>

      {cards.length > 0 ? (
        <CardCarousel
          cards={cards}
          index={Math.min(index, cards.length - 1)}
          onChange={onIndexChange}
          onOpen={onOpenCard}
          defaultCardId={defaultCardId}
        />
      ) : (
        <div className="empty-card">
          <span className="empty-icon">
            <WalletIcon size={30} />
          </span>
          <h3 className="empty-title">No cards yet</h3>
          <p className="empty-sub">Add a debit or credit card to start paying with your phone.</p>
          <button className="primary-btn" type="button" onClick={onAddCard}>
            Add your first card
          </button>
        </div>
      )}

      {cards.length > 0 && (
        <div className="wallet-stats">
          <div className="wallet-stats-row">
            <div className="stat">
              <span className="stat-label">Spent this month</span>
              <span className="stat-value">
                {privacyMode ? '••••' : currency(monthSpend, currencyCode)}
              </span>
              <span className="stat-meta">
                {monthTxns.length} {monthTxns.length === 1 ? 'payment' : 'payments'}
              </span>
            </div>
            <div className="stat">
              <span className="stat-label">{budget === null ? 'Budget' : 'Budget left'}</span>
              <span className="stat-value" style={budgetLeft !== null && budgetLeft < 0 ? { color: 'var(--danger)' } : undefined}>
                {budget === null
                  ? 'Off'
                  : privacyMode
                    ? '••••'
                    : currency(Math.max(0, budgetLeft ?? 0), currencyCode)}
              </span>
              <span className="stat-meta">
                {budget === null ? 'Set a cap in Settings' : `of ${privacyMode ? '••••' : currency(budget, currencyCode)}`}
              </span>
            </div>
          </div>
          {budget !== null && budget > 0 && (
            <div className="stat-bar" aria-hidden="true">
              <span
                style={{
                  width: `${budgetPct}%`,
                  background: budgetLeft !== null && budgetLeft < 0 ? 'var(--danger)' : undefined,
                }}
              />
            </div>
          )}
        </div>
      )}

      {cards.length > 0 && (
        <div className="quick-actions">
          <button className="btn-tap" type="button" onClick={onTapToPay}>
            <ContactlessIcon size={22} />
            <span>Tap to pay</span>
          </button>
          <div className="chip-row">
            <button className="chip" type="button" onClick={onAddCard}>
              <span className="chip-icon">
                <PlusIcon size={20} />
              </span>
              Add card
            </button>
            <button className="chip" type="button" onClick={() => setPassSheet(true)}>
              <span className="chip-icon">
                <BarcodeIcon size={20} />
              </span>
              Add pass
            </button>
            <button className="chip" type="button" onClick={() => onOpenCard(cards[Math.min(index, cards.length - 1)])}>
              <span className="chip-icon">
                <WalletIcon size={20} />
              </span>
              Manage
            </button>
          </div>
        </div>
      )}

      <section className="section">
        <div className="section-head">
          <h2 className="section-title">Passes</h2>
          <button className="link" type="button" onClick={() => setPassSheet(true)}>
            Add
          </button>
        </div>

        {passes.length > 0 ? (
          <div className="passes-row">
            {passes.map((pass) => (
              <button
                key={pass.id}
                type="button"
                className="pass-mini"
                style={{ background: passTheme(pass), color: passFg(pass) }}
                onClick={() => onOpenPass(pass)}
              >
                <span className="pass-mini-kind">
                  {pass.kind === 'ticket' ? 'Ticket' : pass.kind === 'gift' ? 'Gift card' : 'Loyalty'}
                </span>
                <span className="pass-mini-title">{pass.title}</span>
                <span className="pass-mini-sub">{pass.subtitle}</span>
                <span className="pass-mini-code">
                  <Barcode code={pass.code} height={30} />
                </span>
              </button>
            ))}
          </div>
        ) : (
          <p className="muted-note">Loyalty cards, tickets and gift cards appear here.</p>
        )}
      </section>

      <section className="section">
        <div className="section-head">
          <h2 className="section-title">Recent activity</h2>
          <button className="link" type="button" onClick={onSeeAll}>
            See all
          </button>
        </div>

        {recent.length > 0 ? (
          <ul className="txn-list">
            {recent.map((txn) => {
              const card = cards.find((item) => item.id === txn.cardId)
              return (
                <li className="txn" key={txn.id}>
                  <span className="txn-icon">{categoryEmoji(txn.category)}</span>
                  <span className="txn-main">
                    <span className="txn-title">{txn.merchant}</span>
                    <span className="txn-sub">
                      {timeLabel(txn.date)} · {card ? `${card.nickname || 'Card'} ••${last4(card.number)}` : 'Card'}
                    </span>
                  </span>
                  <span className="txn-amount">{privacyMode ? '••••' : currency(txn.amount, currencyCode)}</span>
                </li>
              )
            })}
          </ul>
        ) : (
          <div className="empty-note">
            <p>No payments yet. Tap to pay to make your first one.</p>
          </div>
        )}
      </section>

      {cards.length > 0 && (
        <section className="section">
          <div className="section-head">
            <h2 className="section-title">All cards</h2>
            <span className="section-count">{cards.length}</span>
          </div>
          <div className="card-list">
            {cards.map((card) => (
              <button key={card.id} className="card-list-item" type="button" onClick={() => onOpenCard(card)}>
                <span className="card-list-thumb">
                  <CardFace card={card} compact />
                </span>
                <span className="card-list-main">
                  <span className="txn-title">{card.nickname || 'Card'}</span>
                  <span className="txn-sub">
                    •••• {last4(card.number)}
                    {card.id === defaultCardId ? ' · Default' : ''}
                    {card.frozen ? ' · Frozen' : ''}
                  </span>
                </span>
                <span className="chevron">›</span>
              </button>
            ))}
          </div>
        </section>
      )}

      {passSheet && (
        <AddPassSheet
          onClose={() => setPassSheet(false)}
          onSave={(pass) => {
            onAddPass(pass)
          }}
        />
      )}
    </div>
  )
}

function greeting(name: string): string {
  const hour = new Date().getHours()
  const part = hour < 12 ? 'Good morning' : hour < 18 ? 'Good afternoon' : 'Good evening'
  const first = name.trim().split(/\s+/)[0]
  return first ? `${part}, ${first}` : part
}

function passTheme(pass: Pass): string {
  switch (pass.theme) {
    case 'mint':
      return 'linear-gradient(140deg, #1f7a52, #0d3d2b)'
    case 'violet':
      return 'linear-gradient(140deg, #6a34c4, #33136b)'
    case 'ember':
      return 'linear-gradient(140deg, #b4432a, #5e1d0f)'
    case 'gold':
      return 'linear-gradient(140deg, #b58a1c, #5c4203)'
    case 'google':
      return 'linear-gradient(140deg, #2a63cc, #123a8a)'
    default:
      return 'linear-gradient(140deg, #3a3f47, #12151a)'
  }
}

function passFg(pass: Pass): string {
  return pass.theme === 'mint' || pass.theme === 'gold' || pass.theme === 'ember' ? '#fdf9ef' : '#ffffff'
}
