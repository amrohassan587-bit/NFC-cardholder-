import { Capacitor, registerPlugin } from '@capacitor/core'

type StopFn = () => void

/** How NFC is doing right now: listening, switched off, or not on this device. */
export type NfcState = 'live' | 'disabled' | 'unsupported'

/** What the phone reports about its NFC hardware, for the diagnostics screen. */
export interface NfcDiagnostics {
  platform: 'android' | 'web'
  /** Is there an NFC chip the app can talk to? */
  adapterPresent: boolean
  /** Is the system NFC switch on? */
  enabled: boolean
  /** Is reader mode listening for a tag at this moment? */
  readerActive: boolean
  /** UID (hex) of the last tag the phone delivered, if any. */
  lastUid: string | null
  /** Milliseconds since epoch when that last tag arrived. */
  lastSeenAt: number | null
  /** How many tags this session has seen. */
  tagCount: number
  /** Last failure the native layer hit (reader mode, settings, etc.). */
  lastError: string | null
  /** Where the last tag came from: `reader` or a cold-start `intent`. */
  lastSource: string | null
}

interface NativeDiagnostics {
  adapterPresent: boolean
  enabled: boolean
  readerActive: boolean
  lastUid?: string
  lastSeenAt?: number
  tagCount?: number
  lastError?: string
  lastSource?: string
}

interface NativeNfcPlugin {
  isSupported(): Promise<{ supported: boolean }>
  getStatus(): Promise<{ status: 'ENABLED' | 'DISABLED' | 'NOT_SUPPORTED'; reading?: boolean }>
  getDiagnostics(): Promise<NativeDiagnostics>
  startScan(): Promise<void>
  cancelScan(): Promise<void>
  openSettings(): Promise<void>
  addListener(eventName: 'nfcTag', cb: (data: unknown) => void): Promise<{ remove: () => void }>
}

const NativeNFC = registerPlugin<NativeNfcPlugin>('NFC')

// ---------------------------------------------------------------------------
// Tag payloads and decoding
// ---------------------------------------------------------------------------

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

declare global {
  interface Window {
    NDEFReader?: NdefReaderCtor
  }
}

/** What one tag told us, whether it came from the native reader or Web NFC. */
interface NfcTagPayload {
  uid?: string
  tech?: string
  text?: string
  ndefAvailable: boolean
}

/** The tag event the native plugin hands over, as far as this app reads it. */
interface NativeTagEvent {
  tagInfo?: { uid?: string; techTypes?: string[]; ndefAvailable?: boolean }
  messages?: { records?: { type?: string; payload?: string }[] }[]
}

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

