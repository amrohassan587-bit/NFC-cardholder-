import { Capacitor, registerPlugin } from '@capacitor/core'

/** Everything one tap of a pass tag told us. */
export interface PassTagRead {
  ok: boolean
  /** Hex serial number (UID) of the tag. */
  uid?: string
  /** Tag technology in plain words, e.g. "MIFARE Classic". */
  tech?: string
  /** Text or link stored on the tag, when it carries one. */
  text?: string
  /** True when the tag has an NDEF message the app could read. */
  ndefAvailable?: boolean
  error?: string
  message?: string
}

export interface PassTagStatus {
  supported: boolean
  enabled: boolean
}

interface NativePassTagPlugin {
  isSupported(): Promise<{ supported: boolean }>
  getStatus(): Promise<{ status: 'ENABLED' | 'DISABLED' | 'NOT_SUPPORTED' }>
  startScan(): Promise<void>
  cancelScan(): Promise<void>
  addListener(event: 'nfcTag', cb: (data: unknown) => void): Promise<{ remove: () => void }>
}

const NativeNFC = registerPlugin<NativePassTagPlugin>('NFC')

const READ_TIMEOUT_MS = 30000

// NDEF URL records store a one-byte prefix instead of the scheme. Index 0 means
// the record carries the whole link.
const URI_PREFIXES = [
  '',
  'http://www.',
  'https://www.',
  'http://',
  'https://',
  'tel:',
  'mailto:',
  'ftp://anonymous:anonymous@',
  'ftp://ftp.',
  'ftps://',
  'sftp://',
  'smb://',
  'nfs://',
  'ftp://',
  'dav://',
  'news:',
  'telnet://',
  'imap:',
  'rtsp://',
  'urn:',
  'pop:',
  'sip:',
  'sips:',
  'tftp:',
  'btspp://',
  'btl2cap://',
  'btgoep://',
  'tcpobex://',
  'irdaobex://',
  'file://',
  'urn:epc:id:',
  'urn:epc:tag:',
  'urn:epc:pat:',
  'urn:epc:raw:',
  'urn:epc:',
  'urn:nfc:',
]

interface NdefRecordLike {
  recordType?: string
  data?: DataView | string
  encoding?: string
}

interface NdefMessageLike {
  records?: NdefRecordLike[]
}

interface NdefReadingEvent {
  message?: NdefMessageLike
  serialNumber?: string
}

interface NdefReaderLike {
  scan: (options?: { signal?: AbortSignal }) => Promise<void>
  onreading: ((event: NdefReadingEvent) => void) | null
  onreadingerror: (() => void) | null
}

type NdefReaderCtor = new () => NdefReaderLike

function ndefReaderCtor(): NdefReaderCtor | null {
  if (typeof window === 'undefined') return null
  return (window as unknown as { NDEFReader?: NdefReaderCtor }).NDEFReader ?? null
}

/** Reads the text/link out of an NDEF record delivered by the native plugin. */
function decodeRecord(type: string | undefined, payload: string | undefined): string | null {
  if (!payload) return null
  const kind = (type ?? '').trim()
  if (kind === 'T') {
    // Status byte, then a language code, then the text.
    const status = payload.charCodeAt(0)
    const languageLength = status & 0x3f
    const body = payload.slice(1 + languageLength).trim()
    return body || null
  }
  if (kind === 'U') {
    const prefix = URI_PREFIXES[payload.charCodeAt(0)] ?? ''
    const rest = payload.slice(1).trim()
    return rest ? `${prefix}${rest}` : null
  }
  if (kind.startsWith('text/')) {
    const body = payload.trim()
    return body || null
  }
  return null
}

function decodeNativeMessages(
  messages: { records?: { type?: string; payload?: string }[] }[] | undefined,
): string | null {
  for (const message of messages ?? []) {
    for (const record of message.records ?? []) {
      const value = decodeRecord(record.type, record.payload)
      if (value) return value
    }
  }
  return null
}

