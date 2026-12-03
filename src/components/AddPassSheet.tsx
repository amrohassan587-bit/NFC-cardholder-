import { useEffect, useState } from 'react'
import type { Pass, PassKind, ThemeKey } from '../lib/types'
import {
  cancelPassTagRead,
  passTagReadError,
  passTagReadSupported,
  passTagStatus,
  readPassTag,
  type PassTagRead,
} from '../lib/nfc'
import { Sheet } from './Sheet'
import { ThemePicker } from './CardFace'
import { ContactlessIcon } from './Icons'
import { formatExpiryInput } from '../lib/cards'

const KINDS: { key: PassKind; label: string }[] = [
  { key: 'loyalty', label: 'Loyalty' },
  { key: 'ticket', label: 'Ticket' },
  { key: 'gift', label: 'Gift card' },
]

interface AddPassSheetProps {
  onClose: () => void
  onSave: (pass: Omit<Pass, 'id' | 'createdAt'>) => void
}

function randomCode(): string {
  const letters = 'ABCDEFGHJKLMNPQRSTUVWXYZ'
  const block = (length: number) =>
    Array.from({ length }, () =>
      Math.random() > 0.45 ? letters[Math.floor(Math.random() * letters.length)] : Math.floor(Math.random() * 10),
    ).join('')
  return `${block(2)}-${block(4)}-${block(4)}`
}

