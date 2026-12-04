-- Initial schema: accounts, sessions, payments, webhook idempotency and ledger.
-- Money is always stored as integer piasters in a bigint, never a float.

create table if not exists users (
  id uuid primary key,
  email text not null,
  password_hash text not null,
  display_name text not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  disabled_at timestamptz
);

-- Case-insensitive uniqueness: one account per email address.
create unique index if not exists users_email_lower_unique on users (lower(email));

create table if not exists sessions (
  id uuid primary key,
  user_id uuid not null references users (id) on delete cascade,
  -- Only the SHA-256 of the bearer token is stored, so a database read cannot
  -- be replayed as a login.
  token_hash text not null unique,
  created_at timestamptz not null default now(),
  last_seen_at timestamptz not null default now(),
  expires_at timestamptz not null,
  revoked_at timestamptz,
  user_agent text
);

create index if not exists sessions_user_idx on sessions (user_id);

create table if not exists payments (
  id uuid primary key,
  user_id uuid not null references users (id) on delete cascade,
  reference text not null unique,
  intention_id text,
  amount_cents bigint not null check (amount_cents > 0),
  currency text not null,
  status text not null check (status in ('pending', 'paid', 'declined', 'mismatch')),
  verified boolean not null default false,
  amount_matches boolean,
  transaction_id text unique,
  paymob_order_id text,
  created_at timestamptz not null default now(),
  updated_at timestamptz
);

create index if not exists payments_user_idx on payments (user_id, created_at desc);

-- Every verified callback is one event. The unique transaction id is what
-- makes Paymob's retries idempotent: the second insert conflicts and changes
-- nothing.
create table if not exists payment_events (
  id uuid primary key,
  payment_id uuid not null references payments (id) on delete cascade,
  transaction_id text not null unique,
  status text not null,
  amount_cents bigint not null,
  hmac_verified boolean not null default true,
  received_at timestamptz not null default now()
);

-- Append-only record of verified money movements for a user. A signed
-- successful payment is a deposit credit. This is a record of verified Paymob
-- transactions, not a stored-value account.
create table if not exists ledger_entries (
  id uuid primary key,
  user_id uuid not null references users (id) on delete cascade,
  payment_id uuid references payments (id) on delete set null,
  kind text not null check (kind in ('deposit', 'refund', 'adjustment')),
  direction text not null check (direction in ('credit', 'debit')),
  amount_cents bigint not null check (amount_cents > 0),
  currency text not null,
  transaction_id text not null,
  created_at timestamptz not null default now()
);

create unique index if not exists ledger_transaction_kind_unique on ledger_entries (transaction_id, kind);
create index if not exists ledger_user_idx on ledger_entries (user_id, created_at desc);
