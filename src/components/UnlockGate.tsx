import { useCallback, useEffect, useRef, useState } from 'react'
import { biometricInfo, biometricLabel, requestUnlock, type BiometricInfo, type UnlockMode } from '../lib/biometric'
import { FaceIcon, FingerprintIcon } from './Icons'

interface UnlockGateProps {
  /** Sentence the system prompt shows, e.g. "Confirm payment". */
  reason: string
  /** Optional heading rendered above the explanation. */
  title?: string
  /** Show the system prompt once as soon as the gate appears. */
  autoPrompt?: boolean
  onUnlocked: () => void
  onCancel?: () => void
  cancelLabel?: string
}

/**
 * Fingerprint / face unlock gate with the device PIN as an explicit fallback.
 *
 * Asking for the biometric first is the whole point: the phone should show the
 * fingerprint or face prompt, never go straight to a password page.
 */
export function UnlockGate({
  reason,
  title,
  autoPrompt = false,
  onUnlocked,
  onCancel,
  cancelLabel = 'Cancel',
}: UnlockGateProps) {
  const [info, setInfo] = useState<BiometricInfo | null>(null)
  const [busy, setBusy] = useState<UnlockMode | null>(null)
  const [error, setError] = useState<string | null>(null)
  const autoRan = useRef(false)
  const unlockedRef = useRef(onUnlocked)
  unlockedRef.current = onUnlocked

  useEffect(() => {
    let cancelled = false
    biometricInfo().then((next) => {
      if (!cancelled) setInfo(next)
    })
    return () => {
      cancelled = true
    }
  }, [])

  const run = useCallback(
    async (mode: UnlockMode) => {
      setBusy(mode)
      setError(null)
      const ok = await requestUnlock(reason, { mode })
      setBusy(null)
      if (ok) {
        unlockedRef.current()
        return
      }
      setError(
        mode === 'auto'
          ? 'Not recognised. Try again, or use your device PIN.'
          : 'That did not work. Try again.',
      )
    },
    [reason],
  )

  useEffect(() => {
    if (!autoPrompt || autoRan.current) return
    autoRan.current = true
    void run('auto')
  }, [autoPrompt, run])

  // Always ask the native layer for the biometric prompt first: if the phone
  // turns out to have no usable fingerprint/face it opens the PIN page itself.
  // Choosing "credential" here was why paying only ever showed the PIN.
  const biometricOnly = info?.biometric !== false
  const label = biometricOnly ? biometricLabel(info) : 'device PIN'
  const primaryMode: UnlockMode = 'auto'

  return (
    <div className="unlock-gate">
      <span className="unlock-badge" aria-hidden="true">
        {info?.face && !info.fingerprint ? <FaceIcon size={30} /> : <FingerprintIcon size={30} />}
      </span>
      {title && <h2 className="pay-title">{title}</h2>}
      <p className="unlock-sub">
        {busy === 'auto'
          ? `Waiting for your ${label}…`
          : busy === 'credential'
            ? 'Waiting for your device PIN…'
            : info && !info.available
              ? 'No fingerprint, face or PIN is set up on this phone yet.'
              : `Confirm it is you with your ${label}${info?.deviceCredential ? ', or use your device PIN.' : '.'}`}
      </p>
      {error && (
        <p className="unlock-error" role="alert">
          {error}
        </p>
      )}
      <div className="unlock-actions">
        <button className="primary-btn" type="button" disabled={busy !== null} onClick={() => void run(primaryMode)}>
          {busy === primaryMode ? 'Waiting…' : `Unlock with ${label}`}
        </button>
        {biometricOnly && info?.deviceCredential && (
          <button className="secondary-btn" type="button" disabled={busy !== null} onClick={() => void run('credential')}>
            Use device PIN
          </button>
        )}
        {onCancel && (
          <button className="text-btn" type="button" onClick={onCancel}>
            {cancelLabel}
          </button>
        )}
      </div>
    </div>
  )
}
