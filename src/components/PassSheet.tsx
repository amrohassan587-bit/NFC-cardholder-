import { useEffect } from 'react'
import { expiryExpired, expirySoon, themeOf } from '../lib/cards'
import { useBackButton } from '../lib/native'
import type { Pass } from '../lib/types'
import { Barcode } from './Barcode'
import { CopyIcon, TrashIcon } from './Icons'
import { useToast } from './Toast'

interface Props {
  pass: Pass
  currencyCode: string
  onClose: () => void
  onRemove: () => void
}

const kindLabel: Record<Pass['kind'], string> = {
  loyalty: 'Loyalty pass',
  ticket: 'Ticket',
  gift: 'Gift card',
}

export function PassSheet({ pass, onClose, onRemove }: Props) {
  const toast = useToast()
  const theme = themeOf(pass.theme)

  useBackButton(onClose)

  useEffect(() => {
    let lock: any = null
    const request = async () => {
      try {
        if ('wakeLock' in navigator) {
          lock = await (navigator as any).wakeLock.request('screen')
        }
      } catch {
        /* wake lock unsupported or denied */
      }
    }
    request()
    const onVis = () => {
      if (document.visibilityState === 'visible') request()
    }
    document.addEventListener('visibilitychange', onVis)
    return () => {
      document.removeEventListener('visibilitychange', onVis)
      try {
        lock?.release?.()
      } catch {
        /* ignore */
      }
    }
  }, [])

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose()
    }
    document.addEventListener('keydown', onKey)
    // Lock the wallet behind the pass, the way the other sheets do. Without
    // this the page keeps its scrollbar and the sheet is 15px off-centre.
    const previous = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => {
      document.removeEventListener('keydown', onKey)
      document.body.style.overflow = previous
    }
  }, [onClose])

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(pass.code)
      toast('Pass number copied')
    } catch {
      toast('Copy is blocked by this browser')
    }
  }

  const writeTag = async () => {
    if (!('NDEFWriter' in window)) {
      toast('NFC writing not supported in this browser')
      return
    }
    try {
      const writer = new (window as any).NDEFWriter()
      await writer.write({ records: [{ recordType: 'text', data: pass.code }] })
      toast('Hold an NFC tag to your phone to write')
    } catch {
      toast('Could not start NFC write')
    }
  }

  return (
    <div className="sheet-backdrop" role="presentation" onMouseDown={onClose}>
      <div
        className="pass-sheet"
        role="dialog"
        aria-modal="true"
        aria-label={pass.title}
        onMouseDown={(event) => event.stopPropagation()}
      >
        <div className="pass-sheet-head" style={{ background: theme.bg, color: theme.fg }}>
          <div>
            <span className="pass-kind">{kindLabel[pass.kind]}</span>
            <h2 className="pass-title-lg">{pass.title}</h2>
            <p className="pass-subtitle">{pass.subtitle}</p>
          </div>
          <button className="icon-btn pass-close" type="button" onClick={onClose} aria-label="Close">
            ✕
          </button>
        </div>

        <div className="pass-sheet-body">
          <div className="barcode-panel">
            <Barcode code={pass.code} height={84} />
            <span className="barcode-code">{pass.code}</span>
            <span className="barcode-hint">Show this at the counter</span>
          </div>

          {typeof pass.balance === 'number' && (
            <p className="pass-balance">Balance: {pass.balance}</p>
          )}

          {pass.nfcUid && (
            <p className="pass-tag">
              NFC tag · {pass.nfcTech ? `${pass.nfcTech} · ` : ''}
              {pass.nfcUid}
            </p>
          )}

          {pass.expiry && (
            <p className={`pass-expiry${expiryExpired(pass.expiry) ? ' expired' : expirySoon(pass.expiry) ? ' soon' : ''}`}>
              {expiryExpired(pass.expiry)
                ? `Expired ${pass.expiry}`
                : expirySoon(pass.expiry)
                  ? `Expires soon · ${pass.expiry}`
                  : `Valid until ${pass.expiry}`}
            </p>
          )}

          <div className="pass-sheet-actions">
            <button className="secondary-btn" type="button" onClick={copy}>
              <CopyIcon size={18} /> Copy number
            </button>
            <button className="secondary-btn" type="button" onClick={writeTag}>
              Write to NFC tag
            </button>
            <button
              className="secondary-btn danger-text"
              type="button"
              onClick={() => {
                onRemove()
                onClose()
              }}
            >
              <TrashIcon size={18} /> Remove pass
            </button>
          </div>
        </div>
      </div>
    </div>
  )
}
