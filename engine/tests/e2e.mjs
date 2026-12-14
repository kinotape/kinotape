// End-to-end checks against the deployed engine. Each mode is cheap on purpose (Ask and TTS spend Workers AI neurons).
// run: NODE=~/launch-kit/node-v22.23.4-darwin-x64/bin/node; $NODE tests/e2e.mjs endpoints,auth,ask,tool,quota,tts,mcp [base]
// quota needs D1 access from the laptop: it sets the test account's count to the limit with tools/engine_d1q.py.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const modes = (process.argv[2] || 'endpoints,auth,mcp').split(',');
const BASE = (process.argv[3] || 'https://kinotape-engine.pages.dev').replace(/\/$/, '');
globalThis.window = globalThis;
await import(path.join(HERE, '..', 'src', 'noble.js'));
const N = globalThis.QHNoble;
const LTNS = '0x6c29b040f7d139c93d22f8d6e29b1528e3ca4bf9';
const hex = (b) => Buffer.from(b).toString('hex');

async function call(p, o = {}) {
  const headers = { accept: 'application/json', ...(o.body ? { 'content-type': 'application/json' } : {}), ...(o.token ? { authorization: 'Bearer ' + o.token } : {}), ...(o.headers || {}) };
  const t0 = Date.now();
  const r = await fetch(BASE + p, { method: o.method || (o.body ? 'POST' : 'GET'), headers, body: o.body ? JSON.stringify(o.body) : undefined });
  const ct = r.headers.get('content-type') || '';
  const j = /json/.test(ct) ? await r.json() : { bytes: (await r.arrayBuffer()).byteLength };
  return { status: r.status, ct, j, ms: Date.now() - t0, h: r.headers };
}
const show = (name, r, pick) => console.log(`${name.padEnd(26)} ${r.status} ${String(r.ms).padStart(5)} ms  ${JSON.stringify(pick ? pick(r.j) : r.j).slice(0, 260)}`);

function wallet() {
  const priv = N.secp256k1.utils.randomPrivateKey();
  const pub = N.secp256k1.getPublicKey(priv, false);
  const address = '0x' + hex(N.keccak_256(pub.slice(1)).slice(-20));
  const sign = (msg) => {
    const b = new TextEncoder().encode(msg);
    const h = N.keccak_256(N.concatBytes(new TextEncoder().encode('\x19Ethereum Signed Message:\n' + b.length), b));
    const s = N.secp256k1.sign(h, priv);
    return '0x' + s.toCompactHex() + (27 + s.recovery).toString(16);
  };
  return { address, sign };
}
async function signIn(w) {
  const n = await call('/api/auth/nonce', { body: { address: w.address } });
  assert.equal(n.status, 200, JSON.stringify(n.j));
  const v = await call('/api/auth/verify', { body: { address: w.address, nonce: n.j.nonce, signature: w.sign(n.j.message) } });
  assert.equal(v.status, 200, JSON.stringify(v.j));
  return v.j;
}

