import { useState } from 'react'
import type { Pass, PassKind, ThemeKey } from '../lib/types'
import { Sheet } from './Sheet'
import { ThemePicker } from './CardFace'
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
    })
    onClose()
  }

  return (
    <Sheet title="Add a pass" onClose={onClose}>
      <form className="form" onSubmit={submit} noValidate>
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

        <div className="field">
          <span className="label">Color</span>
          <ThemePicker value={theme} onChange={setTheme} />
        </div>

        <button className="primary-btn" type="submit">
          Add pass
        </button>
      </form>
    </Sheet>
  )
}
