-- KINOTAPE engine, D1 database "kinotape". Applied by tools/engine_deploy.py (idempotent).
-- D1 Free: 100k rows written / 5M rows read a day (account-wide). Small tables, few indexes.

CREATE TABLE IF NOT EXISTS meta (k TEXT PRIMARY KEY, v TEXT);

-- sessions: wallet sign-in. A session token is HMAC-signed (no row per session); sv = session version, logout bumps it.
-- plan = cached on-chain tier read (10 min).
CREATE TABLE IF NOT EXISTS accounts (id TEXT PRIMARY KEY, created INTEGER, sv INTEGER NOT NULL DEFAULT 0, plan TEXT);
CREATE TABLE IF NOT EXISTS wallets (addr TEXT PRIMARY KEY, acct TEXT NOT NULL, linked INTEGER);
CREATE INDEX IF NOT EXISTS wallets_acct ON wallets (acct);

-- sign-in nonces: single use, 10 min
CREATE TABLE IF NOT EXISTS nonces (nonce TEXT PRIMARY KEY, address TEXT, purpose TEXT, acct TEXT, msg TEXT, issued INTEGER);

-- daily rows: quotas q|asks|<who>|<day>, AI neurons ai|<day>, TTS calls tts|<day>, counters c|<name>|<day>. Old days are deleted.
CREATE TABLE IF NOT EXISTS usage (k TEXT PRIMARY KEY, n INTEGER NOT NULL DEFAULT 0, day TEXT);
CREATE INDEX IF NOT EXISTS usage_day ON usage (day);

-- public totals: asks, xrays, voices, signins
CREATE TABLE IF NOT EXISTS counters (k TEXT PRIMARY KEY, n INTEGER NOT NULL DEFAULT 0);

-- Ask tool round trip: one free follow-up per tool request (single use, 15 min)
CREATE TABLE IF NOT EXISTS followups (id TEXT PRIMARY KEY, who TEXT, tool TEXT, issued INTEGER);

-- public synth profiles (Phase 2): receipts a synth chose to publish (re-verified on the way in), one row per synth
CREATE TABLE IF NOT EXISTS pub_receipts (sig TEXT PRIMARY KEY, synth TEXT NOT NULL, kind TEXT, at INTEGER, tx INTEGER NOT NULL DEFAULT 0, json TEXT NOT NULL);
CREATE INDEX IF NOT EXISTS pub_receipts_synth ON pub_receipts (synth, at);
CREATE TABLE IF NOT EXISTS pub_synths (synth TEXT PRIMARY KEY, name TEXT, first INTEGER, last INTEGER, n INTEGER NOT NULL DEFAULT 0, txn INTEGER NOT NULL DEFAULT 0, published INTEGER);

-- burn passes (Roadmap 3): $KINO sent from a linked wallet to 0x…dEaD (or burned with the token's burn()), verified on
-- Robinhood Chain, buys a 24 h Holder or Pro pass. tx is the PRIMARY KEY, so each burn counts once. Public list: GET /api/pass/burns.
CREATE TABLE IF NOT EXISTS pass_claims (tx TEXT PRIMARY KEY, acct TEXT NOT NULL, from_addr TEXT NOT NULL, to_addr TEXT, raw TEXT NOT NULL, amount REAL NOT NULL, pass TEXT NOT NULL, block INTEGER, burned_at INTEGER NOT NULL, claimed INTEGER NOT NULL, starts INTEGER NOT NULL, until INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS pass_claims_acct ON pass_claims (acct, until);
CREATE INDEX IF NOT EXISTS pass_claims_burned ON pass_claims (burned_at);
