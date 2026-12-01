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
