import { Capacitor, registerPlugin } from '@capacitor/core'
import type { WalletState } from './types'

/**
 * Passphrase-encrypted wallet backups.
 *
 * The whole wallet (including the full card numbers and CVVs from the vault) is
 * packed into one JSON document and encrypted with AES-256-GCM. The key is
 * derived from the passphrase with PBKDF2-HMAC-SHA256 and a random salt, so the
 * file on disk is useless to anyone who does not know the passphrase. Nothing
 * readable — not even card nicknames — is left in the file.
 */

export const BACKUP_KIND = 'encrypted-backup'
export const MIN_PASSPHRASE = 8
const PBKDF2_ITERATIONS = 310_000
const SALT_BYTES = 16
const IV_BYTES = 12

export interface BackupPayload {
  app: 'nfc-cardholder'
  kind: 'encrypted-backup'
  version: 1
  exportedAt: string
  wallet: WalletState
}

/** Readable metadata so a user can tell backup files apart. Never sensitive. */
export interface BackupManifest {
  exportedAt: string
  cards: number
  transactions: number
  passes: number
}

export interface BackupEnvelope {
  app: 'nfc-cardholder'
  kind: 'encrypted-backup'
  version: 1
  createdAt: string
  manifest?: BackupManifest
  kdf: { name: 'PBKDF2'; hash: 'SHA-256'; iterations: number; salt: string }
  cipher: { name: 'AES-GCM'; keyLength: 256; iv: string }
  /** Base64 ciphertext, AES-GCM tag included. */
  data: string
}

export type BackupErrorCode = 'format' | 'passphrase' | 'unsupported'

export class BackupError extends Error {
  code: BackupErrorCode

  constructor(code: BackupErrorCode, message: string) {
    super(message)
    this.name = 'BackupError'
    this.code = code
  }
}

function toBase64(bytes: Uint8Array): string {
  let binary = ''
  const chunk = 0x8000
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk))
  }
  return btoa(binary)
}

function fromBase64(value: string): Uint8Array<ArrayBuffer> {
  const binary = atob(value)
  const out = new Uint8Array(new ArrayBuffer(binary.length))
  for (let i = 0; i < binary.length; i += 1) out[i] = binary.charCodeAt(i)
  return out
}

function cryptoAvailable(): boolean {
  return typeof crypto !== 'undefined' && Boolean(crypto.subtle)
}

async function deriveKey(
  passphrase: string,
  salt: Uint8Array<ArrayBuffer>,
  iterations: number,
): Promise<CryptoKey> {
  const material = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(passphrase),
    'PBKDF2',
    false,
    ['deriveKey'],
  )
  return crypto.subtle.deriveKey(
    { name: 'PBKDF2', salt, iterations, hash: 'SHA-256' },
    material,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt'],
  )
}

/** True when the text looks like one of our encrypted envelopes (no decryption). */
export function looksEncrypted(text: string): boolean {
  try {
    const parsed = JSON.parse(text) as Partial<BackupEnvelope>
    return parsed?.kind === BACKUP_KIND && typeof parsed.data === 'string'
  } catch {
    return false
  }
}

/** Reads the plaintext summary of a backup so the user can confirm what they picked. */
export function readManifest(text: string): BackupManifest | null {
  try {
    const parsed = JSON.parse(text) as Partial<BackupEnvelope>
    const manifest = parsed.manifest
    if (!manifest || typeof manifest !== 'object') return null
    return {
      exportedAt: String(manifest.exportedAt ?? parsed.createdAt ?? ''),
      cards: Number(manifest.cards ?? 0),
      transactions: Number(manifest.transactions ?? 0),
      passes: Number(manifest.passes ?? 0),
    }
  } catch {
    return null
  }
}

/** Encrypts a wallet snapshot with the passphrase and returns the file text. */
export async function encryptBackup(wallet: WalletState, passphrase: string): Promise<string> {
  if (!cryptoAvailable()) {
    throw new BackupError('unsupported', 'This device cannot encrypt a backup.')
  }
  if (passphrase.length < MIN_PASSPHRASE) {
    throw new BackupError('format', `Use at least ${MIN_PASSPHRASE} characters so the backup is hard to guess.`)
  }
  const salt = crypto.getRandomValues(new Uint8Array(SALT_BYTES))
  const iv = crypto.getRandomValues(new Uint8Array(IV_BYTES))
  const payload: BackupPayload = {
    app: 'nfc-cardholder',
    kind: BACKUP_KIND,
    version: 1,
    exportedAt: new Date().toISOString(),
    wallet,
  }
  const plain = new TextEncoder().encode(JSON.stringify(payload))
  const key = await deriveKey(passphrase, salt, PBKDF2_ITERATIONS)
  const ciphertext = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, plain))
  const envelope: BackupEnvelope = {
    app: 'nfc-cardholder',
    kind: BACKUP_KIND,
    version: 1,
    createdAt: payload.exportedAt,
    manifest: {
      exportedAt: payload.exportedAt,
      cards: wallet.cards.length,
      transactions: wallet.transactions?.length ?? 0,
      passes: wallet.passes?.length ?? 0,
    },
    kdf: { name: 'PBKDF2', hash: 'SHA-256', iterations: PBKDF2_ITERATIONS, salt: toBase64(salt) },
    cipher: { name: 'AES-GCM', keyLength: 256, iv: toBase64(iv) },
    data: toBase64(ciphertext),
  }
  return JSON.stringify(envelope, null, 2)
}

