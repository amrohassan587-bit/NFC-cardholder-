import { useState, useEffect } from 'react'
import { initials } from '../lib/ui'
import { nfcAvailable } from '../lib/nfc'
import type { WalletState } from '../lib/types'
import { LockIcon, MoonIcon, NfcIcon, PlusIcon, SunIcon } from '../components/Icons'
import { useToast } from '../components/Toast'

interface Props {
  state: WalletState
  onChangeName: (name: string) => void
  onTheme: (theme: 'dark' | 'light') => void
  onRequireUnlock: (value: boolean) => void
  onSetMonthlyBudget: (value: number | null) => void
  onReset: () => void
  onAddCard: () => void
  onImportWallet: (state: WalletState) => void
}

export function SettingsScreen({
  state,
  onChangeName,
  onTheme,
  onRequireUnlock,
  onSetMonthlyBudget,
  onReset,
  onAddCard,
  onImportWallet,
}: Props) {
  const [confirmReset, setConfirmReset] = useState(false)
  const toast = useToast()
  const [supported, setSupported] = useState(false)
  useEffect(() => {
    let cancelled = false
    nfcAvailable().then((value) => {
      if (!cancelled) setSupported(value)
    })
    return () => {
      cancelled = true
    }
  }, [])

  return (
    <div className="screen">
      <header className="topbar">
        <div>
          <p className="eyebrow">Account</p>
          <h1 className="page-title">Settings</h1>
        </div>
      </header>

      <div className="profile">
        <span className="avatar-lg">{initials(state.owner) || 'W'}</span>
        <div className="profile-fields">
          <label className="label" htmlFor="owner-name">
            Name on wallet
          </label>
          <input
            id="owner-name"
            className="name-input"
            value={state.owner}
            maxLength={40}
            onChange={(event) => onChangeName(event.target.value)}
            onBlur={() => toast('Profile saved')}
          />
          <span className="row-sub">
            {state.cards.length} {state.cards.length === 1 ? 'card' : 'cards'} · {state.passes.length}{' '}
            {state.passes.length === 1 ? 'pass' : 'passes'}
          </span>
        </div>
      </div>

      <h2 className="panel-title">Appearance</h2>
      <div className="panel">
        <div className="panel-row">
          <div>
            <p className="row-label">Theme</p>
            <p className="row-sub">Match the wallet to your phone.</p>
          </div>
          <div className="theme-toggle">
            <button
              type="button"
              className={`theme-btn${state.theme === 'dark' ? ' active' : ''}`}
              aria-pressed={state.theme === 'dark'}
              onClick={() => onTheme('dark')}
            >
              <MoonIcon size={16} /> Dark
            </button>
            <button
              type="button"
              className={`theme-btn${state.theme === 'light' ? ' active' : ''}`}
              aria-pressed={state.theme === 'light'}
              onClick={() => onTheme('light')}
            >
              <SunIcon size={16} /> Light
            </button>
          </div>
        </div>
      </div>

      <h2 className="panel-title">Security</h2>
      <div className="panel">
        <div className="panel-row">
          <div className="row-lead">
            <LockIcon size={20} />
            <div>
              <p className="row-label">Ask before paying</p>
              <p className="row-sub">Require a fingerprint, face or device PIN before every tap payment.</p>
            </div>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={state.requireUnlock}
            aria-label="Ask before paying"
            className={`switch${state.requireUnlock ? ' on' : ''}`}
            onClick={() => onRequireUnlock(!state.requireUnlock)}
          >
            <span className="knob" />
          </button>
        </div>
        <div className="panel-row">
          <div className="row-lead">
            <NfcIcon size={20} />
            <div>
              <p className="row-label">NFC payments</p>
              <p className="row-sub">
                {supported
                  ? 'NFC is available — hold your phone to a terminal.'
                  : 'NFC is not available on this device. Tap simulation is on.'}
              </p>
            </div>
          </div>
          <span className={`status-dot${supported ? ' ok' : ''}`} />
        </div>
      </div>

      <h2 className="panel-title">Backup</h2>
      <div className="panel">
        <div className="panel-row">
          <div>
            <p className="row-label">Export wallet</p>
            <p className="row-sub">Download a JSON backup of cards, passes and activity.</p>
          </div>
          <button
            className="pill-btn"
            type="button"
            onClick={() => {
              const blob = new Blob([JSON.stringify(state, null, 2)], { type: 'application/json' })
              const url = URL.createObjectURL(blob)
              const a = document.createElement('a')
              a.href = url
              a.download = `nfc-cardholder-backup-${new Date().toISOString().slice(0, 10)}.json`
              document.body.appendChild(a)
              a.click()
              document.body.removeChild(a)
              URL.revokeObjectURL(url)
              toast('Backup downloaded')
            }}
          >
            Export
          </button>
        </div>
        <div className="panel-row">
          <div>
            <p className="row-label">Export activity (CSV)</p>
            <p className="row-sub">Download all payments as a spreadsheet.</p>
          </div>
          <button
            className="pill-btn"
            type="button"
            onClick={() => {
              const rows = [
                ['Date', 'Merchant', 'Category', 'Method', 'Amount', 'Card', 'Note'],
                ...state.transactions.map((t) => {
                  const card = state.cards.find((c) => c.id === t.cardId)
                  return [
                    new Date(t.date).toISOString(),
                    t.merchant,
                    t.category,
                    t.method,
                    t.amount.toFixed(2),
                    card ? `${card.nickname} ••${card.number.slice(-4)}` : 'Removed card',
                    t.note ?? '',
                  ]
                }),
              ]
              const csv = rows.map((r) => r.map((v) => `"${String(v).replace(/"/g, '""')}"`).join(',')).join('\n')
              const blob = new Blob([csv], { type: 'text/csv' })
              const url = URL.createObjectURL(blob)
              const a = document.createElement('a')
              a.href = url
              a.download = `nfc-cardholder-activity-${new Date().toISOString().slice(0, 10)}.csv`
              document.body.appendChild(a)
              a.click()
              document.body.removeChild(a)
              URL.revokeObjectURL(url)
              toast('Activity exported')
            }}
          >
            Export CSV
          </button>
        </div>
        <div className="panel-row">
          <div>
            <p className="row-label">Import wallet</p>
            <p className="row-sub">Restore from a backup file (replaces current data).</p>
          </div>
          <label className="pill-btn" style={{ cursor: 'pointer' }}>
            Import
            <input
              type="file"
              accept="application/json"
              style={{ display: 'none' }}
              onChange={async (event) => {
                const file = event.target.files?.[0]
                if (!file) return
                try {
                  const text = await file.text()
                  const parsed = JSON.parse(text) as WalletState
                  if (!parsed || !Array.isArray(parsed.cards)) throw new Error('invalid')
                  onImportWallet(parsed)
                  toast('Wallet restored from backup')
                } catch {
                  toast('Could not read that backup file')
                } finally {
                  event.target.value = ''
                }
              }}
            />
          </label>
        </div>
      </div>

      <h2 className="panel-title">Budget</h2>
      <div className="panel">
        <div className="panel-row">
          <div>
            <p className="row-label">Monthly spending cap</p>
            <p className="row-sub">Get a warning on the Activity tab when you pass it.</p>
          </div>
          <input
            className="input input-mono budget-input"
            type="number"
            min="0"
            step="1"
            placeholder="No limit"
            value={state.monthlyBudget ?? ''}
            onChange={(event) => {
              const raw = event.target.value
              if (raw === '') {
                onSetMonthlyBudget(null)
                return
              }
              const n = Number(raw)
              if (Number.isFinite(n) && n >= 0) onSetMonthlyBudget(n)
            }}
          />
        </div>
      </div>

      <h2 className="panel-title">Wallet</h2>
      <div className="panel">
        <button className="panel-row panel-button" type="button" onClick={onAddCard}>
          <div className="row-lead">
            <PlusIcon size={20} />
            <div>
              <p className="row-label">Add another card</p>
              <p className="row-sub">Store cards on this device only.</p>
            </div>
          </div>
          <span className="chevron">›</span>
        </button>
        <div className="panel-row">
          <div>
            <p className="row-label">Data</p>
            <p className="row-sub">Cards, passes and payments live in this browser.</p>
          </div>
          {confirmReset ? (
            <div className="reset-confirm">
              <button className="secondary-btn secondary-sm" type="button" onClick={() => setConfirmReset(false)}>
                Cancel
              </button>
              <button
                className="danger-btn danger-sm"
                type="button"
                onClick={() => {
                  onReset()
                  setConfirmReset(false)
                  toast('Wallet restored to demo data')
                }}
              >
                Reset
              </button>
            </div>
          ) : (
            <button className="pill-btn" type="button" onClick={() => setConfirmReset(true)}>
              Reset
            </button>
          )}
        </div>
      </div>

      <div className="about">
        <span className="about-brand">NFC Cardholder</span>
        <p>
          A local-first demo wallet. No bank connection, no card network, and no data leaves this
          device. Real tap payments require the phone's secure element and a payments provider.
        </p>
      </div>
    </div>
  )
}