if (modes.includes('endpoints')) {
  for (const p of ['/api/health', '/api/plans', '/api/stats']) { const r = await call(p); show('GET ' + p, r, (j) => (p === '/api/plans' ? { live: j.live, tiers: j.tiers.map((t) => t.id + ':' + t.limits.asks), note: j.note } : j)); assert.equal(r.status, 200); }
  const r = await call('/api/nope'); show('GET /api/nope', r); assert.equal(r.status, 404);
  const me = await call('/api/me'); show('GET /api/me (no token)', me); assert.equal(me.status, 401);
  const x = await call('/api/ask', { body: { question: 'hi there' }, headers: { origin: 'https://evil.example' } }); show('POST /api/ask foreign origin', x); assert.equal(x.status, 403);
  const b = await call('/api/ask', { body: { question: 'x' } }); show('POST /api/ask too short', b); assert.equal(b.status, 400);
}
let acct = null;
if (modes.includes('auth') || modes.includes('quota')) {
  const w = wallet();
  const n = await call('/api/auth/nonce', { body: { address: w.address } }); show('POST /api/auth/nonce', n, (j) => ({ nonce: j.nonce, message: j.message.split('\n')[0] }));
  const bad = await call('/api/auth/verify', { body: { address: w.address, nonce: n.j.nonce, signature: wallet().sign(n.j.message) } }); show('verify (other signer)', bad); assert.equal(bad.status, 400 + 1);
  const s = await signIn(w); console.log('verify (right signer)'.padEnd(26), 'token', s.token.slice(0, 12) + '…', 'plan', s.plan && s.plan.tier, s.limits);
  const me = await call('/api/me', { token: s.token }); show('GET /api/me', me, (j) => ({ address: j.address, tier: j.plan.tier, live: j.plan.live, note: j.plan.note, limits: j.limits, usage: j.usage })); assert.equal(me.status, 200);
  acct = { ...s, w };
  if (modes.includes('auth')) {
    const lo = await call('/api/auth/logout', { body: {}, token: s.token }); show('POST /api/auth/logout', lo); assert.equal(lo.status, 200);
    const me2 = await call('/api/me', { token: s.token }); show('GET /api/me after logout', me2); assert.equal(me2.status, 401);
    acct = { ...(await signIn(w)), w };
  }
}
if (modes.includes('ask')) {
  const r1 = await call('/api/ask', { body: { question: 'Hi. Who are you and what can you do?', context: {} } }); show('ask, no context', r1, (j) => ({ answer: j.answer, model: j.model, quota: j.quota })); assert.equal(r1.status, 200); assert.ok(r1.j.answer);
  const ctx = { synth: { name: 'Vera', address: '0x1111111111111111111111111111111111111111', unlocked: true, balances: { eth: 0.0125, kinotape: null }, rules: { dailyCapEth: 0.01, perActionCapEth: 0.005 } },
    activity: [{ at: '2026-12-03T02:10:00Z', kind: 'fund', text: 'Funded with 0.0125 ETH from the owner', tx: '0x' + '12'.repeat(32) }, { at: '2026-12-03T03:00:00Z', kind: 'xray', text: 'X-rayed $LTNS' }],
    junk: { a: null, b: NaN, c: 'fee ≈ null ETH', d: undefined } };
  const r2 = await call('/api/ask', { token: acct && acct.token, body: { question: 'What did my synth do today?', context: ctx } }); show('ask, with context', r2, (j) => ({ answer: j.answer, model: j.model, quota: j.quota })); assert.equal(r2.status, 200);
  assert.ok(!/null|undefined|NaN|financial advice/i.test(r2.j.answer), 'clean answer');
}
if (modes.includes('tool')) {
  const tokens = [{ symbol: 'LTNS', ca: LTNS }];
  const r1 = await call('/api/ask', { token: acct && acct.token, body: { question: 'X-ray $LTNS', context: { tokens } } }); show('ask → tool request', r1, (j) => ({ tool: j.tool, say: j.say, followup: !!j.followup, model: j.model, used: j.quota.used })); assert.equal(r1.j.tool.tool, 'xray');
  const toolResult = { tool: 'xray', ca: LTNS, symbol: 'LTNS', name: 'Lightness', created: '2026-11-30T19:44:20Z', createdBlock: 126773496, curve: '0x4e15B98E7f48fc709B597431753640ae1f2dCCD7',
    first2s: { tokens: 241000000, pctSupply: 24.1, wallets: 34 }, beforeMigration: { uniqueReceivers: 34, curveTransfers: 45, tokensOut: 583000000, pctSupply: 58.3 }, migration: { afterSec: 187, pool: '0x8366a39C…0951' }, supply: 1000000000, nulls: { x: null, y: NaN } };
  const r2 = await call('/api/ask', { token: acct && acct.token, body: { question: 'X-ray $LTNS', context: { tokens, toolResult }, followup: r1.j.followup } }); show('ask round 2 (tool result)', r2, (j) => ({ answer: j.answer, model: j.model, used: j.quota.used, round: j.round, retry: j.retry })); assert.equal(r2.status, 200);
  assert.equal(r2.j.quota.used, r1.j.quota.used, 'round 2 is free');
  const r3 = await call('/api/ask', { token: acct && acct.token, body: { question: 'X-ray $LTNS', context: { tokens, toolResult }, followup: r1.j.followup } }); show('replayed followup', r3, (j) => ({ used: j.quota && j.quota.used })); assert.equal(r3.j.quota.used, r1.j.quota.used + 1, 'replay is charged');
}
if (modes.includes('quota')) {
  const day = new Date().toISOString().slice(0, 10);
  execFileSync('python3', ['-I', path.join(HERE, '..', '..', 'tools', 'engine_d1q.py'), 'INSERT INTO usage (k, n, day) VALUES (?, 15, ?) ON CONFLICT(k) DO UPDATE SET n = 15', `q|asks|a:${acct.account.id}|${day}`, day], { stdio: 'ignore' });
  const r = await call('/api/ask', { token: acct.token, body: { question: 'One more question?' } }); show('ask over quota', r, (j) => j.error); assert.equal(r.status, 429); assert.equal(r.j.error.code, 'quota');
  const me = await call('/api/me', { token: acct.token }); show('me after quota', me, (j) => j.usage); assert.equal(me.j.usage.asks, 15);
}
if (modes.includes('tts')) {
  const text = 'I am Vera, your synth. I hold my own keys, and I sign a receipt for everything I do.';
  const r1 = await call('/api/tts', { body: { text } }); console.log('tts first'.padEnd(26), r1.status, r1.ms + ' ms', r1.ct, r1.j.bytes, 'bytes', r1.h.get('x-kinotape-voice'), r1.h.get('x-cache') || 'miss'); assert.equal(r1.status, 200); assert.equal(r1.ct, 'audio/mpeg');
  const r2 = await call('/api/tts', { body: { text } }); console.log('tts again'.padEnd(26), r2.status, r2.ms + ' ms', r2.ct, r2.j.bytes, 'bytes', r2.h.get('x-kinotape-voice'), r2.h.get('x-cache') || 'miss');
  const e = await call('/api/tts', { body: { text: '' } }); show('tts empty', e); assert.equal(e.status, 400);
}
if (modes.includes('mcp')) {
  const rpc = (method, params, id = 1) => call('/mcp', { body: { jsonrpc: '2.0', id, method, params } });
  const i = await rpc('initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'e2e', version: '1' } }); show('mcp initialize', i, (j) => j.result.serverInfo);
  const l = await rpc('tools/list', {}); show('mcp tools/list', l, (j) => j.result.tools.map((t) => t.name));
  const t = await rpc('tools/call', { name: 'token', arguments: { ca: LTNS } }); show('mcp token LTNS', t, (j) => j.result.structuredContent);
  const b = await rpc('tools/call', { name: 'balance', arguments: { address: '0x4e15B98E7f48fc709B597431753640ae1f2dCCD7', token: LTNS } }); show('mcp balance curve', b, (j) => j.result.structuredContent || j.result.content);
  const x = await rpc('tools/call', { name: 'balance', arguments: { address: 'nope' } }); show('mcp bad input', x, (j) => j.result); assert.equal(x.j.result.isError, true);
}
if (modes.includes('pass')) {
  // burn pass on the live engine, with a real old burn (config.js burns[0]): it must be refused for its AGE only (parsed fine).
  // Spends nothing: a throwaway wallet signs in; no token moves. Prints the test account id so it can be removed from D1.
  const OLD = '0xc5baccad786f3f3c6f4c18ff7e95c9d1d9a921c1b81d85af8fd682f3a3252c17', CREATOR = '0x0212939673a08bd8bf0c3fbbea779b40f2bdf9fe';
  const pl = await call('/api/plans'); show('GET /api/plans passes', pl, (j) => ({ passes: j.passes, autoLive: j.tiers.map((t) => t.id + ':' + t.limits.autoLive) }));
  assert.equal(pl.j.passes.holder > 0 && pl.j.passes.pro > pl.j.passes.holder, true);
  const bl = await call('/api/pass/burns'); show('GET /api/pass/burns', bl, (j) => ({ count: j.count, totalBurned: j.totalBurned, first: j.burns[0] || null })); assert.equal(bl.status, 200);
  const w = wallet(), s = await signIn(w);
  console.log('test account'.padEnd(26), s.account.id, w.address);
  const me = await call('/api/me', { token: s.token }); show('GET /api/me', me, (j) => ({ tier: j.tier, via: j.via, pass: j.pass, autopilot: j.autopilot, limits: j.limits })); assert.equal(me.j.pass, null); assert.equal(me.j.autopilot.live, false);
  const c0 = await call('/api/pass/claim', { body: { tx: OLD } }); show('claim, no session', c0); assert.equal(c0.status, 401);
  const c1 = await call('/api/pass/claim', { token: s.token, body: { tx: OLD } }); show('claim real old burn', c1);
  assert.equal(c1.status, 400); assert.equal(c1.j.error.code, 'too_old'); assert.equal(c1.j.error.from, CREATOR); assert.equal(c1.j.error.block, 129183340);
  const c2 = await call('/api/pass/claim', { token: s.token, body: { tx: '0x' + '0'.repeat(63) + '1' } }); show('claim unknown tx', c2); assert.equal(c2.status, 404);
  const c3 = await call('/api/pass/claim', { token: s.token, body: { tx: OLD }, headers: { origin: 'https://evil.example' } }); show('claim foreign origin', c3); assert.equal(c3.status, 403);
  const sy = await call('/api/synths'); show('GET /api/synths badges', sy, (j) => j.synths.slice(0, 3).map((x) => ({ synth: x.synth.slice(0, 10), badge: x.badge }))); assert.equal(sy.status, 200);
}
console.log('done:', modes.join(','));
