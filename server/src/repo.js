const crypto = require('crypto')

/** All SQL for accounts, sessions, payments and the ledger lives here. */

function publicUser(row) {
  return {
    id: row.id,
    email: row.email,
    displayName: row.display_name,
    createdAt: row.created_at,
  }
}

async function createUser(pool, { email, passwordHash, displayName }) {
  const { rows } = await pool.query(
    `insert into users (id, email, password_hash, display_name)
     values ($1, $2, $3, $4)
     returning *`,
    [crypto.randomUUID(), email, passwordHash, displayName],
  )
  return rows[0]
}

async function findUserByEmail(pool, email) {
  const { rows } = await pool.query('select * from users where lower(email) = lower($1)', [email])
  return rows[0] ?? null
}

async function findUserById(pool, id) {
  const { rows } = await pool.query('select * from users where id = $1', [id])
  return rows[0] ?? null
}

async function createSession(pool, { userId, tokenHash, ttlDays, userAgent = null }) {
  const { rows } = await pool.query(
    `insert into sessions (id, user_id, token_hash, expires_at, user_agent)
     values ($1, $2, $3, now() + ($4 || ' days')::interval, $5)
     returning id, created_at, expires_at`,
    [crypto.randomUUID(), userId, tokenHash, String(ttlDays), typeof userAgent === 'string' ? userAgent.slice(0, 200) : null],
  )
  return rows[0]
}

/** Returns the session and its user, only for a live (unexpired, unrevoked) token. */
async function findSessionByTokenHash(pool, tokenHash) {
  const { rows } = await pool.query(
    `select s.id as session_id, s.expires_at, u.*
     from sessions s
     join users u on u.id = s.user_id
     where s.token_hash = $1
       and s.revoked_at is null
       and s.expires_at > now()
       and u.disabled_at is null`,
    [tokenHash],
  )
  if (!rows[0]) return null
  return { sessionId: rows[0].session_id, expiresAt: rows[0].expires_at, user: rows[0] }
}

async function touchSession(pool, sessionId) {
  await pool.query('update sessions set last_seen_at = now() where id = $1', [sessionId])
}

async function revokeSession(pool, sessionId, userId) {
  const { rowCount } = await pool.query(
    'update sessions set revoked_at = now() where id = $1 and user_id = $2 and revoked_at is null',
    [sessionId, userId],
  )
  return rowCount > 0
}

async function listSessions(pool, userId, currentSessionId) {
  const { rows } = await pool.query(
    `select id, created_at, last_seen_at, expires_at, user_agent
     from sessions
     where user_id = $1 and revoked_at is null and expires_at > now()
     order by last_seen_at desc`,
    [userId],
  )
  return rows.map((row) => ({
    id: row.id,
    createdAt: row.created_at,
    lastSeenAt: row.last_seen_at,
    expiresAt: row.expires_at,
    userAgent: row.user_agent,
    current: row.id === currentSessionId,
  }))
}

async function createPayment(pool, { userId, reference, amountCents, currency, intentionId }) {
  const { rows } = await pool.query(
    `insert into payments (id, user_id, reference, intention_id, amount_cents, currency, status)
     values ($1, $2, $3, $4, $5, $6, 'pending')
     returning *`,
    [crypto.randomUUID(), userId, reference, intentionId, amountCents, currency],
  )
  return rows[0]
}

function paymentView(row) {
  return {
    reference: row.reference,
    status: row.status,
    verified: row.verified === true,
    amountCents: Number(row.amount_cents),
    currency: row.currency,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  }
}

async function getPaymentForUser(pool, reference, userId) {
  const { rows } = await pool.query('select * from payments where reference = $1 and user_id = $2', [
    reference,
    userId,
  ])
  return rows[0] ?? null
}

async function getPaymentByReference(pool, reference) {
  const { rows } = await pool.query('select * from payments where reference = $1', [reference])
  return rows[0] ?? null
}

async function listPaymentsForUser(pool, userId, limit = 50) {
  const { rows } = await pool.query(
    'select * from payments where user_id = $1 order by created_at desc limit $2',
    [userId, limit],
  )
  return rows.map(paymentView)
}

