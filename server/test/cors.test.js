const test = require('node:test')
const assert = require('node:assert/strict')

const { startTestServer, api } = require('./harness')

test('same-host and configured origins are allowed, other origins are refused', async (t) => {
  const server = await startTestServer()
  t.after(() => server.close())

  const host = new URL(server.base).host

  const sameHost = await api(server.base, 'POST', '/api/auth/register', {
    headers: { Origin: `http://${host}` },
    body: { email: 'cors@example.com', password: 'a long enough password' },
  })
  assert.equal(sameHost.status, 201)
  assert.equal(sameHost.headers.get('access-control-allow-origin'), `http://${host}`)

  const configured = await api(server.base, 'GET', '/health', {
    headers: { Origin: 'https://localhost' },
  })
  assert.equal(configured.status, 200)
  assert.equal(configured.headers.get('access-control-allow-origin'), 'https://localhost')

  const foreign = await api(server.base, 'GET', '/health', {
    headers: { Origin: 'https://evil.example' },
  })
  assert.equal(foreign.status, 403)
  assert.equal(foreign.headers.get('access-control-allow-origin'), null)

  const preflight = await fetch(`${server.base}/api/payments`, {
    method: 'OPTIONS',
    headers: {
      Origin: 'https://localhost',
      'Access-Control-Request-Method': 'POST',
      'Access-Control-Request-Headers': 'authorization,content-type',
    },
  })
  assert.equal(preflight.status, 204)
  assert.equal(preflight.headers.get('access-control-allow-origin'), 'https://localhost')
  assert.match(preflight.headers.get('access-control-allow-headers'), /Authorization/i)

  const refusedPreflight = await fetch(`${server.base}/api/payments`, {
    method: 'OPTIONS',
    headers: { Origin: 'https://evil.example', 'Access-Control-Request-Method': 'POST' },
  })
  assert.equal(refusedPreflight.status, 403)
})
