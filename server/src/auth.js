const crypto = require('crypto')
const { promisify } = require('util')

const scrypt = promisify(crypto.scrypt)

const PARAMS = { N: 16384, r: 8, p: 1 }
const KEY_LENGTH = 64
const MAX_MEMORY = 64 * 1024 * 1024
const MIN_PASSWORD_LENGTH = 10
const MAX_PASSWORD_LENGTH = 200

/** scrypt$N$r$p$salt$hash — the salt and cost parameters travel with the hash. */
async function hashPassword(password) {
  const salt = crypto.randomBytes(16)
  const derived = await scrypt(password, salt, KEY_LENGTH, { ...PARAMS, maxmem: MAX_MEMORY })
  return ['scrypt', PARAMS.N, PARAMS.r, PARAMS.p, salt.toString('base64'), derived.toString('base64')].join('$')
}

async function verifyPassword(password, stored) {
  try {
    const [scheme, N, r, p, saltB64, hashB64] = String(stored).split('$')
    if (scheme !== 'scrypt') return false
    const expected = Buffer.from(hashB64, 'base64')
    const derived = await scrypt(password, Buffer.from(saltB64, 'base64'), expected.length, {
      N: Number(N),
      r: Number(r),
      p: Number(p),
      maxmem: MAX_MEMORY,
    })
    return derived.length === expected.length && crypto.timingSafeEqual(derived, expected)
  } catch {
    return false
  }
}

// Verified against for unknown accounts so a wrong email and a wrong password
// take about the same time.
let dummyHash = null
async function burnPasswordCheck(password) {
  if (!dummyHash) dummyHash = await hashPassword('this-is-not-a-real-password')
  await verifyPassword(password, dummyHash)
  return false
}

/** Opaque bearer token; only its hash is stored server-side. */
function newSessionToken() {
  const token = crypto.randomBytes(32).toString('base64url')
  return { token, tokenHash: hashToken(token) }
}

function hashToken(token) {
  return crypto.createHash('sha256').update(String(token)).digest('hex')
}

function isValidPassword(password) {
  return typeof password === 'string' && password.length >= MIN_PASSWORD_LENGTH && password.length <= MAX_PASSWORD_LENGTH
}

function normalizeEmail(email) {
  return typeof email === 'string' ? email.trim().toLowerCase() : ''
}

function isValidEmail(email) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email) && email.length <= 254
}

module.exports = {
  hashPassword,
  verifyPassword,
  burnPasswordCheck,
  newSessionToken,
  hashToken,
  isValidPassword,
  normalizeEmail,
  isValidEmail,
  MIN_PASSWORD_LENGTH,
}
