import { useMemo, useState } from 'react'
import { categoryEmoji, dayLabel } from '../lib/ui'
import { currency, last4 } from '../lib/cards'
import type { Category, Transaction, WalletCard } from '../lib/types'
import { SearchIcon } from '../components/Icons'
import { TransactionDetailSheet } from '../components/TransactionDetailSheet'

interface Props {
  transactions: Transaction[]
  cards: WalletCard[]
  currencyCode: string
  onRemoveTransaction?: (id: string) => void
}

export function ActivityScreen({ transactions, cards, currencyCode, onRemoveTransaction }: Props) {
  const [query, setQuery] = useState('')
  const [selected, setSelected] = useState<Transaction | null>(null)
  const [methodFilter, setMethodFilter] = useState<'all' | 'nfc' | 'online'>('all')
  const [categoryFilter, setCategoryFilter] = useState<'all' | Category>('all')

  const filtered = useMemo(() => {
    const needle = query.trim().toLowerCase()
    return transactions
      .filter((txn) => (methodFilter === 'all' ? true : txn.method === methodFilter))
      .filter((txn) => (categoryFilter === 'all' ? true : txn.category === categoryFilter))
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
  }, [transactions, cards, query, methodFilter, categoryFilter])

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

      {monthTxns.length > 0 && (
        <section className="category-breakdown" aria-label="Spending by category">
          <h2 className="group-label">By category</h2>
          {Object.entries(
            monthTxns.reduce<Record<string, number>>((acc, txn) => {
              acc[txn.category] = (acc[txn.category] ?? 0) + txn.amount
              return acc
            }, {}),
          )
            .sort((a, b) => b[1] - a[1])
            .map(([cat, amt]) => {
              const pct = Math.round((amt / monthTotal) * 100)
              return (
                <div className="cat-row" key={cat}>
                  <span className="cat-label">
                    {categoryEmoji(cat as Category)} {cat}
                  </span>
                  <div className="cat-bar" aria-hidden="true">
                    <span style={{ width: `${pct}%` }} />
                  </div>
                  <span className="cat-amount">{currency(amt, currencyCode)}</span>
                </div>
              )
            })}
        </section>
      )}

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

      <div className="segmented segmented-inline" role="tablist" aria-label="Filter payments by method">
        <button
          type="button"
          role="tab"
          aria-selected={methodFilter === 'all'}
          className={`seg-btn${methodFilter === 'all' ? ' active' : ''}`}
          onClick={() => setMethodFilter('all')}
        >
          All
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={methodFilter === 'nfc'}
          className={`seg-btn${methodFilter === 'nfc' ? ' active' : ''}`}
          onClick={() => setMethodFilter('nfc')}
        >
          Tap
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={methodFilter === 'online'}
          className={`seg-btn${methodFilter === 'online' ? ' active' : ''}`}
          onClick={() => setMethodFilter('online')}
        >
          Online
        </button>
      </div>

      <div className="chip-row chip-row-wrap" role="tablist" aria-label="Filter by category">
        <button
          type="button"
          className={`filter-chip${categoryFilter === 'all' ? ' active' : ''}`}
          onClick={() => setCategoryFilter('all')}
        >
          All categories
        </button>
        {(['groceries', 'transport', 'cafe', 'shopping', 'fuel', 'digital', 'other'] as Category[]).map((cat) => (
          <button
            key={cat}
            type="button"
            className={`filter-chip${categoryFilter === cat ? ' active' : ''}`}
            onClick={() => setCategoryFilter(cat)}
          >
            {categoryEmoji(cat)} {cat}
          </button>
        ))}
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
                    <button
                      type="button"
                      className="txn-open"
                      onClick={() => setSelected(txn)}
                    >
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
                    </button>
                  </li>
                )
              })}
            </ul>
          </section>
        ))
      )}

      {selected && (
        <TransactionDetailSheet
          transaction={selected}
          card={cards.find((c) => c.id === selected.cardId)}
          currencyCode={currencyCode}
          onClose={() => setSelected(null)}
          onRemove={() => {
            onRemoveTransaction?.(selected.id)
            setSelected(null)
          }}
        />
      )}
    </div>
  )
}
