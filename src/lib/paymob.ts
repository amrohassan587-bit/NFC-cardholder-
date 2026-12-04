import { Browser } from '@capacitor/browser'

export interface CheckoutResult {
  ok: boolean
  error?: string
}

/**
 * Paymob checkout links are https only. Returns the normalised URL, or null
 * when the text is empty or not a usable link.
 */
export function normalizeCheckoutUrl(raw: string): string | null {
  const value = raw.trim()
  if (!value) return null
  try {
    const url = new URL(value)
    if (url.protocol !== 'https:') return null
    return url.toString()
  } catch {
    return null
  }
}

/**
 * Opens a Paymob hosted checkout / payment link in the in-app browser.
 *
 * The card is entered on Paymob's page, so this app never sees it and holds no
 * merchant secret. Confirmation comes from Paymob (its dashboard or webhook),
 * not from this app.
 */
export async function openPaymobCheckout(raw: string): Promise<CheckoutResult> {
  const url = normalizeCheckoutUrl(raw)
  if (!url) {
    return { ok: false, error: 'Add an https:// Paymob checkout link first.' }
  }
  try {
    await Browser.open({ url })
    return { ok: true }
  } catch (error) {
    const message =
      error && typeof error === 'object' && 'message' in error
        ? String((error as { message?: unknown }).message ?? '')
        : ''
    return { ok: false, error: message || 'Could not open the Paymob checkout' }
  }
}
