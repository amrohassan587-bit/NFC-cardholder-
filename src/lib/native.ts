import { useEffect, useRef } from 'react'
import { Capacitor } from '@capacitor/core'

/**
 * Android hardware back button handling.
 *
 * Every open overlay pushes an entry; the most recently mounted one wins (sheets
 * mount after the screen that opened them). With nothing on the stack the app
 * exits, which is what a native app does from its home screen.
 */
const backStack: Array<() => void> = []
let listenerReady = false

async function wireBackButton() {
  if (listenerReady || !Capacitor.isNativePlatform()) return
  listenerReady = true
  try {
    const { App } = await import('@capacitor/app')
    await App.addListener('backButton', () => {
      const top = backStack[backStack.length - 1]
      if (top) {
        top()
        return
      }
      void App.exitApp()
    })
  } catch {
    listenerReady = false
  }
}

/** Close an overlay when the phone's back gesture/button is pressed. Pass null when closed. */
export function useBackButton(handler: (() => void) | null) {
  const latest = useRef(handler)
  latest.current = handler
  const active = handler !== null

  useEffect(() => {
    if (!active) return
    const entry = () => latest.current?.()
    backStack.push(entry)
    void wireBackButton()
    return () => {
      const index = backStack.lastIndexOf(entry)
      if (index >= 0) backStack.splice(index, 1)
    }
  }, [active])
}

/** Match the native status bar to the app theme (also keeps the launch bar in sync). */
export async function syncStatusBar(theme: 'dark' | 'light') {
  if (!Capacitor.isNativePlatform()) return
  try {
    const { StatusBar, Style } = await import('@capacitor/status-bar')
    // Style.Light is "light text for dark backgrounds".
    await StatusBar.setStyle({ style: theme === 'dark' ? Style.Light : Style.Dark })
    await StatusBar.setBackgroundColor({ color: theme === 'dark' ? '#0f1115' : '#f4f5f7' })
  } catch {
    /* best effort: the web build and unsupported devices just keep the browser chrome */
  }
}
