type StopFn = () => void

declare global {
  interface Window {
    NDEFReader?: new () => {
      scan: (options?: { signal?: AbortSignal }) => Promise<void>
      onreading: (() => void) | null
    }
  }
}

/**
 * Attempts to listen for an NFC tag with Web NFC (Chromium on Android, secure
 * contexts only). Resolves to a stop function when listening, or null when the
 * platform does not support it so callers can fall back to a simulation.
 */
export async function listenForNfcTap(onTap: () => void): Promise<StopFn | null> {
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
