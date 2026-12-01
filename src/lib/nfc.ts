import { Capacitor, registerPlugin } from '@capacitor/core'

type StopFn = () => void

/** How NFC is doing right now: listening, switched off, or not on this device. */
export type NfcState = 'live' | 'disabled' | 'unsupported'

interface NativeNfcPlugin {
  isSupported(): Promise<{ supported: boolean }>
  getStatus(): Promise<{ status: 'ENABLED' | 'DISABLED' | 'NOT_SUPPORTED'; reading?: boolean }>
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
