const crypto = require('crypto')

/**
 * The 20 transaction fields Paymob concatenates, in this exact order, before
 * hashing with HMAC-SHA512. Sources: Paymob's HMAC transaction callback docs.
 * POST (processed) callbacks read them from body.obj.
 */
const TRANSACTION_FIELDS = [
  'amount_cents',
  'created_at',
  'currency',
  'error_occured',
  'has_parent_transaction',
  'id',
  'integration_id',
  'is_3d_secure',
  'is_auth',
  'is_capture',
  'is_refunded',
  'is_standalone_payment',
  'is_voided',
  'order.id',
  'owner',
  'pending',
  'source_data.pan',
  'source_data.sub_type',
  'source_data.type',
  'success',
]

function readPath(source, path) {
  return path.split('.').reduce((value, key) => {
    if (value === null || value === undefined) return undefined
    return value[key]
  }, source)
}

/** Builds the unsigned string exactly as Paymob does (no separators). */
function transactionHmacString(transaction) {
  return TRANSACTION_FIELDS.map((path) => {
    const value = readPath(transaction, path)
    return value === null || value === undefined ? '' : String(value)
  }).join('')
}

/** Computes the hex HMAC-SHA512 of the transaction, using the merchant secret. */
function signTransaction(transaction, hmacSecret) {
  return crypto.createHmac('sha512', hmacSecret).update(transactionHmacString(transaction)).digest('hex')
}

/** Timing-safe comparison of the received `hmac` query value with the computed one. */
function verifyTransactionHmac(transaction, receivedHmac, hmacSecret) {
  if (!hmacSecret) return false
  if (typeof receivedHmac !== 'string' || !/^[a-f0-9]{128}$/i.test(receivedHmac)) return false
  const computed = Buffer.from(signTransaction(transaction, hmacSecret), 'utf8')
  const received = Buffer.from(receivedHmac.toLowerCase(), 'utf8')
  if (computed.length !== received.length) return false
  return crypto.timingSafeEqual(computed, received)
}

module.exports = {
  TRANSACTION_FIELDS,
  transactionHmacString,
  signTransaction,
  verifyTransactionHmac,
}
