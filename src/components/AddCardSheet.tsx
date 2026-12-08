import { useEffect, useMemo, useState } from 'react'
import { cancelNfcCardRead, nfcCardReadSupported, nfcReadError, nfcStatus, readCardWithNfc, transcriptSummary } from '../lib/cardRead'
import { cardScanSupported, scanCard, scanErrorMessage } from '../lib/cardScan'
import {
  detectBrand,
  brandName,
  digitsOnly,
  expiryValid,
  formatExpiryInput,
  groupNumber,
  luhnValid,
  numberLengthOk,
} from '../lib/cards'
import { detectIssuer, FUNDING_LABEL, type Funding } from '../lib/issuers'
import { loadBins } from '../lib/binLookup'
import { CURRENCIES, currencyInfo } from '../lib/currencies'
import type { ThemeKey, WalletCard } from '../lib/types'
import { BrandMark, ThemePicker } from './CardFace'
import { ContactlessIcon } from './Icons'
import { Sheet } from './Sheet'

const SCHEME_LABEL: Record<string, string> = {
  visa: 'Visa',
  mastercard: 'Mastercard',
  maestro: 'Maestro',
  amex: 'American Express',
  jcb: 'JCB',
  unionpay: 'UnionPay',
  rupay: 'RuPay',
  mir: 'Mir',
  elo: 'Elo',
}

interface AddCardSheetProps {
  owner: string
  /** Wallet currency, used when the card's own currency cannot be detected. */
  defaultCurrency: string
  onClose: () => void
  onSave: (card: Omit<WalletCard, 'id' | 'createdAt' | 'frozen'>) => void
}

