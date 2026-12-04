import { useState, useEffect, useMemo } from 'react'
import { initials } from '../lib/ui'
import { getNfcState, openNfcSettings, type NfcState } from '../lib/nfc'
import {
  getHceDemoStatus,
  setHceDemoEnabled,
  HCE_DEMO_AID,
  HCE_DEMO_REPLY,
  HCE_DEMO_SELECT,
  type HceDemoStatus,
} from '../lib/hceDemo'
import { currencyInfo, searchCurrencies } from '../lib/currencies'
import {
  BackupError,
  decryptBackup,
  encryptBackup,
  looksEncrypted,
  pickBackupFile,
  readManifest,
  saveBackupFile,
  type BackupManifest,
} from '../lib/backup'
import { requestNotificationPermission } from '../lib/notifications'
import {
  fetchPaymobStatus,
  normalizeBackendUrl,
  openCheckoutUrl,
  parseAmountEgp,
  registerAccount,
  signIn,
  signOut,
  startPaymobCheckout,
} from '../lib/paymob'
import { parseStatement, type ImportedTransaction } from '../lib/statement'
import type { WalletState } from '../lib/types'
import type { Category } from '../lib/types'
import { LockIcon, MoonIcon, NfcIcon, PlusIcon, SunIcon } from '../components/Icons'
import { useToast } from '../components/Toast'
import { NfcDiagnostics } from '../components/NfcDiagnostics'
import { BackupSheet } from '../components/BackupSheet'

interface Props {
  state: WalletState
  onChangeName: (name: string) => void
  onTheme: (theme: 'dark' | 'light') => void
  onRequireUnlock: (value: boolean) => void
  onSetAppLock: (value: boolean) => void
  onSetMonthlyBudget: (value: number | null) => void
  onSetCategoryBudget: (category: Category, limit: number | null) => void
  onSetPrivacyMode: (value: boolean) => void
  onSetAutoLockMinutes: (value: number) => void
  onSetTravelMode: (value: boolean) => void
  onSetPaymobBackendUrl: (value: string) => void
  onSetPaymobSessionToken: (value: string) => void
  onSetPaymobAccountEmail: (value: string) => void
  onSetPaymobAmount: (value: string) => void
  onSetPaymobReference: (value: string) => void
  onSetCurrency: (value: string) => void
  vaultLocked: boolean
  vaultSealed: boolean
  onLockVault: () => void
  onSealVault: () => Promise<boolean>
  onReset: () => void
  onWipe: () => void
  onAddCard: () => void
  onCreateBackup: () => Promise<WalletState | null>
  onRestoreWallet: (state: WalletState, options?: { merge?: boolean }) => Promise<boolean>
  canUndoRestore: boolean
  onUndoRestore: () => void
  storageError: string | null
  onImportStatement: (items: ImportedTransaction[], cardId: string) => { added: number; duplicates: number }
  onClearNotifications: () => void
  onMarkNotificationRead: (id: string) => void
}

