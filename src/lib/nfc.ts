import { Capacitor, registerPlugin } from '@capacitor/core'

type StopFn = () => void

interface NativeNfcPlugin {
  isSupported(): Promise<{ supported: boolean }>
  getStatus(): Promise<{ status: 'ENABLED' | 'DISABLED' | 'NOT_SUPPORTED' }>
  startScan(): Promise<void>
  cancelScan(): Promise<void>
  addListener(eventName: 'nfcTag', cb: (data: any) => void): Promise<{ remove: () => void }> & { remove: () => void }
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

/**
 * Attempts to listen for an NFC tag. Uses the phone's native NFC stack when
 * running inside the Capacitor (Android/iOS) shell, and falls back to the Web
 * NFC API (`NDEFReader`) in browsers. Resolves to a stop function when
 * listening, or null when the platform does not support NFC so callers can fall
 * back to a simulation.
 */
export async function listenForNfcTap(onTap: () => void): Promise<StopFn | null> {
  // Native (Capacitor) path — Android/iOS.
  if (Capacitor.isNativePlatform()) {
    try {
      const { supported } = await NativeNFC.isSupported()
      if (!supported) return null

      try {
        const { status } = await NativeNFC.getStatus()
        if (status !== 'ENABLED') return null
      } catch {
        // treat as available if status check fails
      }

      const handle = await NativeNFC.addListener('nfcTag', () => onTap())

      return () => {
        try {
          handle.remove()
        } catch {
          /* ignore */
        }
      }
    } catch {
      return null
    }
  }

  // Web path.
  if (typeof window === 'undefined' || !window.NDEFReader) return null

  try {
    const controller = new AbortController()
    const reader = new window.NDEFReader()
    await reader.scan({ signal: controller.signal })
    reader.onreading = () => onTap()
    return () => controller.abort()
  } catch {
    return null
  }
}

/**
 * Best-effort NFC availability check for UI indicators. Async because the native
 * stack has to be queried on device.
 */
export async function nfcAvailable(): Promise<boolean> {
  if (Capacitor.isNativePlatform()) {
    try {
      const { supported } = await NativeNFC.isSupported()
      if (!supported) return false
      try {
        const { status } = await NativeNFC.getStatus()
        return status === 'ENABLED'
      } catch {
        return true
      }
    } catch {
      return false
    }
  }
  return typeof window !== 'undefined' && 'NDEFReader' in window
}
