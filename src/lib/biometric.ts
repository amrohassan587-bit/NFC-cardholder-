import { Capacitor, registerPlugin } from '@capacitor/core'

/** Which methods this phone can use to confirm it is you. */
export interface BiometricInfo {
  /** At least one unlock method is set up. */
  available: boolean
  /** A fingerprint or face is enrolled. */
  biometric: boolean
  /** The phone reports fingerprint hardware. */
  fingerprint: boolean
  /** The phone reports face hardware (Face ID / face unlock). */
  face: boolean
  /** A device PIN / pattern / password is set. */
  deviceCredential: boolean
  /** A Class 3 (strong) biometric is enrolled. */
  strong: boolean
}

/** `auto` asks for fingerprint/face first; `credential` goes straight to the PIN. */
export type UnlockMode = 'auto' | 'credential'

interface BiometricPlugin {
  isAvailable(): Promise<{ available: boolean }>
  getMethods(): Promise<BiometricInfo>
  authenticate(options?: {
    reason?: string
    mode?: UnlockMode
    fallbackToCredential?: boolean
  }): Promise<{ success: boolean }>
}

const NativeBiometric = registerPlugin<BiometricPlugin>('Biometric')

const noMethods: BiometricInfo = {
  available: false,
  biometric: false,
  fingerprint: false,
  face: false,
  deviceCredential: false,
  strong: false,
}

export async function biometricInfo(): Promise<BiometricInfo> {
  if (!Capacitor.isNativePlatform()) return noMethods
  try {
    const res = await NativeBiometric.getMethods()
    return {
      available: Boolean(res.available),
      biometric: Boolean(res.biometric),
      fingerprint: Boolean(res.fingerprint),
      face: Boolean(res.face),
      deviceCredential: Boolean(res.deviceCredential),
      strong: Boolean(res.strong),
    }
  } catch {
    // Older bridge without getMethods: fall back to the plain availability check.
    const available = await biometricAvailable()
    return { ...noMethods, available, biometric: available }
  }
}

export async function biometricAvailable(): Promise<boolean> {
  if (!Capacitor.isNativePlatform()) return false
  try {
    const res = await NativeBiometric.isAvailable()
    return Boolean(res.available)
  } catch {
    return false
  }
}

/**
 * Asks the phone to confirm the user's identity.
 *
 * Resolves true when there is nothing to unlock with (no biometrics and no
 * device PIN), so a phone without security set up is never locked out of its own
 * wallet.
 */
export async function requestUnlock(
  reason: string,
  options: { mode?: UnlockMode } = {},
): Promise<boolean> {
  if (!Capacitor.isNativePlatform()) return true
  try {
    const info = await biometricInfo()
    if (!info.available) return true
    const mode: UnlockMode = options.mode === 'credential' ? 'credential' : 'auto'
    // Face / fingerprint get asked for; the PIN is only the explicit fallback.
    const res = await NativeBiometric.authenticate({
      reason,
      mode,
      fallbackToCredential: mode === 'auto',
    })
    return Boolean(res.success)
  } catch {
    return false
  }
}

/** "Face ID", "fingerprint" or "fingerprint or face" for button labels. */
export function biometricLabel(info: BiometricInfo | null): string {
  const face = info?.face ?? false
  const finger = info?.fingerprint ?? true
  if (face && finger) return 'fingerprint or face'
  if (face) return 'face unlock'
  return 'fingerprint'
}
