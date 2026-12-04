const fs = require('fs')
const path = require('path')

/**
 * A small JSON-file store for payment records. It is intentionally boring:
 * no database dependency, atomic replace on write, serialised writes.
 * Replace it with a real database before running many payments in production.
 */
class PaymentStore {
  constructor(file) {
    this.file = file
    this.records = new Map()
    this.writeChain = Promise.resolve()
    this.load()
  }

  load() {
    try {
      const raw = fs.readFileSync(this.file, 'utf8')
      const parsed = JSON.parse(raw)
      for (const record of parsed.payments ?? []) {
        if (record && typeof record.reference === 'string') {
          this.records.set(record.reference, record)
        }
      }
    } catch (error) {
      if (error.code !== 'ENOENT') throw error
    }
  }

  get(reference) {
    const record = this.records.get(reference)
    return record ? { ...record } : null
  }

  /**
   * Creates the pending record for a new intention. The reference is always
   * generated server-side, so a client cannot pick someone else's reference.
   */
  create(record) {
    this.records.set(record.reference, { ...record, transactionIds: record.transactionIds ?? [] })
    this.persist()
  }

  /**
   * Applies a verified transaction. Returns false when the transaction was
   * already applied, so Paymob retries cannot double-count a payment.
   */
  applyTransaction(reference, transaction, status, amountMatches) {
    const record = this.records.get(reference)
    if (!record) return { applied: false, reason: 'unknown_reference' }

    const transactionId = transaction && transaction.id !== undefined ? String(transaction.id) : null
    if (transactionId && record.transactionIds.includes(transactionId)) {
      return { applied: false, reason: 'duplicate' }
    }

    record.status = status
    record.amountMatches = amountMatches
    record.transactionId = transactionId
    record.paymobOrderId = transaction && transaction.order ? String(transaction.order.id) : null
    record.verified = true
    record.updatedAt = new Date().toISOString()
    if (transactionId) record.transactionIds.push(transactionId)

    this.persist()
    return { applied: true, reason: 'applied' }
  }

  /** Waits for every queued write to finish (used on shutdown and in tests). */
  flush() {
    return this.writeChain
  }

  persist() {
    const payload = JSON.stringify({ payments: [...this.records.values()] }, null, 2)
    const target = this.file
    const temp = `${target}.${process.pid}.tmp`
    this.writeChain = this.writeChain
      .then(async () => {
        await fs.promises.mkdir(path.dirname(target), { recursive: true })
        await fs.promises.writeFile(temp, payload, { mode: 0o600 })
        await fs.promises.rename(temp, target)
      })
      .catch((error) => {
        console.error('[store] could not write payment records:', error.message)
      })
    return this.writeChain
  }
}

module.exports = { PaymentStore }
