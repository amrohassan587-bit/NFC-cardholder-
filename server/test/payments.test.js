const test = require('node:test')
const assert = require('node:assert/strict')

const {
  startTestServer,
  api,
  registerUser,
  transaction,
  sendWebhook,
  sign,
  CLIENT_SECRET,
} = require('./harness')

async function createPayment(base, token, amountEgp = 100) {
  return api(base, 'POST', '/api/payments', { token, body: { amountEgp } })
}

test('creating a payment requires a session and a valid amount', async (t) => {
  const server = await startTestServer()
  t.after(() => server.close())

  assert.equal((await api(server.base, 'POST', '/api/payments', { body: { amountEgp: 10 } })).status, 401)

  const { token } = await registerUser(server.base)
  for (const amountEgp of [0, -5, 1.005, 'abc', null, 60000]) {
    const response = await createPayment(server.base, token, amountEgp)
    assert.equal(response.status, 400, `amount ${amountEgp}`)
  }
  assert.equal(server.mock.calls.length, 0)
})

test('creates an EGP intention for the signed-in user and stores a pending payment', async (t) => {
  const server = await startTestServer()
  t.after(() => server.close())

  const { token, user } = await registerUser(server.base)
  const response = await createPayment(server.base, token, 100)
  assert.equal(response.status, 201)
  assert.match(response.body.reference, /^WALLET-/)
  assert.equal(
    response.body.checkoutUrl,
    `https://eg.checkout.paymob.test/?publicKey=pk_test_public&clientSecret=${CLIENT_SECRET}`,
  )

  const { url, init, payload } = server.mock.calls[0]
  assert.equal(url, 'https://accept.paymob.test/v1/intention/')
  assert.equal(init.headers.Authorization, 'Token sk_test_secret')
  assert.equal(payload.amount, 10000)
  assert.equal(payload.currency, 'EGP')
  assert.deepEqual(payload.payment_methods, [1234])
  assert.equal(payload.special_reference, response.body.reference)
  assert.equal(payload.billing_data.email, user.email)
  assert.equal(payload.billing_data.country, 'EGY')

  const row = await server.pool.query('select * from payments where reference = $1', [response.body.reference])
  assert.equal(row.rows[0].status, 'pending')
  assert.equal(row.rows[0].user_id, user.id)
  assert.equal(Number(row.rows[0].amount_cents), 10000)
})

test('one user cannot read another user\'s payment or ledger', async (t) => {
  const server = await startTestServer()
  t.after(() => server.close())

  const alice = await registerUser(server.base)
  const bob = await registerUser(server.base)
  const created = await createPayment(server.base, alice.token)
  const reference = created.body.reference

  const body = transaction(reference, 10000, true)
  await sendWebhook(server.base, body, sign(body))

  assert.equal((await api(server.base, 'GET', `/api/payments/${reference}`, { token: alice.token })).status, 200)
  assert.equal((await api(server.base, 'GET', `/api/payments/${reference}`, { token: bob.token })).status, 404)

  const bobLedger = await api(server.base, 'GET', '/api/me/ledger', { token: bob.token })
  assert.deepEqual(bobLedger.body.entries, [])
  assert.deepEqual(bobLedger.body.totals, [])

  const bobPayments = await api(server.base, 'GET', '/api/me/payments', { token: bob.token })
  assert.deepEqual(bobPayments.body.payments, [])
})

test('wrong, missing or malformed HMAC changes nothing', async (t) => {
  const server = await startTestServer()
  t.after(() => server.close())

  const { token } = await registerUser(server.base)
  const created = await createPayment(server.base, token)
  const reference = created.body.reference
  const good = transaction(reference, 10000, true)

  assert.equal((await sendWebhook(server.base, good, 'a'.repeat(128))).status, 401)
  assert.equal((await sendWebhook(server.base, good)).status, 401)
  assert.equal((await sendWebhook(server.base, good, 'not-a-hex-digest')).status, 401)

  const status = await api(server.base, 'GET', `/api/payments/${reference}`, { token })
  assert.equal(status.body.status, 'pending')
  assert.equal(status.body.verified, false)

  const events = await server.pool.query('select * from payment_events')
  assert.equal(events.rowCount, 0)
})

