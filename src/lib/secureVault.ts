import { Capacitor, registerPlugin } from '@capacitor/core'
import type { WalletCard } from './types'

/** Card details as they are stored inside the encrypted vault. */
export interface CardSecrets {
  number: string
  cvv: string
}

interface SecureVaultPlugin {
  status(): Promise<{
    available: boolean
    hasData: boolean
    biometric?: boolean
    deviceCredential?: boolean
  }>
  save(options: { value: string; reason?: string; merge?: boolean }): Promise<{ ok: boolean; error?: string }>
  load(options: { reason?: string }): Promise<{ ok: boolean; value?: string; empty?: boolean; error?: string }>
  forget(options: { ids: string[] }): Promise<{ ok: boolean }>
  clear(): Promise<{ ok: boolean }>
}

const NativeVault = registerPlugin<SecureVaultPlugin>('SecureVault')

/** Last vault failure code, e.g. KEY_INVALIDATED after the phone reset the key. */
let lastError: string | null = null

export function lastVaultError(): string | null {
  return lastError
}

/** The vault only exists on the phone: browsers keep their current local storage. */
export function vaultSupported(): boolean {
  return Capacitor.isNativePlatform()
}

export interface VaultStatus {
  available: boolean
  hasData: boolean
}

export async function vaultStatus(): Promise<VaultStatus> {
  if (!vaultSupported()) return { available: false, hasData: false }
  try {
    const res = await NativeVault.status()
    return { available: Boolean(res.available), hasData: Boolean(res.hasData) }
  } catch {
    return { available: false, hasData: false }
  }
}

function secretsOf(cards: WalletCard[]): Record<string, CardSecrets> {
  const out: Record<string, CardSecrets> = {}
  cards.forEach((card) => {
    if (!card.number && !card.cvv) return
    out[card.id] = { number: card.number, cvv: card.cvv }
  })
  return out
}

/**
 * Encrypts every card number and CVV with the Keystore key.
 *
 * The phone asks for a fingerprint, face or PIN first because the key is
 * auth-bound; resolves false when the user cancels or the phone has no keystore
 * support.
 */
export async function sealCardDetails(cards: WalletCard[], reason: string): Promise<boolean> {
  if (!vaultSupported()) return false
  const cards4secrets = secretsOf(cards)
  if (Object.keys(cards4secrets).length === 0) return true
  try {
    const res = await NativeVault.save({
      value: JSON.stringify({ version: 1, cards: cards4secrets }),
      reason,
      // Keep entries for cards that are currently locked instead of dropping them.
      merge: true,
    })
    return Boolean(res.ok)
  } catch {
    return false
  }
}

/**
 * Prompts once and returns the decrypted card details keyed by card id.
 * Resolves null when the user cancels or decryption fails.
 */
export async function readCardDetails(reason: string): Promise<Record<string, CardSecrets> | null> {
  if (!vaultSupported()) return null
  try {
    const res = await NativeVault.load({ reason })
    if (!res.ok || !res.value) {
      lastError = res.error ?? 'CIPHER_FAILED'
      return null
    }
    lastError = null
    const parsed = JSON.parse(res.value) as { cards?: Record<string, CardSecrets> }
    const cards = parsed.cards
    if (!cards || typeof cards !== 'object') return null
    const out: Record<string, CardSecrets> = {}
    Object.entries(cards).forEach(([id, secret]) => {
      if (!secret) return
      out[id] = { number: String(secret.number ?? ''), cvv: String(secret.cvv ?? '') }
    })
    return out
  } catch {
    lastError = 'BRIDGE'
    return null
  }
}

/**
 * Erases the encrypted number and CVV of cards that were removed from the wallet.
 *
 * Deleting ciphertext never needs the Keystore key, so this is silent: no
 * fingerprint or PIN prompt when a card is removed.
 */
export async function forgetCardSecrets(ids: string[]): Promise<void> {
  if (!vaultSupported() || ids.length === 0) return
  try {
    await NativeVault.forget({ ids })
  } catch {
    /* best effort: the next vault write drops queued deletions */
  }
}

/** Removes the ciphertext and the Keystore key (used by "Delete all data"). */
export async function clearCardVault(): Promise<void> {
  if (!vaultSupported()) return
  try {
    await NativeVault.clear()
  } catch {
    /* best effort */
  }
}