export function AddCardSheet({ owner, defaultCurrency, onClose, onSave }: AddCardSheetProps) {
  const [nickname, setNickname] = useState('')
  const [holder, setHolder] = useState(owner)
  const [number, setNumber] = useState('')
  const [expiry, setExpiry] = useState('')
  const [cvv, setCvv] = useState('')
  const [dueDay, setDueDay] = useState('')
  const [bank, setBank] = useState('')
  const [currencyCode, setCurrencyCode] = useState(defaultCurrency)
  const [funding, setFunding] = useState<Funding>('credit')
  const [bankTouched, setBankTouched] = useState(false)
  const [currencyTouched, setCurrencyTouched] = useState(false)
  const [fundingTouched, setFundingTouched] = useState(false)
  const [theme, setTheme] = useState<ThemeKey>('google')
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [scanning, setScanning] = useState(false)
  const [scanNote, setScanNote] = useState<string | null>(null)
  const [reading, setReading] = useState(false)
  const [nfcNote, setNfcNote] = useState<string | null>(null)
  const [debug, setDebug] = useState(false)
  const [transcript, setTranscript] = useState<string[] | null>(null)
  const [nfc, setNfc] = useState<{ supported: boolean; enabled: boolean } | null>(null)
  const [binsReady, setBinsReady] = useState(false)

  // Never leave Android reader mode on when the sheet closes mid-read.
  useEffect(() => () => { void cancelNfcCardRead() }, [])

  // Surface the device's NFC state so a disabled/missing adapter is obvious.
  useEffect(() => {
    if (!nfcCardReadSupported()) return
    void nfcStatus().then(setNfc)
  }, [])

  // Load the offline BIN database lazily so it doesn't block first paint;
  // re-run issuer detection once it is available.
  useEffect(() => {
    let cancelled = false
    void loadBins()
      .then(() => {
        if (!cancelled) setBinsReady(true)
      })
      .catch(() => {
        /* BIN database unavailable; hand-curated table still works. */
      })
    return () => {
      cancelled = true
    }
  }, [])

  const digits = digitsOnly(number)
  const brand = detectBrand(digits)
  const guess = useMemo(() => detectIssuer(digits), [digits, binsReady])

  // Fill the detected bank/currency as digits arrive, but never overwrite what
  // the user typed or picked by hand.
  useEffect(() => {
    if (!bankTouched && guess.bank) setBank(guess.bank)
    if (!currencyTouched && guess.currency) setCurrencyCode(guess.currency)
    if (!fundingTouched && guess.funding) setFunding(guess.funding)
  }, [guess.bank, guess.currency, guess.funding, bankTouched, currencyTouched, fundingTouched])

  const submit = (event: React.FormEvent) => {
    event.preventDefault()
    const next: Record<string, string> = {}
    if (!holder.trim()) next.holder = 'Enter the name on the card'
    if (!numberLengthOk(digits)) next.number = 'Card numbers are 12–19 digits'
    if (!expiryValid(expiry)) next.expiry = 'Use MM/YY or MM/YYYY, a future date'
    if (cvv !== '' && !/^\d{3,4}$/.test(cvv)) next.cvv = '3 or 4 digits, or leave it empty'
    const parsedDue = dueDay.trim() === '' ? undefined : Number(dueDay)
    if (parsedDue !== undefined && (!Number.isInteger(parsedDue) || parsedDue < 1 || parsedDue > 31)) next.dueDay = 'Day of month 1–31, or leave empty'
    setErrors(next)
    if (Object.keys(next).length > 0) return

    onSave({
      nickname: nickname.trim() || bank.trim() || (brand === 'card' ? 'Card' : brandName[brand]),
      holder: holder.trim(),
      number: digits,
      expiry,
      cvv,
      brand,
      bank: bank.trim() || undefined,
      country: guess.country ?? undefined,
      currency: currencyCode,
      funding,
      theme,
      dueDay: parsedDue,
    })
    onClose()
  }

  // Camera scan: fill whatever the phone could read, then let the user check it.
  const scan = async () => {
    setScanNote(null)
    setNfcNote(null)
    if (!cardScanSupported()) {
      setScanNote('Camera scanning works in the Android app.')
      return
    }
    setScanning(true)
    const result = await scanCard()
    setScanning(false)
    if (!result.ok) {
      const message = scanErrorMessage(result.error)
      if (message) setScanNote(message)
      return
    }
    const seen: string[] = []
    if (result.number) {
      setNumber(digitsOnly(result.number).slice(0, 19))
      seen.push('number')
    }
    if (result.expiry) {
      setExpiry(formatExpiryInput(result.expiry))
      seen.push('expiry')
    }
    if (result.holder) setHolder(result.holder)
    if (result.number) {
      setErrors((prev) => { const next = { ...prev }; delete next.number; return next })
      setScanNote('Card details filled in — check them and add the 3-digit CVV.')
    } else {
      setScanNote(
        seen.length > 0
          ? 'Found the expiry but not the number — type the number in below.'
          : 'Could not read the card. Try again with the front of the card filling the frame.',
      )
    }
  }

  // NFC read: talk to the card's EMV chip and fill in whatever it exposes.
  const readNfc = async () => {
    setNfcNote(null)
    setScanNote(null)
    if (!nfcCardReadSupported()) {
      setNfcNote('Reading a card over NFC works in the Android app — use the camera or type it in here.')
      return
    }
    setReading(true)
    setTranscript(null)
    const result = await readCardWithNfc({ debug })
    setReading(false)
    if (result.transcript && result.transcript.length > 0) setTranscript(result.transcript)
    if (!result.ok) {
      const message = nfcReadError(result.error)
      if (message) setNfcNote(message)
      return
    }

    const filled: string[] = []
    if (result.number) {
      setNumber(digitsOnly(result.number).slice(0, 19))
      filled.push('number')
    }
    if (result.expiry) {
      setExpiry(formatExpiryInput(result.expiry))
      filled.push('expiry')
    }
    if (result.holder) {
      setHolder(result.holder)
      filled.push('name')
    }
    if (filled.length > 0) {
      setErrors((prev) => {
        const next = { ...prev }
        delete next.number
        delete next.expiry
        delete next.holder
        return next
      })
    }

    const scheme = result.scheme ? SCHEME_LABEL[result.scheme] ?? (result.scheme === 'card' ? 'payment' : result.scheme) : ''
    if (filled.length > 0) {
      const readBits = filled.join(', ').replace(/, ([^,]*)$/, ' and $1')
      setNfcNote(
        `Read the ${readBits} from the NFC chip${scheme ? ` (${scheme})` : ''}. Check the details, add the 3-digit CVV and tap Add card.`,
      )
    } else if (result.paymentCard) {
      // The chip answered but keeps the PAN protected: the card can still be
      // added once the number is supplied, so seed the nickname with the scheme
      // and leave the number field ready for typing or a camera scan.
      if (scheme && !nickname.trim()) setNickname(scheme)
      setNumber('')
      setErrors((prev) => {
        const next = { ...prev }
        delete next.number
        return next
      })
      setNfcNote(
        `${scheme ? scheme + ' ' : ''}card confirmed over NFC, but the bank keeps the number protected. ` +
          'Type it in (or scan the front with the camera) and tap Add card to finish.',
      )
    } else if (result.message) {
      setNfcNote(result.message)
    } else {
      setNfcNote('The tag answered, but did not contain card details.')
    }
  }

  const fillDemo = () => {
    setNumber('4242 4242 4242 4242')
    setExpiry('08/29')
    setCvv('123')
    setHolder(holder || 'Alex Morgan')
    setNickname(nickname || 'Everyday')
    setErrors({})
  }

  return (
    <Sheet title="Add a card" onClose={onClose}>
      <form className="form" onSubmit={submit} noValidate>
        <div className="field">
          {reading ? (
            <div className="nfc-read" role="status" aria-live="polite">
              <div className="nfc-read-rings" aria-hidden="true">
                <span className="ring" />
                <span className="ring ring-2" />
                <span className="ring ring-3" />
                <span className="nfc-read-core">
                  <ContactlessIcon size={28} />
                </span>
              </div>
              <p className="nfc-read-title">Hold the card against the back of your phone</p>
              <p className="hint">Keep it still while the chip is read — this takes a few seconds.</p>
              <button className="secondary-btn" type="button" onClick={() => void cancelNfcCardRead()}>
                Cancel
              </button>
            </div>
          ) : (
            <div className="card-input-actions">
              {nfc && (!nfc.supported || !nfc.enabled) && (
                <span className="hint" style={{ color: '#fca5a5' }}>
                  {nfc.supported
                    ? 'NFC is switched off — turn it on in phone settings, then try again.'
                    : 'This phone reports no NFC reader. Use the camera or type the card.'}
                </span>
              )}
              <button
                className="secondary-btn"
                type="button"
                onClick={() => void scan()}
                disabled={scanning}
              >
                {scanning ? 'Scanning…' : 'Scan card with camera'}
              </button>
              <button
                className="secondary-btn"
                type="button"
                onClick={() => void readNfc()}
                disabled={Boolean(nfc && (!nfc.supported || !nfc.enabled))}
              >
                <ContactlessIcon size={16} /> Read card with NFC
              </button>
              <label className="nfc-debug-toggle">
                <input
                  type="checkbox"
                  checked={debug}
                  onChange={(event) => setDebug(event.target.checked)}
                />
                <span>Log raw APDUs (debug)</span>
              </label>
              {(nfcNote || scanNote) && <span className="hint">{nfcNote || scanNote}</span>}
              {transcript && transcript.length > 0 && (
                <details className="nfc-transcript" open>
                  <summary>Raw APDU log ({transcriptSummary(transcript)})</summary>
                  <div className="nfc-transcript-actions">
                    <button
                      type="button"
                      className="text-btn"
                      onClick={() => {
                        void navigator.clipboard?.writeText(transcript.join('\n\n'))
                      }}
                    >
                      Copy log
                    </button>
                  </div>
                  <pre>{transcript.join('\n\n')}</pre>
                </details>
              )}
            </div>
          )}
        </div>

        <div className="field">
          <label className="label" htmlFor="card-number">
            Card number
          </label>
          <div className="input-row">
            <input
              id="card-number"
              className="input input-mono"
              inputMode="numeric"
              autoComplete="cc-number"
              placeholder="1234 5678 9012 3456"
              value={groupNumber(digits)}
              onChange={(event) => setNumber(digitsOnly(event.target.value).slice(0, 19))}
              aria-invalid={Boolean(errors.number)}
            />
            {digits.length > 1 && (
              <span className="input-brand">
                <BrandMark number={digits} size="sm" />
              </span>
            )}
          </div>
          {errors.number ? (
            <span className="error">{errors.number}</span>
          ) : digits.length >= 12 && !luhnValid(digits) ? (
            <span className="hint">
              Saved as entered — this number does not match the usual checksum, which is fine for some
              local card schemes.
            </span>
          ) : (
            <span className="hint">
              {brand === 'card'
                ? 'Any card from any country — Visa, Mastercard, Amex, UnionPay, JCB, Mir, RuPay, Elo, Maestro…'
                : brandName[brand]}
            </span>
          )}
        </div>

        {digits.length >= 4 && (
          <div className="field">
            <span className="label">Detected card</span>
            <div className="detect-panel">
              <div className="detail-row">
                <span className="detail-key">Card type</span>
                <span className="detail-val">
                  {brand === 'card' ? 'Card' : brandName[brand]} · {FUNDING_LABEL[funding]}
                </span>
              </div>
              <div className="detail-row">
                <span className="detail-key">Bank</span>
                <input
                  className="detect-row-input"
                  value={bank}
                  placeholder={guess.bank ? '' : 'Not recognised — type it in'}
                  maxLength={40}
                  aria-label="Bank"
                  onChange={(event) => {
                    setBank(event.target.value)
                    setBankTouched(true)
                  }}
                />
              </div>
              <div className="detail-row">
                <span className="detail-key">Country</span>
                <span className="detail-val">{guess.country ?? 'Unknown'}</span>
              </div>
              <div className="detail-row">
                <span className="detail-key">Currency</span>
                <select
                  className="detect-row-input"
                  value={currencyCode}
                  aria-label="Card currency"
                  onChange={(event) => {
                    setCurrencyCode(event.target.value)
                    setCurrencyTouched(true)
                  }}
                >
                  {CURRENCIES.map((item) => (
                    <option key={item.code} value={item.code}>
                      {item.code} · {item.name}
                    </option>
                  ))}
                </select>
              </div>
              <div className="detail-row">
                <span className="detail-key">Funding</span>
                <select
                  className="detect-row-input"
                  value={funding}
                  aria-label="Card funding type"
                  onChange={(event) => {
                    setFunding(event.target.value as Funding)
                    setFundingTouched(true)
                  }}
                >
                  {(['credit', 'debit', 'prepaid'] as Funding[]).map((item) => (
                    <option key={item} value={item}>
                      {FUNDING_LABEL[item]}
                    </option>
                  ))}
                </select>
              </div>
            </div>
            <span className="hint">
              Detected from the card's first digits ({currencyInfo(currencyCode).code}). Change
              anything that is wrong before adding the card.
            </span>
          </div>
        )}

        <div className="field-row">
          <div className="field">
            <label className="label" htmlFor="card-expiry">
              Expires
            </label>
            <input
              id="card-expiry"
              className="input input-mono"
              inputMode="numeric"
              autoComplete="cc-exp"
              placeholder="MM/YY"
              value={expiry}
              onChange={(event) => setExpiry(formatExpiryInput(event.target.value))}
              aria-invalid={Boolean(errors.expiry)}
            />
            {errors.expiry && <span className="error">{errors.expiry}</span>}
          </div>
          <div className="field">
            <label className="label" htmlFor="card-cvv">
              CVV
            </label>
            <input
              id="card-cvv"
              className="input input-mono"
              inputMode="numeric"
              autoComplete="cc-csc"
              placeholder="123"
              value={cvv}
              onChange={(event) => setCvv(digitsOnly(event.target.value).slice(0, 4))}
              aria-invalid={Boolean(errors.cvv)}
            />
            {errors.cvv && <span className="error">{errors.cvv}</span>}
          </div>
          <div className="field">
            <label className="label" htmlFor="card-due">
              Bill due day (optional)
            </label>
            <input
              id="card-due"
              className="input input-mono"
              inputMode="numeric"
              placeholder="15"
              value={dueDay}
              onChange={(event) => setDueDay(digitsOnly(event.target.value).slice(0, 2))}
              aria-invalid={Boolean(errors.dueDay)}
            />
            {errors.dueDay && <span className="error">{errors.dueDay}</span>}
          </div>
        </div>

        <div className="field">
          <label className="label" htmlFor="card-holder">
            Name on card
          </label>
          <input
            id="card-holder"
            className="input"
            autoComplete="cc-name"
            placeholder="Alex Morgan"
            value={holder}
            onChange={(event) => setHolder(event.target.value)}
            aria-invalid={Boolean(errors.holder)}
          />
          {errors.holder && <span className="error">{errors.holder}</span>}
        </div>

        <div className="field">
          <label className="label" htmlFor="card-nickname">
            Nickname <span className="label-optional">optional</span>
          </label>
          <input
            id="card-nickname"
            className="input"
            placeholder="Everyday, Travel, Work…"
            value={nickname}
            onChange={(event) => setNickname(event.target.value)}
            maxLength={24}
          />
        </div>

        <div className="field">
          <span className="label">Card color</span>
          <ThemePicker value={theme} onChange={setTheme} />
        </div>

        <button className="primary-btn" type="submit">
          Add card
        </button>
        <button className="text-btn" type="button" onClick={fillDemo}>
          Use a test card number
        </button>
        <p className="fine-print">
          Cards from any country and any currency are accepted. Card numbers and CVVs are encrypted
          on this device with a key in Android Keystore. This demo does not connect to a bank and
          never sends card details anywhere. Saved cards are for display only and cannot be used for
          contactless payments from this app.
        </p>
      </form>
    </Sheet>
  )
}
