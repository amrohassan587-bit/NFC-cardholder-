require('dotenv').config()
const path = require('path')
const { createApp } = require('./app')
const { PaymentStore } = require('./store')

function readConfig(env) {
  const required = [
    'PAYMOB_SECRET_KEY',
    'PAYMOB_PUBLIC_KEY',
    'PAYMOB_INTEGRATION_ID',
    'PAYMOB_HMAC_SECRET',
    'APP_TOKEN',
    'PUBLIC_BASE_URL',
  ]
  const missing = required.filter((name) => !env[name] || !String(env[name]).trim())
  if (missing.length) {
    throw new Error(`Missing required environment variables: ${missing.join(', ')}`)
  }
  if (String(env.APP_TOKEN).length < 16) {
    throw new Error('APP_TOKEN must be at least 16 characters (use: openssl rand -hex 32)')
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
    secretKey: String(env.PAYMOB_SECRET_KEY).trim(),
    publicKey: String(env.PAYMOB_PUBLIC_KEY).trim(),
    integrationId: String(env.PAYMOB_INTEGRATION_ID).trim(),
    hmacSecret: String(env.PAYMOB_HMAC_SECRET).trim(),
    appToken: String(env.APP_TOKEN).trim(),
    publicBaseUrl,
    apiBase: env.PAYMOB_API_BASE || 'https://accept.paymob.com',
    checkoutBase: env.PAYMOB_CHECKOUT_BASE || 'https://eg.checkout.paymob.com',
    currency: env.PAYMOB_CURRENCY || 'EGP',
    minAmountCents: integer('MIN_AMOUNT_EGP', 1) * 100,
    maxAmountCents: integer('MAX_AMOUNT_EGP', 50000) * 100,
    allowedOrigins: String(env.ALLOWED_ORIGINS || 'https://localhost,capacitor://localhost')
      .split(',')
      .map((origin) => origin.trim())
      .filter(Boolean),
    billing: {
      firstName: env.BILLING_FIRST_NAME || 'NFC',
      lastName: env.BILLING_LAST_NAME || 'Cardholder',
      email: env.BILLING_EMAIL || 'test@example.com',
      phone: env.BILLING_PHONE || '+201000000000',
    },
  }
}

function main() {
  let config
  try {
    config = readConfig(process.env)
  } catch (error) {
    console.error(`[server] ${error.message}`)
    console.error('[server] Copy .env.example to .env and fill in the values.')
    process.exit(1)
  }

  const dataDir = path.resolve(process.env.DATA_DIR || './data')
  const store = new PaymentStore(path.join(dataDir, 'payments.json'))
  const app = createApp({ config, store })
  const port = Number(process.env.PORT) || 3000

  app.listen(port, '0.0.0.0', () => {
    console.log(`[server] listening on http://0.0.0.0:${port}`)
    console.log(`[server] callbacks: ${config.publicBaseUrl}/webhook/paymob`)
    console.log('[server] test mode is controlled by the Paymob keys, not by this server')
  })
}

if (require.main === module) main()

module.exports = { readConfig }
