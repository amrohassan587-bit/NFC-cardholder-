import { useMemo, useState } from 'react'
import { categoryEmoji, dayLabel } from '../lib/ui'
import { currency, last4 } from '../lib/cards'
import type { Transaction, WalletCard } from '../lib/types'
import { SearchIcon } from '../components/Icons'

interface Props {
  transactions: Transaction[]
  cards: WalletCard[]
  currencyCode: string
}

export function ActivityScreen({ transactions, cards, currencyCode }: Props) {
  const [query, setQuery] = useState('')
  const [filter, setFilter] = useState<'all' | 'nfc'>('all')

  const filtered = useMemo(() => {
    const needle = query.trim().toLowerCase()
    return transactions
      .filter((txn) => (filter === 'nfc' ? txn.method === 'nfc' : true))
      .filter((txn) => {
        if (!needle) return true
        const card = cards.find((item) => item.id === txn.cardId)
        return (
          txn.merchant.toLowerCase().includes(needle) ||
          txn.category.includes(needle) ||
          (card?.nickname ?? '').toLowerCase().includes(needle) ||
          last4(card?.number ?? '').includes(needle)
        )
      })
      .sort((a, b) => b.date - a.date)
  }, [transactions, cards, query, filter])

  const groups = useMemo(() => {
    const map = new Map<string, Transaction[]>()
    filtered.forEach((txn) => {
      const label = dayLabel(txn.date)
      map.set(label, [...(map.get(label) ?? []), txn])
    })
    return [...map.entries()]
  }, [filtered])

  const monthStart = new Date()
  monthStart.setDate(1)
  monthStart.setHours(0, 0, 0, 0)

  const monthTxns = transactions.filter((txn) => txn.date >= monthStart.getTime() && txn.kind === 'purchase')
  const monthTotal = monthTxns.reduce((sum, txn) => sum + txn.amount, 0)
  const nfcShare = monthTxns.length
    ? Math.round((monthTxns.filter((txn) => txn.method === 'nfc').length / monthTxns.length) * 100)
    : 0

  return (
    <div className="screen">
      <header className="topbar">
        <div>
          <p className="eyebrow">Payments</p>
          <h1 className="page-title">Activity</h1>
        </div>
      </header>

      <section className="summary">
        <span className="summary-label">Spent this month</span>
        <span className="summary-value">{currency(monthTotal, currencyCode)}</span>
        <div className="summary-meta">
          <span>{monthTxns.length} payments</span>
          <span>{nfcShare}% by tap</span>
        </div>
        <div className="summary-bar" aria-hidden="true">
          <span style={{ width: `${nfcShare}%` }} />
        </div>
      </section>

      <div className="search">
        <SearchIcon size={18} />
        <input
          className="search-input"
          type="search"
          placeholder="Search merchants, cards, amounts"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          aria-label="Search activity"
        />
        {query && (
          <button className="search-clear" type="button" onClick={() => setQuery('')} aria-label="Clear search">
            ✕
          </button>
        )}
      </div>

      <div className="segmented segmented-inline" role="tablist" aria-label="Filter payments">
        <button
          type="button"
          role="tab"
          aria-selected={filter === 'all'}
          className={`seg-btn${filter === 'all' ? ' active' : ''}`}
          onClick={() => setFilter('all')}
        >
          All payments
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={filter === 'nfc'}
          className={`seg-btn${filter === 'nfc' ? ' active' : ''}`}
          onClick={() => setFilter('nfc')}
        >
          Tap to pay
        </button>
      </div>

      {groups.length === 0 ? (
        <div className="empty-note empty-note-tall">
          <p>{query ? `No payments match “${query}”.` : 'No payments here yet.'}</p>
        </div>
      ) : (
        groups.map(([label, items]) => (
          <section className="activity-group" key={label}>
            <h2 className="group-label">{label}</h2>
            <ul className="txn-list">
              {items.map((txn) => {
                const card = cards.find((item) => item.id === txn.cardId)
                return (
                  <li className="txn" key={txn.id}>
                    <span className="txn-icon">{categoryEmoji(txn.category)}</span>
                    <span className="txn-main">
                      <span className="txn-title">{txn.merchant}</span>
                      <span className="txn-sub">
                        {txn.method === 'nfc' ? 'Tap to pay' : 'Online'} ·{' '}
                        {card ? `${card.nickname || 'Card'} ••${last4(card.number)}` : 'Removed card'}
                      </span>
                    </span>
                    <span className="txn-amount">
                      {txn.kind === 'refund' ? '-' : ''}
                      {currency(txn.amount, currencyCode)}
                    </span>
                  </li>
                )
              })}
            </ul>
          </section>
        ))
      )}
    </div>
  )
}
