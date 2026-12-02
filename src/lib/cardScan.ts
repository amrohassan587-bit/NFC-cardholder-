import { Capacitor, registerPlugin } from '@capacitor/core'

/** What the camera found on the card. */
export interface CardScanResult {
  ok: boolean
  /** Digits only, Luhn-checked on the phone. */
  number?: string
  /** MM/YY. */
  expiry?: string
  holder?: string
  /** Full OCR text, useful when a field was not found. */
  raw?: string
  error?: string
}

interface CardScanPlugin {
  scan(): Promise<CardScanResult>
}

const NativeCardScan = registerPlugin<CardScanPlugin>('CardScan')

/** The scanner uses CameraX, so it only exists in the Android app. */
export function cardScanSupported(): boolean {
  return Capacitor.isNativePlatform()
}

/**
 * Opens the camera, reads the card and resolves with whatever fields were
 * recognised. Never throws: check `ok` and `error`.
 */
export async function scanCard(): Promise<CardScanResult> {
  if (!Capacitor.isNativePlatform()) {
    return { ok: false, error: 'Camera scanning works in the Android app.' }
  }
  try {
    return await NativeCardScan.scan()
  } catch {
    return { ok: false, error: 'The camera could not be opened.' }
  }
}

/** Human-readable reason for a failed scan. */
export function scanErrorMessage(error?: string): string {
  switch (error) {
    case 'PERMISSION_DENIED':
      return 'Camera permission is off. Allow it in the app settings and try again.'
    case 'NO_DETAILS':
      return 'No card details were readable. Try again with the front of the card filling the frame.'
    case 'CANCELLED':
      return ''
    case 'CAMERA_FAILED':
    case 'CAMERA_NOT_READY':
      return 'The camera did not start. Close other camera apps and try again.'
    default:
      return error ? `Scanning failed (${error}).` : 'Scanning failed. Try again.'
  }
}
