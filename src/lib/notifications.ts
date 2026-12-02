import { Capacitor, registerPlugin } from '@capacitor/core'

interface NotifierPlugin {
  notify(options: { title: string; body: string }): Promise<void>
  requestPermission(): Promise<{ granted: boolean }>
}
const NativeNotifier = registerPlugin<NotifierPlugin>('Notifier')

/** Fires a real OS notification (APK) or falls back to the Web Notification API. */
export async function nativeNotify(title: string, body: string): Promise<void> {
  if (Capacitor.isNativePlatform()) {
    try { await NativeNotifier.notify({ title, body }) } catch { /* ignore */ }
    return
  }
  notify(title, body)
}

export async function requestNativeNotificationPermission(): Promise<boolean> {
  if (!Capacitor.isNativePlatform()) {
    const p = await requestNotificationPermission()
    return p === 'granted'
  }
  try {
    const r = await NativeNotifier.requestPermission()
    return Boolean(r.granted)
  } catch {
    return false
  }
}

export type NotifyLevel = 'info' | 'warning' | 'danger'

export interface AppNotification {
  id: string
  title: string
  body: string
  level: NotifyLevel
  createdAt: number
  read: boolean
}

export function canNotify(): boolean {
  return typeof window !== 'undefined' && 'Notification' in window
}

export async function requestNotificationPermission(): Promise<NotificationPermission> {
  if (!canNotify()) return 'denied'
  if (Notification.permission !== 'default') return Notification.permission
  try {
    return await Notification.requestPermission()
  } catch {
    return 'denied'
  }
}

export function notify(title: string, body: string): void {
  if (!canNotify() || Notification.permission !== 'granted') return
  try {
    new Notification(title, { body, icon: '/favicon.ico' })
  } catch {
    /* ignore */
  }
}
