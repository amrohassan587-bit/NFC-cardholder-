const fs = require('fs')
const path = require('path')

const MIGRATIONS_DIR = path.join(__dirname, '..', 'migrations')
// Arbitrary constant so two servers booting at once cannot apply the same
// migration twice; the lock is released when the transaction ends.
const ADVISORY_LOCK = 918273645

/**
 * Applies every .sql file in migrations/ that has not been recorded yet, in
 * filename order, each inside its own transaction.
 */
async function runMigrations(pool, logger = console) {
  await pool.query(
    'create table if not exists schema_migrations (name text primary key, applied_at timestamptz not null default now())',
  )
  const files = fs
    .readdirSync(MIGRATIONS_DIR)
    .filter((name) => name.endsWith('.sql'))
    .sort()

  const applied = []
  for (const file of files) {
    const client = await pool.connect()
    try {
      await client.query('begin')
      await client.query('select pg_advisory_xact_lock($1)', [ADVISORY_LOCK])
      const done = await client.query('select 1 from schema_migrations where name = $1', [file])
      if (done.rowCount > 0) {
        await client.query('commit')
        continue
      }
      const sql = fs.readFileSync(path.join(MIGRATIONS_DIR, file), 'utf8')
      await client.query(sql)
      await client.query('insert into schema_migrations (name) values ($1)', [file])
      await client.query('commit')
      applied.push(file)
      logger.info(`[db] applied migration ${file}`)
    } catch (error) {
      await client.query('rollback').catch(() => {})
      throw new Error(`Migration ${file} failed: ${error.message}`)
    } finally {
      client.release()
    }
  }
  return applied
}

module.exports = { runMigrations, MIGRATIONS_DIR }
