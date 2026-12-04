import { Browser } from '@capacitor/browser'

export interface PaymobSettings {
  backendUrl: string
  appToken: string
  amount: string
}

export type PaymobStatus = 'pending' | 'paid' | 'declined' | 'mismatch'

export interface CheckoutResult {
  ok: boolean
  error?: string
  reference?: string
  checkoutUrl?: string
}

export interface StatusResult {
  ok: boolean
  error?: string
  status?: PaymobStatus
  amountCents?: number
  currency?: string
}

/**
 * The backend must be https, except for a local development server on
 * localhost (which a phone cannot reach, but a browser preview can).
 */
export function normalizeBackendUrl(raw: string): string | null {
  const value = raw.trim()
  if (!value) return null
  try {
    const url = new URL(value)
    if (url.protocol === 'https:') return url.toString().replace(/\/+$/, '')
    if (url.protocol === 'http:' && (url.hostname === 'localhost' || url.hostname === '127.0.0.1')) {
      return url.toString().replace(/\/+$/, '')
    }
    return null
  } catch {
    return null
  }
}

/** Amounts are entered in EGP, with at most two decimals. */
export function parseAmountEgp(raw: string): number | null {
  const value = raw.trim()
  if (!value) return null
  const amount = Number(value)
  if (!Number.isFinite(amount) || amount <= 0) return null
  if (Math.abs(amount * 100 - Math.round(amount * 100)) > 1e-6) return null
  return amount
}

/** Opens the Paymob Unified Checkout URL the backend returned. */
export async function openCheckoutUrl(raw: string): Promise<{ ok: boolean; error?: string }> {
  let url: URL
  try {
    url = new URL(raw)
  } catch {
    return { ok: false, error: 'The backend returned an invalid checkout URL.' }
  }
  if (url.protocol !== 'https:') {
    return { ok: false, error: 'The checkout URL must use https.' }
  }
  try {
    await Browser.open({ url: url.toString() })
    return { ok: true }
  } catch (error) {
    const message =
      error && typeof error === 'object' && 'message' in error
        ? String((error as { message?: unknown }).message ?? '')
        : ''
    return { ok: false, error: message || 'Could not open the Paymob checkout' }
  }
}

function messageFrom(payload: unknown, fallback: string): string {
  if (payload && typeof payload === 'object' && 'error' in payload) {
    const error = (payload as { error?: unknown }).error
    if (typeof error === 'string' && error) return error
  }
  return fallback
}

async function readJson(response: Response): Promise<unknown> {
  try {
    return await response.json()
  } catch {
    return null
  }
}

async function postJson(url: string, appToken: string, body: unknown): Promise<Response> {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), 20000)
  try {
    return await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-App-Token': appToken },
      body: JSON.stringify(body),
      signal: controller.signal,
    })
  } finally {
    clearTimeout(timer)
  }
}

/**
 * Asks the backend to create a Paymob intention and returns its checkout URL.
 * The Secret Key never reaches the app; the amount is charged in EGP.
 */
export async function startPaymobCheckout(settings: PaymobSettings): Promise<CheckoutResult> {
  const backend = normalizeBackendUrl(settings.backendUrl)
  if (!backend) return { ok: false, error: 'Add an https:// backend URL first.' }
  if (!settings.appToken.trim()) return { ok: false, error: 'Add the backend app token first.' }
  const amount = parseAmountEgp(settings.amount)
  if (amount === null) {
    return { ok: false, error: 'Enter a positive EGP amount with at most two decimals.' }
  }

  try {
    const response = await postJson(`${backend}/api/payments`, settings.appToken.trim(), {
      amountEgp: amount,
    })
    const data = await readJson(response)
    if (!response.ok) {
      return { ok: false, error: messageFrom(data, `Backend error (HTTP ${response.status})`) }
    }
    const payload = data as { checkoutUrl?: unknown; reference?: unknown }
    if (typeof payload?.checkoutUrl !== 'string' || typeof payload?.reference !== 'string') {
      return { ok: false, error: 'The backend did not return a checkout URL.' }
    }
    return { ok: true, checkoutUrl: payload.checkoutUrl, reference: payload.reference }
  } catch (error) {
    const aborted = error instanceof Error && error.name === 'AbortError'
    return { ok: false, error: aborted ? 'The backend took too long to respond.' : 'Could not reach the backend.' }
  }
}

/**
 * Reads the stored status for a reference. Only the backend's HMAC-verified
 * webhook can mark a payment paid; this call just reads that result.
 */
export async function fetchPaymobStatus(
  settings: PaymobSettings,
  reference: string,
): Promise<StatusResult> {
  const backend = normalizeBackendUrl(settings.backendUrl)
  if (!backend) return { ok: false, error: 'Add an https:// backend URL first.' }
  if (!settings.appToken.trim()) return { ok: false, error: 'Add the backend app token first.' }
  if (!reference.trim()) return { ok: false, error: 'Start a checkout first.' }

  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), 20000)
  try {
    const response = await fetch(`${backend}/api/payments/${encodeURIComponent(reference.trim())}`, {
      headers: { 'X-App-Token': settings.appToken.trim() },
      signal: controller.signal,
    })
    const data = await readJson(response)
    if (!response.ok) {
      return { ok: false, error: messageFrom(data, `Backend error (HTTP ${response.status})`) }
    }
    const payload = data as { status?: unknown; amountCents?: unknown; currency?: unknown }
    const allowed: PaymobStatus[] = ['pending', 'paid', 'declined', 'mismatch']
    if (typeof payload?.status !== 'string' || !allowed.includes(payload.status as PaymobStatus)) {
      return { ok: false, error: 'The backend returned an unknown status.' }
    }
    return {
      ok: true,
      status: payload.status as PaymobStatus,
      amountCents: typeof payload.amountCents === 'number' ? payload.amountCents : undefined,
      currency: typeof payload.currency === 'string' ? payload.currency : undefined,
    }
  } catch (error) {
    const aborted = error instanceof Error && error.name === 'AbortError'
    return { ok: false, error: aborted ? 'The backend took too long to respond.' : 'Could not reach the backend.' }
  } finally {
    clearTimeout(timer)
  }
}
