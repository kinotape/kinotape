// Local end-to-end run of the BUILT worker (dist/_worker.js) in Node: D1 is an in-memory SQLite (node:sqlite) with schema.sql,
// Robinhood Chain is the real public RPC, the site config is the live kinotape.xyz/config.js. Nothing is deployed, nothing is
// written to the real D1, no tokens move, no private key of a real wallet is used (test wallets are random).
// It proves the burn-pass verifier on a REAL old burn (config.js burns[0]): refused for age with the real clock, refused for linking
// with the clock set to 2 minutes after its block, and granted (Pro) once its sender is linked in this throwaway database.
// run: NODE=~/launch-kit/node-v22.23.4-darwin-x64/bin/node; $NODE --no-warnings tests/local.mjs
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { readFileSync, writeFileSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { fileURLToPath, pathToFileURL } from 'node:url';
import path from 'node:path';

const HERE = path.dirname(fileURLToPath(import.meta.url)), ROOT = path.join(HERE, '..');
const OLD_BURN = '0xc5baccad786f3f3c6f4c18ff7e95c9d1d9a921c1b81d85af8fd682f3a3252c17';   // config.js burns[0], creator burn() 3 Dec 2026
const CREATOR = '0x0212939673a08bd8bf0c3fbbea779b40f2bdf9fe';

// ---------- D1 stand-in ----------
const db = new DatabaseSync(':memory:');
const sql = readFileSync(path.join(ROOT, 'schema.sql'), 'utf8');
for (const s of sql.split('\n').filter((l) => !l.trim().startsWith('--')).join('\n').split(';').map((x) => x.trim()).filter(Boolean)) db.exec(s);
const norm = (v) => (v === undefined ? null : typeof v === 'boolean' ? Number(v) : v);
class Stmt {
  constructor(q) { this.q = q; this.a = []; }
  bind(...a) { this.a = a.map(norm); return this; }
  async first(col) { const r = db.prepare(this.q).get(...this.a); return r === undefined ? null : col ? r[col] : { ...r }; }
  async all() { return { results: db.prepare(this.q).all(...this.a).map((r) => ({ ...r })), meta: {} }; }
  async run() { if (/\bRETURNING\b/i.test(this.q)) { const r = db.prepare(this.q).all(...this.a); return { results: r, meta: { changes: r.length } }; } const r = db.prepare(this.q).run(...this.a); return { meta: { changes: r.changes } }; }
}
const DB = { prepare: (q) => new Stmt(q), batch: async (list) => { const out = []; for (const s of list) out.push(await s.run()); return out; } };
const cache = new Map();
globalThis.caches = { default: { match: async (k) => { const v = cache.get(k.url); return v ? v.clone() : undefined; }, put: async (k, r) => { cache.set(k.url, r.clone()); } } };

// ---------- the worker ----------
const tmp = mkdtempSync(path.join(tmpdir(), 'sy-engine-'));
writeFileSync(path.join(tmp, 'worker.mjs'), readFileSync(path.join(ROOT, 'dist', '_worker.js')));
const worker = (await import(pathToFileURL(path.join(tmp, 'worker.mjs')).href)).default;
const N = globalThis.QHNoble;
const env = { DB, SESSION_SECRET: 'local-test-secret-' + 'x'.repeat(40), CONFIG_URL: 'https://kinotape.xyz/config.js', SITE_DOMAIN: 'kinotape.xyz' };
const ctx = { waitUntil: (p) => p && p.catch && p.catch(() => {}) };
async function call(p, o = {}) {
  const headers = { accept: 'application/json', 'cf-connecting-ip': '203.0.113.' + (o.ip || 7), ...(o.body ? { 'content-type': 'application/json', origin: 'https://kinotape.xyz' } : {}), ...(o.token ? { authorization: 'Bearer ' + o.token } : {}) };
  const r = await worker.fetch(new Request('https://kinotape-engine.pages.dev' + p, { method: o.body ? 'POST' : 'GET', headers, body: o.body ? JSON.stringify(o.body) : undefined }), env, ctx);
  return { status: r.status, j: await r.json() };
}
let n = 0; const ok = (name, extra) => { n++; console.log('ok', name, extra ? '· ' + extra : ''); };

const hex = (b) => Buffer.from(b).toString('hex');
function wallet() {
  const priv = N.secp256k1.utils.randomPrivateKey(), pub = N.secp256k1.getPublicKey(priv, false);
  const address = '0x' + hex(N.keccak_256(pub.slice(1)).slice(-20));
  const sign = (msg) => { const b = new TextEncoder().encode(msg); const h = N.keccak_256(N.concatBytes(new TextEncoder().encode('\x19Ethereum Signed Message:\n' + b.length), b)); const s = N.secp256k1.sign(h, priv); return '0x' + s.toCompactHex() + (27 + s.recovery).toString(16); };
  return { address, sign };
}
async function signIn(w) {
  const nn = await call('/api/auth/nonce', { body: { address: w.address } }); assert.equal(nn.status, 200);
  const v = await call('/api/auth/verify', { body: { address: w.address, nonce: nn.j.nonce, signature: w.sign(nn.j.message) } }); assert.equal(v.status, 200, JSON.stringify(v.j));
  return v.j;
}
const canon = (v) => (v === null || typeof v !== 'object' ? JSON.stringify(v) : Array.isArray(v) ? '[' + v.map(canon).join(',') + ']' : '{' + Object.keys(v).sort().map((k) => JSON.stringify(k) + ':' + canon(v[k])).join(',') + '}');
const receipt = (w, kind, data, at) => { const body = { v: 1, synth: w.address, kind, data, at: at || new Date(Date.now()).toISOString() }; return { ...body, sig: w.sign(canon(body)) }; };

// ---------- 1. existing routes still answer ----------
for (const p of ['/api/health', '/api/plans', '/api/stats']) assert.equal((await call(p)).status, 200, p);
assert.equal((await call('/api/me')).status, 401);
const plans = (await call('/api/plans')).j;
assert.equal(plans.passes.holder, 100000); assert.equal(plans.passes.pro, 500000); assert.equal(plans.passes.hours, 24);
assert.deepEqual(plans.tiers.map((t) => t.limits.autoLive), [0, 3, 10]);
assert.deepEqual(plans.tiers.map((t) => t.limits.asks), [15, 60, 200]);
ok('health, plans (passes 100,000 / 500,000 · 24 h · autoLive 0/3/10), stats, me 401');
const empty = await call('/api/pass/burns'); assert.equal(empty.status, 200); assert.equal(empty.j.count, 0); assert.deepEqual(empty.j.burns, []);
ok('GET /api/pass/burns empty');

// ---------- 2. sign in; plan and autopilot fields ----------
const A = wallet(), sa = await signIn(A);
let me = (await call('/api/me', { token: sa.token })).j;
assert.equal(me.tier, 'free'); assert.equal(me.pass, null); assert.equal(me.autopilot.live, false); assert.equal(me.limits.asks, 15); assert.equal(me.plan.balanceTier, 'free');
ok('GET /api/me: free, no pass, autopilot live locked');
assert.equal((await call('/api/pass/claim', { body: { tx: OLD_BURN } })).status, 401);
ok('claim without a session → 401');

// ---------- 3. the real old burn: rejected for age (real clock) ----------
let r = await call('/api/pass/claim', { token: sa.token, body: { tx: OLD_BURN } });
assert.equal(r.status, 400); assert.equal(r.j.error.code, 'too_old'); assert.equal(r.j.error.from, CREATOR); assert.equal(r.j.error.block, 129183340);
ok('real old burn → too_old', r.j.error.message);
r = await call('/api/pass/claim', { token: sa.token, body: { tx: '0x' + '0'.repeat(63) + '1' } });
assert.equal(r.status, 404); assert.equal(r.j.error.code, 'tx_not_found');
ok('unknown tx → 404 tx_not_found');
r = await call('/api/pass/claim', { token: sa.token, body: { tx: 'nope' } }); assert.equal(r.status, 400); assert.equal(r.j.error.code, 'bad_tx');
ok('bad hash → 400');

// ---------- 4. clock set to 2 min after that block: rejected for linking, then granted once the sender is linked ----------
const realNow = Date.now, burnedAt = Date.parse('2026-12-03T18:07:00Z') / 1000;
const blk = await (await fetch('https://robinhood-rpc.publicnode.com', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'eth_getBlockByNumber', params: ['0x' + (129183340).toString(16), false] }) })).json();
const T = Number(BigInt(blk.result.timestamp));
assert.ok(Math.abs(T - burnedAt) < 600, 'block time near config burns[0].at');
Date.now = () => (T + 120) * 1000;
r = await call('/api/pass/claim', { token: sa.token, body: { tx: OLD_BURN } });
assert.equal(r.status, 403); assert.equal(r.j.error.code, 'not_linked'); assert.equal(r.j.error.from, CREATOR);
ok('same burn, 2 min after its block, sender not linked → not_linked', r.j.error.message);
db.prepare('INSERT INTO wallets (addr, acct, linked) VALUES (?, ?, ?)').run(CREATOR, sa.account.id, T);   // throwaway DB only: simulates the creator wallet linked to account A
r = await call('/api/pass/claim', { token: sa.token, body: { tx: OLD_BURN } });
assert.equal(r.status, 200, JSON.stringify(r.j)); assert.equal(r.j.pass.tier, 'pro'); assert.equal(r.j.pass.amount, 1954013.336785); assert.equal(r.j.pass.from, CREATOR);
assert.equal(r.j.pass.until - r.j.pass.starts, 86400); assert.equal(r.j.tier, 'pro');
ok('linked sender → Pro pass granted', `${r.j.pass.amount} burned · until ${r.j.pass.untilIso}`);
r = await call('/api/pass/claim', { token: sa.token, body: { tx: OLD_BURN } }); assert.equal(r.status, 409); assert.equal(r.j.error.code, 'tx_used');
ok('same tx again → 409 tx_used');
const B = wallet(), sb = await signIn(B);
r = await call('/api/pass/claim', { token: sb.token, body: { tx: OLD_BURN } }); assert.equal(r.status, 409);
ok('same tx from another account → 409');
me = (await call('/api/me', { token: sa.token })).j;
assert.equal(me.tier, 'pro'); assert.equal(me.via, 'pass'); assert.equal(me.plan.tier, 'pro'); assert.equal(me.limits.asks, 200); assert.equal(me.autopilot.maxLive, 10); assert.equal(me.pass.tier, 'pro');
ok('/api/me with the pass: pro via pass, 200 asks, 10 live positions', 'pass until ' + me.pass.untilIso);
cache.clear();   // the list is edge-cached for 15 s, like in production
const burns = (await call('/api/pass/burns')).j;
assert.equal(burns.count, 1); assert.deepEqual(Object.keys(burns.burns[0]).slice(0, 5), ['tx', 'from', 'amount', 'pass', 'at']);
assert.equal(burns.burns[0].tx, OLD_BURN); assert.equal(burns.burns[0].pass, 'pro'); assert.match(burns.burns[0].at, /^2026-12-03T18:0\dZ?/);
ok('GET /api/pass/burns lists it', JSON.stringify(burns.burns[0]).slice(0, 160));

