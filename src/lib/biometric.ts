import { Capacitor, registerPlugin } from '@capacitor/core'

interface BiometricPlugin {
  isAvailable(): Promise<{ available: boolean }>
  authenticate(options?: { reason?: string }): Promise<{ success: boolean }>
}

const NativeBiometric = registerPlugin<BiometricPlugin>('Biometric')

export async function biometricAvailable(): Promise<boolean> {
  if (!Capacitor.isNativePlatform()) return false
  try {
    const res = await NativeBiometric.isAvailable()
    return Boolean(res.available)
  } catch {
    return false
  }
}

export async function requestUnlock(reason: string): Promise<boolean> {
  if (!Capacitor.isNativePlatform()) return true
  try {
    const check = await NativeBiometric.isAvailable()
    if (!check.available) return true
    const res = await NativeBiometric.authenticate({ reason })
    return Boolean(res.success)
  } catch {
    return false
  }
}