test('a signed success marks the payment paid and writes one ledger deposit', async (t) => {
  const server = await startTestServer()
  t.after(() => server.close())

  const { token } = await registerUser(server.base)
  const created = await createPayment(server.base, token, 42.5)
  const reference = created.body.reference
  const good = transaction(reference, 4250, true)

  const applied = await sendWebhook(server.base, good, sign(good))
  assert.equal(applied.status, 200)
  assert.equal(applied.body.matched, true)

  const status = await api(server.base, 'GET', `/api/payments/${reference}`, { token })
  assert.equal(status.body.status, 'paid')
  assert.equal(status.body.verified, true)
  assert.equal(status.body.amountCents, 4250)
  assert.equal(status.body.currency, 'EGP')

  const ledger = await api(server.base, 'GET', '/api/me/ledger', { token })
  assert.equal(ledger.body.entries.length, 1)
  assert.equal(ledger.body.entries[0].kind, 'deposit')
  assert.equal(ledger.body.entries[0].direction, 'credit')
  assert.equal(ledger.body.entries[0].amountCents, 4250)
  assert.equal(ledger.body.entries[0].reference, reference)
  assert.deepEqual(ledger.body.totals, [{ currency: 'EGP', netCents: 4250, entries: 1 }])

  // Paymob retries the same processed callback: no second deposit.
  const duplicate = await sendWebhook(server.base, good, sign(good))
  assert.equal(duplicate.status, 200)
  assert.equal(duplicate.body.matched, false)

  const again = await api(server.base, 'GET', '/api/me/ledger', { token })
  assert.equal(again.body.entries.length, 1)
  assert.deepEqual(again.body.totals, [{ currency: 'EGP', netCents: 4250, entries: 1 }])
})

test('declined and amount-mismatched callbacks are recorded but never credited', async (t) => {
  const server = await startTestServer()
  t.after(() => server.close())

  const { token } = await registerUser(server.base)

  const declinedRef = (await createPayment(server.base, token, 25)).body.reference
  const declined = transaction(declinedRef, 2500, false, 9002)
  await sendWebhook(server.base, declined, sign(declined))
  const declinedStatus = await api(server.base, 'GET', `/api/payments/${declinedRef}`, { token })
  assert.equal(declinedStatus.body.status, 'declined')
  assert.equal(declinedStatus.body.verified, true)

  const mismatchRef = (await createPayment(server.base, token, 50)).body.reference
  const mismatched = transaction(mismatchRef, 9999, true, 9003)
  await sendWebhook(server.base, mismatched, sign(mismatched))
  const mismatchStatus = await api(server.base, 'GET', `/api/payments/${mismatchRef}`, { token })
  assert.equal(mismatchStatus.body.status, 'mismatch')

  const ledger = await api(server.base, 'GET', '/api/me/ledger', { token })
  assert.deepEqual(ledger.body.entries, [])
  assert.deepEqual(ledger.body.totals, [])
})

test('a signed callback for an unknown reference or without an id is not applied', async (t) => {
  const server = await startTestServer()
  t.after(() => server.close())

  const unknown = transaction('WALLET-does-not-exist', 10000, true, 9004)
  const ack = await sendWebhook(server.base, unknown, sign(unknown))
  assert.equal(ack.status, 200)
  assert.equal(ack.body.matched, false)

  const noId = { ...transaction('WALLET-does-not-exist', 10000, true), id: undefined }
  noId.id = undefined
  delete noId.id
  const missingId = await sendWebhook(server.base, noId, sign(noId))
  assert.equal(missingId.status, 400)
})

test('a Paymob rejection returns 502 and creates no payment row', async (t) => {
  const failingFetch = async () =>
    new Response(JSON.stringify({ detail: 'Invalid integration id' }), {
      status: 400,
      headers: { 'Content-Type': 'application/json' },
    })
  const server = await startTestServer({ fetchImpl: failingFetch })
  t.after(() => server.close())

  const { token } = await registerUser(server.base)
  const response = await createPayment(server.base, token)
  assert.equal(response.status, 502)
  assert.match(response.body.error, /Paymob rejected the intention/)

  const rows = await server.pool.query('select count(*)::int as count from payments')
  assert.equal(rows.rows[0].count, 0)
})

test('the health route reports the database state', async (t) => {
  const server = await startTestServer()
  t.after(() => server.close())

  const health = await api(server.base, 'GET', '/health')
  assert.equal(health.status, 200)
  assert.equal(health.body.database, 'up')
  assert.equal(health.body.ok, true)
})
