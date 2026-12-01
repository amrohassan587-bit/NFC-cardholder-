import { useEffect, useRef, useState } from 'react'
import { currency } from '../lib/cards'
import { useBackButton } from '../lib/native'
import { listenForNfcTap } from '../lib/nfc'
import { requestUnlock } from '../lib/biometric'
import type { Category, WalletCard } from '../lib/types'
import { CardFace } from './CardFace'
import { CheckIcon, ContactlessIcon, NfcIcon } from './Icons'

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
  const [unlocked, setUnlocked] = useState(true)
  const unlockedRef = useRef(unlocked)
  unlockedRef.current = unlocked
  const [stage, setStage] = useState<'ready' | 'listening' | 'paid'>('ready')
  const [nfcState, setNfcState] = useState<'checking' | 'live' | 'unavailable'>('checking')
  const [receipt, setReceipt] = useState<{ merchant: string; amount: number; category: Category } | null>(null)
  const stopRef = useRef<(() => void) | null>(null)
  const paidRef = useRef(false)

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
    if (!requireUnlock) return
    let cancelled = false
    setUnlocked(false)
    requestUnlock('Confirm payment').then((ok) => {
      if (cancelled) return
      if (ok) setUnlocked(true)
      else onClose()
    })
    return () => {
      cancelled = true
    }
  }, [requireUnlock, onClose])

  useEffect(() => {
    const previous = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => {
      document.body.style.overflow = previous
      stopRef.current?.()
    }
  }, [])

  useEffect(() => {
    let cancelled = false
    setStage('listening')
    listenForNfcTap(() => completePayment()).then((stop) => {
      if (cancelled) {
        stop?.()
        return
      }
      if (stop) {
        stopRef.current = stop
        setNfcState('live')
      } else {
        setNfcState('unavailable')
      }
    })
    return () => {
      cancelled = true
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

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

  return (
    <div className="pay-overlay" role="dialog" aria-modal="true" aria-label="Tap to pay">
      <div className="pay-head">
        <span className="pay-brand">
          <NfcIcon size={18} /> Tap to pay
        </span>
      </div>

      {stage !== 'paid' ? (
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
              ? 'NFC is listening — tap your phone on the terminal'
              : nfcState === 'checking'
                ? 'Checking for NFC…'
                : 'NFC is not available here — use the button to simulate a tap'}
          </p>

          <div className="pay-card-slot">
            <CardFace card={card} compact />
          </div>

          <div className="pay-actions">
            <button className="primary-btn" type="button" onClick={completePayment} disabled={requireUnlock && !unlocked}>
              {requireUnlock && !unlocked ? 'Unlocking…' : 'Simulate a tap'}
            </button>
            <button className="secondary-btn" type="button" onClick={onClose}>
              Cancel
            </button>
          </div>
        </div>
      ) : (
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
      )}
    </div>
  )
}
