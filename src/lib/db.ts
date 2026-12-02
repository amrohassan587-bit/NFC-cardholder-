/**
 * IndexedDB persistence for the wallet.
 *
 * localStorage is a ~5 MB string store, so a growing payment history or a
 * receipt image can fill it and make every later save fail silently. The wallet
 * is written here as well (and read back on launch), while localStorage keeps a
 * synchronous mirror for an instant first paint. Every write reports success so
 * the UI can warn when nothing is being saved.
 */

const DB_NAME = 'nfc-cardholder'
const DB_VERSION = 1
const STORE = 'wallet'
const KEY = 'state'

let dbPromise: Promise<IDBDatabase | null> | null = null

function openDb(): Promise<IDBDatabase | null> {
  if (dbPromise) return dbPromise
  dbPromise = new Promise((resolve) => {
    if (typeof indexedDB === 'undefined') {
      resolve(null)
      return
    }
    let request: IDBOpenDBRequest
    try {
      request = indexedDB.open(DB_NAME, DB_VERSION)
    } catch {
      resolve(null)
      return
    }
    request.onupgradeneeded = () => {
      const db = request.result
      if (!db.objectStoreNames.contains(STORE)) db.createObjectStore(STORE)
    }
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => resolve(null)
    request.onblocked = () => resolve(null)
  })
  return dbPromise
}

/** Reads the stored wallet snapshot, or null when unavailable/empty. */
export async function readWallet(): Promise<unknown | null> {
  const db = await openDb()
  if (!db) return null
  return new Promise((resolve) => {
    try {
      const transaction = db.transaction(STORE, 'readonly')
      const request = transaction.objectStore(STORE).get(KEY)
      request.onsuccess = () => resolve(request.result ?? null)
      request.onerror = () => resolve(null)
      transaction.onabort = () => resolve(null)
    } catch {
      resolve(null)
    }
  })
}

/** Writes the wallet snapshot. Resolves false when the write did not happen. */
export async function writeWallet(value: unknown): Promise<boolean> {
  const db = await openDb()
  if (!db) return false
  return new Promise((resolve) => {
    try {
      const transaction = db.transaction(STORE, 'readwrite')
      transaction.objectStore(STORE).put(value, KEY)
      transaction.oncomplete = () => resolve(true)
      transaction.onerror = () => resolve(false)
      transaction.onabort = () => resolve(false)
    } catch {
      resolve(false)
    }
  })
}

export async function deleteWallet(): Promise<void> {
  const db = await openDb()
  if (!db) return
  try {
    const transaction = db.transaction(STORE, 'readwrite')
    transaction.objectStore(STORE).delete(KEY)
  } catch {
    /* best effort */
  }
}
