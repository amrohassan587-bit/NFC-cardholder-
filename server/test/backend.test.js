const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { once } = require('node:events')

const { createApp } = require('../src/app')
const { PaymentStore } = require('../src/store')
const { signTransaction } = require('../src/hmac')

const APP_TOKEN = 'test-token-1234567890abcdef'
const HMAC_SECRET = 'test-hmac-secret'
const CLIENT_SECRET = 'cs_test_secret'

const config = {
  secretKey: 'sk_test_secret',
  publicKey: 'pk_test_public',
  integrationId: '1234',
  hmacSecret: HMAC_SECRET,
  appToken: APP_TOKEN,
  publicBaseUrl: 'https://pay.example.test',
  apiBase: 'https://accept.paymob.test',
  checkoutBase: 'https://eg.checkout.paymob.test',
  currency: 'EGP',
  minAmountCents: 100,
  maxAmountCents: 5000000,
  allowedOrigins: ['https://localhost'],
  billing: {
    firstName: 'NFC',
    lastName: 'Cardholder',
    email: 'test@example.com',
    phone: '+201000000000',
  },
}

const silentLogger = { info() {}, warn() {}, error() {} }

function paymobMock() {
  const calls = []
  const fetchImpl = async (url, init) => {
    calls.push({ url, init })
    return new Response(JSON.stringify({ id: 424242, client_secret: CLIENT_SECRET }), {
      status: 201,
      headers: { 'Content-Type': 'application/json' },
    })
  }
  return { calls, fetchImpl }
}

async function withServer(fetchImpl, run) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'paymob-backend-test-'))
  const file = path.join(dir, 'payments.json')
  const store = new PaymentStore(file)
  const app = createApp({ config, store, fetchImpl, logger: silentLogger })
  const server = app.listen(0, '127.0.0.1')
  await once(server, 'listening')
  const base = `http://127.0.0.1:${server.address().port}`
  try {
    await run({ base, store, file })
  } finally {
    await store.flush()
    server.close()
    await once(server, 'close')
    fs.rmSync(dir, { recursive: true, force: true })
  }
}

async function postJson(base, route, body, headers = {}) {
  const response = await fetch(base + route, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...headers },
    body: JSON.stringify(body),
  })
  return { status: response.status, body: await response.json() }
}

function createPayment(base, amountEgp = 100) {
  return postJson(base, '/api/payments', { amountEgp }, { 'X-App-Token': APP_TOKEN })
}

async function getStatus(base, reference, appToken = APP_TOKEN) {
  const response = await fetch(`${base}/api/payments/${encodeURIComponent(reference)}`, {
    headers: appToken ? { 'X-App-Token': appToken } : {},
  })
  return { status: response.status, body: await response.json() }
}

async function sendWebhook(base, transaction, hmac) {
  const query = hmac === undefined ? '' : `?hmac=${encodeURIComponent(hmac)}`
  const response = await fetch(`${base}/webhook/paymob${query}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ type: 'TRANSACTION', obj: transaction }),
  })
  return { status: response.status, body: await response.json() }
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

test('payment route requires the app token', async () => {
  await withServer(paymobMock().fetchImpl, async ({ base }) => {
    const missing = await postJson(base, '/api/payments', { amountEgp: 100 })
    assert.equal(missing.status, 401)

    const wrong = await postJson(base, '/api/payments', { amountEgp: 100 }, { 'X-App-Token': 'wrong-token-wrong-token' })
    assert.equal(wrong.status, 401)

    const ok = await createPayment(base)
    assert.equal(ok.status, 201)
  })
})

test('creates an EGP intention and returns the region checkout URL', async () => {
  const mock = paymobMock()
  await withServer(mock.fetchImpl, async ({ base }) => {
    const created = await createPayment(base, 100)
    assert.equal(created.status, 201)
    assert.match(created.body.reference, /^WALLET-/)
    assert.equal(
      created.body.checkoutUrl,
      `https://eg.checkout.paymob.test/?publicKey=pk_test_public&clientSecret=${CLIENT_SECRET}`,
    )

    assert.equal(mock.calls.length, 1)
    const { url, init } = mock.calls[0]
    assert.equal(url, 'https://accept.paymob.test/v1/intention/')
    assert.equal(init.headers.Authorization, 'Token sk_test_secret')
    const payload = JSON.parse(init.body)
    assert.equal(payload.amount, 10000, 'amount is sent in piasters')
    assert.equal(payload.currency, 'EGP')
    assert.deepEqual(payload.payment_methods, [1234])
    assert.equal(payload.special_reference, created.body.reference)
    assert.equal(payload.billing_data.country, 'EGY')
    assert.equal(payload.notification_url, 'https://pay.example.test/webhook/paymob')
    assert.equal(payload.redirection_url, 'https://pay.example.test/payment-result')
  })
})