// ---------- 5. public synth badge: only when the synth's own address is linked to an account that qualifies ----------
const S = wallet(), S2 = wallet();
for (const w of [S, S2]) { const pub = await call('/api/synth/publish', { body: { receipts: [receipt(w, 'profile', { name: 'Test ' + w.address.slice(2, 6), public: true })] } }); assert.equal(pub.status, 200, JSON.stringify(pub.j)); }
let prof = (await call('/api/synth/' + S.address)).j; assert.equal(prof.badge, null);
ok('published synth, not linked → no badge');
const ln = await call('/api/auth/nonce', { token: sa.token, body: { address: S.address, purpose: 'link' } });
const lk = await call('/api/wallets/link', { token: sa.token, body: { address: S.address, nonce: ln.j.nonce, signature: S.sign(ln.j.message) } });
assert.equal(lk.status, 200, JSON.stringify(lk.j));
prof = (await call('/api/synth/' + S.address)).j;
assert.equal(prof.badge.tier, 'pro'); assert.equal(prof.badge.via, 'pass');
const top = (await call('/api/synths')).j;
assert.equal(top.synths.find((x) => x.synth === S.address).badge.tier, 'pro'); assert.equal(top.synths.find((x) => x.synth === S2.address).badge, null);
ok('synth linked by its own signature → Pro badge (via pass) on profile + leaderboard; the other synth has none');

// ---------- 6. back to the real clock: that pass has ended ----------
Date.now = realNow;
me = (await call('/api/me', { token: sa.token })).j;
assert.equal(me.pass, null); assert.equal(me.autopilot.live, me.plan.balanceTier !== 'free');
prof = (await call('/api/synth/' + S.address)).j; assert.equal(prof.badge, null);
ok('real clock: the 24 h pass has ended → no pass, no badge', 'balance tier ' + me.plan.balanceTier);
assert.equal((await call('/api/auth/logout', { token: sa.token, body: {} })).status, 200);
assert.equal((await call('/api/me', { token: sa.token })).status, 401);
ok('logout still works');
console.log(n, 'local checks passed');
