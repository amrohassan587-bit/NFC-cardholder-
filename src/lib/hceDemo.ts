import { Capacitor, registerPlugin } from '@capacitor/core'

/** The custom, non-payment application ID the demo answers. */
export const HCE_DEMO_AID = 'F0010203040506'

/** What a reader gets back after selecting the AID. */
export const HCE_DEMO_REPLY = 'NFC CARDHOLDER DEMO'

/** The SELECT APDU a reader app should send to get the demo reply. */
export const HCE_DEMO_SELECT = `00A4040007${HCE_DEMO_AID}`

export interface HceDemoStatus {
  /** Does this phone have NFC card emulation? */
  supported: boolean
  /** Is the demo answering readers right now? */
  enabled: boolean
}

interface NativeHceDemoPlugin {
  getStatus(): Promise<{
    supported?: boolean
    enabled?: boolean
    aid?: string
    response?: string
    error?: string
  }>
  setEnabled(options: { enabled: boolean }): Promise<{
    supported?: boolean
    enabled?: boolean
  }>
}

const NativeHceDemo = registerPlugin<NativeHceDemoPlugin>('HceDemo')

const unsupported: HceDemoStatus = { supported: false, enabled: false }

function statusOf(res: { supported?: boolean; enabled?: boolean } | null): HceDemoStatus {
  return { supported: Boolean(res?.supported), enabled: Boolean(res?.enabled) }
}

/**
 * Whether card emulation is available and switched on. Android only: the web
 * build cannot emulate a card, so it always reports unsupported.
 */
export async function getHceDemoStatus(): Promise<HceDemoStatus> {
  if (!Capacitor.isNativePlatform()) return unsupported
  try {
    return statusOf(await NativeHceDemo.getStatus())
  } catch {
    return unsupported
  }
}

/**
 * Switches the demo on or off. The native side also turns it off whenever the
 * app leaves the foreground, so emulation never outlives the app being open.
 */
export async function setHceDemoEnabled(enabled: boolean): Promise<HceDemoStatus> {
  if (!Capacitor.isNativePlatform()) return unsupported
  try {
    return statusOf(await NativeHceDemo.setEnabled({ enabled }))
  } catch {
    return unsupported
  }
}
