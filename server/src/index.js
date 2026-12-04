require('dotenv').config()
const { createApp } = require('./app')
const { createPool } = require('./db')
const { runMigrations } = require('./migrate')

const REQUIRED = [
  'DATABASE_URL',
  'PAYMOB_SECRET_KEY',
  'PAYMOB_PUBLIC_KEY',
  'PAYMOB_INTEGRATION_ID',
  'PAYMOB_HMAC_SECRET',
  'PUBLIC_BASE_URL',
]

function readConfig(env) {
  const missing = REQUIRED.filter((name) => !env[name] || !String(env[name]).trim())
  if (missing.length) {
    throw new Error(`Missing required environment variables: ${missing.join(', ')}`)
  }
  const publicBaseUrl = String(env.PUBLIC_BASE_URL).replace(/\/+$/, '')
  if (!/^https:\/\//i.test(publicBaseUrl) && !/^http:\/\/localhost(:\d+)?$/i.test(publicBaseUrl)) {
    throw new Error('PUBLIC_BASE_URL must be a public https:// URL so Paymob can reach the webhook')
  }

  const integer = (name, fallback) => {
    const value = Number(env[name])
    return Number.isFinite(value) && value > 0 ? value : fallback
  }

  return {
    databaseUrl: String(env.DATABASE_URL).trim(),
    secretKey: String(env.PAYMOB_SECRET_KEY).trim(),
    publicKey: String(env.PAYMOB_PUBLIC_KEY).trim(),
    integrationId: String(env.PAYMOB_INTEGRATION_ID).trim(),
    hmacSecret: String(env.PAYMOB_HMAC_SECRET).trim(),
    publicBaseUrl,
    apiBase: env.PAYMOB_API_BASE || 'https://accept.paymob.com',
    checkoutBase: env.PAYMOB_CHECKOUT_BASE || 'https://eg.checkout.paymob.com',
    currency: env.PAYMOB_CURRENCY || 'EGP',
    minAmountCents: integer('MIN_AMOUNT_EGP', 1) * 100,
    maxAmountCents: integer('MAX_AMOUNT_EGP', 50000) * 100,
    sessionTtlDays: integer('SESSION_TTL_DAYS', 30),
    allowedOrigins: String(env.ALLOWED_ORIGINS || 'https://localhost,capacitor://localhost')
      .split(',')
      .map((origin) => origin.trim())
      .filter(Boolean),
    rateLimits: {
      authMax: integer('RATE_LIMIT_AUTH_MAX', 20),
      authWindowMs: integer('RATE_LIMIT_AUTH_WINDOW_MINUTES', 15) * 60_000,
      paymentMax: integer('RATE_LIMIT_PAYMENT_MAX', 30),
      paymentWindowMs: integer('RATE_LIMIT_PAYMENT_WINDOW_MINUTES', 60) * 60_000,
    },
    billing: {
      firstName: env.BILLING_FIRST_NAME || 'NFC',
      lastName: env.BILLING_LAST_NAME || 'Cardholder',
      email: env.BILLING_EMAIL || 'test@example.com',
      phone: env.BILLING_PHONE || '+201000000000',
    },
  }
}

async function main() {
  let config
  try {
    config = readConfig(process.env)
  } catch (error) {
    console.error(`[server] ${error.message}`)
    console.error('[server] Copy .env.example to .env and fill in the values.')
    process.exit(1)
  }

  const pool = createPool({ connectionString: config.databaseUrl })
  try {
    await pool.query('select 1')
  } catch (error) {
    console.error(`[server] cannot reach the database: ${error.message}`)
    process.exit(1)
  }

  if (process.env.MIGRATIONS_ON_START !== 'false') {
    try {
      await runMigrations(pool)
    } catch (error) {
      console.error(`[server] ${error.message}`)
      process.exit(1)
    }
  }

  const app = createApp({ config, pool })
  const port = Number(process.env.PORT) || 3000
  const server = app.listen(port, '0.0.0.0', () => {
    console.log(`[server] listening on http://0.0.0.0:${port}`)
    console.log(`[server] callbacks: ${config.publicBaseUrl}/webhook/paymob`)
    console.log('[server] accounts use bearer sessions; Paymob test/live mode comes from the keys')
  })

  const shutdown = async (signal) => {
    console.log(`[server] ${signal} received, shutting down`)
    if (app.locals.stopRateLimitPrune) app.locals.stopRateLimitPrune()
    server.close(async () => {
      await pool.end().catch(() => {})
      process.exit(0)
    })
    setTimeout(() => process.exit(1), 10_000).unref()
  }
  process.on('SIGTERM', () => shutdown('SIGTERM'))
  process.on('SIGINT', () => shutdown('SIGINT'))
}

if (require.main === module) {
  main().catch((error) => {
    console.error('[server] fatal:', error)
    process.exit(1)
  })
}

module.exports = { readConfig }
