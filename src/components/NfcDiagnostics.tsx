import { useCallback, useEffect, useState } from 'react'
import {
  getNfcDiagnostics,
  onNfcTag,
  openNfcSettings,
  startNfcTestScan,
  stopNfcTestScan,
  type NfcDiagnostics as Diagnostics,
} from '../lib/nfc'
import { useToast } from './Toast'
import { Sheet } from './Sheet'

interface Row {
  key: string
  label: string
  value: string
  tone: 'ok' | 'warn' | 'bad' | 'idle'
}

function timeAgo(at: number | null): string {
  if (!at) return 'never'
  const seconds = Math.max(0, Math.round((Date.now() - at) / 1000))
  if (seconds < 2) return 'just now'
  if (seconds < 60) return `${seconds}s ago`
  const minutes = Math.round(seconds / 60)
  if (minutes < 60) return `${minutes}m ago`
  return new Date(at).toLocaleTimeString()
}

function describe(d: Diagnostics | null): string {
  if (!d) return 'Reading the NFC hardware…'
  if (!d.adapterPresent) {
    return 'This phone has no NFC reader the app can reach, so a physical tap can never register. Only the simulator button will work.'
  }
  if (!d.enabled) {
    return 'The NFC chip is there but the system switch is off. Turn it on, then start a test scan.'
  }
  if (d.readerActive) {
    return d.lastUid
      ? 'Reader mode is listening and the phone has already delivered a tag — tap-to-pay will work.'
      : 'Reader mode is listening. Hold the tag flat against the back of the phone for about two seconds, away from a case or metal.'
  }
  return 'Reader mode is not listening right now. Start a test scan below, or open Tap to pay, which turns it on automatically.'
}

export function NfcDiagnostics({ onClose }: { onClose: () => void }) {
  const [diag, setDiag] = useState<Diagnostics | null>(null)
  const [scanError, setScanError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const toast = useToast()

  const refresh = useCallback(async () => {
    setDiag(await getNfcDiagnostics())
  }, [])

  useEffect(() => {
    void refresh()
    const id = window.setInterval(() => void refresh(), 1500)
    let off: (() => void) | null = null
    let cancelled = false
    void onNfcTag((tag) => {
      setDiag((prev) =>
        prev
          ? {
              ...prev,
              lastUid: tag.uid ?? prev.lastUid,
              lastSeenAt: tag.at,
              readerActive: true,
            }
          : prev,
      )
      void refresh()
    }).then((unsubscribe) => {
      if (cancelled) unsubscribe()
      else off = unsubscribe
    })
    return () => {
      cancelled = true
      window.clearInterval(id)
      off?.()
    }
  }, [refresh])

  const toggleScan = async () => {
    setBusy(true)
    setScanError(null)
    if (diag?.readerActive) {
      await stopNfcTestScan()
    } else {
      const result = await startNfcTestScan()
      if (!result.ok) setScanError(result.error ?? 'Reader mode did not start')
    }
    await refresh()
    setBusy(false)
  }

  const rows: Row[] = diag
    ? [
        {
          key: 'adapter',
          label: 'NFC chip',
          value: diag.adapterPresent ? 'Present' : 'Not found on this device',
          tone: diag.adapterPresent ? 'ok' : 'bad',
        },
        {
          key: 'enabled',
          label: 'NFC switch',
          value: diag.enabled ? 'On' : 'Off',
          tone: diag.enabled ? 'ok' : 'warn',
        },
        {
          key: 'reader',
          label: 'Reader mode',
          value: diag.readerActive ? 'Listening' : 'Not listening',
          tone: diag.readerActive ? 'ok' : 'warn',
        },
        {
          key: 'uid',
          label: 'Last tag UID',
          value: diag.lastUid ?? 'None yet',
          tone: diag.lastUid ? 'ok' : 'idle',
        },
        {
          key: 'seen',
          label: 'Last tag seen',
          value: timeAgo(diag.lastSeenAt),
          tone: diag.lastSeenAt ? 'ok' : 'idle',
        },
        {
          key: 'count',
          label: 'Tags this session',
          value: String(diag.tagCount),
          tone: diag.tagCount > 0 ? 'ok' : 'idle',
        },
      ]
    : []

  const copyReport = async () => {
    if (!diag) return
    const text = [
      'NFC diagnostics',
      `Platform: ${diag.platform}`,
      `Adapter present: ${diag.adapterPresent}`,
      `NFC enabled: ${diag.enabled}`,
      `Reader mode active: ${diag.readerActive}`,
      `Last UID: ${diag.lastUid ?? 'none'}`,
      `Last seen: ${diag.lastSeenAt ? new Date(diag.lastSeenAt).toISOString() : 'never'}`,
      `Tags seen: ${diag.tagCount}`,
      `Source: ${diag.lastSource ?? 'none'}`,
      `Last error: ${diag.lastError ?? 'none'}`,
    ].join('\n')
    try {
      await navigator.clipboard.writeText(text)
      toast('Diagnostics copied')
    } catch {
      toast('Could not copy diagnostics')
    }
  }

  return (
    <Sheet title="NFC diagnostics" onClose={onClose}>
      <div className="diag">
        <p className="diag-verdict">{describe(diag)}</p>

        {diag && (
          <div className="diag-list">
            {rows.map((row) => (
              <div className="diag-row" key={row.key}>
                <span className="diag-key">{row.label}</span>
                <span className={`diag-val ${row.tone}`}>{row.value}</span>
              </div>
            ))}
            {diag.lastSource && (
              <div className="diag-row">
                <span className="diag-key">Last tag source</span>
                <span className="diag-val">
                  {diag.lastSource === 'intent' ? 'NFC intent (cold start)' : 'Reader mode'}
                </span>
              </div>
            )}
            {diag.lastError && (
              <div className="diag-row">
                <span className="diag-key">Last error</span>
                <span className="diag-val bad">{diag.lastError}</span>
              </div>
            )}
          </div>
        )}

        {scanError && (
          <p className="unlock-error" role="alert">
            {scanError}
          </p>
        )}

        <div className="diag-actions">
          <button className="primary-btn" type="button" onClick={() => void toggleScan()} disabled={busy || !diag?.adapterPresent}>
            {busy ? 'Working…' : diag?.readerActive ? 'Stop test scan' : 'Start test scan'}
          </button>
          {diag && !diag.enabled && diag.adapterPresent && (
            <button
              className="secondary-btn"
              type="button"
              onClick={async () => {
                const opened = await openNfcSettings()
                if (!opened) toast('Open your phone settings to turn on NFC')
              }}
            >
              Open NFC settings
            </button>
          )}
          <button className="secondary-btn" type="button" onClick={() => void copyReport()} disabled={!diag}>
            Copy report
          </button>
        </div>

        <p className="diag-foot">
          A test scan uses the same reader mode as tap-to-pay. If it shows “Listening” but no UID appears when you
          hold a card to the back of the phone, the tag is not being delivered to Android at all — try removing the
          case and hold still for two seconds.
        </p>
      </div>
    </Sheet>
  )
}
