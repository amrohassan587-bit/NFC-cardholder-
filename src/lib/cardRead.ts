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

/** One-line summary of a raw APDU transcript for quick triage. */
export function transcriptSummary(transcript: string[]): string {
  const sws = transcript.map((entry) => {
    const lines = entry.split('\n')
    const response = lines.length > 1 ? lines[lines.length - 1] : ''
    const match = response.trim().match(/([0-9A-Fa-f]{4})\s*$/)
    return match ? match[1].toUpperCase() : ''
  })
  const ok = sws.filter((s) => s === '9000').length
  const bad = sws.filter((s) => s !== '' && s !== '9000').length
  const tail = bad > 0 ? ` · ${bad} non-9000 (${sws.filter((s) => s !== '' && s !== '9000').join(', ')})` : ''
  return `${transcript.length} command${transcript.length === 1 ? '' : 's'} · ${ok} OK${tail}`
}

interface CardReaderPlugin {
  readCard(options?: { debug?: boolean }): Promise<NfcCardRead>
  cancelRead(): Promise<void>
  nfcStatus(): Promise<{ supported: boolean; enabled: boolean }>
}

/** Reports whether this device has an NFC adapter and whether NFC is switched on. */
export async function nfcStatus(): Promise<{ supported: boolean; enabled: boolean }> {
  if (!Capacitor.isNativePlatform()) return { supported: false, enabled: false }
  try {
    return await NativeCardReader.nfcStatus()
  } catch {
    return { supported: false, enabled: false }
  }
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
