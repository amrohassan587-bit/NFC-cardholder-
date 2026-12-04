# Paymob backend

A small Node/Express service that lets the NFC Cardholder wallet open a **Paymob hosted
checkout** without putting the merchant Secret Key in the APK.

It does three things:

1. `POST /api/payments` — creates a Paymob [Payment Intention][intention] with the Secret Key,
   remembers the order reference, and returns a Unified Checkout URL.
2. `POST /webhook/paymob` — receives Paymob's transaction callback, verifies its HMAC-SHA512
   signature against the raw transaction fields, and stores the result. A wrong signature does
   nothing at all.
3. `GET /api/payments/:reference` — reads the stored status back to the app.

The app never sees a Secret Key, an HMAC Secret, a card number, or a payment result it decided
itself. It opens the checkout and later asks this server what Paymob actually reported.

## What it is not

- Not a card terminal: it is an online checkout page, not contactless tap-to-pay.
- Not production billing: records live in one JSON file, one shared app token gates the API,
  and there is no refund/void UI, webhook retry queue or admin panel.
- Not a way to accept a payment without a Paymob merchant account.

## Setup

You need a Paymob merchant account and its **test** credentials from the dashboard:
Secret Key, Public Key, Integration ID, HMAC Secret.

```bash
cd server
npm install
cp .env.example .env
# edit .env — never commit it
```

Generate the app token with:

```bash
openssl rand -hex 32
```

Put the same value in `APP_TOKEN` and in the app's Settings → Paymob checkout → App token.
Set `PUBLIC_BASE_URL` to the public HTTPS origin of this server; Paymob sends the webhook
there, so `localhost` only works if the request never has to leave the machine.

Run it:

```bash
npm start          # or: npm run dev
```

To test from a phone, expose the local server with an HTTPS tunnel and use that origin:

```bash
cloudflared tunnel --url http://localhost:3000
# then set PUBLIC_BASE_URL to the https://…trycloudflare.com URL it prints
```

Also set the webhook URL on your Paymob **Integration ID** (Dashboard → Developers →
Integration IDs) to `https://<your-host>/webhook/paymob`, or rely on the `notification_url`
this server sends with each intention.

## Configure the app

Settings → **Paymob checkout**:

| Field | Value |
| --- | --- |
| Backend URL | `https://<your-host>` |
| App token | the `APP_TOKEN` from `.env` |
| Amount (EGP) | e.g. `100.00` |

**Pay** creates the intention and opens Paymob's checkout. Complete the payment with Paymob's
test card from their testing docs, then press **Check**: paid, declined, waiting or amount
mismatch.

## Routes

| Method | Path | Auth | Purpose |
| --- | --- | --- | --- |
| GET | `/health` | none | Whether each credential is configured (booleans only) |
| POST | `/api/payments` | `X-App-Token` | `{ "amountEgp": 100 }` → `{ reference, checkoutUrl }` |
| GET | `/api/payments/:reference` | `X-App-Token` | Stored status for one reference |
| POST | `/webhook/paymob?hmac=…` | HMAC-SHA512 | Paymob transaction processed callback |
| GET | `/payment-result` | none | Page for Paymob's redirect; changes no state |

Statuses: `pending`, `paid`, `declined`, `mismatch`. `mismatch` means a signed, successful
transaction arrived whose amount differs from the intention — it is deliberately **not** paid.

## Security notes

- The HMAC is computed over 20 transaction fields in Paymob's documented order, SHA-512, and
  compared with `crypto.timingSafeEqual`. Missing or malformed signatures are rejected with 401
  and no state change.
- `special_reference` is generated here (`WALLET-<uuid>`), so a caller cannot choose a
  reference that belongs to someone else's record.
- Amounts are validated server-side (positive, at most two decimals, within `MIN_AMOUNT_EGP`
  and `MAX_AMOUNT_EGP`) and sent to Paymob in piasters.
- Transaction IDs are recorded so Paymob's retries cannot apply twice.
- `.env`, `node_modules/` and `data/` are git-ignored. Never put these keys in the APK, a
  commit, or a chat message.

## Region

Defaults are Egypt: API `https://accept.paymob.com`, checkout
`https://eg.checkout.paymob.com`. For another Paymob region set `PAYMOB_API_BASE` and
`PAYMOB_CHECKOUT_BASE` to that region's origins.

[intention]: https://developers.paymob.com/paymob-docs/developers/intention-apis/create-intention
