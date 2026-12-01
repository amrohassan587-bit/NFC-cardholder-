import { useEffect, useState } from 'react'
import { dayLabel, timeLabel } from '../lib/ui'
import { currency, last4 } from '../lib/cards'
import type { Category, Transaction, WalletCard } from '../lib/types'
import { Sheet } from './Sheet'
import { TrashIcon } from './Icons'
import { useToast } from './Toast'

interface Props {
  transaction: Transaction
  card: WalletCard | undefined
  currencyCode: string
  onClose: () => void
  onRemove: () => void
  onUpdate?: (id: string, patch: Partial<Omit<Transaction, 'id' | 'date'>>) => void
}

export function TransactionDetailSheet({ transaction, card, currencyCode, onClose, onRemove, onUpdate }: Props) {
  const toast = useToast()

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose()
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [onClose])

  const [confirming, setConfirming] = useState(false)
  const [editing, setEditing] = useState(false)
  const [merchant, setMerchant] = useState(transaction.merchant)
  const [amount, setAmount] = useState(String(transaction.amount))
  const [category, setCategory] = useState<Transaction['category']>(transaction.category)
  const [note, setNote] = useState(transaction.note ?? '')
  // eslint-disable-next-line no-unused-vars
  void confirming

  return (
    <Sheet title="Payment details" onClose={onClose}>
      {editing ? (
        <form
          className="form"
          onSubmit={(e) => {
            e.preventDefault()
            const amt = Number(amount)
            if (!merchant.trim() || !Number.isFinite(amt) || amt <= 0) return
            onUpdate?.(transaction.id, {
              merchant: merchant.trim(),
              amount: amt,
              category,
              note: note.trim() || undefined,
            })
            setEditing(false)
            toast('Payment updated')
          }}
        >
          <div className="field">
            <label className="label">Merchant</label>
            <input className="input" value={merchant} onChange={(e) => setMerchant(e.target.value)} />
          </div>
          <div className="field">
            <label className="label">Amount</label>
            <input
              className="input input-mono"
              inputMode="decimal"
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
            />
          </div>
          <div className="field">
            <label className="label">Category</label>
            <select
              className="input"
              value={category}
              onChange={(e) => setCategory(e.target.value as Category)}
            >
              {(['groceries', 'transport', 'cafe', 'shopping', 'fuel', 'digital', 'other'] as Category[]).map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
          </div>
          <div className="field">
            <label className="label">Note</label>
            <input className="input" value={note} onChange={(e) => setNote(e.target.value)} placeholder="Optional note" />
          </div>
          <div className="confirm-actions">
            <button className="secondary-btn" type="button" onClick={() => setEditing(false)}>
              Cancel
            </button>
            <button className="primary-btn" type="submit">
              Save
            </button>
          </div>
        </form>
      ) : (
        <div className="detail-list">
          <div className="detail-row">
            <span className="detail-key">Merchant</span>
            <span className="detail-val">{transaction.merchant}</span>
          </div>
          <div className="detail-row">
            <span className="detail-key">Amount</span>
            <span className="detail-val">
              {transaction.kind === 'refund' ? '-' : ''}
              {currency(transaction.amount, currencyCode)}
            </span>
          </div>
          <div className="detail-row">
            <span className="detail-key">Date</span>
            <span className="detail-val">
              {dayLabel(transaction.date)} · {timeLabel(transaction.date)}
            </span>
          </div>
          <div className="detail-row">
            <span className="detail-key">Method</span>
            <span className="detail-val">{transaction.method === 'nfc' ? 'Tap to pay (NFC)' : 'Online'}</span>
          </div>
          <div className="detail-row">
            <span className="detail-key">Category</span>
            <span className="detail-val">{transaction.category}</span>
          </div>
          <div className="detail-row">
            <span className="detail-key">Card</span>
            <span className="detail-val">
              {card ? `${card.nickname || 'Card'} ••${last4(card.number)}` : 'Removed card'}
            </span>
          </div>
          <div className="detail-row">
            <span className="detail-key">Type</span>
            <span className="detail-val">{transaction.kind === 'refund' ? 'Refund' : 'Purchase'}</span>
          </div>
          {transaction.note && (
            <div className="detail-row">
              <span className="detail-key">Note</span>
              <span className="detail-val">{transaction.note}</span>
            </div>
          )}
        </div>
      )}

      {!editing && (
        <div className="action-list">
          <button className="action-row" type="button" onClick={() => setEditing(true)}>
            <span className="action-label">Edit payment</span>
          </button>
          <button
            className="action-row action-row-danger"
            type="button"
            onClick={() => setConfirming(true)}
          >
            <TrashIcon size={20} />
            <span className="action-label">Remove from activity</span>
          </button>
        </div>
      )}

      {confirming && (
        <div className="confirm">
          <p className="confirm-text">Remove this payment from your activity?</p>
          <div className="confirm-actions">
            <button className="secondary-btn" type="button" onClick={() => setConfirming(false)}>
              Keep
            </button>
            <button
              className="danger-btn"
              type="button"
              onClick={() => {
                onRemove()
                onClose()
                toast('Payment removed')
              }}
            >
              Remove
            </button>
          </div>
        </div>
      )}
    </Sheet>
  )
}