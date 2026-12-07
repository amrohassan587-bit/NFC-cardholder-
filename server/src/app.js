const crypto = require('crypto')
const express = require('express')
const { createIntention, PaymobError } = require('./intention')
const { verifyTransactionHmac } = require('./hmac')
const auth = require('./auth')
const repo = require('./repo')
const { RateLimiter } = require('./ratelimit')

/** Converts an EGP amount to piasters, rejecting anything ambiguous. */
function amountToCents(value) {
  const amount = typeof value === 'string' && value.trim() !== '' ? Number(value) : value
  if (typeof amount !== 'number' || !Number.isFinite(amount) || amount <= 0) {
    return { error: 'amountEgp must be a positive number' }
  }
  const cents = Math.round(amount * 100)
  if (Math.abs(amount * 100 - cents) > 1e-6) {
    return { error: 'amountEgp supports at most two decimal places' }
  }
  return { cents }
}

function stringOr(value, fallback) {
  return typeof value === 'string' && value.trim() ? value.trim().slice(0, 120) : fallback
}

function asyncRoute(handler) {
  return (req, res, next) => Promise.resolve(handler(req, res, next)).catch(next)
}

/**
 * The browser enforces CORS, so a request from the same host the app is served
 * from needs no allow-list entry: that is how the app and this API are deployed
 * when they share an origin (and how the Vite dev proxy reaches it). Separate
 * origins, such as the Capacitor shell, still have to be listed.
 */
function corsMiddleware(config) {
  return (req, res, next) => {
    const origin = req.get('Origin')
    if (!origin) return next()
    let sameHost = false
    try {
      sameHost = new URL(origin).host === req.get('host')
    } catch {
      sameHost = false
    }
    if (!sameHost && !config.allowedOrigins.includes(origin)) {
      return res.status(403).json({ error: 'Origin not allowed' })
    }
    res.set('Access-Control-Allow-Origin', origin)
    res.set('Vary', 'Origin')
    res.set('Access-Control-Allow-Methods', 'GET, POST, DELETE, OPTIONS')
    res.set('Access-Control-Allow-Headers', 'Content-Type, Authorization')
    res.set('Access-Control-Max-Age', '600')
    if (req.method === 'OPTIONS') return res.status(204).end()
    return next()
  }
}

