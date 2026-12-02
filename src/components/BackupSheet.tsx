import { useState } from 'react'
import { MIN_PASSPHRASE, type BackupManifest } from '../lib/backup'
import { Sheet } from './Sheet'

interface BackupSheetProps {
  mode: 'export' | 'import'
  busy: boolean
  error: string | null
  fileName?: string
  manifest?: BackupManifest | null
  onClose: () => void
  onSubmit: (passphrase: string, merge: boolean) => void
}

export function BackupSheet({
  mode,
  busy,
  error,
  fileName,
  manifest,
  onClose,
  onSubmit,
}: BackupSheetProps) {
  const [passphrase, setPassphrase] = useState('')
  const [confirm, setConfirm] = useState('')
  const [merge, setMerge] = useState(false)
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
    onSubmit(passphrase, merge)
  }

  const shown = localError ?? error
  const exportedOn = manifest?.exportedAt
    ? new Date(manifest.exportedAt).toLocaleDateString(undefined, {
        day: 'numeric',
        month: 'short',
        year: 'numeric',
      })
    : null

  return (
    <Sheet title={mode === 'export' ? 'Encrypted backup' : 'Restore from backup'} onClose={onClose}>
      <form className="form" onSubmit={submit} noValidate>
        {mode === 'import' && manifest ? (
          <div className="backup-manifest">
            <p className="row-label">{fileName ?? 'Encrypted backup'}</p>
            <p className="row-sub">
              {manifest.cards} {manifest.cards === 1 ? 'card' : 'cards'} ·{' '}
              {manifest.transactions} {manifest.transactions === 1 ? 'payment' : 'payments'} ·{' '}
              {manifest.passes} {manifest.passes === 1 ? 'pass' : 'passes'}
              {exportedOn ? ` · exported ${exportedOn}` : ''}
            </p>
          </div>
        ) : (
          <p className="hint">
            {mode === 'export'
              ? 'Your cards, passes and activity are encrypted with AES-256-GCM using a key derived from this passphrase. The file is unreadable without it, so keep the passphrase somewhere safe — it cannot be recovered.'
              : `Enter the passphrase for ${fileName ?? 'this backup'}. The file is decrypted on this device; nothing is uploaded.`}
          </p>
        )}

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

        {mode === 'import' && (
          <label className="merge-toggle">
            <input type="checkbox" checked={merge} onChange={(event) => setMerge(event.target.checked)} />
            <span>
              Keep this wallet and add the backup's cards and payments to it (instead of
              replacing everything)
            </span>
          </label>
        )}

        {shown && <span className="error">{shown}</span>}

        <button className="primary-btn" type="submit" disabled={busy}>
          {busy ? 'Working…' : mode === 'export' ? 'Create backup' : 'Restore wallet'}
        </button>
        <p className="fine-print">
          {mode === 'export'
            ? 'Your fingerprint, face or PIN will be requested once so the full card numbers in the encrypted vault can be included.'
            : merge
              ? 'Cards already in this wallet are kept; new ones are added with their payments. The previous wallet is still available to undo.'
              : 'Restoring replaces the cards, passes and activity on this device. The previous wallet is saved so you can undo it.'}
        </p>
      </form>
    </Sheet>
  )
}
