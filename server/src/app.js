const crypto = require('crypto')
const express = require('express')
const cors = require('cors')
const { createIntention, PaymobError } = require('./intention')
const { verifyTransactionHmac } = require('./hmac')

function hash(value) {
  return crypto.createHash('sha256').update(String(value)).digest()
}

/** Constant-time shared-token check; hashing equalises the buffer lengths. */
function tokenMatches(provided, expected) {
  if (typeof provided !== 'string' || !expected) return false
  return crypto.timingSafeEqual(hash(provided), hash(expected))
}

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

function createApp({ config, store, fetchImpl = fetch, logger = console }) {
  const app = express()
  app.disable('x-powered-by')
  app.use(
    cors({
      origin: (origin, callback) => {
        if (!origin || config.allowedOrigins.includes(origin)) return callback(null, true)
        return callback(new Error('Origin not allowed'))
      },
      methods: ['GET', 'POST', 'OPTIONS'],
      allowedHeaders: ['Content-Type', 'X-App-Token'],
    }),
  )
  app.use(express.json({ limit: '32kb' }))

  function requireAppToken(req, res, next) {
    if (!tokenMatches(req.get('X-App-Token') ?? '', config.appToken)) {
      return res.status(401).json({ error: 'Unauthorized' })
    }
    return next()
  }

  app.get('/health', (_req, res) => {
    res.json({
      ok: true,
      paymob: {
        secretKey: Boolean(config.secretKey),
        publicKey: Boolean(config.publicKey),
        integrationId: Boolean(config.integrationId),
        hmacSecret: Boolean(config.hmacSecret),
      },
    })
  })

  app.post('/api/payments', requireAppToken, async (req, res) => {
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
      email: stringOr(bodyCustomer.email, config.billing.email),
      phone: stringOr(bodyCustomer.phone, config.billing.phone),
    }

    const reference = `WALLET-${crypto.randomUUID()}`
    try {
      const intention = await createIntention({
        amountCents: cents,
        reference,
        config,
        customer,
        fetchImpl,
      })
      store.create({
        reference,
        amountCents: cents,
        currency: config.currency,
        status: 'pending',
        intentionId: intention.intentionId,
        createdAt: new Date().toISOString(),
        updatedAt: null,
        verified: false,
        transactionId: null,
        paymobOrderId: null,
        amountMatches: null,
        transactionIds: [],
      })
      return res.status(201).json({
        success: true,
        reference,
        checkoutUrl: intention.checkoutUrl,
        intentionId: intention.intentionId,
      })
    } catch (err) {
      if (err instanceof PaymobError) {
        logger.error('[paymob] intention failed:', err.message, err.details ?? '')
        return res.status(err.status).json({ error: err.message })
      }
      logger.error('[paymob] unexpected error:', err.message)
      return res.status(500).json({ error: 'Could not create the payment' })
    }
  })

  app.get('/api/payments/:reference', requireAppToken, (req, res) => {
    const record = store.get(String(req.params.reference))
    if (!record) return res.status(404).json({ error: 'Unknown reference' })
    return res.json({
      reference: record.reference,
      status: record.status,
      verified: record.verified === true,
      amountCents: record.amountCents,
      currency: record.currency,
      updatedAt: record.updatedAt,
    })
  })

  // Paymob transaction processed callback. The HMAC is the only thing trusted;
  // a mismatch changes no state at all.
  app.post('/webhook/paymob', (req, res) => {
    const body = req.body && typeof req.body === 'object' ? req.body : {}
    const transaction = body.obj && typeof body.obj === 'object' ? body.obj : null
    if (!transaction) return res.status(400).json({ error: 'Missing transaction object' })

    const hmac = typeof req.query.hmac === 'string' ? req.query.hmac : ''
    if (!verifyTransactionHmac(transaction, hmac, config.hmacSecret)) {
      logger.warn('[paymob] webhook with invalid HMAC rejected')
      return res.status(401).json({ error: 'Invalid HMAC' })
    }

    const order = transaction.order && typeof transaction.order === 'object' ? transaction.order : {}
    const reference = String(order.merchant_order_id ?? transaction.merchant_order_id ?? '')
    const record = store.get(reference)
    if (!record) {
      // Valid signature but nothing to apply: acknowledge so Paymob stops retrying.
      logger.warn('[paymob] verified callback for unknown reference:', reference || '(none)')
      return res.json({ received: true, matched: false })
    }

    const amountMatches = Number(transaction.amount_cents) === Number(record.amountCents)
    let status = 'declined'
    if (transaction.pending === true) status = 'pending'
    else if (transaction.success === true) status = amountMatches ? 'paid' : 'mismatch'

    const result = store.applyTransaction(reference, transaction, status, amountMatches)
    logger.info('[paymob] webhook', reference, status, result.applied ? 'applied' : result.reason)
    return res.json({ received: true, matched: result.applied })
  })

  app.get('/payment-result', (_req, res) => {
    res
      .status(200)
      .type('html')
      .send(`<!doctype html>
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
    if (err && err.message === 'Origin not allowed') {
      return res.status(403).json({ error: 'Origin not allowed' })
    }
    logger.error('[server] unhandled error:', err && err.message)
    return res.status(500).json({ error: 'Server error' })
  })

  return app
}

module.exports = { createApp, amountToCents, tokenMatches }