/** Reads the text out of a Web NFC message (the browser decodes the bytes). */
function decodeWebMessage(message: NdefMessageLike | undefined): string | null {
  for (const record of message?.records ?? []) {
    let value: string | null = null
    if (typeof record.data === 'string') {
      value = record.data
    } else if (record.data instanceof DataView) {
      try {
        value = new TextDecoder(record.encoding || 'utf-8').decode(record.data)
      } catch {
        value = null
      }
    }
    if (value && value.trim()) return value.trim()
  }
  return null
}

function techLabel(techTypes: string[] | undefined): string | undefined {
  const short = (techTypes ?? []).map((item) => item.split('.').pop() ?? item)
  if (short.includes('MifareClassic')) return 'MIFARE Classic'
  if (short.includes('MifareUltralight')) return 'MIFARE Ultralight'
  if (short.includes('NfcA')) return 'NFC-A'
  if (short.includes('NfcB')) return 'NFC-B'
  if (short.includes('NfcF')) return 'NFC-F (FeliCa)'
  if (short.includes('NfcV')) return 'NFC-V'
  if (short.includes('IsoDep')) return 'ISO-DEP'
  if (short.includes('Ndef')) return 'NDEF tag'
  return short[0]
}

/** True when this device can read a pass tag at all. */
export function passTagReadSupported(): boolean {
  if (Capacitor.isNativePlatform()) return true
  return ndefReaderCtor() !== null
}

/** Whether the phone has an NFC reader and whether the NFC switch is on. */
export async function passTagStatus(): Promise<PassTagStatus> {
  if (!Capacitor.isNativePlatform()) {
    const supported = ndefReaderCtor() !== null
    return { supported, enabled: supported }
  }
  try {
    const { supported } = await NativeNFC.isSupported()
    if (!supported) return { supported: false, enabled: false }
    const { status } = await NativeNFC.getStatus()
    return { supported: status !== 'NOT_SUPPORTED', enabled: status === 'ENABLED' }
  } catch {
    return { supported: false, enabled: false }
  }
}

let activeCancel: (() => void) | null = null

/** Stops a read that is currently waiting for a tag. */
export async function cancelPassTagRead(): Promise<void> {
  const cancel = activeCancel
  activeCancel = null
  cancel?.()
}

/**
 * Turns on the NFC reader, waits for one tag and resolves with its serial
 * number, technology and any text stored on it. Never throws.
 */
export async function readPassTag(timeoutMs = READ_TIMEOUT_MS): Promise<PassTagRead> {
  if (Capacitor.isNativePlatform()) return readNative(timeoutMs)
  return readWeb(timeoutMs)
}

async function readNative(timeoutMs: number): Promise<PassTagRead> {
  let supported = false
  try {
    supported = (await NativeNFC.isSupported()).supported
  } catch {
    supported = false
  }
  if (!supported) {
    return {
      ok: false,
      error: 'NFC_UNSUPPORTED',
      message: 'This phone has no NFC reader — type the pass number in instead.',
    }
  }
  try {
    const { status } = await NativeNFC.getStatus()
    if (status === 'NOT_SUPPORTED') {
      return { ok: false, error: 'NFC_UNSUPPORTED', message: 'This phone has no NFC reader.' }
    }
    if (status === 'DISABLED') {
      return { ok: false, error: 'NFC_DISABLED', message: 'NFC is switched off.' }
    }
  } catch {
    // Status could not be checked: try to read anyway.
  }

  return new Promise<PassTagRead>((resolve) => {
    let settled = false
    let handle: { remove: () => void } | null = null
    let timer: ReturnType<typeof setTimeout> | undefined

    const finish = (result: PassTagRead) => {
      if (settled) return
      settled = true
      if (timer) clearTimeout(timer)
      try {
        handle?.remove()
      } catch {
        /* ignore */
      }
      handle = null
      if (activeCancel === cancel) activeCancel = null
      void NativeNFC.cancelScan().catch(() => {
        /* ignore */
      })
      resolve(result)
    }

    const cancel = () => finish({ ok: false, error: 'CANCELLED', message: '' })
    activeCancel = cancel
    timer = setTimeout(
      () =>
        finish({
          ok: false,
          error: 'TIMEOUT',
          message:
            'No tag was detected. Hold the pass flat against the back of the phone, near the top, and keep it still.',
        }),
      timeoutMs,
    )

    void (async () => {
      try {
        handle = await NativeNFC.addListener('nfcTag', (data) => {
          const event = (data ?? {}) as {
            tagInfo?: { uid?: string; techTypes?: string[]; ndefAvailable?: boolean }
            messages?: { records?: { type?: string; payload?: string }[] }[]
          }
          finish({
            ok: true,
            uid: event.tagInfo?.uid ? String(event.tagInfo.uid) : undefined,
            tech: techLabel(event.tagInfo?.techTypes),
            text: decodeNativeMessages(event.messages) ?? undefined,
            ndefAvailable: Boolean(event.tagInfo?.ndefAvailable),
          })
        })
        await NativeNFC.startScan()
      } catch (error) {
        const reason =
          error && typeof error === 'object' && 'message' in error
            ? String((error as { message?: unknown }).message ?? '')
            : String(error ?? '')
        finish({
          ok: false,
          error: /DISABLED/i.test(reason) ? 'NFC_DISABLED' : 'NFC_UNSUPPORTED',
          message: reason || 'The NFC reader did not start.',
        })
      }
    })()
  })
}