/**
 * Applies one verified callback. Returns applied:false for an unknown reference
 * or an already-seen transaction id, so retries cannot double-count a payment.
 */
async function applyVerifiedTransaction(pool, { reference, transaction, status, amountMatches }) {
  const transactionId = transaction.id !== undefined && transaction.id !== null ? String(transaction.id) : null
  const client = await pool.connect()
  try {
    await client.query('begin')
    const { rows } = await client.query('select * from payments where reference = $1 for update', [reference])
    const payment = rows[0]
    if (!payment) {
      await client.query('rollback')
      return { applied: false, reason: 'unknown_reference' }
    }

    const event = await client.query(
      `insert into payment_events (id, payment_id, transaction_id, status, amount_cents)
       values ($1, $2, $3, $4, $5)
       on conflict (transaction_id) do nothing
       returning id`,
      [crypto.randomUUID(), payment.id, transactionId, status, Number(transaction.amount_cents) || 0],
    )
    if (event.rowCount === 0) {
      await client.query('rollback')
      return { applied: false, reason: 'duplicate' }
    }

    await client.query(
      `update payments
       set status = $2,
           amount_matches = $3,
           transaction_id = coalesce(transaction_id, $4),
           paymob_order_id = $5,
           verified = true,
           updated_at = now()
       where id = $1`,
      [
        payment.id,
        status,
        amountMatches,
        transactionId,
        transaction.order && transaction.order.id !== undefined ? String(transaction.order.id) : null,
      ],
    )

    if (status === 'paid') {
      await client.query(
        `insert into ledger_entries (id, user_id, payment_id, kind, direction, amount_cents, currency, transaction_id)
         values ($1, $2, $3, 'deposit', 'credit', $4, $5, $6)
         on conflict (transaction_id, kind) do nothing`,
        [crypto.randomUUID(), payment.user_id, payment.id, Number(payment.amount_cents), payment.currency, transactionId],
      )
    }

    await client.query('commit')
    return { applied: true, reason: 'applied' }
  } catch (error) {
    await client.query('rollback').catch(() => {})
    throw error
  } finally {
    client.release()
  }
}

async function listLedger(pool, userId, limit = 100) {
  const { rows } = await pool.query(
    `select l.id, l.kind, l.direction, l.amount_cents, l.currency, l.transaction_id, l.created_at,
            p.reference
     from ledger_entries l
     left join payments p on p.id = l.payment_id
     where l.user_id = $1
     order by l.created_at desc
     limit $2`,
    [userId, limit],
  )
  return rows.map((row) => ({
    id: row.id,
    kind: row.kind,
    direction: row.direction,
    amountCents: Number(row.amount_cents),
    currency: row.currency,
    transactionId: row.transaction_id,
    reference: row.reference,
    createdAt: row.created_at,
  }))
}

/** Net total per currency of verified ledger entries. */
async function ledgerTotals(pool, userId) {
  const { rows } = await pool.query(
    `select currency,
            sum(case when direction = 'credit' then amount_cents else -amount_cents end)::bigint as net_cents,
            count(*)::int as entries
     from ledger_entries
     where user_id = $1
     group by currency`,
    [userId],
  )
  return rows.map((row) => ({
    currency: row.currency,
    netCents: Number(row.net_cents),
    entries: row.entries,
  }))
}

async function userSummary(pool, userId) {
  const { rows } = await pool.query(
    `select
       (select count(*)::int from payments where user_id = $1) as payments,
       (select count(*)::int from ledger_entries where user_id = $1) as ledger_entries`,
    [userId],
  )
  return { payments: rows[0].payments, ledgerEntries: rows[0].ledger_entries }
}

module.exports = {
  publicUser,
  createUser,
  findUserByEmail,
  findUserById,
  createSession,
  findSessionByTokenHash,
  touchSession,
  revokeSession,
  listSessions,
  createPayment,
  paymentView,
  getPaymentForUser,
  getPaymentByReference,
  listPaymentsForUser,
  applyVerifiedTransaction,
  listLedger,
  ledgerTotals,
  userSummary,
}