export function AddPassSheet({ onClose, onSave }: AddPassSheetProps) {
  const [title, setTitle] = useState('')
  const [subtitle, setSubtitle] = useState('')
  const [code, setCode] = useState(randomCode)
  const [expiry, setExpiry] = useState('')
  const [kind, setKind] = useState<PassKind>('loyalty')
  const [theme, setTheme] = useState<ThemeKey>('mint')
  const [error, setError] = useState('')
  const [reading, setReading] = useState(false)
  const [note, setNote] = useState<string | null>(null)
  const [tag, setTag] = useState<PassTagRead | null>(null)
  const [nfc, setNfc] = useState<{ supported: boolean; enabled: boolean } | null>(null)

  // Never leave Android reader mode on when the sheet closes mid-read.
  useEffect(() => () => { void cancelPassTagRead() }, [])

  // Surface the device's NFC state so a disabled/missing adapter is obvious.
  useEffect(() => {
    if (!passTagReadSupported()) return
    void passTagStatus().then(setNfc)
  }, [])

  const submit = (event: React.FormEvent) => {
    event.preventDefault()
    if (!title.trim()) {
      setError('Give the pass a name')
      return
    }
    onSave({
      kind,
      title: title.trim(),
      subtitle: subtitle.trim() || KINDS.find((item) => item.key === kind)?.label || 'Pass',
      code: code.trim().toUpperCase() || randomCode(),
      theme,
      expiry: expiry.trim() || undefined,
      nfcUid: tag?.uid,
      nfcTech: tag?.tech,
    })
    onClose()
  }

  // NFC read: take the pass number from the tag, or fall back to its serial.
  const readNfc = async () => {
    setNote(null)
    if (!passTagReadSupported()) {
      setNote('Reading a pass tag over NFC works in the Android app — type the number in here instead.')
      return
    }
    setReading(true)
    const result = await readPassTag()
    setReading(false)
    if (!result.ok) {
      const message = passTagReadError(result.error)
      if (message) setNote(message)
      return
    }

    setTag(result)
    const value = (result.text ?? result.uid ?? '').trim()
    if (value) setCode(value.replace(/\s+/g, ' ').toUpperCase().slice(0, 24))
    setNote(
      result.text
        ? 'Read the number stored on this tag. Check it, then give the pass a name.'
        : `Found the tag${result.tech ? ` (${result.tech})` : ''}. Its serial number is used as the barcode — change it if the pass has its own number.`,
    )
  }

  return (
    <Sheet title="Add a pass" onClose={onClose}>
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
              <p className="nfc-read-title">Hold the pass against the back of your phone</p>
              <p className="hint">Keep it still while the tag is read — this takes a second.</p>
              <button className="secondary-btn" type="button" onClick={() => void cancelPassTagRead()}>
                Cancel
              </button>
            </div>
          ) : (
            <div className="card-input-actions">
              {nfc && (!nfc.supported || !nfc.enabled) && (
                <span className="hint" style={{ color: '#fca5a5' }}>
                  {nfc.supported
                    ? 'NFC is switched off — turn it on in phone settings, then try again.'
                    : 'This phone reports no NFC reader — type the pass number instead.'}
                </span>
              )}
              <button
                className="secondary-btn"
                type="button"
                onClick={() => void readNfc()}
                disabled={Boolean(nfc && (!nfc.supported || !nfc.enabled))}
              >
                <ContactlessIcon size={16} /> Read pass with NFC
              </button>
              {note && <span className="hint">{note}</span>}
            </div>
          )}
        </div>

        <div className="field">
          <span className="label">Type</span>
          <div className="segmented" role="tablist" aria-label="Pass type">
            {KINDS.map((item) => (
              <button
                key={item.key}
                type="button"
                role="tab"
                aria-selected={kind === item.key}
                className={`seg-btn${kind === item.key ? ' active' : ''}`}
                onClick={() => setKind(item.key)}
              >
                {item.label}
              </button>
            ))}
          </div>
        </div>

        {tag && (
          <div className="field">
            <span className="label">Detected tag</span>
            <div className="detect-panel">
              <div className="detail-row">
                <span className="detail-key">Tag ID</span>
                <span className="detail-val detect-tag-value">{tag.uid || 'No serial number'}</span>
              </div>
              <div className="detail-row">
                <span className="detail-key">Tag type</span>
                <span className="detail-val">{tag.tech ?? 'NFC tag'}</span>
              </div>
              <div className="detail-row">
                <span className="detail-key">Stored data</span>
                <span className="detail-val detect-tag-value">{tag.text ?? 'None'}</span>
              </div>
            </div>
            <span className="hint">Saved with the pass so you can tell which tag it belongs to.</span>
          </div>
        )}

        <div className="field">
          <label className="label" htmlFor="pass-title">
            Name
          </label>
          <input
            id="pass-title"
            className="input"
            placeholder="Bean Club"
            value={title}
            onChange={(event) => {
              setTitle(event.target.value)
              setError('')
            }}
            maxLength={32}
            aria-invalid={Boolean(error)}
          />
          {error && <span className="error">{error}</span>}
        </div>

        <div className="field">
          <label className="label" htmlFor="pass-subtitle">
            Details <span className="label-optional">optional</span>
          </label>
          <input
            id="pass-subtitle"
            className="input"
            placeholder="Gold member · 340 points"
            value={subtitle}
            onChange={(event) => setSubtitle(event.target.value)}
            maxLength={48}
          />
        </div>

        <div className="field">
          <label className="label" htmlFor="pass-code">
            Barcode number
          </label>
          <input
            id="pass-code"
            className="input input-mono"
            value={code}
            onChange={(event) => setCode(event.target.value.toUpperCase())}
            maxLength={24}
          />
          <span className="hint">Scanned at the counter — edit if your pass has its own number.</span>
        </div>

        <div className="field">
          <label className="label" htmlFor="pass-expiry">
            Expires <span className="label-optional">optional</span>
          </label>
          <input
            id="pass-expiry"
            className="input input-mono"
            placeholder="MM/YY"
            value={expiry}
            onChange={(event) => setExpiry(formatExpiryInput(event.target.value))}
            maxLength={5}
          />
        </div>

        {/* Stays pinned to the bottom of the sheet so the colour and the save
            button remain reachable while the on-screen keyboard is open. */}
        <div className="form-footer">
          <div className="field">
            <span className="label">Color</span>
            <ThemePicker value={theme} onChange={setTheme} />
          </div>

          <button className="primary-btn" type="submit">
            Add pass
          </button>
        </div>
      </form>
    </Sheet>
  )
}