async function readWeb(timeoutMs: number): Promise<PassTagRead> {
  const Ctor = ndefReaderCtor()
  if (!Ctor) {
    return {
      ok: false,
      error: 'UNSUPPORTED',
      message:
        'Reading a pass tag over NFC works in the Android app, or in Chrome on Android over HTTPS.',
    }
  }
  const controller = new AbortController()
  const reader = new Ctor()

  return new Promise<PassTagRead>((resolve) => {
    let settled = false
    let timer: ReturnType<typeof setTimeout> | undefined

    const finish = (result: PassTagRead) => {
      if (settled) return
      settled = true
      if (timer) clearTimeout(timer)
      try {
        controller.abort()
      } catch {
        /* ignore */
      }
      if (activeCancel === cancel) activeCancel = null
      resolve(result)
    }

    const cancel = () => finish({ ok: false, error: 'CANCELLED', message: '' })
    activeCancel = cancel
    timer = setTimeout(
      () =>
        finish({
          ok: false,
          error: 'TIMEOUT',
          message:
            'No tag was detected. Hold the pass flat against the back of the phone, near the top, and keep it still.',
        }),
      timeoutMs,
    )

    reader.onreading = (event) =>
      finish({
        ok: true,
        uid: event.serialNumber
          ? event.serialNumber.replace(/[^0-9a-f]/gi, '').toUpperCase()
          : undefined,
        text: decodeWebMessage(event.message) ?? undefined,
        ndefAvailable: true,
      })
    reader.onreadingerror = () =>
      finish({
        ok: false,
        error: 'READ_FAILED',
        message: 'The tag could not be read. Hold it still for a moment and try again.',
      })
    void reader.scan({ signal: controller.signal }).catch((error) => {
      const reason =
        error && typeof error === 'object' && 'message' in error
          ? String((error as { message?: unknown }).message ?? '')
          : String(error ?? '')
      finish({ ok: false, error: 'UNSUPPORTED', message: reason || 'NFC could not be started.' })
    })
  })
}

/** Small set of readable notes for a failed pass-tag read. */
export function passTagReadError(error?: string): string {
  switch (error) {
    case 'NFC_UNSUPPORTED':
      return 'This phone has no NFC reader — type the pass number in instead.'
    case 'NFC_DISABLED':
      return 'NFC is switched off. Turn it on in your phone settings, then try again.'
    case 'TIMEOUT':
      return 'No tag was detected. Hold the pass flat against the back of the phone, near the top, and keep it still.'
    case 'CANCELLED':
      return ''
    case 'UNSUPPORTED':
      return 'Reading a pass tag over NFC works in the Android app — type the number in here instead.'
    default:
      return 'The tag could not be read. Try again, or type the number in.'
  }
}
