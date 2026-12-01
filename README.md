# NFC Cardholder

A Google Wallet / Google Pay style cardholder web app: keep your cards and passes in one
place, freeze a card instantly, and pay with a tap. Built with React + TypeScript, and
shipped as an installable **Android APK** as well as a normal website.

<p align="center">
  <img src="docs/icon-1024.png" alt="NFC Cardholder icon" width="140" />
</p>

## Try it

**Android APK (no build tools needed):**

[![Download APK](https://img.shields.io/badge/Download-NFC%20Cardholder%20APK-2b6fe3?style=for-the-badge)](apk/nfc-cardholder-1.0.0-debug.apk)

Direct link:
[`apk/nfc-cardholder-1.0.0-debug.apk`](apk/nfc-cardholder-1.0.0-debug.apk) · 4.6 MB · Android 5.1+ (minSdk 22, targetSdk 34)

To install: open the link on your phone, download the file, then tap it. Android will ask you
to allow installs from your browser/Files app the first time ("Install unknown apps"). If you
are reading this on GitHub, use
`https://github.com/amrohassan587-bit/NFC-cardholder-/raw/main/apk/nfc-cardholder-1.0.0-debug.apk`.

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
- Add a card with live formatting, brand detection (Visa, Mastercard, Amex, Discover),
  Luhn check and expiry validation
- Six card themes (Obsidian, Azure, Mint, Ember, Violet, Gold) picked when adding a card
- Card details sheet: masked number, holder, expiry, CVV reveal, monthly spend and
  transaction count for that card
- Freeze / unfreeze a card — a frozen card cannot start a payment
- Set a default card, or remove a card (its transactions go with it)
- Nickname each card ("Everyday", "Travel", …)

**Paying**

- "Tap to pay" screen with the chosen card, amount entry, merchant and category
- Uses the **Web NFC API** (`NDEFReader`) when the browser exposes it: hold a tag to the phone
  and the tap is registered
- Falls back to a **Simulate a tap** button everywhere else, including the Android APK —
  the Capacitor WebView does not expose Web NFC
- On success: animated check, receipt (amount, merchant, card, timestamp, method) and the
  purchase is written to Activity
- Friendly guards: no cards yet, or a frozen card

**Passes**

- Loyalty, ticket and gift passes with theme colour, subtitle and a generated barcode
- Tap a pass to open it full width for scanning, or remove it

**Activity**

- Transactions grouped by day, with card, category and NFC/online method
- Month-to-date spend total at the top

**Settings**

- Name on the wallet (used for initials and the demo cardholder)
- Dark / light theme, applied instantly and remembered
- NFC availability indicator
- Reset wallet back to the demo data

Everything is stored in `localStorage` under `nfc-cardholder.v1` — no account, no server,
no network calls. The first launch seeds two demo cards, two passes and six transactions.

## Tech stack

- **React 18** + **TypeScript**, built with **Vite 5**
- Plain CSS with custom properties (theme tokens), no UI framework
- **Capacitor 6** wraps the same bundle into the Android app
- No backend, no analytics, no external requests

## Project structure

```
.
├── apk/
│   └── nfc-cardholder-1.0.0-debug.apk   prebuilt debug APK
├── android/                             Capacitor Android project (Gradle)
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
│   │   ├── Barcode.tsx                  generated barcode
│   │   ├── CardCarousel.tsx             swipeable card deck
│   │   ├── CardDetailsSheet.tsx         card actions and stats
│   │   ├── CardFace.tsx                 rendered card artwork
│   │   ├── Icons.tsx                    inline SVG icon set
│   │   ├── PassSheet.tsx                full-screen pass
│   │   ├── Sheet.tsx                    bottom sheet shell
│   │   ├── TapToPay.tsx                 NFC tap + payment simulation
│   │   └── Toast.tsx                    toast notifications
│   ├── screens/
│   │   ├── WalletScreen.tsx             cards, passes, tap-to-pay entry
│   │   ├── ActivityScreen.tsx           transaction list and totals
│   │   └── SettingsScreen.tsx           profile, theme, reset
│   └── lib/
│       ├── cards.ts                     card formatting, validation, themes, currency
│       ├── nfc.ts                       Web NFC listener with graceful fallback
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
| `npm run android:apk` | Assemble a debug APK with Gradle |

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
- The APK builds and is signed, and contains the same web bundle
  (`assets/public/index.html` + assets).

## Limitations

- **Payments are simulated.** No card network, issuer or terminal is contacted; card numbers
  never leave the device. It is a UI/UX demonstration, not a payment app.
- **Web NFC** works only in Chromium on Android over HTTPS (or localhost). The APK's WebView
  does not expose `NDEFReader`, so the app uses "Simulate a tap" there. Reading a real tag
  requires a browser build such as Chrome on Android with the site served over HTTPS.
- Data lives in `localStorage` only. Clearing app data resets the wallet.
- "Require unlock" in Settings is a preference flag; there is no biometric gate behind it.
- The APK is debug-signed and not Play-Store ready; release builds need your own keystore.
- Not tested on a physical Android device: the APK was compiled, signed and inspected here,
  but there is no emulator or phone in the build environment.