function ndefReaderCtor(): NdefReaderCtor | null {
  if (typeof window === 'undefined') return null
  return window.NDEFReader ?? null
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

function decodeNativeMessages(messages: NativeTagEvent['messages']): string | null {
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

function parseNativeTag(data: unknown): NfcTagPayload {
  const event = (data ?? {}) as NativeTagEvent
  return {
    uid: event.tagInfo?.uid ? String(event.tagInfo.uid) : undefined,
    tech: techLabel(event.tagInfo?.techTypes),
    text: decodeNativeMessages(event.messages) ?? undefined,
    ndefAvailable: Boolean(event.tagInfo?.ndefAvailable),
  }
}

// ---------------------------------------------------------------------------
// Reader plumbing
// ---------------------------------------------------------------------------

function messageOf(error: unknown): string {
  if (error && typeof error === 'object' && 'message' in error) {
    return String((error as { message?: unknown }).message ?? '')
  }
  return String(error ?? '')
}

const noop: StopFn = () => {}

const idle = (state: NfcState): NfcSession => ({ state, stop: noop })

export interface NfcSession {
  state: NfcState
  stop: StopFn
}

export interface NfcTagEvent {
  uid: string | null
  ndefAvailable: boolean
  at: number
}

interface NativeNfcInfo {
  supported: boolean
  enabled: boolean
  /** False when the status call failed, so the caller can still try to read. */
  known: boolean
}

/** One status probe for the native bridge, shared by every NFC screen. */
async function nativeNfcInfo(): Promise<NativeNfcInfo> {
  let supported = false
  try {
    supported = (await NativeNFC.isSupported()).supported
  } catch {
    return { supported: false, enabled: false, known: false }
  }
  if (!supported) return { supported: false, enabled: false, known: true }
  try {
    const { status } = await NativeNFC.getStatus()
    if (status === 'NOT_SUPPORTED') return { supported: false, enabled: false, known: true }
    return { supported: true, enabled: status === 'ENABLED', known: true }
  } catch {
    return { supported: true, enabled: true, known: false }
  }
}

interface NativeReader {
  state: NfcState
  stop: StopFn
  /** Why the reader did not start, when the bridge said. */
  reason?: string
}

/**
 * Turns on Android reader mode and delivers every tag to `onTag`. The one place
 * that subscribes to the native `nfcTag` event, used by both paying and pass
 * reading so reader mode is always torn down the same way.
 */
async function startNativeReader(onTag: (tag: NfcTagPayload) => void): Promise<NativeReader> {
  const info = await nativeNfcInfo()
  if (!info.supported) return { state: 'unsupported', stop: noop }
  if (info.known && !info.enabled) return { state: 'disabled', stop: noop }

  let handle: { remove: () => void }
  try {
    handle = await NativeNFC.addListener('nfcTag', (data) => onTag(parseNativeTag(data)))
  } catch {
    return { state: 'unsupported', stop: noop }
  }

  try {
    await NativeNFC.startScan()
  } catch (error) {
    try {
      handle.remove()
    } catch {
      /* ignore */
    }
    const reason = messageOf(error)
    return { state: /DISABLED/i.test(reason) ? 'disabled' : 'unsupported', stop: noop, reason }
  }

  let stopped = false
  return {
    state: 'live',
    stop: () => {
      if (stopped) return
      stopped = true
      try {
        handle.remove()
      } catch {
        /* ignore */
      }
      void NativeNFC.cancelScan().catch(() => {
        /* ignore */
      })
    },
  }
}

/**
 * Starts listening for an NFC tap.
 *
 * Native: turns on Android reader mode, so a tag is delivered straight to the
 * app while the pay sheet is open. Web: uses the Web NFC (`NDEFReader`) API
 * where the browser supports it.
 *
 * Always resolves — inspect `state` to tell the three cases apart and show the
 * right message instead of guessing. `stop` tears the listener down again.
 */
export async function listenForNfcTap(onTap: () => void): Promise<NfcSession> {
  if (Capacitor.isNativePlatform()) {
    const reader = await startNativeReader(() => onTap())
    return { state: reader.state, stop: reader.stop }
  }

  // Web path (Chrome on Android over HTTPS).
  const Ctor = ndefReaderCtor()
  if (!Ctor) return idle('unsupported')

  try {
    const controller = new AbortController()
    const reader = new Ctor()
    await reader.scan({ signal: controller.signal })
    reader.onreading = () => onTap()
    return { state: 'live', stop: () => controller.abort() }
  } catch {
    return idle('unsupported')
  }
}

/** Best-effort NFC availability check for UI indicators (Settings). */
export async function getNfcState(): Promise<NfcState> {
  if (Capacitor.isNativePlatform()) {
    const info = await nativeNfcInfo()
    if (!info.supported) return 'unsupported'
    return info.known && !info.enabled ? 'disabled' : 'live'
  }
  return ndefReaderCtor() ? 'live' : 'unsupported'
}

/** Opens the phone's own NFC on/off screen (Android only). */
export async function openNfcSettings(): Promise<boolean> {
  if (!Capacitor.isNativePlatform()) return false
  try {
    await NativeNFC.openSettings()
    return true
  } catch {
    return false
  }
}

// ---------------------------------------------------------------------------
// Reading a pass tag
// ---------------------------------------------------------------------------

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

const READ_TIMEOUT_MS = 30000
const TIMEOUT_MESSAGE =
  'No tag was detected. Hold the pass flat against the back of the phone, near the top, and keep it still.'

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
  const info = await nativeNfcInfo()
  const known = info.supported && info.known
  return { supported: known, enabled: known && info.enabled }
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
  if (Capacitor.isNativePlatform()) return readNativePassTag(timeoutMs)
  return readWebPassTag(timeoutMs)
}

async function readNativePassTag(timeoutMs: number): Promise<PassTagRead> {
  return new Promise<PassTagRead>((resolve) => {
    let settled = false
    let reader: NativeReader | null = null
    let timer: ReturnType<typeof setTimeout> | undefined

    const finish = (result: PassTagRead) => {
      if (settled) return
      settled = true
      if (timer) clearTimeout(timer)
      reader?.stop()
      reader = null
      if (activeCancel === cancel) activeCancel = null
      resolve(result)
    }

    const cancel = () => finish({ ok: false, error: 'CANCELLED', message: '' })
    activeCancel = cancel
    timer = setTimeout(() => finish({ ok: false, error: 'TIMEOUT', message: TIMEOUT_MESSAGE }), timeoutMs)

    void (async () => {
      const opened = await startNativeReader((tag) =>
        finish({
          ok: true,
          uid: tag.uid,
          tech: tag.tech,
          text: tag.text,
          ndefAvailable: tag.ndefAvailable,
        }),
      )
      if (settled) {
        opened.stop()
        return
      }
      reader = opened
      if (opened.state === 'live') return
      finish(
        opened.state === 'disabled'
          ? { ok: false, error: 'NFC_DISABLED', message: 'NFC is switched off.' }
          : {
              ok: false,
              error: 'NFC_UNSUPPORTED',
              message: opened.reason || 'This phone has no NFC reader — type the pass number in instead.',
            },
      )
    })()
  })
}

async function readWebPassTag(timeoutMs: number): Promise<PassTagRead> {
  const Ctor = ndefReaderCtor()
  if (!Ctor) {
    return {
      ok: false,
      error: 'UNSUPPORTED',
      message: 'Reading a pass tag over NFC works in the Android app, or in Chrome on Android over HTTPS.',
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
    timer = setTimeout(() => finish({ ok: false, error: 'TIMEOUT', message: TIMEOUT_MESSAGE }), timeoutMs)

    reader.onreading = (event) =>
      finish({
        ok: true,
        uid: event.serialNumber ? event.serialNumber.replace(/[^0-9a-f]/gi, '').toUpperCase() : undefined,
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
      finish({ ok: false, error: 'UNSUPPORTED', message: messageOf(error) || 'NFC could not be started.' })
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
      return TIMEOUT_MESSAGE
    case 'CANCELLED':
      return ''
    case 'UNSUPPORTED':
      return 'Reading a pass tag over NFC works in the Android app — type the number in here instead.'
    default:
      return 'The tag could not be read. Try again, or type the number in.'
  }
}

// ---------------------------------------------------------------------------
// Diagnostics
// ---------------------------------------------------------------------------

let webReader: NdefReaderLike | null = null
let webController: AbortController | null = null
let webUid: string | null = null
let webSeenAt: number | null = null
let webCount = 0

/** Snapshot of NFC hardware, system switch, reader mode and last tag. */
export async function getNfcDiagnostics(): Promise<NfcDiagnostics> {
  if (Capacitor.isNativePlatform()) {
    try {
      const res = await NativeNFC.getDiagnostics()
      return {
        platform: 'android',
        adapterPresent: Boolean(res.adapterPresent),
        enabled: Boolean(res.enabled),
        readerActive: Boolean(res.readerActive),
        lastUid: res.lastUid ? String(res.lastUid) : null,
        lastSeenAt: res.lastSeenAt ? Number(res.lastSeenAt) : null,
        tagCount: Number(res.tagCount ?? 0),
        lastError: res.lastError ? String(res.lastError) : null,
        lastSource: res.lastSource ? String(res.lastSource) : null,
      }
    } catch (error) {
      return {
        platform: 'android',
        adapterPresent: false,
        enabled: false,
        readerActive: false,
        lastUid: null,
        lastSeenAt: null,
        tagCount: 0,
        lastError: messageOf(error) || 'NFC bridge did not answer',
        lastSource: null,
      }
    }
  }

  return {
    platform: 'web',
    adapterPresent: ndefReaderCtor() !== null,
    enabled: ndefReaderCtor() !== null,
    readerActive: webController !== null,
    lastUid: webUid,
    lastSeenAt: webSeenAt,
    tagCount: webCount,
    lastError: null,
    lastSource: null,
  }
}

/**
 * Turns on a test scan for the diagnostics screen. Native uses the same reader
 * mode as paying; the web path uses Web NFC where the browser has it.
 */
export async function startNfcTestScan(): Promise<{ ok: boolean; error?: string }> {
  if (Capacitor.isNativePlatform()) {
    try {
      await NativeNFC.startScan()
      return { ok: true }
    } catch (error) {
      return { ok: false, error: messageOf(error) || 'Reader mode did not start' }
    }
  }
  const Ctor = ndefReaderCtor()
  if (!Ctor) {
    return { ok: false, error: 'This browser has no Web NFC — open the Android app instead' }
  }
  try {
    webController?.abort()
    webController = new AbortController()
    webReader = new Ctor()
    await webReader.scan({ signal: webController.signal })
    webReader.onreading = () => {
      webCount += 1
      webSeenAt = Date.now()
    }
    return { ok: true }
  } catch (error) {
    webController = null
    webReader = null
    return { ok: false, error: messageOf(error) || 'Web NFC scan failed' }
  }
}

/** Stops a test scan started with {@link startNfcTestScan}. */
export async function stopNfcTestScan(): Promise<void> {
  if (Capacitor.isNativePlatform()) {
    try {
      await NativeNFC.cancelScan()
    } catch {
      /* ignore */
    }
    return
  }
  try {
    webController?.abort()
  } catch {
    /* ignore */
  }
  webController = null
  webReader = null
}

/** Subscribe to tag events. Returns an unsubscribe function. */
export async function onNfcTag(cb: (tag: NfcTagEvent) => void): Promise<StopFn> {
  if (!Capacitor.isNativePlatform()) return noop
  try {
    const handle = await NativeNFC.addListener('nfcTag', (data) => {
      const tag = parseNativeTag(data)
      cb({ uid: tag.uid ?? null, ndefAvailable: tag.ndefAvailable, at: Date.now() })
    })
    return () => {
      try {
        handle.remove()
      } catch {
        /* ignore */
      }
    }
  } catch {
    return noop
  }
}