test('rejects invalid amounts before calling Paymob', async () => {
  const mock = paymobMock()
  await withServer(mock.fetchImpl, async ({ base }) => {
    for (const amountEgp of [0, -5, 1.005, 'abc', null]) {
      const response = await postJson(base, '/api/payments', { amountEgp }, { 'X-App-Token': APP_TOKEN })
      assert.equal(response.status, 400, `amount ${amountEgp} should be rejected`)
    }
    assert.equal(mock.calls.length, 0)
  })
})

test('rejects wrong and missing HMAC without changing state', async () => {
  await withServer(paymobMock().fetchImpl, async ({ base }) => {
    const created = await createPayment(base)
    const reference = created.body.reference
    const good = transaction(reference, 10000, true)

    const wrong = await sendWebhook(base, good, 'a'.repeat(128))
    assert.equal(wrong.status, 401)

    const missing = await sendWebhook(base, good)
    assert.equal(missing.status, 401)

    const malformed = await sendWebhook(base, good, 'not-a-hex-digest')
    assert.equal(malformed.status, 401)

    const status = await getStatus(base, reference)
    assert.equal(status.body.status, 'pending')
    assert.equal(status.body.verified, false)
  })
})

test('verifies a signed success, is idempotent and records the amount', async () => {
  await withServer(paymobMock().fetchImpl, async ({ base }) => {
    const created = await createPayment(base)
    const reference = created.body.reference
    const good = transaction(reference, 10000, true)
    const hmac = signTransaction(good, HMAC_SECRET)

    const applied = await sendWebhook(base, good, hmac)
    assert.equal(applied.status, 200)
    assert.equal(applied.body.matched, true)

    const status = await getStatus(base, reference)
    assert.equal(status.status, 200)
    assert.equal(status.body.status, 'paid')
    assert.equal(status.body.verified, true)
    assert.equal(status.body.amountCents, 10000)
    assert.equal(status.body.currency, 'EGP')

    const duplicate = await sendWebhook(base, good, hmac)
    assert.equal(duplicate.status, 200)
    assert.equal(duplicate.body.matched, false)
  })
})

test('persists a verified payment to disk', async () => {
  await withServer(paymobMock().fetchImpl, async ({ base, store, file }) => {
    const created = await createPayment(base)
    const good = transaction(created.body.reference, 10000, true)
    await sendWebhook(base, good, signTransaction(good, HMAC_SECRET))
    await store.flush()

    const reopened = new PaymentStore(file)
    const record = reopened.get(created.body.reference)
    assert.equal(record.status, 'paid')
    assert.equal(record.verified, true)
    assert.equal(record.amountCents, 10000)
  })
})

test('stores a declined transaction as declined', async () => {
  await withServer(paymobMock().fetchImpl, async ({ base }) => {
    const created = await createPayment(base, 25.5)
    const declined = transaction(created.body.reference, 2550, false, 9002)
    const sent = await sendWebhook(base, declined, signTransaction(declined, HMAC_SECRET))
    assert.equal(sent.body.matched, true)

    const status = await getStatus(base, created.body.reference)
    assert.equal(status.body.status, 'declined')
    assert.equal(status.body.verified, true)
  })
})

test('does not mark a successful payment paid when the amount differs', async () => {
  await withServer(paymobMock().fetchImpl, async ({ base }) => {
    const created = await createPayment(base, 50)
    const mismatched = transaction(created.body.reference, 9999, true, 9003)
    await sendWebhook(base, mismatched, signTransaction(mismatched, HMAC_SECRET))

    const status = await getStatus(base, created.body.reference)
    assert.equal(status.body.status, 'mismatch')
  })
})

test('acknowledges a signed callback for an unknown reference without matching', async () => {
  await withServer(paymobMock().fetchImpl, async ({ base }) => {
    const unknown = transaction('WALLET-does-not-exist', 10000, true, 9004)
    const sent = await sendWebhook(base, unknown, signTransaction(unknown, HMAC_SECRET))
    assert.equal(sent.status, 200)
    assert.equal(sent.body.matched, false)
  })
})

test('status route requires the token and 404s on unknown references', async () => {
  await withServer(paymobMock().fetchImpl, async ({ base }) => {
    const created = await createPayment(base)

    const noToken = await getStatus(base, created.body.reference, null)
    assert.equal(noToken.status, 401)

    const unknown = await getStatus(base, 'WALLET-missing')
    assert.equal(unknown.status, 404)
  })
})

test('a Paymob API failure is reported without creating a record', async () => {
  const failingFetch = async () =>
    new Response(JSON.stringify({ detail: 'Invalid integration id' }), {
      status: 400,
      headers: { 'Content-Type': 'application/json' },
    })
  await withServer(failingFetch, async ({ base, store }) => {
    const response = await createPayment(base)
    assert.equal(response.status, 502)
    assert.match(response.body.error, /Paymob rejected the intention/)
    assert.equal(store.records.size, 0)
  })
})