export function SettingsScreen({
  state,
  onChangeName,
  onTheme,
  onRequireUnlock,
  onSetAppLock,
  onSetMonthlyBudget,
  onSetCategoryBudget,
  onSetPrivacyMode,
  onSetAutoLockMinutes,
  onSetTravelMode,
  onSetPaymobBackendUrl,
  onSetPaymobSessionToken,
  onSetPaymobAccountEmail,
  onSetPaymobAmount,
  onSetPaymobReference,
  onSetCurrency,
  vaultLocked,
  vaultSealed,
  onLockVault,
  onSealVault,
  onReset,
  onWipe,
  onAddCard,
  onCreateBackup,
  onRestoreWallet,
  canUndoRestore,
  onUndoRestore,
  storageError,
  onImportStatement,
  onClearNotifications,
  onMarkNotificationRead,
}: Props) {
  const [confirmReset, setConfirmReset] = useState(false)
  const [confirmWipe, setConfirmWipe] = useState(false)
  const [showNfcDiag, setShowNfcDiag] = useState(false)
  const [hce, setHce] = useState<HceDemoStatus | null>(null)
  const [paymobStatus, setPaymobStatus] = useState<string | null>(null)
  const [paymobEmail, setPaymobEmail] = useState(state.paymobAccountEmail)
  const [paymobPassword, setPaymobPassword] = useState('')
  const [paymobAuthBusy, setPaymobAuthBusy] = useState(false)
  // The password is deliberately component state only: it is never written to
  // the wallet state or local storage.
  const toast = useToast()
  useEffect(() => {
    let cancelled = false
    const refresh = () => {
      getHceDemoStatus().then((value) => {
        if (!cancelled) setHce(value)
      })
    }
    refresh()
    // The native side turns emulation off in the background and restores it on
    // return, so re-read the real state when the app becomes visible again.
    document.addEventListener('visibilitychange', refresh)
    return () => {
      cancelled = true
      document.removeEventListener('visibilitychange', refresh)
    }
  }, [])
  const paymobSettings = {
    backendUrl: state.paymobBackendUrl,
    sessionToken: state.paymobSessionToken,
    amount: state.paymobAmount,
  }
  const submitPaymobAuth = async (mode: 'signin' | 'signup') => {
    setPaymobAuthBusy(true)
    try {
      const result =
        mode === 'signin'
          ? await signIn(state.paymobBackendUrl, paymobEmail, paymobPassword)
          : await registerAccount(state.paymobBackendUrl, paymobEmail, paymobPassword)
      if (!result.ok || !result.token || !result.account) {
        toast(result.error ?? (mode === 'signin' ? 'Could not sign in' : 'Could not create the account'))
        return
      }
      onSetPaymobSessionToken(result.token)
      onSetPaymobAccountEmail(result.account.email)
      setPaymobEmail(result.account.email)
      setPaymobPassword('')
      toast(mode === 'signin' ? `Signed in as ${result.account.email}` : 'Account created')
    } finally {
      setPaymobAuthBusy(false)
    }
  }
  const doPaymobSignOut = async () => {
    await signOut(state.paymobBackendUrl, state.paymobSessionToken)
    onSetPaymobSessionToken('')
    onSetPaymobAccountEmail('')
    onSetPaymobReference('')
    setPaymobPassword('')
    setPaymobStatus(null)
    toast('Signed out')
  }
  const startCheckout = async () => {
    setPaymobStatus(null)
    const result = await startPaymobCheckout(paymobSettings)
    if (!result.ok || !result.checkoutUrl || !result.reference) {
      toast(result.error ?? 'Could not start the Paymob checkout')
      return
    }
    onSetPaymobReference(result.reference)
    const opened = await openCheckoutUrl(result.checkoutUrl)
    toast(opened.ok ? 'Paymob checkout opened' : opened.error ?? 'Could not open the Paymob checkout')
  }
  const checkPayment = async () => {
    const result = await fetchPaymobStatus(paymobSettings, state.paymobReference)
    if (!result.ok || !result.status) {
      toast(result.error ?? 'Could not read the payment status')
      return
    }
    const label =
      result.status === 'paid'
        ? 'Paid'
        : result.status === 'declined'
          ? 'Declined'
          : result.status === 'mismatch'
            ? 'Amount mismatch'
            : 'Waiting for Paymob'
    const amount =
      result.amountCents !== undefined
        ? ` · ${(result.amountCents / 100).toFixed(2)} ${result.currency ?? 'EGP'}`
        : ''
    setPaymobStatus(`${label}${amount}`)
    toast(`Payment: ${label.toLowerCase()}`)
  }
  const toggleHceDemo = async () => {
    if (!hce?.supported) return
    const next = await setHceDemoEnabled(!hce.enabled)
    setHce(next)
    toast(next.enabled ? 'Card emulation demo on' : 'Card emulation demo off')
  }
  const [nfcState, setNfcState] = useState<NfcState | 'checking'>('checking')
  useEffect(() => {
    let cancelled = false
    const check = () => {
      getNfcState().then((value) => {
        if (!cancelled) setNfcState(value)
      })
    }
    check()
    const onVisible = () => {
      if (document.visibilityState === 'visible') check()
    }
    document.addEventListener('visibilitychange', onVisible)
    return () => {
      cancelled = true
      document.removeEventListener('visibilitychange', onVisible)
    }
  }, [])

  const [catBudgetCat, setCatBudgetCat] = useState<Category>('groceries')
  const [catBudgetVal, setCatBudgetVal] = useState('')

  const [currencyQuery, setCurrencyQuery] = useState('')
  const currencyOptions = useMemo(() => {
    const list = searchCurrencies(currencyQuery)
    if (list.some((currency) => currency.code === state.currency)) return list
    return [currencyInfo(state.currency), ...list]
  }, [currencyQuery, state.currency])

  const [backupMode, setBackupMode] = useState<'export' | 'import' | null>(null)
  const [backupBusy, setBackupBusy] = useState(false)
  const [backupError, setBackupError] = useState<string | null>(null)
  const [backupFile, setBackupFile] = useState<{ text: string; name: string } | null>(null)
  const [backupManifest, setBackupManifest] = useState<BackupManifest | null>(null)

  const startRestore = async () => {
    setBackupError(null)
    const file = await pickBackupFile()
    if (!file) return
    if (!looksEncrypted(file.text)) {
      toast('That file is not a password-protected backup')
      return
    }
    setBackupFile(file)
    setBackupManifest(readManifest(file.text))
    setBackupMode('import')
  }

  const runBackup = async (passphrase: string, merge: boolean) => {
    setBackupBusy(true)
    setBackupError(null)
    try {
      if (backupMode === 'export') {
        const snapshot = await onCreateBackup()
        if (!snapshot) {
          setBackupError('Unlock was cancelled, so the backup was not created.')
          return
        }
        const text = await encryptBackup(snapshot, passphrase)
        const filename = `nfc-cardholder-backup-${new Date().toISOString().slice(0, 10)}.json`
        const saved = await saveBackupFile(filename, text)
        if (!saved) {
          setBackupError('The backup was not saved.')
          return
        }
        setBackupMode(null)
        toast('Encrypted backup saved')
      } else {
        if (!backupFile) return
        const payload = await decryptBackup(backupFile.text, passphrase)
        const ok = await onRestoreWallet(payload.wallet, { merge })
        if (!ok) {
          setBackupError('Restore was cancelled.')
          return
        }
        setBackupMode(null)
        setBackupFile(null)
        setBackupManifest(null)
        toast(merge ? 'Cards merged from encrypted backup' : 'Wallet restored from encrypted backup')
      }
    } catch (error) {
      setBackupError(
        error instanceof BackupError ? error.message : 'Something went wrong with that backup.',
      )
    } finally {
      setBackupBusy(false)
    }
  }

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

      {storageError && (
        <div className="storage-warning" role="alert">
          <strong>Storage problem</strong>
          <span>{storageError}</span>
        </div>
      )}

      <h2 className="panel-title">Appearance</h2>
      <div className="panel">
        <div className="panel-row">
          <div>
            <p className="row-label">Theme</p>
            <p className="row-sub">Match the wallet to your phone.</p>
          </div>
          <div className="theme-toggle">
            <button type="button" className={`theme-btn${state.theme === 'dark' ? ' active' : ''}`} aria-pressed={state.theme === 'dark'} onClick={() => onTheme('dark')}>
              <MoonIcon size={16} /> Dark
            </button>
            <button type="button" className={`theme-btn${state.theme === 'light' ? ' active' : ''}`} aria-pressed={state.theme === 'light'} onClick={() => onTheme('light')}>
              <SunIcon size={16} /> Light
            </button>
          </div>
        </div>
        <div className="panel-row">
          <div>
            <p className="row-label">Currency</p>
            <p className="row-sub">Any currency in the world — search by code or name.</p>
          </div>
          <div className="currency-picker">
            <input
              className="input"
              type="search"
              placeholder="Search currencies…"
              aria-label="Search currencies"
              value={currencyQuery}
              onChange={(event) => setCurrencyQuery(event.target.value)}
            />
            <select
              className="input"
              value={state.currency}
              aria-label="Wallet currency"
              onChange={(e) => onSetCurrency(e.target.value)}
            >
              {currencyOptions.map((c) => (
                <option key={c.code} value={c.code}>
                  {c.code} — {c.name} ({c.symbol})
                </option>
              ))}
            </select>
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
            <LockIcon size={20} />
            <div>
              <p className="row-label">App lock</p>
              <p className="row-sub">Require a fingerprint, face or device PIN to open the app or return to it.</p>
            </div>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={state.appLock}
            aria-label="App lock"
            className={`switch${state.appLock ? ' on' : ''}`}
            onClick={() => onSetAppLock(!state.appLock)}
          >
            <span className="knob" />
          </button>
        </div>
        <div className="panel-row">
          <div className="row-lead">
            <LockIcon size={20} />
            <div>
              <p className="row-label">Card details vault</p>
              <p className="row-sub">
                {vaultSealed
                  ? `Card numbers and CVVs are encrypted with a key in this phone's Android Keystore. ${
                      vaultLocked ? 'Locked — unlock with fingerprint, face or PIN.' : 'Unlocked for this session.'
                    }`
                  : 'Card details are still in plain local storage. Protect them with your fingerprint, face or PIN.'}
              </p>
            </div>
          </div>
          {vaultSealed ? (
            !vaultLocked && (
              <button className="pill-btn" type="button" onClick={onLockVault}>
                Lock now
              </button>
            )
          ) : (
            <button
              className="pill-btn"
              type="button"
              onClick={async () => {
                const ok = await onSealVault()
                toast(ok ? 'Card details encrypted' : 'Encryption cancelled')
              }}
            >
              Protect
            </button>
          )}
        </div>
        <div className="panel-row">
          <div className="row-lead">
            <LockIcon size={20} />
            <div>
              <p className="row-label">Privacy mode</p>
              <p className="row-sub">Mask amounts and balances on screen.</p>
            </div>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={state.privacyMode}
            aria-label="Privacy mode"
            className={`switch${state.privacyMode ? ' on' : ''}`}
            onClick={() => onSetPrivacyMode(!state.privacyMode)}
          >
            <span className="knob" />
          </button>
        </div>
        <div className="panel-row">
          <div>
            <p className="row-label">Auto-lock (minutes)</p>
            <p className="row-sub">0 disables. Requires unlock after idle.</p>
          </div>
          <input
            className="input input-mono budget-input"
            type="number"
            min="0"
            step="1"
            value={state.autoLockMinutes}
            onChange={(e) => {
              const n = Number(e.target.value)
              if (Number.isFinite(n) && n >= 0) onSetAutoLockMinutes(n)
            }}
          />
        </div>
        <div className="panel-row">
          <div>
            <p className="row-label">Travel mode</p>
            <p className="row-sub">Prioritise your travel card and show foreign-friendly UI.</p>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={state.travelMode}
            aria-label="Travel mode"
            className={`switch${state.travelMode ? ' on' : ''}`}
            onClick={() => onSetTravelMode(!state.travelMode)}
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
                {nfcState === 'live'
                  ? 'NFC is on — hold your phone against a terminal to pay.'
                  : nfcState === 'disabled'
                    ? 'NFC is switched off in your phone settings.'
                    : nfcState === 'checking'
                      ? 'Checking this device for NFC…'
                      : 'This device has no NFC. Tap simulation is on.'}
              </p>
            </div>
          </div>
          {nfcState === 'disabled' ? (
            <button
              className="pill-btn"
              type="button"
              onClick={async () => {
                const opened = await openNfcSettings()
                toast(opened ? 'Turn NFC on, then come back' : 'Open your phone settings to turn on NFC')
                if (opened) setNfcState('checking')
              }}
            >
              Turn on
            </button>
          ) : (
            <span className={`status-dot${nfcState === 'live' ? ' ok' : ''}`} />
          )}
        </div>
        <div className="panel-row">
          <div>
            <p className="row-label">NFC diagnostics</p>
            <p className="row-sub">Check the chip, the switch, reader mode and the last tag UID.</p>
          </div>
          <button className="pill-btn" type="button" onClick={() => setShowNfcDiag(true)}>
            Open
          </button>
        </div>
      </div>

      <h2 className="panel-title">Paymob checkout</h2>
      <div className="panel">
        <div className="panel-row">
          <div style={{ width: '100%' }}>
            <p className="row-label">Backend URL</p>
            <p className="row-sub">
              The server in this repo's <code>server/</code> folder, reachable over https. The
              Secret Key stays there; this app only receives a checkout link and a status.
            </p>
            <input
              className="input"
              type="url"
              inputMode="url"
              autoCapitalize="none"
              autoCorrect="off"
              spellCheck={false}
              placeholder="https://pay.example.com"
              value={state.paymobBackendUrl}
              onChange={(e) => onSetPaymobBackendUrl(e.target.value)}
            />
            <p className="row-label" style={{ marginTop: 12 }}>
              Wallet account
            </p>
            {state.paymobSessionToken ? (
              <>
                <p className="row-sub">
                  Signed in as <strong>{state.paymobAccountEmail || 'your account'}</strong>. Payments are
                  recorded against this account on your server, and only its verified webhook can mark
                  one paid.
                </p>
                <button className="pill-btn" type="button" onClick={doPaymobSignOut}>
                  Sign out
                </button>
              </>
            ) : (
              <>
                <p className="row-sub">
                  Sign in to the account on your server, or create one. The password is only sent to
                  your server and is never saved on this device.
                </p>
                <input
                  className="input"
                  type="email"
                  inputMode="email"
                  autoCapitalize="none"
                  autoCorrect="off"
                  spellCheck={false}
                  placeholder="you@example.com"
                  value={paymobEmail}
                  onChange={(e) => setPaymobEmail(e.target.value)}
                />
                <input
                  className="input"
                  type="password"
                  autoCapitalize="none"
                  autoCorrect="off"
                  spellCheck={false}
                  placeholder="Password (10+ characters)"
                  value={paymobPassword}
                  onChange={(e) => setPaymobPassword(e.target.value)}
                />
                <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                  <button
                    className="pill-btn"
                    type="button"
                    disabled={
                      paymobAuthBusy ||
                      !normalizeBackendUrl(state.paymobBackendUrl) ||
                      !paymobEmail.trim() ||
                      !paymobPassword
                    }
                    onClick={() => submitPaymobAuth('signin')}
                  >
                    Sign in
                  </button>
                  <button
                    className="pill-btn"
                    type="button"
                    disabled={
                      paymobAuthBusy ||
                      !normalizeBackendUrl(state.paymobBackendUrl) ||
                      !paymobEmail.trim() ||
                      paymobPassword.length < 10
                    }
                    onClick={() => submitPaymobAuth('signup')}
                  >
                    Create account
                  </button>
                </div>
              </>
            )}
            <p className="row-label" style={{ marginTop: 12 }}>
              Amount (EGP)
            </p>
            <p className="row-sub">Charged in Egyptian pounds, with at most two decimals.</p>
            <input
              className="input"
              inputMode="decimal"
              placeholder="100.00"
              value={state.paymobAmount}
              onChange={(e) => onSetPaymobAmount(e.target.value)}
            />
          </div>
        </div>
        <div className="panel-row">
          <div>
            <p className="row-label">Checkout and status</p>
            <p className="row-sub">
              Asks your server to create a Paymob intention, then opens Paymob's hosted page. The
              card is entered there, so this app never sees it; the status below is only what your
              server's HMAC-verified webhook stored.
            </p>
            {state.paymobReference ? (
              <p className="row-sub">Reference: {state.paymobReference}</p>
            ) : null}
            {paymobStatus ? <p className="row-sub">Status: {paymobStatus}</p> : null}
          </div>
          <div style={{ display: 'flex', gap: 8 }}>
            <button
              className="pill-btn"
              type="button"
              disabled={
                !normalizeBackendUrl(state.paymobBackendUrl) ||
                !state.paymobSessionToken.trim() ||
                parseAmountEgp(state.paymobAmount) === null
              }
              onClick={startCheckout}
            >
              Pay
            </button>
            <button
              className="pill-btn"
              type="button"
              disabled={!state.paymobReference}
              onClick={checkPayment}
            >
              Check
            </button>
          </div>
        </div>
      </div>

      <h2 className="panel-title">Card emulation demo</h2>
      <div className="panel">
        <div className="panel-row">
          <div className="row-lead">
            <NfcIcon size={20} />
            <div>
              <p className="row-label">Emulate a demo card (HCE)</p>
              <p className="row-sub">
                Let another phone or a reader app read a demo card from this app. It is not a
                bank card: no card number, no cryptogram, and it cannot pay at a terminal.
                Emulation stops as soon as the app leaves the foreground.
              </p>
            </div>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={hce?.enabled ?? false}
            aria-label="Emulate a demo card"
            className={`switch${hce?.enabled ? ' on' : ''}`}
            onClick={toggleHceDemo}
          >
            <span className="knob" />
          </button>
        </div>
        <div className="panel-row">
          <div>
            <p className="row-label">Custom app ID (AID)</p>
            <p className="row-sub input-mono">{HCE_DEMO_AID}</p>
          </div>
          <button
            className="pill-btn"
            type="button"
            onClick={() => {
              void navigator.clipboard?.writeText(HCE_DEMO_AID)
              toast('AID copied')
            }}
          >
            Copy
          </button>
        </div>
        {hce && !hce.supported && (
          <div className="panel-row">
            <div>
              <p className="row-label">Not available here</p>
              <p className="row-sub">
                Emulating a card needs the Android app on a phone with NFC card emulation.
              </p>
            </div>
          </div>
        )}
        {hce?.enabled && (
          <>
            <div className="panel-row">
              <div>
                <p className="row-label">Send this SELECT</p>
                <p className="row-sub input-mono">{HCE_DEMO_SELECT}</p>
              </div>
            </div>
            <div className="panel-row">
              <div>
                <p className="row-label">Expected reply</p>
                <p className="row-sub">
                  “{HCE_DEMO_REPLY}” followed by 9000 (success); any other AID gets 6A82.
                </p>
              </div>
            </div>
          </>
        )}
      </div>

      <h2 className="panel-title">Notifications</h2>
      <div className="panel">
        <div className="panel-row">
          <div>
            <p className="row-label">Browser notifications</p>
            <p className="row-sub">Allow alerts for budget and large payments.</p>
          </div>
          <button
            className="pill-btn"
            type="button"
            onClick={async () => {
              const p = await requestNotificationPermission()
              toast(p === 'granted' ? 'Notifications enabled' : 'Notifications not enabled')
            }}
          >
            Enable
          </button>
        </div>
        <div className="panel-row">
          <div>
            <p className="row-label">Notifications ({state.notifications.length})</p>
            <p className="row-sub">Recent alerts from this wallet.</p>
          </div>
          <button className="pill-btn" type="button" onClick={onClearNotifications}>
            Clear
          </button>
        </div>
        {state.notifications.slice(0, 8).map((n) => (
          <div className="panel-row" key={n.id} onClick={() => onMarkNotificationRead(n.id)} style={{ cursor: 'pointer' }}>
            <div>
              <p className="row-label">{n.title}</p>
              <p className="row-sub">{n.body}</p>
            </div>
            <span className={`status-dot${n.read ? '' : ' ok'}`} />
          </div>
        ))}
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
        <div className="panel-row">
          <div>
            <p className="row-label">Category budget</p>
            <p className="row-sub">Set a per-category cap.</p>
          </div>
          <div style={{ display: 'flex', gap: 6 }}>
            <select className="input" value={catBudgetCat} onChange={(e) => setCatBudgetCat(e.target.value as Category)}>
              {(['groceries', 'transport', 'cafe', 'shopping', 'fuel', 'digital', 'other'] as Category[]).map((c) => (
                <option key={c} value={c}>{c}</option>
              ))}
            </select>
            <input
              className="input input-mono budget-input"
              type="number"
              min="0"
              step="1"
              placeholder="limit"
              value={catBudgetVal}
              onChange={(e) => setCatBudgetVal(e.target.value)}
            />
            <button
              className="pill-btn"
              type="button"
              onClick={() => {
                const n = Number(catBudgetVal)
                if (catBudgetVal === '') { onSetCategoryBudget(catBudgetCat, null); toast('Category budget cleared'); return }
                if (Number.isFinite(n) && n >= 0) { onSetCategoryBudget(catBudgetCat, n); toast('Category budget set'); setCatBudgetVal('') }
              }}
            >
              Set
            </button>
          </div>
        </div>
      </div>

      <h2 className="panel-title">Backup</h2>
      <div className="panel">
        <div className="panel-row">
          <div>
            <p className="row-label">Create encrypted backup</p>
            <p className="row-sub">
              Save cards, passes and activity in one file, locked with a passphrase you choose. Full
              card numbers are included, so the file needs your fingerprint, face or PIN to unlock
              them.
            </p>
          </div>
          <button
            className="pill-btn"
            type="button"
            onClick={() => {
              setBackupError(null)
              setBackupMode('export')
            }}
          >
            Create
          </button>
        </div>
        <div className="panel-row">
          <div>
            <p className="row-label">Restore from backup</p>
            <p className="row-sub">
              Pick an encrypted backup file and enter its passphrase. It replaces the data on this
              device.
            </p>
          </div>
          <button className="pill-btn" type="button" onClick={() => void startRestore()}>
            Restore
          </button>
        </div>
        {canUndoRestore && (
          <div className="panel-row">
            <div>
              <p className="row-label">Undo last restore</p>
              <p className="row-sub">Bring back the wallet you had before the last restore.</p>
            </div>
            <button
              className="pill-btn"
              type="button"
              onClick={() => {
                onUndoRestore()
                toast('Previous wallet restored')
              }}
            >
              Undo
            </button>
          </div>
        )}
        <div className="panel-row">
          <p className="row-sub">
            Backups are encrypted with AES-256-GCM using a key derived from your passphrase
            (PBKDF2-SHA-256, 310,000 rounds). Without the passphrase the file cannot be read or
            recovered — keep it somewhere safe.
          </p>
        </div>
      </div>

      <h2 className="panel-title">Wallet</h2>
      <div className="panel">
        <div className="panel-row">
          <div>
            <p className="row-label">Import a statement</p>
            <p className="row-sub">
              Add payments from a bank or card CSV export. Duplicates are skipped and payments go to
              your default card.
            </p>
          </div>
          <label className="pill-btn" style={{ cursor: 'pointer' }}>
            Import
            <input
              type="file"
              accept=".csv,text/csv,text/plain"
              style={{ display: 'none' }}
              onChange={async (event) => {
                const file = event.target.files?.[0]
                if (!file) return
                try {
                  const result = parseStatement(await file.text())
                  if (result.transactions.length === 0) {
                    toast('No payments found in that file')
                    return
                  }
                  const cardId = state.defaultCardId ?? state.cards[0]?.id
                  if (!cardId) {
                    toast('Add a card first, then import')
                    return
                  }
                  const { added, duplicates } = onImportStatement(result.transactions, cardId)
                  toast(
                    `Imported ${added} ${added === 1 ? 'payment' : 'payments'}${
                      duplicates > 0 ? ` · ${duplicates} already there` : ''
                    }${result.skipped > 0 ? ` · ${result.skipped} rows skipped` : ''}`,
                  )
                } catch {
                  toast('Could not read that statement')
                } finally {
                  event.target.value = ''
                }
              }}
            />
          </label>
        </div>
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
        <div className={`panel-row danger-row${confirmWipe ? ' is-confirming' : ''}`}>
          <div>
            <p className="row-label danger-text">Delete all data</p>
            <p className="row-sub">
              {confirmWipe
                ? 'Every card, pass and payment on this device will be erased. This cannot be undone.'
                : 'Erase your cards, passes and payments, and start from scratch.'}
            </p>
          </div>
          {confirmWipe ? (
            <div className="reset-confirm">
              <button className="secondary-btn secondary-sm" type="button" onClick={() => setConfirmWipe(false)}>
                Cancel
              </button>
              <button
                className="danger-btn danger-sm"
                type="button"
                onClick={() => {
                  setConfirmWipe(false)
                  onWipe()
                }}
              >
                Delete
              </button>
            </div>
          ) : (
            <button className="danger-btn danger-sm" type="button" onClick={() => setConfirmWipe(true)}>
              Delete
            </button>
          )}
        </div>
        <div className="panel-row">
          <div>
            <p className="row-label">Reset to demo data</p>
            <p className="row-sub">Swap everything for the sample cards and purchases.</p>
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

      {showNfcDiag && <NfcDiagnostics onClose={() => setShowNfcDiag(false)} />}

      {backupMode && (
        <BackupSheet
          mode={backupMode}
          busy={backupBusy}
          error={backupError}
          fileName={backupFile?.name}
          manifest={backupManifest}
          onClose={() => {
            if (backupBusy) return
            setBackupMode(null)
            setBackupError(null)
            setBackupFile(null)
            setBackupManifest(null)
          }}
          onSubmit={(passphrase, merge) => void runBackup(passphrase, merge)}
        />
      )}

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