function normalizeWallet(raw: unknown): WalletState | null {
  if (!raw || typeof raw !== 'object') return null
  const wallet = raw as Partial<WalletState>
  if (!Array.isArray(wallet.cards)) return null
  const cards = wallet.cards.filter(
    (card): card is WalletState['cards'][number] =>
      Boolean(card) && typeof card.id === 'string' && typeof card.number === 'string',
  )
  return {
    ...(wallet as WalletState),
    cards,
    transactions: Array.isArray(wallet.transactions) ? wallet.transactions : [],
    passes: Array.isArray(wallet.passes) ? wallet.passes : [],
    categoryBudgets: Array.isArray(wallet.categoryBudgets) ? wallet.categoryBudgets : [],
    dismissedAlerts: Array.isArray(wallet.dismissedAlerts) ? wallet.dismissedAlerts : [],
    notifications: Array.isArray(wallet.notifications) ? wallet.notifications : [],
  }
}

/** Decrypts a backup file. Throws BackupError for a bad passphrase or a bad file. */
export async function decryptBackup(text: string, passphrase: string): Promise<BackupPayload> {
  if (!cryptoAvailable()) {
    throw new BackupError('unsupported', 'This device cannot decrypt a backup.')
  }
  let envelope: Partial<BackupEnvelope>
  try {
    envelope = JSON.parse(text) as Partial<BackupEnvelope>
  } catch {
    throw new BackupError('format', 'That file is not a backup from this app.')
  }
  if (!envelope || envelope.kind !== BACKUP_KIND || typeof envelope.data !== 'string') {
    if (envelope && Array.isArray((envelope as unknown as WalletState).cards)) {
      throw new BackupError(
        'format',
        'That is an old plain-text backup. Create a new encrypted backup from this version instead.',
      )
    }
    throw new BackupError('format', 'That file is not an encrypted cardholder backup.')
  }
  if (envelope.version !== 1) {
    throw new BackupError('unsupported', 'That backup was made by a newer version of the app.')
  }
  const kdf = envelope.kdf
  const cipher = envelope.cipher
  if (
    !kdf ||
    kdf.name !== 'PBKDF2' ||
    kdf.hash !== 'SHA-256' ||
    typeof kdf.salt !== 'string' ||
    typeof kdf.iterations !== 'number' ||
    !cipher ||
    cipher.name !== 'AES-GCM' ||
    typeof cipher.iv !== 'string'
  ) {
    throw new BackupError('format', 'That backup file is damaged or incomplete.')
  }
  try {
    const key = await deriveKey(passphrase, fromBase64(kdf.salt), kdf.iterations)
    const plain = await crypto.subtle.decrypt(
      { name: 'AES-GCM', iv: fromBase64(cipher.iv) },
      key,
      fromBase64(envelope.data),
    )
    const parsed = JSON.parse(new TextDecoder().decode(plain)) as Partial<BackupPayload>
    const wallet = normalizeWallet(parsed.wallet)
    if (!wallet) throw new BackupError('format', 'The backup opened but holds no wallet.')
    return {
      app: 'nfc-cardholder',
      kind: BACKUP_KIND,
      version: 1,
      exportedAt: parsed.exportedAt ?? envelope.createdAt ?? new Date().toISOString(),
      wallet,
    }
  } catch (error) {
    if (error instanceof BackupError) throw error
    throw new BackupError('passphrase', 'Wrong passphrase, or the backup file is damaged.')
  }
}

/* ------------------------------------------------------------------ */
/* Where the file goes                                                 */
/* ------------------------------------------------------------------ */

interface BackupPlugin {
  save(options: { filename: string; content: string }): Promise<{ saved: boolean; location?: string }>
  pick(): Promise<{ text?: string; name?: string; cancelled?: boolean }>
}

const NativeBackup = registerPlugin<BackupPlugin>('Backup')

export function backupFileSupported(): boolean {
  return Capacitor.isNativePlatform()
}

/** Opens the phone's save dialog (or downloads the file in a browser). */
export async function saveBackupFile(filename: string, content: string): Promise<boolean> {
  if (Capacitor.isNativePlatform()) {
    try {
      const res = await NativeBackup.save({ filename, content })
      return Boolean(res.saved)
    } catch {
      return false
    }
  }
  try {
    const blob = new Blob([content], { type: 'application/json' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = filename
    document.body.appendChild(a)
    a.click()
    document.body.removeChild(a)
    URL.revokeObjectURL(url)
    return true
  } catch {
    return false
  }
}

/** Opens the phone's file picker. Resolves null when the user cancels. */
export async function pickBackupFile(): Promise<{ text: string; name: string } | null> {
  if (Capacitor.isNativePlatform()) {
    try {
      const res = await NativeBackup.pick()
      if (res.cancelled || typeof res.text !== 'string') return null
      return { text: res.text, name: res.name ?? 'backup.json' }
    } catch {
      return null
    }
  }
  return new Promise((resolve) => {
    const input = document.createElement('input')
    input.type = 'file'
    input.accept = 'application/json,.json'
    input.style.display = 'none'
    let settled = false
    const finish = (value: { text: string; name: string } | null) => {
      if (settled) return
      settled = true
      input.remove()
      resolve(value)
    }
    input.addEventListener('change', () => {
      const file = input.files?.[0]
      if (!file) {
        finish(null)
        return
      }
      file
        .text()
        .then((text) => finish({ text, name: file.name }))
        .catch(() => finish(null))
    })
    window.addEventListener(
      'focus',
      () => {
        window.setTimeout(() => {
          if (!input.files || input.files.length === 0) finish(null)
        }, 500)
      },
      { once: true },
    )
    document.body.appendChild(input)
    input.click()
  })
}
