const { Pool } = require('pg')

/**
 * Creates the connection pool. DATABASE_URL is the only required input; a
 * hosted database that needs TLS should include `?sslmode=require` in the URL
 * (node-postgres then negotiates TLS without pinning a CA), or set DB_SSL=require.
 */
function createPool({ connectionString, ssl = process.env.DB_SSL }) {
  if (!connectionString || !String(connectionString).trim()) {
    throw new Error('DATABASE_URL is required (postgres://user:password@host:5432/database)')
  }
  const wantsSsl = ssl === 'require' && !/sslmode=/i.test(connectionString)
  return new Pool({
    connectionString,
    max: Number(process.env.DB_POOL_MAX) || 10,
    connectionTimeoutMillis: 10000,
    idleTimeoutMillis: 30000,
    ssl: wantsSsl ? { rejectUnauthorized: false } : undefined,
  })
}

module.exports = { createPool }
