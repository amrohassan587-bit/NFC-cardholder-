# Paymob backend

A Node/Express + **Postgres** service that gives the NFC Cardholder app real accounts and a
verified payment ledger, and opens a **Paymob hosted checkout** without putting the merchant
Secret Key in the APK.

It does five things:

1. `POST /api/auth/register` and `POST /api/auth/login` — create an account or sign in, and
   return an opaque bearer session (only its SHA-256 is stored).
2. `POST /api/payments` — for a signed-in user, creates a Paymob [Payment Intention][intention]
   with the Secret Key, records the payment against that user, and returns a Unified Checkout
   URL.
3. `POST /webhook/paymob` — receives Paymob's transaction callback, verifies its HMAC-SHA512
   signature, and applies the result exactly once. A wrong signature does nothing at all.
4. `GET /api/payments/:reference` — reads the stored status back, only for its owner.
5. `GET /api/me/ledger` — the account's verified money movements and their totals.

The app never sees a Secret Key, an HMAC Secret, a card number, or a payment result it decided
itself. It opens the checkout and later asks this server what Paymob actually reported.

## What it is not

- Not a card terminal: it is an online checkout page, not contactless tap-to-pay.
- Not a stored-value wallet. The ledger records verified Paymob transactions; it does not hold
  customer money, and holding funds is a licensed activity.
- Not production billing: no refunds, webhook retry queue, admin UI, email verification or
  password reset, and rate limits are per process.
- Not a way to accept a payment without a Paymob merchant account.

## Requirements

- Node 18+
- PostgreSQL 13+ (tested against 17)

You also need a Paymob merchant account and its **test** credentials from the dashboard:
Secret Key, Public Key, Integration ID, HMAC Secret.

## Setup

```bash
cd server
npm install
cp .env.example .env
# edit .env — never commit it
```

Create the schema (or let the server do it on boot):

```bash
npm run migrate
```

`DATABASE_URL` is the connection string. For a hosted database add `?sslmode=require` to it
(or set `DB_SSL=require`). Set `PUBLIC_BASE_URL` to the public HTTPS origin of this server;
Paymob sends the webhook there, so `localhost` only works when nothing has to leave the
machine.

Run it:

```bash
npm start          # or: npm run dev
```

To test from a phone, expose the local server with an HTTPS tunnel:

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
| Wallet account | your email and password for this server; **Create account** on first use |
| Amount (EGP) | e.g. `100.00` |

**Pay** creates the intention for the signed-in account and opens Paymob's checkout. Complete
the payment with Paymob's test card, then press **Check**: paid, declined, waiting or amount
mismatch. The password is sent only to your server and kept in component state, never in the
wallet state or local storage; the session token is what the device stores.

## Routes

| Method | Path | Auth | Purpose |
| --- | --- | --- | --- |
| GET | `/health` | none | Database reachability and which credentials are configured (booleans) |
| POST | `/api/auth/register` | none, rate limited | `{ email, password, displayName? }` → `{ token, user }` |
| POST | `/api/auth/login` | none, rate limited | `{ email, password }` → `{ token, user }` |
| POST | `/api/auth/logout` | Bearer | Revokes the calling session |
| GET | `/api/me` | Bearer | Account, payment count, ledger entry count |
| GET | `/api/me/sessions` | Bearer | Live sessions, with `current` flagged |
| DELETE | `/api/me/sessions/:id` | Bearer | Signs one device out |
| GET | `/api/me/payments` | Bearer | This user's payments, newest first |
| GET | `/api/me/ledger` | Bearer | Verified ledger entries and totals per currency |
| POST | `/api/payments` | Bearer, rate limited | `{ "amountEgp": 100 }` → `{ reference, checkoutUrl }` |
| GET | `/api/payments/:reference` | Bearer | Stored status, 404 for someone else's reference |
| POST | `/webhook/paymob?hmac=…` | HMAC-SHA512 | Paymob transaction processed callback |
| GET | `/payment-result` | none | Page for Paymob's redirect; changes no state |

Statuses: `pending`, `paid`, `declined`, `mismatch`. `mismatch` means a signed, successful
transaction arrived whose amount differs from the intention — it is deliberately **not** paid,
and it writes no ledger entry.

## Data model

`migrations/001_init.sql` creates:

- `users` — email (case-insensitively unique), scrypt password hash, display name.
- `sessions` — bearer token hashes, expiry, last-seen and revocation, one row per device.
- `payments` — one row per intention: owner, reference, amount in piasters, status, the Paymob
  transaction id it was settled with.
- `payment_events` — every verified callback, with a **unique transaction id**, which is what
  makes Paymob's retries idempotent.
- `ledger_entries` — append-only deposits (`credit`) keyed by transaction id, for refunds and
  withdrawals later.

All money is an integer count of piasters in a `bigint`; no floats.

## Security notes

- Passwords are hashed with **scrypt** (N=16384, r=8, p=1, 64-byte key, per-user salt). Login
  runs a dummy hash for unknown emails so it does not reveal which addresses exist.
- Sessions are 32 random bytes; only their SHA-256 is stored, so a database read cannot be
  replayed as a login. Sessions expire (`SESSION_TTL_DAYS`, default 30) and can be revoked
  per device.
- Every payment route is scoped by the session's user id, so a reference alone is not enough.
- The HMAC is computed over 20 transaction fields in Paymob's documented order, SHA-512, and
  compared with `crypto.timingSafeEqual`. Missing or malformed signatures are rejected with 401
  and no state change.
- `special_reference` is generated here (`WALLET-<uuid>`), so a caller cannot choose someone
  else's reference. Amounts are validated server-side and sent to Paymob in piasters.
- Auth and payment creation are rate limited in memory. With several server instances each one
  counts separately; move the counters to a shared store before scaling out.
- `.env`, `node_modules/` and `data/` are git-ignored. Never put these keys in the APK, a
  commit, or a chat message.

## Tests

```bash
cd server
npm test
```

`npm test` boots a throwaway **real PostgreSQL** cluster from the bundled `embedded-postgres`
binaries (no Docker, no root, nothing installed system-wide), applies the real migrations and
runs the suite with `node:test` against the real Express app with Paymob mocked at `fetch`:

- registration, scrypt hashing, duplicate email, weak password, invalid email
- login with a wrong password, an unknown email, and a correct one
- logout, per-device session revocation, cross-user revocation refused
- expired and malformed sessions rejected on every private route
- login rate limiting (429 with `Retry-After`)
- intention payload, piasters, country, per-user ownership, amount validation before Paymob
- wrong, missing and malformed HMAC rejected with no state change
- paid, declined and amount-mismatch callbacks; exactly one ledger deposit on retry
- 502 with no payment row when Paymob rejects the intention
- `/health` reporting the database

`npm test` needs no environment variables and no network beyond localhost.

## Region

Defaults are Egypt: API `https://accept.paymob.com`, checkout
`https://eg.checkout.paymob.com`. For another Paymob region set `PAYMOB_API_BASE` and
`PAYMOB_CHECKOUT_BASE` to that region's origins.

[intention]: https://developers.paymob.com/paymob-docs/developers/intention-apis/create-intention
