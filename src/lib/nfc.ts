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
  addListener(eventName: 'nfcTag', cb: (data: unknown) => void): Promise<{ remove: () => void }> & {
    remove: () => void
  }
}

const NativeNFC = registerPlugin<NativeNfcPlugin>('NFC')

declare global {
  interface Window {
    NDEFReader?: new () => {
      scan: (options?: { signal?: AbortSignal }) => Promise<void>
      onreading: (() => void) | null
    }
  }
}

export interface NfcSession {
  state: NfcState
  stop: StopFn
}

export interface NfcTagEvent {
  uid: string | null
  ndefAvailable: boolean
  at: number
}

const idle = (state: NfcState): NfcSession => ({ state, stop: () => {} })

function messageOf(error: unknown): string {
  if (error && typeof error === 'object' && 'message' in error) {
    return String((error as { message?: unknown }).message ?? '')
  }
  return String(error ?? '')
}

/**
 * Starts listening for an NFC tap.
 *
 * Native: registers the `nfcTag` listener and turns on Android reader mode, so a
 * tag is delivered straight to the app while the pay sheet is open. Web: uses
 * the Web NFC (`NDEFReader`) API where the browser supports it.
 *
 * Always resolves — inspect `state` to tell the three cases apart and show the
 * right message instead of guessing. `stop` tears the listener down again.
 */
export async function listenForNfcTap(onTap: () => void): Promise<NfcSession> {
  if (Capacitor.isNativePlatform()) {
    try {
      const { supported } = await NativeNFC.isSupported()
      if (!supported) return idle('unsupported')

      try {
        const { status } = await NativeNFC.getStatus()
        if (status === 'NOT_SUPPORTED') return idle('unsupported')
        if (status === 'DISABLED') return idle('disabled')
      } catch {
        // Status check failed: still try to scan below.
      }

      let handle: { remove: () => void }
      try {
        handle = await NativeNFC.addListener('nfcTag', () => onTap())
      } catch {
        return idle('unsupported')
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
        return idle(/DISABLED/i.test(reason) ? 'disabled' : 'unsupported')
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
    } catch {
      return idle('unsupported')
    }
  }

  // Web path (Chrome on Android over HTTPS).
  if (typeof window === 'undefined' || !window.NDEFReader) return idle('unsupported')

  try {
    const controller = new AbortController()
    const reader = new window.NDEFReader()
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
    try {
      const { supported } = await NativeNFC.isSupported()
      if (!supported) return 'unsupported'
      try {
        const { status } = await NativeNFC.getStatus()
        if (status === 'NOT_SUPPORTED') return 'unsupported'
        return status === 'ENABLED' ? 'live' : 'disabled'
      } catch {
        return 'live'
      }
    } catch {
      return 'unsupported'
    }
  }
  return typeof window !== 'undefined' && 'NDEFReader' in window ? 'live' : 'unsupported'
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
// Diagnostics
// ---------------------------------------------------------------------------

let webReader: { scan: (options?: { signal?: AbortSignal }) => Promise<void>; onreading: (() => void) | null } | null =
  null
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
    adapterPresent: typeof window !== 'undefined' && Boolean(window.NDEFReader),
    enabled: typeof window !== 'undefined' && Boolean(window.NDEFReader),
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
  if (typeof window === 'undefined' || !window.NDEFReader) {
    return { ok: false, error: 'This browser has no Web NFC — open the Android app instead' }
  }
  try {
    webController?.abort()
    webController = new AbortController()
    webReader = new window.NDEFReader()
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
  if (!Capacitor.isNativePlatform()) return () => {}
  try {
    const handle = await NativeNFC.addListener('nfcTag', (data) => {
      const info = (data as { tagInfo?: { uid?: string; ndefAvailable?: boolean } } | null)?.tagInfo
      cb({
        uid: info?.uid ? String(info.uid) : null,
        ndefAvailable: Boolean(info?.ndefAvailable),
        at: Date.now(),
      })
    })
    return () => {
      try {
        handle.remove()
      } catch {
        /* ignore */
      }
    }
  } catch {
    return () => {}
  }
}
