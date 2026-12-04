const test = require('node:test')
const assert = require('node:assert/strict')

const { startTestServer, api, registerUser } = require('./harness')

test('registration creates an account, hashes the password and returns a session', async (t) => {
  const server = await startTestServer()
  t.after(() => server.close())

  const response = await api(server.base, 'POST', '/api/auth/register', {
    body: { email: '  Alice@Example.com ', password: 'correct horse battery', displayName: 'Alice' },
  })
  assert.equal(response.status, 201)
  assert.ok(response.body.token.length >= 40)
  assert.equal(response.body.user.email, 'alice@example.com')
  assert.equal(response.body.user.displayName, 'Alice')
  assert.equal(response.body.user.password_hash, undefined)

  const stored = await server.pool.query('select password_hash from users where email = $1', ['alice@example.com'])
  assert.match(stored.rows[0].password_hash, /^scrypt\$/)
  assert.ok(!stored.rows[0].password_hash.includes('correct horse battery'))

  const me = await api(server.base, 'GET', '/api/me', { token: response.body.token })
  assert.equal(me.status, 200)
  assert.equal(me.body.user.email, 'alice@example.com')
})

test('rejects a duplicate email regardless of case and weak credentials', async (t) => {
  const server = await startTestServer()
  t.after(() => server.close())

  const first = await registerUser(server.base, { email: 'bob@example.com' })
  assert.ok(first.token)

  const duplicate = await api(server.base, 'POST', '/api/auth/register', {
    body: { email: 'BOB@example.com', password: 'another long password' },
  })
  assert.equal(duplicate.status, 409)

  for (const body of [
    { email: 'not-an-email', password: 'long enough password' },
    { email: 'ok@example.com', password: 'short' },
    { email: 'ok@example.com' },
  ]) {
    const response = await api(server.base, 'POST', '/api/auth/register', { body })
    assert.equal(response.status, 400, JSON.stringify(body))
  }
})

test('login succeeds only with the right password', async (t) => {
  const server = await startTestServer()
  t.after(() => server.close())

  await registerUser(server.base, { email: 'carol@example.com', password: 'a very good password' })

  const wrong = await api(server.base, 'POST', '/api/auth/login', {
    body: { email: 'carol@example.com', password: 'a very bad password' },
  })
  assert.equal(wrong.status, 401)

  const unknown = await api(server.base, 'POST', '/api/auth/login', {
    body: { email: 'nobody@example.com', password: 'a very good password' },
  })
  assert.equal(unknown.status, 401)

  const ok = await api(server.base, 'POST', '/api/auth/login', {
    body: { email: 'CAROL@example.com', password: 'a very good password' },
  })
  assert.equal(ok.status, 200)
  assert.ok(ok.body.token)
})

test('logout revokes the token it was called with', async (t) => {
  const server = await startTestServer()
  t.after(() => server.close())

  const { token } = await registerUser(server.base)
  assert.equal((await api(server.base, 'GET', '/api/me', { token })).status, 200)

  const logout = await api(server.base, 'POST', '/api/auth/logout', { token })
  assert.equal(logout.status, 204)
  assert.equal((await api(server.base, 'GET', '/api/me', { token })).status, 401)
})

test('sessions are listed and one device can be signed out without the others', async (t) => {
  const server = await startTestServer()
  t.after(() => server.close())

  const first = await registerUser(server.base)
  const second = await api(server.base, 'POST', '/api/auth/login', {
    body: { email: first.email, password: 'correct horse battery' },
  })
  assert.equal(second.status, 200)

  const list = await api(server.base, 'GET', '/api/me/sessions', { token: first.token })
  assert.equal(list.status, 200)
  assert.equal(list.body.sessions.length, 2)
  assert.equal(list.body.sessions.filter((session) => session.current).length, 1)

  const other = list.body.sessions.find((session) => !session.current)
  const revoked = await api(server.base, 'DELETE', `/api/me/sessions/${other.id}`, { token: first.token })
  assert.equal(revoked.status, 204)

  assert.equal((await api(server.base, 'GET', '/api/me', { token: second.body.token })).status, 401)
  assert.equal((await api(server.base, 'GET', '/api/me', { token: first.token })).status, 200)

  const stranger = await registerUser(server.base)
  const foreign = await api(server.base, 'DELETE', `/api/me/sessions/${list.body.sessions[0].id}`, {
    token: stranger.token,
  })
  assert.equal(foreign.status, 404)
})

test('an expired or missing session is rejected', async (t) => {
  const server = await startTestServer()
  t.after(() => server.close())

  const { token } = await registerUser(server.base)
  await server.pool.query("update sessions set expires_at = now() - interval '1 minute'")

  assert.equal((await api(server.base, 'GET', '/api/me', { token })).status, 401)
  assert.equal((await api(server.base, 'GET', '/api/me')).status, 401)
  assert.equal((await api(server.base, 'GET', '/api/me', { token: 'x'.repeat(43) })).status, 401)
  assert.equal((await api(server.base, 'GET', '/api/me/ledger')).status, 401)
  assert.equal((await api(server.base, 'GET', '/api/me/payments')).status, 401)
})

test('login attempts are rate limited', async (t) => {
  const server = await startTestServer({
    overrides: {
      rateLimits: { authMax: 3, authWindowMs: 60_000, paymentMax: 100, paymentWindowMs: 60_000 },
    },
  })
  t.after(() => server.close())

  const attempts = []
  for (let i = 0; i < 4; i += 1) {
    attempts.push(
      await api(server.base, 'POST', '/api/auth/login', {
        body: { email: 'nobody@example.com', password: 'wrong password here' },
      }),
    )
  }
  assert.deepEqual(
    attempts.map((attempt) => attempt.status),
    [401, 401, 401, 429],
  )
  assert.ok(attempts[3].headers.get('retry-after'))
})

