const fs = require('fs')
const net = require('net')
const os = require('os')
const path = require('path')
const { once } = require('node:events')

const EmbeddedPostgres = require('embedded-postgres').default
const { createPool } = require('../src/db')
const { runMigrations } = require('../src/migrate')
const { createApp } = require('../src/app')
const { signTransaction } = require('../src/hmac')

const silentLogger = { info() {}, warn() {}, error() {} }
const CLIENT_SECRET = 'cs_test_secret'
const HMAC_SECRET = 'test-hmac-secret'

async function freePort() {
  const server = net.createServer()
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  const { port } = server.address()
  await new Promise((resolve) => server.close(resolve))
  return port
}

/** A mocked Paymob Intention API: records calls, returns a client secret. */
function paymobMock() {
  const calls = []
  const fetchImpl = async (url, init) => {
    calls.push({ url, init, payload: JSON.parse(init.body) })
    return new Response(JSON.stringify({ id: 424242, client_secret: CLIENT_SECRET }), {
      status: 201,
      headers: { 'Content-Type': 'application/json' },
    })
  }
  return { calls, fetchImpl }
}

function makeConfig(overrides = {}) {
  return {
    secretKey: 'sk_test_secret',
    publicKey: 'pk_test_public',
    integrationId: '1234',
    hmacSecret: HMAC_SECRET,
    publicBaseUrl: 'https://pay.example.test',
    apiBase: 'https://accept.paymob.test',
    checkoutBase: 'https://eg.checkout.paymob.test',
    currency: 'EGP',
    minAmountCents: 100,
    maxAmountCents: 5_000_000,
    sessionTtlDays: 30,
    allowedOrigins: ['https://localhost'],
    rateLimits: {
      authMax: 100,
      authWindowMs: 60_000,
      paymentMax: 100,
      paymentWindowMs: 60_000,
    },
    billing: {
      firstName: 'NFC',
      lastName: 'Cardholder',
      email: 'billing@example.com',
      phone: '+201000000000',
    },
    ...overrides,
  }
}

/**
 * Boots a throwaway Postgres cluster (embedded binaries, no root or Docker),
 * applies the real migrations and starts the real Express app on a random port.
 */
async function startTestServer({ overrides = {}, fetchImpl } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wallet-pg-'))
  const port = await freePort()
  const postgres = new EmbeddedPostgres({
    databaseDir: dir,
    user: 'wallet',
    password: 'wallet',
    port,
    persistent: false,
  })
  await postgres.initialise()
  await postgres.start()
  await postgres.createDatabase('wallet_test')

  const connectionString = `postgres://wallet:wallet@127.0.0.1:${port}/wallet_test`
  const pool = createPool({ connectionString, ssl: false })
  await runMigrations(pool, silentLogger)

  const mock = paymobMock()
  const config = makeConfig(overrides)
  const app = createApp({
    config,
    pool,
    fetchImpl: fetchImpl ?? mock.fetchImpl,
    logger: silentLogger,
  })
  const server = app.listen(0, '127.0.0.1')
  await once(server, 'listening')
  const base = `http://127.0.0.1:${server.address().port}`

  return {
    base,
    pool,
    config,
    mock,
    async close() {
      if (app.locals.stopRateLimitPrune) app.locals.stopRateLimitPrune()
      server.close()
      await once(server, 'close')
      await pool.end()
      await postgres.stop()
      fs.rmSync(dir, { recursive: true, force: true })
    },
  }
}

async function api(base, method, route, { token, body, headers = {} } = {}) {
  const response = await fetch(base + route, {
    method,
    headers: {
      ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...headers,
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  })
  const text = await response.text()
  let parsed = null
  if (text) {
    try {
      parsed = JSON.parse(text)
    } catch {
      parsed = text
    }
  }
  return { status: response.status, body: parsed, headers: response.headers }
}

async function registerUser(base, overrides = {}) {
  const email = overrides.email ?? `user-${Math.random().toString(36).slice(2, 10)}@example.com`
  const response = await api(base, 'POST', '/api/auth/register', {
    body: { email, password: overrides.password ?? 'correct horse battery', displayName: overrides.displayName },
  })
  if (response.status !== 201) {
    throw new Error(`register failed: ${response.status} ${JSON.stringify(response.body)}`)
  }
  return { email, token: response.body.token, user: response.body.user }
}

function transaction(reference, amountCents, success, id = 9001) {
  return {
    id,
    amount_cents: amountCents,
    created_at: '2026-12-04T15:00:00.000000',
    currency: 'EGP',
    error_occured: false,
    has_parent_transaction: false,
    integration_id: 1234,
    is_3d_secure: true,
    is_auth: false,
    is_capture: false,
    is_refunded: false,
    is_standalone_payment: true,
    is_voided: false,
    order: { id: 555, merchant_order_id: reference },
    owner: 42,
    pending: false,
    source_data: { pan: '2346', sub_type: 'MasterCard', type: 'card' },
    success,
  }
}

async function sendWebhook(base, transactionBody, hmac) {
  const query = hmac === undefined ? '' : `?hmac=${encodeURIComponent(hmac)}`
  return api(base, 'POST', `/webhook/paymob${query}`, {
    body: { type: 'TRANSACTION', obj: transactionBody },
  })
}

function sign(transactionBody) {
  return signTransaction(transactionBody, HMAC_SECRET)
}

module.exports = {
  startTestServer,
  api,
  registerUser,
  transaction,
  sendWebhook,
  sign,
  paymobMock,
  CLIENT_SECRET,
  HMAC_SECRET,
}
