# NFC Cardholder

A Google Wallet / Google Pay style cardholder web app: keep your cards and passes in one
place, freeze a card instantly, and pay with a tap. Built with React + TypeScript, and
shipped as an installable **Android APK** as well as a normal website.

<p align="center">
  <img src="docs/icon-1024.png" alt="NFC Cardholder icon" width="140" />
</p>

## Try it

**Android APK v1.15.1 (no build tools needed):**

[![Download APK](https://img.shields.io/badge/Download-NFC%20Cardholder%201.15.1%20APK-2b6fe3?style=for-the-badge)](https://cdn.jsdelivr.net/gh/amrohassan587-bit/NFC-cardholder-@b6edf2b/apk/nfc-cardholder-1.15.1-debug.apk)

Download link:
**https://cdn.jsdelivr.net/gh/amrohassan587-bit/NFC-cardholder-@b6edf2b/apk/nfc-cardholder-1.15.1-debug.apk**

7.9 MB · Android 5.1+ (minSdk 22, targetSdk 34)

> Use the download link above, not GitHub's file page. GitHub's raw URL serves the APK as a
> generic binary (`application/octet-stream`) and some phone browsers open a blank tab instead
> of saving it; the CDN link is sent as `application/vnd.android.package-archive`, so the
> browser downloads it as a file. The APK in the repo is
> `apk/nfc-cardholder-1.15.1-debug.apk` — if a link ever fails, open that file on GitHub and
> press **Download raw file**.

To install: open the link on your phone, download the file, then tap it. Android will ask you
to allow installs from your browser/Files app the first time ("Install unknown apps"). If an
older 1.0.0 build is installed, uninstall it first or install 1.1.0 over it.

The APK is a **debug build** signed with the standard Android debug key: perfect for trying
the app, not something to upload to Google Play. See [Building the APK](#building-the-apk).

**Web version:**

```bash
npm install
npm run dev      # http://localhost:3000
```

## Screenshots

| Wallet | Tap to pay | Receipt |
| --- | --- | --- |
| ![Wallet](docs/screenshots/wallet.png) | ![Tap to pay](docs/screenshots/tap-to-pay.png) | ![Receipt](docs/screenshots/receipt.png) |

| Add card | Card details | Pass |
| --- | --- | --- |
| ![Add card](docs/screenshots/add-card.png) | ![Card details](docs/screenshots/card-details.png) | ![Pass](docs/screenshots/pass.png) |

| Activity | Settings | Light theme |
| --- | --- | --- |
| ![Activity](docs/screenshots/activity.png) | ![Settings](docs/screenshots/settings.png) | ![Light theme](docs/screenshots/wallet-light.png) |

## Features

**Cards**

- Swipeable card carousel with dot indicators and animated card faces
- Add a card **from any country**: live formatting, brand detection (Visa, Mastercard, Amex,
  Discover, JCB, UnionPay, Maestro, Mir, Elo, RuPay and a generic fallback), 12–19 digit
  numbers, the Luhn checksum as an advisory instead of a hard block, `MM/YY` or `MM/YYYY`
  expiry and an optional CVV
- **Scan a card with the camera**: the phone photographs the front of the card, reads it with
  ML Kit, and fills in the number, expiry and name on the card (the CVV is never printed on
  the card, so you type it in). The photo is deleted as soon as it has been read.
- **Tap a card to read it**: hold the contactless card against the back of the phone and the
  app talks to its EMV chip (SELECT PPSE → SELECT AID → GET PROCESSING OPTIONS → READ
  RECORD), detects the scheme from the application identifier and fills in the number,
  expiry and cardholder name when the chip exposes them. Cards whose bank encrypts the PAN
  (most credit and debit cards) still report their scheme, and the sheet says so instead of
  pretending it read a number — the camera or the keyboard is always available as a fallback.
  The read is now driven by the devnied EMV-NFC-Paycard-Enrollment library, so it
  covers PPSE/AID selection, GPO (both encodings), AFL records, and the common
  domestic schemes, not just the hand-rolled subset.
  The add-card sheet also has an opt-in **Log raw APDUs** checkbox that shows the full
  command/response transcript in-app and in `adb logcat`, for diagnosing a specific card.
- Six card themes (Obsidian, Azure, Mint, Ember, Violet, Gold) picked when adding a card
- Card details sheet: masked number, holder, expiry, CVV reveal, monthly spend and
  transaction count for that card
- Freeze / unfreeze a card — a frozen card cannot start a payment
- Set a default card, or remove a card (its transactions and its encrypted number/CVV in the
  vault go with it)
- Nickname each card ("Everyday", "Travel", …)

**Paying**

- "Tap to pay" screen with the chosen card, amount entry, merchant and category
- Uses the **Web NFC API** (`NDEFReader`) when the browser exposes it: hold a tag to the phone
  and the tap is registered
- In the **Android APK**, uses the phone's **native NFC stack** (a small Capacitor plugin
  built into the app) so a real tag tap is detected; on devices without NFC (or with NFC off)
  it falls back to **Simulate a tap**
- On success: animated check, receipt (amount, merchant, card, timestamp, method) and the
  purchase is written to Activity
- Friendly guards: no cards yet, or a frozen card

**Passes**

- Loyalty, ticket and gift passes with theme colour, subtitle and a **real Code 128 barcode**
  (rendered with JsBarcode, so a till can actually scan it)
- **Add a pass by tapping it**: the add-pass sheet has **Read pass with NFC**, which pulls the
  number stored on the tag (its text/URL record) or falls back to the tag's serial number into
  the barcode field, then shows the tag ID, tag type and stored data in a detected-tag panel.
  The tag's ID and technology are saved with the pass and shown in the pass sheet.
- Tap a pass to open it full width for scanning, or remove it

**Activity**

- Transactions grouped by day, with card, category and NFC/online method
- Month-to-date spend total at the top

**Settings**

- Name on the wallet (used for initials and the demo cardholder)
- Dark / light theme, applied instantly and remembered
- **Any currency in the world**: searchable ISO 4217 picker (USD, EUR, NGN, INR, JPY, KWD…)
  with the currency's own decimals
- **Encrypted backup and restore**: one passphrase-protected file holding cards, passes and
  activity, so a reinstalled app can get everything back
- **Import a statement**: pick a bank/card CSV export (comma, semicolon, tab or pipe
  separated, `1,234.56` or `1.234,56`, ISO or day-first dates) and the payments are added to
  the default card, categorised, with duplicates skipped
- Restore shows a readable summary of the file (cards, payments, passes, export date) before
  asking for the passphrase, can **merge** into the current wallet instead of replacing it,
  and keeps the previous wallet so the restore can be undone
- **Paymob checkout**: Settings → Paymob checkout takes the URL of the small backend in
  [`server/`](server/README.md), an amount in EGP, and a wallet account (sign in, or create
  one). **Pay** asks that backend to create a Payment Intention and opens Paymob's Unified
  Checkout in the in-app browser; **Check** reads the status back. The Secret Key and HMAC
  Secret live only on the server, each payment belongs to the signed-in account, and the
  wallet only reports “paid” when that server has verified Paymob's HMAC-signed callback
- **Privacy hardening**: screenshots and the recent-apps preview are blocked on Android, the
  wallet re-locks after coming back from the background, and a copied card number or CVV is
  cleared from the clipboard after 30 seconds
- NFC availability indicator
- Reset wallet back to the demo data

The wallet is saved in **IndexedDB** (`nfc-cardholder` database) with a small localStorage
mirror so the app paints instantly on launch; if either write fails the Settings screen shows
a storage warning instead of losing payments silently. Card numbers and CVVs are **not stored
in either place**: they are AES-GCM encrypted with a key that never leaves the Android
Keystore, and only the brand and last four digits stay in local storage. Reading them back
requires a fingerprint, face or PIN prompt. The prompt always asks for the fingerprint or
face first and offers the PIN only from the `Use PIN` button. Each card's ciphertext is kept
in its own entry, so removing a card deletes its encrypted number and CVV immediately, with
no prompt. The wallet itself needs no account and makes no network calls: the optional
Paymob backend in `server/` is a separate process with its own accounts, and it stays
unconfigured until you set it up.
The first launch seeds two
demo cards, two passes and six transactions.

**Encrypted backup.** Settings → Backup creates a single `.json` file that is AES-256-GCM
encrypted with a key derived from the passphrase you type (PBKDF2-HMAC-SHA256, 310,000
iterations, random 16-byte salt and 12-byte IV per export). The full card numbers and CVVs
from the Keystore vault are included, so the app asks for your fingerprint, face or PIN once
before writing the file. Nothing readable is left in the file — the envelope holds only the
KDF parameters and the ciphertext. Restoring asks for the passphrase, decrypts on the phone,
replaces the wallet and immediately re-encrypts the card details into the Keystore vault.
On the phone the system file picker chooses where the file is saved (Downloads, Drive, SD
card); in a browser it downloads normally. Without the passphrase the backup cannot be
recovered by you or by anyone else.

**Native Android behaviour (APK)**

- The hardware/gesture **back button** closes the open sheet, card details, pass or tap-to-pay
  receipt instead of leaving the app; from Activity or Settings it returns to the Wallet tab,
  and only from the Wallet tab does it exit
- The **status bar** follows the theme: dark background with light icons in dark mode, light
  background with dark icons in light mode, updated the moment you switch
- **Safe areas** (status bar, gesture bar, display cutout) are respected through
  `env(safe-area-inset-*)` on the screen padding, tab bar, sheets, pass view and pay overlay
- The **keyboard** resizes the layout (`adjustResize` + `interactive-widget=resizes-content`)
  so form fields in the add-card sheet stay visible while typing
- **Native NFC**: the APK talks to the NFC chip inside the phone through Android **reader
  mode**, instead of relying on the WebView's Web NFC, so tapping a real tag registers the
  payment; reader mode reconnects automatically when the app comes back from the background
  or from the NFC settings screen. Devices without NFC, or with NFC disabled, fall back to
  “Simulate a tap”
- **Card emulation demo (HCE)**: Settings → Card emulation demo switches on Android **Host
  Card Emulation** for one **custom, non-payment AID** (`F0010203040506`), so a second phone
  or a reader app can send `00A4040007F0010203040506` and get back `NFC CARDHOLDER DEMO` plus
  `9000`. It holds no card number, registers no PPSE / Visa / Mastercard AID, produces no
  cryptogram and cannot pay a terminal — and it switches off the moment the app leaves the
  foreground

## Tech stack

- **React 18** + **TypeScript**, built with **Vite 5**
- Plain CSS with custom properties (theme tokens), no UI framework
- **Capacitor 6** wraps the same bundle into the Android app
- No analytics and no third-party requests from the wallet itself; the only network path is
  the optional Paymob backend in `server/`
- BIN/issuer data from [binlist/data](https://github.com/binlist/data) (CC BY 4.0), bundled offline

## Project structure

```
.
├── apk/
│   ├── nfc-cardholder-1.2.0-debug.apk   previous debug APK
│   ├── nfc-cardholder-1.2.1-debug.apk   debug APK (NFC logging)
│   ├── nfc-cardholder-1.3.0-debug.apk   previous debug APK
│   ├── nfc-cardholder-1.4.0-debug.apk   previous debug APK
│   ├── nfc-cardholder-1.5.0-debug.apk   previous debug APK
│   ├── nfc-cardholder-1.6.0-debug.apk   previous debug APK
│   ├── nfc-cardholder-1.7.0-debug.apk   previous debug APK
│   ├── nfc-cardholder-1.8.0-debug.apk   previous debug APK
│   ├── nfc-cardholder-1.9.0-debug.apk   previous debug APK
│   ├── nfc-cardholder-1.10.0-debug.apk  previous debug APK
│   ├── nfc-cardholder-1.11.0-debug.apk  previous debug APK
│   ├── nfc-cardholder-1.12.0-debug.apk  previous debug APK
│   ├── nfc-cardholder-1.13.5-debug.apk  prebuilt debug APK (NFC card reading)
│   ├── nfc-cardholder-1.13.15-debug.apk previous debug APK (shared-token Paymob panel)
│   ├── nfc-cardholder-1.14.0-debug.apk previous debug APK (account sign-in + Paymob backend)
│   ├── nfc-cardholder-1.14.1-debug.apk previous debug APK ("Aurora Glass" UI refresh)
│   ├── nfc-cardholder-1.14.2-debug.apk previous debug APK (sheet and form fixes)
│   ├── nfc-cardholder-1.15.0-debug.apk previous debug APK (launcher icon + release hardening)
│   └── nfc-cardholder-1.15.1-debug.apk debug APK (monochrome themed icon cut-out)
├── android/                             Capacitor Android project (Gradle)
├── server/                              optional backend (Node/Express + Postgres)
│   ├── migrations/001_init.sql          users, sessions, payments, events and ledger
│   ├── src/app.js                       auth, payment, ledger and HMAC webhook routes
│   ├── src/auth.js                      scrypt password hashing and session tokens
│   ├── src/repo.js                      all SQL for accounts, payments and the ledger
│   ├── src/db.js                        Postgres connection pool
│   ├── src/migrate.js                   advisory-locked migration runner
│   ├── src/ratelimit.js                 in-memory auth and payment rate limits
│   ├── src/intention.js                 Payment Intention API client
│   ├── src/hmac.js                      HMAC-SHA512 signing and verification
│   ├── test/                            node:test suite against a real Postgres
│   └── .env.example                     credentials and configuration
├── docs/
│   ├── icon-1024.png                    app icon source
│   └── screenshots/                     phone screenshots used above
├── scripts/
│   └── make-icons.py                    generates launcher icons + splash screens
├── src/
│   ├── App.tsx                          screens, sheets and tab routing
│   ├── main.tsx                         React entry point
│   ├── styles.css                       all styling, themes and responsive rules
│   ├── components/
│   │   ├── AddCardSheet.tsx             add-card form + validation
│   │   ├── AddPassSheet.tsx             add-pass form
│   │   ├── BackupSheet.tsx              passphrase sheet for backup and restore
│   │   ├── Barcode.tsx                  generated barcode
│   │   ├── CardCarousel.tsx             swipeable card deck
│   │   ├── CardDetailsSheet.tsx         card actions and stats
│   │   ├── CardFace.tsx                 rendered card artwork
│   │   ├── Icons.tsx                    inline SVG icon set
│   │   ├── NfcDiagnostics.tsx           adapter / switch / reader-mode / last-UID report
│   │   ├── PassSheet.tsx                full-screen pass
│   │   ├── Sheet.tsx                    bottom sheet shell
│   │   ├── TapToPay.tsx                 NFC tap + payment simulation
│   │   ├── Toast.tsx                    toast notifications
│   │   └── UnlockGate.tsx               fingerprint / face prompt with PIN fallback
│   ├── screens/
│   │   ├── WalletScreen.tsx             cards, passes, tap-to-pay entry
│   │   ├── ActivityScreen.tsx           transaction list and totals
│   │   └── SettingsScreen.tsx           profile, theme, reset
│   └── lib/
│       ├── backup.ts                    passphrase-encrypted export/restore (Web Crypto)
│       ├── cards.ts                     card formatting, validation, themes, currency
│       ├── currencies.ts                full ISO 4217 currency list and formatting
│       ├── db.ts                        IndexedDB wallet persistence
│       ├── statement.ts                 CSV statement parser and categoriser
│       ├── native.ts                    Android back button stack, status bar theming
│       ├── biometric.ts                 fingerprint / face / PIN unlock helpers
│       ├── cardScan.ts                  camera card scanner bridge (CameraX + ML Kit)
│       ├── cardRead.ts                  NFC EMV card reader bridge
│       ├── hceDemo.ts                   in-app card emulation demo bridge
│       ├── paymob.ts                    Paymob backend client: checkout and status
│       ├── nfc.ts                       reader-mode NFC listener, diagnostics, Web NFC fallback
│       ├── secureVault.ts               Keystore-encrypted card details bridge
│       ├── store.ts                     wallet state, persistence and seed data
│       ├── types.ts                     shared types
│       └── ui.ts                        date and text helpers
├── capacitor.config.json                app id, name and web directory
├── index.html
└── vite.config.ts
```

## Scripts

| Command | What it does |
| --- | --- |
| `npm run dev` | Vite dev server on port 3000 |
| `npm run build` | Type-check (`tsc --noEmit`) and build to `dist/` |
| `npm run preview` | Serve the production build |
| `npm run android:sync` | Build the web bundle and copy it into the Android project |
| `npm run android:apk` | Assemble a debug APK with Gradle (v1.15.1, versionCode 37) |

## Building the APK

Requirements: JDK 17, Android SDK (platform 34, build-tools 34.0.0), and Node 18+.

```bash
npm install
npm run android:sync          # vite build + capacitor sync
cd android && ./gradlew assembleDebug
# → android/app/build/outputs/apk/debug/app-debug.apk
```

Or, after installing the toolchain, `npm run android:apk` does both steps from the root.
`local.properties` / `ANDROID_HOME` must point at your SDK.

The app id is `com.nfccardholder.app`, the label is "NFC Cardholder". Launcher icons and
splash screens in `android/app/src/main/res` are generated by `scripts/make-icons.py`
(needs Pillow: `python -m pip install pillow`). Regenerate them with
`python scripts/make-icons.py`.

## Verified

- `npm run build` passes (TypeScript + Vite).
- Every screen was measured and screenshotted in a real browser at **390 × 844** (iPhone 14
  sized viewport): carousel, add-card sheet, card details, pass sheet, tap-to-pay, receipt,
  tab bar, Activity and Settings in both themes. No horizontal overflow.
- Below 720 px tall the pay overlay compacts so the action buttons stay above the fold
  (checked at 360 × 640).
- The APK builds (v1.12.0, versionCode 16, `com.nfccardholder.app`) and is debug-signed with
  both v1 and v2 signatures, and contains the same web bundle
  (`assets/public/index.html` + assets).
- `@capacitor/app` and `@capacitor/status-bar` are compiled into the APK, which is what the
  back-button and status-bar behaviour rely on.
- A small custom Capacitor plugin (`NfcPlugin.java`) is compiled into the APK and registered
  in `MainActivity`. It exposes `isSupported`/`getStatus`/`startScan`/`cancelScan`/
  `openSettings`, switches Android **reader mode** on while the pay sheet is open and streams
  `nfcTag` events to JS, so a real tag tap registers the payment. It also reports "NFC is
  switched off" separately from "this phone has no NFC" and can open the phone's NFC
  settings.
- **NFC diagnostics** (Settings → Security → NFC diagnostics) shows whether the adapter
  exists, whether the system switch is on, whether reader mode is listening right now, the
  last tag UID and how long ago it was seen, plus a copyable report. `getDiagnostics` in
  `NfcPlugin.java` supplies it, and a test scan uses the same reader mode as paying.
- A second custom plugin (`BiometricPlugin.java`) prompts **fingerprint / face first** and
  only offers the device PIN as an explicit fallback (`Use PIN`), so paying no longer lands
  on a password page. `getMethods` reports which of face, fingerprint and PIN are set up, and
  the pay sheet does not start NFC listening until the user is verified.
- A third plugin (`SecureVaultPlugin.java`) encrypts card numbers and CVVs with **AES-256-GCM**
  using a key generated inside the **Android Keystore**. The key is created with
  `setUserAuthenticationRequired(true)`, so every save, reveal and unlock goes through
  `BiometricPrompt` (fingerprint / face; device PIN where no biometric is enrolled) and the
  decryption window is only 30 seconds. Local storage keeps just the brand and last four
  digits (`nfc-cardholder.vault.v1` marks that the rest is sealed), and **Delete all data**
  removes both the ciphertext and the Keystore key. Each card is encrypted into its own
  vault entry, and `removeCard` calls the plugin's `forget` method, so **removing a card
  deletes its encrypted number and CVV straight away** — deleting ciphertext needs no key,
  so that happens without a prompt. A queued-deletion list covers vaults written by the old
  single-blob format. The existing plain-text cards are moved into the vault automatically
  on the first launch after updating.
- A fourth plugin (`CardScanPlugin.java`) opens a **CameraX** preview, captures a still and
  runs **ML Kit text recognition** on-device, then returns the Luhn-valid card number, expiry
  and holder name to the add-card form; the capture is written to the app cache only for the
  moment it is read and deleted immediately. It requests the `CAMERA` runtime permission,
  and the manifest declares camera as optional so other devices still install the app.
- The fingerprint / face prompt is now **biometric-only on the first screen** in both plugins:
  a combined "biometric OR device credential" prompt is what some phones open directly on the
  PIN page, so the PIN is only reached through the `Use PIN` button (or automatically when the
  phone reports no usable biometric).
- A sixth plugin (`CardReaderPlugin.java`) is the **tap-to-read** reader: it enables
  Android reader mode for a single tap, opens an `IsoDep` connection, selects the EMV
  payment environment (`2PAY.SYS.DDF01`), picks the first application, issues GET
  PROCESSING OPTIONS with a zero-filled PDOL, walks the AFL and reads the records, parsing
  TLV tags `5A`/`57`/`5F24`/`5F20` for the PAN, expiry and name. Scheme detection maps the
  AID to Visa, Mastercard, Maestro, Amex, JCB, UnionPay, RuPay, Mir or Elo. Reader mode is
  stopped and the waiting JS call is resolved exactly once (timeout, cancel and pause all
  covered), so it cannot be left running behind the payment screen.
- A fifth plugin (`BackupPlugin.java`) hands the encrypted file to Android's Storage Access
  Framework (`ACTION_CREATE_DOCUMENT` / `ACTION_OPEN_DOCUMENT`), so the user picks where a
  backup is saved and which file to restore, with no storage permission. It is registered in
  `MainActivity` and appears in the APK's dex.
- The encrypted backup round-trips correctly outside the app UI: encrypt → decrypt returns the
  same wallet (including a UnionPay card and a non-ASCII holder), the file contains no card
  number, nickname or currency string, a wrong passphrase is rejected, a modified ciphertext
  is rejected by the GCM tag, and a plain-text JSON backup is refused with an explanatory
  message. Two exports of the same wallet differ because each uses a fresh salt and IV.
- The CSV importer is tested directly: a US-style file (quoted merchant containing a comma,
  negative debits, a refund) imports 3 payments with one junk row skipped; a German file
  (`Buchungstag;Verwendungszweck;Betrag`, `-12,50`) imports 2 with the header ignored; a
  tab-separated file imports 2; `1,234.56`, `1.234,56`, `-12,50`, `$ 42.00`, `(19.99)` and
  `1 234,56` all parse correctly, as do ISO, `DD.MM.YYYY`, `DD/MM/YYYY` and `YYYY/MM/DD` dates.
- `npm run build` and `assembleDebug` both pass for 1.13.0; `aapt` reports versionCode 17 /
  versionName 1.13.0, and the web bundle inside the APK contains the backup, currency-search,
  restore-undo, statement-import and barcode strings. `CardReaderPlugin` is present in the
  APK's dex. The EMV conversation itself has not been run against a real card — see the
  limitations below.
- The vault key is now created with `setInvalidatedByBiometricEnrollment(false)` where Android
  allows it, and a `KeyPermanentlyInvalidatedException` is caught, the dead key deleted and
  reported to the UI as `KEY_INVALIDATED`, which raises a notification telling the user to
  restore a backup instead of silently losing every card number. `KeyPermanentlyInvalidatedException`
  is present in the APK dex.
- v1.13.7 builds: `npm run build` and `assembleDebug` pass (versionCode 24, versionName
  1.13.7), and the bundle inside the APK contains the pass-tag reader. Tap-to-pay and pass
  reading now share one NFC module (`src/lib/nfc.ts`), so reader mode is opened and closed the
  same way in both flows. Reading a real loyalty/ticket/gift tag has not been run here — there
  is no tag in this environment.
- v1.13.8 builds: `npm run build` and `assembleDebug` pass (versionCode 25, versionName
  1.13.8). The bottom tab bar is a floating pill, the add-pass sheet sizes itself against the
  on-screen keyboard and pins the colour picker and Add pass button to the bottom, and the
  layout adapts to notches, narrow phones, landscape and tablets.
- v1.13.9 builds: `npm run build` and `assembleDebug` pass (versionCode 26, versionName
  1.13.9). The add-pass sheet now measures the keyboard with both the visual
  viewport and the window, so the colour picker and Add pass button stay
  reachable above it; a render-error boundary keeps a single component crash
  from blanking the app.
- v1.13.10 builds: `npm run build` and `assembleDebug` pass (versionCode 27, versionName
  1.13.10). Adds an offline BIN/issuer lookup (binlist/data, CC BY 4.0) that recognises
  thousands of issuing banks, disables Android cloud backup (allowBackup=false) to match
  the documented privacy stance, and ships a /favicon.ico.
- v1.13.11 builds: `npm run build` and `assembleDebug` pass (versionCode 28, versionName
  1.13.11). Fixes the currency regression in the BIN lookup (resolves a currency from the
  country code instead of returning null), hoists the region-name formatter, removes the
  dead async `lookupBin`, and adds a `.catch()` to the lazy BIN load.
- `MainActivity` applies `FLAG_SECURE` to the window, and the app re-locks the vault when it
  returns from more than 20 seconds in the background; copying a number, expiry or CVV clears
  the clipboard 30 seconds later.
- v1.13.13 builds: `npm run build` and `assembleDebug` pass (versionCode 30, versionName
  1.13.13). `HceDemoService` and `HceDemoPlugin` are in the APK's dex, `aapt` shows the
  service registered with `android.permission.BIND_NFC_SERVICE`, and `res/xml/apduservice.xml`
  is packaged with the single AID `F0010203040506`. The APDU exchange itself was not run —
  that needs a second NFC device.
- v1.13.14 builds: `npm run build` and `assembleDebug` pass (versionCode 31, versionName
  1.13.14). The Paymob panel is in Settings and `@capacitor/browser` is synced into the
  Android project. No Paymob account or checkout URL exists here, so opening a real hosted
  checkout and completing a payment were not exercised.
- v1.13.15 builds: `npm run build` and `assembleDebug` pass (versionCode 32, versionName
  1.13.15). The Settings panel now drives the Paymob backend (URL, app token, EGP amount,
  Pay and Check) and `@capacitor/browser` is still the checkout hand-off. `server/` has a
  repeatable `npm test` suite (11 tests: token auth, intention payload and checkout URL,
  amount validation, wrong/missing HMAC, verified success, persistence, duplicate callback,
  declined, amount mismatch, Paymob API failure). No real Paymob call or payment was made.
- v1.15.1 builds: `npm run build` (TypeScript + Vite) and `assembleDebug` pass (debug
  versionCode 37, versionName 1.15.1); v1.15.0 additionally passed `assembleRelease`. v1.15.1
  fixes the Android 13+ themed icon: the monochrome layer's chip was a `#00000000` fill, which
  draws nothing, so the chip is now an `evenOdd` cut-out in the card path together with six
  account-number dot holes. Checked on the packaged file, not just the source: the compiled
  drawable keeps `fillType=evenOdd`, and the 432 px PNG that aapt2 rasterizes into the APK has
  alpha 0 at the chip centre and the dots while the card body is opaque.
  The APK keeps the same debug signing
  certificate as earlier releases, so it installs over 1.15.0. The add-card and add-pass sheets,
  card details, pass view, tap-to-pay and receipt were re-checked at **393 × 851 @2.625** (Pixel
  class) with no clipping or overflow. Release builds run R8 and resource shrinking (3.5 MB vs
  7.9 MB debug) but have not been installed. **No APK has been run on an Android device or
  emulator** — this VM has no KVM and no emulator package, so launcher icons, the splash and
  NFC behaviour are unverified on hardware.
- v1.14.2 builds: `npm run build` (TypeScript + Vite) and `assembleDebug` pass (versionCode
  35, versionName 1.14.2). The add-card and add-pass sheets, card details, pass view, tap-to-pay
  and receipt were checked at **390 × 844**: sheets opened from a screen no longer render below
  the viewport, the expires/CVV/due-day row fits, the pass sheet is centred with its actions
  stacked, and the sheet scrollbar is styled. It has not been run on an Android device or
  emulator.
- v1.14.1 builds: `npm run build` (TypeScript + Vite) and `assembleDebug` pass (versionCode
  34, versionName 1.14.1). The UI was walked at **390 × 844** in the desktop browser across
  Wallet, Activity and Settings in both themes: the currency search/select, category-budget
  controls and row icons now fit the phone width with no page-level horizontal overflow. It
  has not been run on an Android device or emulator.
- v1.14.0 builds: `npm run build` and `assembleDebug` pass (versionCode 33, versionName
  1.14.0), and the bundle inside the APK contains the account sign-in panel. This release pairs
  the app with the Postgres backend in `server/`: Settings → Paymob checkout now offers email +
  password with Sign in / Create account / Sign out and sends a bearer session, replacing the
  1.13.15 shared app token. **That makes it incompatible with a server still using the old
  `APP_TOKEN`** — update `server/` to this commit first. The sign-in panel has not been viewed
  on a phone, and no real Paymob payment was made.
- Backend foundation: `server/` runs on Postgres with accounts and
  a ledger, and `cd server && npm test` passes 17 tests against a real Postgres 17 instance
  (embedded binaries, no Docker): scrypt-hashed registration, duplicate-email and weak-password
  rejection, login that does not reveal whether an email exists, logout and per-device session
  revocation with per-user isolation, expired-session 401s, login rate limiting, an intention
  tied to the signed-in user, amount validation before Paymob, wrong/missing HMAC leaving state
  untouched, paid/declined/mismatch handling, idempotent retries that produce exactly one
  ledger deposit, and a 502 with no row when Paymob rejects the intention. The app's Settings
  panel now signs in and sends the bearer session. No real Paymob call or payment was made, and
  no APK was rebuilt for this change.

## Limitations

- **Tap-to-pay is simulated.** No card network, issuer or terminal is contacted; card numbers
  never leave the device. The Paymob checkout is a real hosted checkout when `server/` is
  configured with live keys, but it is an online payment page — it does not make the phone a
  contactless card at a terminal, and the wallet's own tap flow stays a demonstration.
- **The backend is an application backend, not production billing.** It uses Postgres with
  per-user accounts, scrypt password hashes, revocable bearer sessions and an append-only
  ledger of verified payments, but it still has no refunds, webhook retry queue, admin UI,
  email verification or password reset. Rate limits are per process, and the session token is
  kept in the app's local storage rather than the Keystore. Its ledger is a record of verified
  Paymob transactions, **not a stored-value balance**: holding customer funds is a licensed
  activity this project does not implement. Give the server a public HTTPS URL — Paymob cannot
  reach localhost.
- **Web NFC** works in Chromium on Android over HTTPS (or localhost). In the **APK**, tag
  reads go through the phone's native NFC adapter, so a real tag tap registers the payment
  on any NFC-capable device; on devices without NFC (or with NFC turned off) the app falls
  back to “Simulate a tap”. Reading a real tag in the browser build still needs Chrome on
  Android over HTTPS.
- Wallet state lives on the device. Card numbers and CVVs are only stored in the
  Keystore-encrypted vault, and local storage keeps the last four digits. Settings → Wallet →
  **Delete all data** erases every card, pass and payment, the vault ciphertext and its
  Keystore key, and leaves a blank wallet; **Reset to demo data** puts the sample cards back.
  On the **web build** there is no Android Keystore, so card details fall back to local
  storage there (the encrypted vault is APK-only).
- The vault needs the phone to have a fingerprint, face or PIN set up. A phone with no lock
  screen cannot decrypt a sealed vault; the app keeps the details in memory for that session
  and reports that they were not encrypted.
- "Ask before paying" in Settings gates tap-to-pay behind the phone's own prompt: fingerprint or face unlock first, with the device PIN available from the `Use PIN` button. On the web build it is a no-op pass-through. The wallet auto-lock uses the same prompt.
- **The backup passphrase cannot be recovered.** If it is lost, the encrypted file is
  permanently unreadable; the file also contains the full card numbers (encrypted), so treat
  it like the cards themselves. The system save/open dialogs have not been exercised on a
  real device — only the build and the encryption itself are verified here.
- **Screenshots are blocked in the APK** by design (`FLAG_SECURE`), including screen recording;
  the web build is unaffected.
- The APK is debug-signed and not Play-Store ready; release builds need your own keystore.
- **NFC card reading gives what the card gives.** ISO 14443 cards are read with EMV APDUs,
  but most issuers enable EMV's enciphered-data option, so the PAN is returned scrambled or
  not at all without issuer keys. The reader reports the scheme, UID, ATS and any readable
  expiry/name, and never fabricates a number. Reading also needs an NFC phone with the card
  held on the antenna; there is no card or phone in this build environment, so this path is
  compiled and packaged but not physically tested.
- **Camera scanning** uses the Play Services ML Kit text recogniser, so the OCR model is
  downloaded by Google Play services the first time you scan (the APK stays small). Phones
  without Play services can still add a card by typing it in. Scanning reads the printed
  number, expiry and name; the CVV is embossed nowhere on the card and is always typed.
- **The card emulation demo is not a payment card.** It answers one custom AID with a text
  string so HCE can be tested from a second phone or a reader app; it registers no
  PPSE/Visa/Mastercard AID, holds no card number, produces no cryptogram and cannot be
  charged at a terminal. Emulation runs only while the demo is switched on in Settings and
  the app is in the foreground. It has not been exercised against a reader here — there is
  no second NFC device in this environment.
- Not tested on a physical Android device: the APK was compiled, signed and inspected here,
  but there is no emulator or phone in the build environment. The back-button, status-bar,
  keyboard, native NFC, biometric prompt, camera scan, NFC card read and vault behaviour are wired through
  standard Capacitor / Android APIs and build cleanly, but have not been exercised on a real
  device, camera, NFC tag or fingerprint sensor.
