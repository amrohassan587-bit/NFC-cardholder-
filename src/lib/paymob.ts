import { Browser } from '@capacitor/browser'

export interface PaymobSettings {
  backendUrl: string
  sessionToken: string
  amount: string
}

export interface Account {
  id: string
  email: string
  displayName: string
}

export interface AuthResult {
  ok: boolean
  error?: string
  token?: string
  account?: Account
}

export interface AccountResult {
  ok: boolean
  error?: string
  account?: Account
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

interface BackendResult {
  ok: boolean
  status: number
  data: unknown
  error?: string
}

async function callBackend(
  url: string,
  { method = 'GET', token, body }: { method?: string; token?: string; body?: unknown } = {},
): Promise<BackendResult> {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), 20000)
  try {
    const response = await fetch(url, {
      method,
      headers: {
        ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: controller.signal,
    })
    let data: unknown = null
    try {
      data = await response.json()
    } catch {
      data = null
    }
    if (response.status === 401 && token) {
      return { ok: false, status: 401, data, error: 'Your session expired — sign in again.' }
    }
    if (!response.ok) {
      return {
        ok: false,
        status: response.status,
        data,
        error: messageFrom(data, `Backend error (HTTP ${response.status})`),
      }
    }
    return { ok: true, status: response.status, data }
  } catch (error) {
    const aborted = error instanceof Error && error.name === 'AbortError'
    return {
      ok: false,
      status: 0,
      data: null,
      error: aborted ? 'The backend took too long to respond.' : 'Could not reach the backend.',
    }
  } finally {
    clearTimeout(timer)
  }
}

function accountFrom(payload: unknown): Account | null {
  if (!payload || typeof payload !== 'object') return null
  const source = 'user' in payload ? (payload as { user?: unknown }).user : payload
  if (!source || typeof source !== 'object') return null
  const user = source as { id?: unknown; email?: unknown; displayName?: unknown }
  if (typeof user.id !== 'string' || typeof user.email !== 'string') return null
  return {
    id: user.id,
    email: user.email,
    displayName: typeof user.displayName === 'string' ? user.displayName : user.email,
  }
}

function authFailure(result: BackendResult, fallback: string): AuthResult {
  return { ok: false, error: result.error ?? fallback }
}

/** Signs in to an existing wallet account; the server returns a bearer session. */
export async function signIn(backendUrl: string, email: string, password: string): Promise<AuthResult> {
  const backend = normalizeBackendUrl(backendUrl)
  if (!backend) return { ok: false, error: 'Add an https:// backend URL first.' }
  if (!email.trim() || !password) return { ok: false, error: 'Enter your email and password.' }

  const result = await callBackend(`${backend}/api/auth/login`, {
    method: 'POST',
    body: { email: email.trim(), password },
  })
  if (!result.ok) return authFailure(result, 'Could not sign in.')
  const payload = result.data as { token?: unknown } | null
  const account = accountFrom(result.data)
  if (!payload || typeof payload.token !== 'string' || !account) {
    return { ok: false, error: 'The backend did not return a session.' }
  }
  return { ok: true, token: payload.token, account }
}

/** Creates a wallet account. Passwords are at least 10 characters (server rule). */
export async function registerAccount(
  backendUrl: string,
  email: string,
  password: string,
  displayName?: string,
): Promise<AuthResult> {
  const backend = normalizeBackendUrl(backendUrl)
  if (!backend) return { ok: false, error: 'Add an https:// backend URL first.' }
  if (!email.trim() || password.length < 10) {
    return { ok: false, error: 'Use a valid email and a password of at least 10 characters.' }
  }

  const result = await callBackend(`${backend}/api/auth/register`, {
    method: 'POST',
    body: {
      email: email.trim(),
      password,
      ...(displayName && displayName.trim() ? { displayName: displayName.trim() } : {}),
    },
  })
  if (!result.ok) return authFailure(result, 'Could not create the account.')
  const payload = result.data as { token?: unknown } | null
  const account = accountFrom(result.data)
  if (!payload || typeof payload.token !== 'string' || !account) {
    return { ok: false, error: 'The backend did not return a session.' }
  }
  return { ok: true, token: payload.token, account }
}

/** Reads the account behind a session, or reports that it expired. */
export async function fetchAccount(backendUrl: string, sessionToken: string): Promise<AccountResult> {
  const backend = normalizeBackendUrl(backendUrl)
  if (!backend) return { ok: false, error: 'Add an https:// backend URL first.' }
  if (!sessionToken.trim()) return { ok: false, error: 'Sign in to your wallet account first.' }

  const result = await callBackend(`${backend}/api/me`, { token: sessionToken.trim() })
  if (!result.ok) return { ok: false, error: result.error }
  const account = accountFrom(result.data)
  if (!account) return { ok: false, error: 'The backend returned an unexpected account.' }
  return { ok: true, account }
}

/** Revokes this session on the server. Local sign-out happens either way. */
export async function signOut(backendUrl: string, sessionToken: string): Promise<void> {
  const backend = normalizeBackendUrl(backendUrl)
  if (!backend || !sessionToken.trim()) return
  await callBackend(`${backend}/api/auth/logout`, { method: 'POST', token: sessionToken.trim() })
}

/**
 * Asks the backend to create a Paymob intention for the signed-in account and
 * returns its checkout URL. The Secret Key never reaches the app.
 */
export async function startPaymobCheckout(settings: PaymobSettings): Promise<CheckoutResult> {
  const backend = normalizeBackendUrl(settings.backendUrl)
  if (!backend) return { ok: false, error: 'Add an https:// backend URL first.' }
  if (!settings.sessionToken.trim()) return { ok: false, error: 'Sign in to your wallet account first.' }
  const amount = parseAmountEgp(settings.amount)
  if (amount === null) {
    return { ok: false, error: 'Enter a positive EGP amount with at most two decimals.' }
  }

  const result = await callBackend(`${backend}/api/payments`, {
    method: 'POST',
    token: settings.sessionToken.trim(),
    body: { amountEgp: amount },
  })
  if (!result.ok) return { ok: false, error: result.error }

  const payload = result.data as { checkoutUrl?: unknown; reference?: unknown } | null
  if (typeof payload?.checkoutUrl !== 'string' || typeof payload?.reference !== 'string') {
    return { ok: false, error: 'The backend did not return a checkout URL.' }
  }
  return { ok: true, checkoutUrl: payload.checkoutUrl, reference: payload.reference }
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
  if (!settings.sessionToken.trim()) return { ok: false, error: 'Sign in to your wallet account first.' }
  if (!reference.trim()) return { ok: false, error: 'Start a checkout first.' }

  const result = await callBackend(`${backend}/api/payments/${encodeURIComponent(reference.trim())}`, {
    token: settings.sessionToken.trim(),
  })
  if (!result.ok) return { ok: false, error: result.error }

  const payload = result.data as { status?: unknown; amountCents?: unknown; currency?: unknown } | null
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
}
