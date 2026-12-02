import { useState } from 'react'
import { MIN_PASSPHRASE } from '../lib/backup'
import { Sheet } from './Sheet'

interface BackupSheetProps {
  mode: 'export' | 'import'
  busy: boolean
  error: string | null
  fileName?: string
  onClose: () => void
  onSubmit: (passphrase: string) => void
}

export function BackupSheet({ mode, busy, error, fileName, onClose, onSubmit }: BackupSheetProps) {
  const [passphrase, setPassphrase] = useState('')
  const [confirm, setConfirm] = useState('')
  const [localError, setLocalError] = useState<string | null>(null)

  const submit = (event: React.FormEvent) => {
    event.preventDefault()
    if (mode === 'export') {
      if (passphrase.length < MIN_PASSPHRASE) {
        setLocalError(`Use at least ${MIN_PASSPHRASE} characters.`)
        return
      }
      if (passphrase !== confirm) {
        setLocalError('The two passphrases do not match.')
        return
      }
    } else if (passphrase.length === 0) {
      setLocalError('Enter the passphrase you used for this backup.')
      return
    }
    setLocalError(null)
    onSubmit(passphrase)
  }

  const shown = localError ?? error

  return (
    <Sheet title={mode === 'export' ? 'Encrypted backup' : 'Restore from backup'} onClose={onClose}>
      <form className="form" onSubmit={submit} noValidate>
        <p className="hint">
          {mode === 'export'
            ? 'Your cards, passes and activity are encrypted with AES-256-GCM using a key derived from this passphrase. The file is unreadable without it, so keep the passphrase somewhere safe — it cannot be recovered.'
            : `Enter the passphrase for ${fileName ?? 'this backup'}. The file is decrypted on this device; nothing is uploaded.`}
        </p>

        <div className="field">
          <label className="label" htmlFor="backup-passphrase">
            Passphrase
          </label>
          <input
            id="backup-passphrase"
            className="input"
            type="password"
            autoComplete={mode === 'export' ? 'new-password' : 'current-password'}
            placeholder={mode === 'export' ? `At least ${MIN_PASSPHRASE} characters` : 'Your backup passphrase'}
            value={passphrase}
            onChange={(event) => setPassphrase(event.target.value)}
            autoFocus
          />
        </div>

        {mode === 'export' && (
          <div className="field">
            <label className="label" htmlFor="backup-confirm">
              Repeat passphrase
            </label>
            <input
              id="backup-confirm"
              className="input"
              type="password"
              autoComplete="new-password"
              placeholder="Type it again"
              value={confirm}
              onChange={(event) => setConfirm(event.target.value)}
            />
          </div>
        )}

        {shown && <span className="error">{shown}</span>}

        <button className="primary-btn" type="submit" disabled={busy}>
          {busy ? 'Working…' : mode === 'export' ? 'Create backup' : 'Restore wallet'}
        </button>
        <p className="fine-print">
          {mode === 'export'
            ? 'Your fingerprint, face or PIN will be requested once so the full card numbers in the encrypted vault can be included.'
            : 'Restoring replaces the cards, passes and activity on this device with the ones in the backup.'}
        </p>
      </form>
    </Sheet>
  )
}