function createApp({ config, pool, fetchImpl = fetch, logger = console }) {
  const app = express()
  const limiter = new RateLimiter()
  app.disable('x-powered-by')
  app.use(corsMiddleware(config))
  app.use(express.json({ limit: '32kb' }))

  const pruneTimer = setInterval(() => limiter.prune(), 60_000)
  pruneTimer.unref()
  app.locals.stopRateLimitPrune = () => clearInterval(pruneTimer)

  const authLimiter = limiter.middleware('auth', config.rateLimits.authMax, config.rateLimits.authWindowMs)
  const paymentLimiter = limiter.middleware(
    'payments',
    config.rateLimits.paymentMax,
    config.rateLimits.paymentWindowMs,
  )

  /** Bearer session lookup; the token itself is never stored, only its hash. */
  const requireSession = asyncRoute(async (req, res, next) => {
    const header = req.get('Authorization') || ''
    const match = /^Bearer\s+([A-Za-z0-9_-]{20,200})$/.exec(header)
    if (!match) return res.status(401).json({ error: 'Unauthorized' })
    const session = await repo.findSessionByTokenHash(pool, auth.hashToken(match[1]))
    if (!session) return res.status(401).json({ error: 'Unauthorized' })
    req.user = session.user
    req.sessionId = session.sessionId
    repo.touchSession(pool, session.sessionId).catch((error) => logger.warn('[auth] touch failed:', error.message))
    return next()
  })

  async function startSession(res, user, status, userAgent) {
    const { token, tokenHash } = auth.newSessionToken()
    const session = await repo.createSession(pool, {
      userId: user.id,
      tokenHash,
      ttlDays: config.sessionTtlDays,
      userAgent,
    })
    return res.status(status).json({
      token,
      expiresAt: session.expires_at,
      user: repo.publicUser(user),
    })
  }

  app.get('/health', asyncRoute(async (_req, res) => {
    let database = 'down'
    try {
      await pool.query('select 1')
      database = 'up'
    } catch (error) {
      logger.error('[health] database check failed:', error.message)
    }
    res.status(database === 'up' ? 200 : 503).json({
      ok: database === 'up',
      database,
      paymob: {
        secretKey: Boolean(config.secretKey),
        publicKey: Boolean(config.publicKey),
        integrationId: Boolean(config.integrationId),
        hmacSecret: Boolean(config.hmacSecret),
      },
    })
  }))

  app.post('/api/auth/register', authLimiter, asyncRoute(async (req, res) => {
    const email = auth.normalizeEmail(req.body && req.body.email)
    const password = req.body && req.body.password
    if (!auth.isValidEmail(email)) return res.status(400).json({ error: 'A valid email address is required' })
    if (!auth.isValidPassword(password)) {
      return res.status(400).json({ error: `Password must be at least ${auth.MIN_PASSWORD_LENGTH} characters` })
    }
    const displayName = stringOr(req.body && req.body.displayName, email.split('@')[0]).slice(0, 80)
    const passwordHash = await auth.hashPassword(password)
    let user
    try {
      user = await repo.createUser(pool, { email, passwordHash, displayName })
    } catch (error) {
      if (error.code === '23505') {
        return res.status(409).json({ error: 'An account with that email already exists' })
      }
      throw error
    }
    return startSession(res, user, 201, req.get('User-Agent'))
  }))

  app.post('/api/auth/login', authLimiter, asyncRoute(async (req, res) => {
    const email = auth.normalizeEmail(req.body && req.body.email)
    const password = req.body && req.body.password
    if (!auth.isValidEmail(email) || typeof password !== 'string') {
      return res.status(400).json({ error: 'Email and password are required' })
    }
    const user = await repo.findUserByEmail(pool, email)
    if (!user || user.disabled_at) {
      await auth.burnPasswordCheck(password)
      return res.status(401).json({ error: 'Invalid email or password' })
    }
    if (!(await auth.verifyPassword(password, user.password_hash))) {
      return res.status(401).json({ error: 'Invalid email or password' })
    }
    return startSession(res, user, 200, req.get('User-Agent'))
  }))

  app.post('/api/auth/logout', requireSession, asyncRoute(async (req, res) => {
    await repo.revokeSession(pool, req.sessionId, req.user.id)
    return res.status(204).end()
  }))

  app.get('/api/me', requireSession, asyncRoute(async (req, res) => {
    res.json({ user: repo.publicUser(req.user), ...(await repo.userSummary(pool, req.user.id)) })
  }))

  app.get('/api/me/sessions', requireSession, asyncRoute(async (req, res) => {
    res.json({ sessions: await repo.listSessions(pool, req.user.id, req.sessionId) })
  }))

  app.delete('/api/me/sessions/:id', requireSession, asyncRoute(async (req, res) => {
    const revoked = await repo.revokeSession(pool, String(req.params.id), req.user.id)
    if (!revoked) return res.status(404).json({ error: 'Unknown session' })
    return res.status(204).end()
  }))

  app.get('/api/me/payments', requireSession, asyncRoute(async (req, res) => {
    const limit = Math.min(Math.max(Number(req.query.limit) || 50, 1), 200)
    res.json({ payments: await repo.listPaymentsForUser(pool, req.user.id, limit) })
  }))

  app.get('/api/me/ledger', requireSession, asyncRoute(async (req, res) => {
    res.json({
      totals: await repo.ledgerTotals(pool, req.user.id),
      entries: await repo.listLedger(pool, req.user.id),
      note: 'Verified Paymob transactions recorded by this server; not a stored-value account.',
    })
  }))

  app.post('/api/payments', requireSession, paymentLimiter, asyncRoute(async (req, res) => {
    const { cents, error } = amountToCents(req.body && req.body.amountEgp)
    if (error) return res.status(400).json({ error })

    const { minAmountCents, maxAmountCents } = config
    if (cents < minAmountCents || cents > maxAmountCents) {
      return res.status(400).json({
        error: `amountEgp must be between ${minAmountCents / 100} and ${maxAmountCents / 100}`,
      })
    }

    const bodyCustomer = (req.body && req.body.customer) || {}
    const customer = {
      firstName: stringOr(bodyCustomer.firstName, config.billing.firstName),
      lastName: stringOr(bodyCustomer.lastName, config.billing.lastName),
      email: stringOr(bodyCustomer.email, req.user.email),
      phone: stringOr(bodyCustomer.phone, config.billing.phone),
    }

    const reference = `WALLET-${crypto.randomUUID()}`
    try {
      const intention = await createIntention({ amountCents: cents, reference, config, customer, fetchImpl })
      const payment = await repo.createPayment(pool, {
        userId: req.user.id,
        reference,
        amountCents: cents,
        currency: config.currency,
        intentionId: intention.intentionId,
      })
      return res.status(201).json({
        success: true,
        reference: payment.reference,
        checkoutUrl: intention.checkoutUrl,
        intentionId: intention.intentionId,
      })
    } catch (err) {
      if (err instanceof PaymobError) {
        logger.error('[paymob] intention failed:', err.message, err.details ?? '')
        return res.status(err.status).json({ error: err.message })
      }
      throw err
    }
  }))

  app.get('/api/payments/:reference', requireSession, asyncRoute(async (req, res) => {
    const record = await repo.getPaymentForUser(pool, String(req.params.reference), req.user.id)
    if (!record) return res.status(404).json({ error: 'Unknown reference' })
    return res.json(repo.paymentView(record))
  }))

  // Paymob transaction processed callback. The HMAC is the only thing trusted;
  // a mismatch changes no state at all.
  app.post('/webhook/paymob', asyncRoute(async (req, res) => {
    const body = req.body && typeof req.body === 'object' ? req.body : {}
    const transaction = body.obj && typeof body.obj === 'object' ? body.obj : null
    if (!transaction) return res.status(400).json({ error: 'Missing transaction object' })
    if (transaction.id === undefined || transaction.id === null || String(transaction.id) === '') {
      return res.status(400).json({ error: 'Missing transaction id' })
    }

    const hmac = typeof req.query.hmac === 'string' ? req.query.hmac : ''
    if (!verifyTransactionHmac(transaction, hmac, config.hmacSecret)) {
      logger.warn('[paymob] webhook with invalid HMAC rejected')
      return res.status(401).json({ error: 'Invalid HMAC' })
    }

    const order = transaction.order && typeof transaction.order === 'object' ? transaction.order : {}
    const reference = String(order.merchant_order_id ?? transaction.merchant_order_id ?? '')
    if (!reference) return res.json({ received: true, matched: false })

    const existing = await repo.getPaymentByReference(pool, reference)
    if (!existing) {
      // Valid signature but nothing to apply: acknowledge so Paymob stops retrying.
      logger.warn('[paymob] verified callback for unknown reference:', reference)
      return res.json({ received: true, matched: false })
    }

    const amountMatches = Number(transaction.amount_cents) === Number(existing.amount_cents)
    let status = 'declined'
    if (transaction.pending === true) status = 'pending'
    else if (transaction.success === true) status = amountMatches ? 'paid' : 'mismatch'

    const result = await repo.applyVerifiedTransaction(pool, { reference, transaction, status, amountMatches })
    logger.info('[paymob] webhook', reference, status, result.applied ? 'applied' : result.reason)
    return res.json({ received: true, matched: result.applied })
  }))

  app.get('/payment-result', (_req, res) => {
    res.status(200).type('html').send(`<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>NFC Cardholder payment</title>
    <style>
      body { font-family: system-ui, sans-serif; margin: 0; display: grid; place-items: center;
             min-height: 100vh; background: #0d0f14; color: #e8eaf0; }
      main { max-width: 26rem; padding: 2rem; text-align: center; }
      p { color: #a6adbb; line-height: 1.5; }
    </style>
  </head>
  <body>
    <main>
      <h1>Payment submitted</h1>
      <p>You can return to the NFC Cardholder app and check the payment status there.</p>
      <p>This page does not change any payment record; the app only trusts the
      HMAC-verified callback that Paymob sends to this server.</p>
    </main>
  </body>
</html>`)
  })

  app.use((_req, res) => {
    res.status(404).json({ error: 'Not found' })
  })

  app.use((err, _req, res, _next) => {
    if (err && err.type === 'entity.parse.failed') {
      return res.status(400).json({ error: 'Invalid JSON' })
    }
    logger.error('[server] unhandled error:', err && err.message)
    return res.status(500).json({ error: 'Server error' })
  })

  return app
}

module.exports = { createApp, amountToCents }
