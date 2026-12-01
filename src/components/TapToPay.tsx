import { useEffect, useRef, useState } from 'react'
import { currency } from '../lib/cards'
import { useBackButton } from '../lib/native'
import { listenForNfcTap, openNfcSettings, type NfcState } from '../lib/nfc'
import type { Category, WalletCard } from '../lib/types'
import { CardFace } from './CardFace'
import { CheckIcon, ContactlessIcon, NfcIcon } from './Icons'
import { UnlockGate } from './UnlockGate'

const MERCHANTS: { name: string; category: Category; min: number; max: number }[] = [
  { name: 'Blue Bottle Coffee', category: 'cafe', min: 3.8, max: 9.5 },
  { name: 'Whole Foods Market', category: 'groceries', min: 18, max: 96 },
  { name: 'Shell', category: 'fuel', min: 28, max: 78 },
  { name: 'Uber', category: 'transport', min: 7, max: 32 },
  { name: 'Uniqlo', category: 'shopping', min: 22, max: 120 },
  { name: 'Corner Market', category: 'groceries', min: 4, max: 26 },
  { name: 'Metro Transit', category: 'transport', min: 2.75, max: 12 },
  { name: 'Spotify', category: 'digital', min: 5, max: 19 },
]

interface TapToPayProps {
  card: WalletCard
  currencyCode: string
  privacyMode?: boolean
  requireUnlock?: boolean
  onClose: () => void
  onPaid: (payment: {
    merchant: string
    amount: number
    category: Category
    method: 'nfc'
    receiptPhoto?: string
  }) => void
}

export function TapToPay({ card, currencyCode, requireUnlock, onClose, onPaid }: TapToPayProps) {
  const [unlocked, setUnlocked] = useState(!requireUnlock)
  const unlockedRef = useRef(unlocked)
  unlockedRef.current = unlocked
  const [stage, setStage] = useState<'ready' | 'listening' | 'paid'>('ready')
  const [nfcState, setNfcState] = useState<'checking' | NfcState>('checking')
  const [scanAttempt, setScanAttempt] = useState(0)
  const [receipt, setReceipt] = useState<{ merchant: string; amount: number; category: Category } | null>(null)
  const stopRef = useRef<(() => void) | null>(null)
  const paidRef = useRef(false)

  const needsUnlock = Boolean(requireUnlock) && !unlocked

  const completePayment = () => {
    if (paidRef.current) return
    if (requireUnlock && !unlockedRef.current) return
    paidRef.current = true
    const pick = MERCHANTS[Math.floor(Math.random() * MERCHANTS.length)]
    const amount = Number((pick.min + Math.random() * (pick.max - pick.min)).toFixed(2))
    if (navigator.vibrate) navigator.vibrate([18, 60, 24])
    setReceipt({ merchant: pick.name, amount, category: pick.category })
    setStage('paid')
    stopRef.current?.()
  }

  useEffect(() => {
    const previous = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => {
      document.body.style.overflow = previous
      stopRef.current?.()
    }
  }, [])

  // Only listen once the user has been verified, so a tap can never pay for
  // someone who has not unlocked the card yet.
  useEffect(() => {
    if (needsUnlock) return
    let cancelled = false
    setStage('listening')
    setNfcState('checking')
    listenForNfcTap(() => completePayment()).then((session) => {
      if (cancelled) {
        session.stop()
        return
      }
      stopRef.current = session.stop
      setNfcState(session.state)
    })
    return () => {
      cancelled = true
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [scanAttempt, needsUnlock])

  // Coming back from the phone's NFC settings should reconnect on its own.
  useEffect(() => {
    const onVisible = () => {
      if (document.visibilityState !== 'visible') return
      if (nfcState === 'disabled' || nfcState === 'unsupported') setScanAttempt((n) => n + 1)
    }
    document.addEventListener('visibilitychange', onVisible)
    return () => document.removeEventListener('visibilitychange', onVisible)
  }, [nfcState])

  const finish = () => {
    if (receipt) {
      onPaid({ merchant: receipt.merchant, amount: receipt.amount, category: receipt.category, method: 'nfc' })
    }
    onClose()
  }

  // Back closes the receipt the same way "Done" does, so the payment is kept.
  const finishRef = useRef(finish)
  finishRef.current = finish
  useBackButton(() => {
    if (stage === 'paid') finishRef.current()
    else onClose()
  })

  const cardLabel = card.nickname || `Card •••• ${card.number.slice(-4)}`

  return (
    <div className="pay-overlay" role="dialog" aria-modal="true" aria-label="Tap to pay">
      <div className="pay-head">
        <span className="pay-brand">
          <NfcIcon size={18} /> Tap to pay
        </span>
      </div>

      {stage === 'paid' ? (
        <div className="pay-body receipt">
          <div className="receipt-check">
            <CheckIcon size={44} />
          </div>
          <p className="receipt-label">Paid</p>
          <h2 className="receipt-amount">{currency(receipt?.amount ?? 0, currencyCode)}</h2>
          <p className="receipt-merchant">{receipt?.merchant}</p>
          <div className="receipt-meta">
            <span>Card {card.nickname || '•••• ' + card.number.slice(-4)}</span>
            <span>NFC · Approved</span>
          </div>
          <button className="primary-btn" type="button" onClick={finish}>
            Done
          </button>
          <button
            className="secondary-btn"
            type="button"
            onClick={async () => {
              const text = `Paid ${currency(receipt?.amount ?? 0, currencyCode)} at ${receipt?.merchant} · ${card.nickname || 'Card'} · NFC`
              try {
                if (navigator.share) {
                  await navigator.share({ title: 'Payment receipt', text })
                } else {
                  await navigator.clipboard.writeText(text)
                  // eslint-disable-next-line no-alert
                  alert('Receipt copied')
                }
              } catch {
                /* user cancelled */
              }
            }}
          >
            Share receipt
          </button>
        </div>
      ) : needsUnlock ? (
        <div className="pay-body">
          <UnlockGate
            reason={`Pay with ${cardLabel}`}
            title="Confirm it's you"
            autoPrompt
            onUnlocked={() => setUnlocked(true)}
            onCancel={onClose}
            cancelLabel="Cancel payment"
          />
        </div>
      ) : (
        <div className="pay-body">
          <div className="pay-rings" aria-hidden="true">
            <span className="ring ring-1" />
            <span className="ring ring-2" />
            <span className="ring ring-3" />
            <span className="ring-core">
              <ContactlessIcon size={42} />
            </span>
          </div>

          <h2 className="pay-title">Hold near the reader</h2>
          <p className="pay-sub">
            {nfcState === 'live'
              ? 'NFC is listening — hold your phone against the terminal'
              : nfcState === 'checking'
                ? 'Checking for NFC…'
                : nfcState === 'disabled'
                  ? 'NFC is turned off. Turn it on in your phone settings — this screen reconnects automatically.'
                  : 'NFC is not available on this device — use the button to simulate a tap'}
          </p>

          {nfcState === 'disabled' && (
            <div className="nfc-hint">
              <button
                className="secondary-btn"
                type="button"
                onClick={async () => {
                  const opened = await openNfcSettings()
                  if (opened) setNfcState('checking')
                }}
              >
                Open NFC settings
              </button>
            </div>
          )}

          <div className="pay-card-slot">
            <CardFace card={card} compact />
          </div>

          <div className="pay-actions">
            <button className="primary-btn" type="button" onClick={completePayment}>
              Simulate a tap
            </button>
            <button className="secondary-btn" type="button" onClick={onClose}>
              Cancel
            </button>
          </div>
        </div>
      )}
    </div>
  )
}
