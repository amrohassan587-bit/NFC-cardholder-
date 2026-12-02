import { Capacitor, registerPlugin } from '@capacitor/core'

/** Everything the NFC card reader managed to learn about one card. */
export interface NfcCardRead {
  ok: boolean
  /** Hex UID of the tag. */
  uid?: string
  /** Hex ATS / historical bytes, for diagnostics. */
  ats?: string
  historical?: string
  /** Application identifier the card selected (hex). */
  aid?: string
  /** Detected scheme: visa, mastercard, amex, … or `card`. */
  scheme?: string
  /** Present only when the card exposed it without issuer authentication. */
  number?: string
  /** MM/YY when the card exposed its expiry. */
  expiry?: string
  holder?: string
  /** True when the tag answered as an EMV payment card. */
  paymentCard?: boolean
  /** True when the bank keeps the PAN encrypted (the normal case). */
  protectedNumber?: boolean
  technologies?: string[]
  /** Human-readable explanation of what was and was not read. */
  message?: string
  error?: string
  /** Raw APDU transcript, only when debug was requested. */
  transcript?: string[]
}

interface CardReaderPlugin {
  readCard(options?: { debug?: boolean }): Promise<NfcCardRead>
  cancelRead(): Promise<void>
}

const NativeCardReader = registerPlugin<CardReaderPlugin>('CardReader')

/** The EMV reader needs Android reader mode, so it is APK-only. */
export function nfcCardReadSupported(): boolean {
  return Capacitor.isNativePlatform()
}

/**
 * Turns on the NFC reader, waits for a card and resolves with whatever the
 * card exposes. Never throws: inspect `ok`, `error` and `message`.
 */
export async function readCardWithNfc(options?: { debug?: boolean }): Promise<NfcCardRead> {
  if (!Capacitor.isNativePlatform()) {
    return {
      ok: false,
      error: 'UNSUPPORTED',
      message: 'Reading a card over NFC works in the Android app.',
    }
  }
  try {
    return await NativeCardReader.readCard({ debug: Boolean(options?.debug) })
  } catch {
    return {
      ok: false,
      error: 'READ_FAILED',
      message: 'The card could not be read. Try again, or add it by camera or by hand.',
    }
  }
}

/** Stops a read that is currently waiting for a card. */
export async function cancelNfcCardRead(): Promise<void> {
  if (!Capacitor.isNativePlatform()) return
  try {
    await NativeCardReader.cancelRead()
  } catch {
    /* ignore */
  }
}

/** Small set of readable notes for a failed read. */
export function nfcReadError(error?: string): string {
  switch (error) {
    case 'NFC_UNSUPPORTED':
      return 'This phone does not have an NFC reader — use the camera or type the card in.'
    case 'NFC_DISABLED':
      return 'NFC is switched off. Turn it on in your phone settings, then try again.'
    case 'TIMEOUT':
      return 'No card was detected. Hold the card flat against the back of the phone, near the top, and keep it still.'
    case 'CANCELLED':
      return ''
    case 'UNSUPPORTED':
      return 'Reading a card over NFC works in the Android app.'
    default:
      return 'The card could not be read. Try again, or add it by camera or by hand.'
  }
}
