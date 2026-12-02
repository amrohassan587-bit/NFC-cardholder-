import { useEffect, useState } from 'react'
import { brandName, cardLabel, currency, daysUntilDue, dueSoon, expiryExpired, expirySoon, groupNumber, maskNumber } from '../lib/cards'
import { currencyInfo } from '../lib/currencies'
import { FUNDING_LABEL } from '../lib/issuers'
import type { WalletCard } from '../lib/types'
import { CardFace } from './CardFace'
import { Sheet } from './Sheet'
import { CopyIcon, ContactlessIcon, SnowflakeIcon, StarIcon, TrashIcon } from './Icons'
import { useToast } from './Toast'

interface Props {
  card: WalletCard
  isDefault: boolean
  currencyCode: string
  privacyMode?: boolean
  monthSpend: number
  txnCount: number
  /** True when the encrypted vault still has to be unlocked before numbers show. */
  vaultLocked?: boolean
  onUnlockVault: (reason?: string) => Promise<boolean>
  onClose: () => void
  onFreeze: () => void
  onSetDefault: () => void
  onRemove: () => void
  onTap: () => void
}

export function CardDetailsSheet({
  card,
  isDefault,
  currencyCode,
  privacyMode,
  monthSpend,
  txnCount,
  vaultLocked,
  onUnlockVault,
  onClose,
  onFreeze,
  onSetDefault,
  onRemove,
  onTap,
}: Props) {
  const [revealed, setRevealed] = useState(false)
  const [confirming, setConfirming] = useState(false)
  const [unlocking, setUnlocking] = useState(false)
  const toast = useToast()

  useEffect(() => {
    if (!revealed) return
    const timer = window.setTimeout(() => setRevealed(false), 30000)
    return () => window.clearTimeout(timer)
  }, [revealed])

  // Decrypt (fingerprint / face / PIN) before the first reveal of this visit.
  const reveal = async () => {
    if (revealed) {
      setRevealed(false)
      return
    }
    if (vaultLocked) {
      setUnlocking(true)
      try {
        const ok = await onUnlockVault('Reveal your card details')
        if (!ok) {
          toast('Unlock cancelled')
          return
        }
      } finally {
        setUnlocking(false)
      }
    }
    setRevealed(true)
  }

  const copy = async (value: string, what: string) => {
    if (!revealed) {
      toast('Reveal the details first')
      return
    }
    try {
      await navigator.clipboard.writeText(value)
      toast(`${what} copied — clears in 30s`)
      // Do not leave a card number or CVV on the clipboard after the fact.
      window.setTimeout(() => {
        void navigator.clipboard.writeText('').catch(() => undefined)
      }, 30000)
    } catch {
      toast('Copy is blocked by this browser')
    }
  }

  return (
    <Sheet title={cardLabel(card)} onClose={onClose}>
      <div className="detail-card">
        <CardFace card={card} revealed={revealed} />
      </div>

      <div className="detail-actions-top">
        <button className="pill-btn" type="button" onClick={reveal} disabled={unlocking}>
          {unlocking ? 'Unlocking…' : revealed ? 'Hide details' : 'Show card details'}
        </button>
        <span className="detail-badge">{isDefault ? 'Default card' : 'Active card'}</span>
      </div>
      {(expirySoon(card.expiry) || expiryExpired(card.expiry)) && (
        <p className={`card-expiry-warn${expiryExpired(card.expiry) ? ' expired' : ''}`}>
          {expiryExpired(card.expiry)
            ? 'This card has expired — update or remove it.'
            : 'This card expires soon — check the date before paying.'}
        </p>
      )}
      {card.dueDay && dueSoon(card.dueDay, 7) && (
        <p className="card-expiry-warn">
          {`Bill due ${daysUntilDue(card.dueDay) === 0 ? 'today' : daysUntilDue(card.dueDay) === 1 ? 'tomorrow' : `in ${daysUntilDue(card.dueDay)} days`} (day ${card.dueDay}).`}
        </p>
      )}

      <div className="detail-list">
        <div className="detail-row">
          <span className="detail-key">Card number</span>
          <span className="detail-val detail-val-mono">
            {revealed ? groupNumber(card.number) : maskNumber(card.number)}
            <button
              className="icon-btn icon-btn-sm"
              type="button"
              aria-label="Copy card number"
              disabled={!revealed}
              onClick={() => copy(card.number, 'Card number')}
            >
              <CopyIcon size={16} />
            </button>
          </span>
        </div>
        <div className="detail-row">
          <span className="detail-key">Expires</span>
          <span className="detail-val detail-val-mono">
            {revealed ? card.expiry : '••/••'}
            <button
              className="icon-btn icon-btn-sm"
              type="button"
              aria-label="Copy expiry"
              disabled={!revealed}
              onClick={() => copy(card.expiry, 'Expiry')}
            >
              <CopyIcon size={16} />
            </button>
          </span>
        </div>
        <div className="detail-row">
          <span className="detail-key">CVV</span>
          <span className="detail-val detail-val-mono">
            {revealed ? card.cvv : '•••'}
            <button
              className="icon-btn icon-btn-sm"
              type="button"
              aria-label="Copy CVV"
              disabled={!revealed}
              onClick={() => copy(card.cvv, 'CVV')}
            >
              <CopyIcon size={16} />
            </button>
          </span>
        </div>
        {(card.bank || card.brand || card.funding) && (
          <div className="detail-row">
            <span className="detail-key">Card type</span>
            <span className="detail-val">
              {[brandName[card.brand ?? 'card'], card.funding ? FUNDING_LABEL[card.funding] : null]
                .filter(Boolean)
                .join(' · ')}
            </span>
          </div>
        )}
        {card.bank && (
          <div className="detail-row">
            <span className="detail-key">Bank</span>
            <span className="detail-val">{card.bank}</span>
          </div>
        )}
        {card.currency && (
          <div className="detail-row">
            <span className="detail-key">Currency</span>
            <span className="detail-val">
              {currencyInfo(card.currency).code} · {currencyInfo(card.currency).name}
            </span>
          </div>
        )}
        <div className="detail-row">
          <span className="detail-key">This month</span>
          <span className="detail-val">
            {privacyMode ? '••••' : currency(monthSpend, currencyCode)} · {txnCount} {txnCount === 1 ? 'payment' : 'payments'}
          </span>
        </div>
      </div>

      <div className="action-list">
        <button className="action-row" type="button" onClick={onTap} disabled={card.frozen}>
          <ContactlessIcon size={20} />
          <span className="action-label">Tap to pay with this card</span>
        </button>
        <button className="action-row" type="button" onClick={onFreeze}>
          <SnowflakeIcon size={20} />
          <span className="action-label">{card.frozen ? 'Unfreeze card' : 'Freeze card'}</span>
          <span className="action-state">{card.frozen ? 'Frozen' : 'Active'}</span>
        </button>
        <button className="action-row" type="button" onClick={onSetDefault} disabled={isDefault}>
          <StarIcon size={20} filled={isDefault} />
          <span className="action-label">Set as default</span>
          {isDefault && <span className="action-state">Current</span>}
        </button>
        <button
          className="action-row action-row-danger"
          type="button"
          onClick={() => setConfirming(true)}
        >
          <TrashIcon size={20} />
          <span className="action-label">Remove card</span>
        </button>
      </div>

      {confirming && (
        <div className="confirm">
          <p className="confirm-text">
            Remove {cardLabel(card)}? Its payment history in this wallet will be deleted too.
          </p>
          <div className="confirm-actions">
            <button className="secondary-btn" type="button" onClick={() => setConfirming(false)}>
              Keep card
            </button>
            <button className="danger-btn" type="button" onClick={onRemove}>
              Remove
            </button>
          </div>
        </div>
      )}

      <p className="fine-print">
        Card numbers and CVVs are encrypted with a key held in this phone's Android Keystore and
        unlocked with your fingerprint, face or PIN. Freezing only affects payments made from this
        app.
      </p>
    </Sheet>
  )
}
