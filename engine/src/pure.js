/* KINOTAPE engine · pure helpers (no I/O): context sanitising, tool-call parsing, the deterministic tool router, answer
   cleaning (disclaimers, null words, markdown), the "no invented numbers" check and text-for-speech. ES module so the Node
   tests import it directly; build.py strips the `export` keywords and inlines it into dist/_worker.js. */

export const ADDR_RE = /^0x[0-9a-fA-F]{40}$/;
export const HASH_RE = /^0x[0-9a-fA-F]{64}$/;
export const TOOLS = ['xray', 'balance', 'tx', 'approvals'];

/* ---------- context sanitising ---------- */
export const LIM = { depth: 5, keys: 40, arr: 25, str: 400 };
const BAD_WORD = /(^|[^\w])(undefined|NaN|-?Infinity|null(?!\s+address))([^\w]|$)/;   // "null address" is a real phrase
const EMPTY_STR = /^(null|undefined|nan|-?infinity|none|n\/a|—|–|-|\?)$/i;
// Drops null / undefined / NaN / Infinity / empty values (and strings that carry them, like "fee ≈ null ETH"),
// caps depth, keys per object, items per array and string length. Never returns null: absent = undefined.
export function clean(v, o = LIM, d = 0) {
  if (v === null || v === undefined) return undefined;
  const t = typeof v;
  if (t === 'number') {
    if (!Number.isFinite(v)) return undefined;
    return Number.isInteger(v) || Math.abs(v) >= 1e12 ? v : Number(v.toPrecision(8));
  }
  if (t === 'bigint') return v.toString();
  if (t === 'boolean') return v;
  if (t === 'string') {
    let s = v.replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim();
    if (!s || EMPTY_STR.test(s) || BAD_WORD.test(s)) return undefined;
    if (s.length > o.str) s = s.slice(0, o.str - 1) + '…';
    return s;
  }
  if (t !== 'object' || d >= o.depth) return undefined;
  if (Array.isArray(v)) {
    const out = [];
    for (const x of v) { if (out.length >= o.arr) break; const c = clean(x, o, d + 1); if (c !== undefined) out.push(c); }
    return out.length ? out : undefined;
  }
  const out = {}; let n = 0;
  for (const k of Object.keys(v)) {
    if (n >= o.keys) break;
    const kk = String(k).replace(/[^\w.$-]/g, '').slice(0, 48);
    if (!kk || kk === '__proto__' || kk === 'constructor' || kk === 'prototype') continue;
    const c = clean(v[k], o, d + 1);
    if (c !== undefined) { out[kk] = c; n++; }
  }
  return n ? out : undefined;
}
// clean() with tighter and tighter caps until the JSON fits `max` characters; last resort drops the biggest top-level keys.
export function fit(ctx, max = 7000) {
  const steps = [LIM, { depth: 5, keys: 32, arr: 12, str: 240 }, { depth: 4, keys: 24, arr: 8, str: 160 }, { depth: 3, keys: 16, arr: 5, str: 100 }];
  let c;
  for (let i = 0; i < steps.length; i++) {
    c = clean(ctx, steps[i]);
    const s = c === undefined ? '{}' : JSON.stringify(c);
    if (s.length <= max) return { value: c || {}, json: s, trimmed: i > 0 };
  }
  c = c && typeof c === 'object' && !Array.isArray(c) ? { ...c } : {};
  const keep = ['toolResult', 'question'];
  while (JSON.stringify(c).length > max) {
    const ks = Object.keys(c).filter((k) => !keep.includes(k));
    if (!ks.length) { c = {}; break; }
    ks.sort((a, b) => JSON.stringify(c[b]).length - JSON.stringify(c[a]).length);
    delete c[ks[0]];
  }
  return { value: c, json: JSON.stringify(c), trimmed: true };
}

/* ---------- tool calls ---------- */
const lowA = (a) => (typeof a === 'string' && ADDR_RE.test(a.trim()) ? a.trim().toLowerCase() : null);
const lowH = (h) => (typeof h === 'string' && HASH_RE.test(h.trim()) ? h.trim().toLowerCase() : null);
const ALIAS = { 'x-ray': 'xray', x_ray: 'xray', scan: 'xray', launch: 'xray', token_xray: 'xray', getbalance: 'balance', balances: 'balance', wallet: 'balance',
  transaction: 'tx', receipt: 'tx', gettransaction: 'tx', approval: 'approvals', allowances: 'approvals', allowance: 'approvals' };
// a tool request in any of the shapes models write → { tool, args } (validated) or null
export function normTool(name, args) {
  let t = String(name || '').trim().toLowerCase().replace(/\s+/g, '_');
  t = ALIAS[t] || t;
  if (!TOOLS.includes(t)) return null;
  if (typeof args === 'string') { try { args = JSON.parse(args); } catch (e) { args = { value: args }; } }
  if (!args || typeof args !== 'object') args = {};
  const pick = (...ks) => { for (const k of ks) if (args[k] != null) return args[k]; return undefined; };
  if (t === 'xray') { const ca = lowA(pick('ca', 'address', 'token', 'contract', 'contractAddress', 'value')); return ca ? { tool: t, args: { ca } } : null; }
  if (t === 'balance') {
    const address = lowA(pick('address', 'wallet', 'owner', 'account', 'value')), token = lowA(pick('token', 'ca', 'contract'));
    return address ? { tool: t, args: token && token !== address ? { address, token } : { address } } : null;
  }
  if (t === 'tx') { const hash = lowH(pick('hash', 'tx', 'txHash', 'transaction', 'transactionHash', 'value')); return hash ? { tool: t, args: { hash } } : null; }
  if (t === 'approvals') { const address = lowA(pick('address', 'wallet', 'owner', 'account', 'value')); return address ? { tool: t, args: { address } } : null; }
  return null;
}
export function parseTool(text) {
  if (!text) return null;
  const s = String(text);
  for (let a = s.indexOf('{'); a >= 0; a = s.indexOf('{', a + 1)) {
    // find the matching close brace (strings are short JSON, a simple depth count is enough)
    let depth = 0, inStr = false, esc = false, b = -1;
    for (let i = a; i < s.length; i++) {
      const ch = s[i];
      if (inStr) { if (esc) esc = false; else if (ch === '\\') esc = true; else if (ch === '"') inStr = false; continue; }
      if (ch === '"') inStr = true; else if (ch === '{') depth++; else if (ch === '}') { depth--; if (!depth) { b = i; break; } }
    }
    if (b < 0) break;
    let j; try { j = JSON.parse(s.slice(a, b + 1)); } catch (e) { continue; }
    if (!j || typeof j !== 'object') continue;
    const f = j.function && typeof j.function === 'object' ? j.function : null;
    const name = j.tool || j.name || (f && f.name) || j.tool_name;
    const args = j.args || j.arguments || j.parameters || j.input || (f && (f.arguments || f.parameters));
    const t = normTool(name, args);
    if (t) return t;
  }
  return null;
}
// true when the text is (mostly) a tool request, so it must never be shown as an answer
export const looksLikeTool = (text) => /\{\s*"(tool|name|function|type)"\s*:/.test(String(text || ''));

// deterministic first pass: clear requests get their tool without spending a model call
const ADDR_G = /0x[0-9a-fA-F]{40}(?![0-9a-fA-F])/g, HASH_G = /0x[0-9a-fA-F]{64}(?![0-9a-fA-F])/g;
export function routeTool(question, ctx) {
  const q = String(question || ''), c = ctx || {}, done = c.toolResult;
  if (done) return null;
  const hashes = q.match(HASH_G) || [];
  const addrs = (q.replace(HASH_G, ' ').match(ADDR_G) || []).map((a) => a.toLowerCase());
  if (hashes.length && /\b(tx|transaction|hash|receipt|status|went through|confirm|fail|what (is|was|did)|check|read|look)\b/i.test(q + ' tx')) return { tool: 'tx', args: { hash: hashes[0].toLowerCase() } };
  const sym = (q.match(/\$([A-Za-z][A-Za-z0-9]{1,15})\b/) || [])[1];
  let ca = addrs[0] || null;
  if (!ca && sym && Array.isArray(c.tokens)) {
    const hit = c.tokens.find((t) => t && String(t.symbol || '').toUpperCase() === sym.toUpperCase() && ADDR_RE.test(String(t.ca || '')));
    if (hit) ca = hit.ca.toLowerCase();
  }
  const xr = c.xray && typeof c.xray === 'object' ? String(c.xray.ca || c.xray.address || '').toLowerCase() : '';
  if (ca && /x-?ray|\bscan\b|\blaunch\b|snip|bundl|first (buyers|seconds|block)|who bought|creator|dev (buy|wallet)|migrat|top holders|check (this|the|that) (token|coin|launch|ca)/i.test(q) && xr !== ca) return { tool: 'xray', args: { ca } };
  if (/approv|allowance|revoke|exposed|spend(er)? permission/i.test(q) && !c.approvals) {
    const mine = /\bsynth('?s)?\b|\byour (wallet|address)\b/i.test(q) ? c.synth && c.synth.address : c.wallet && c.wallet.address;
    const a = addrs[0] || lowA(mine);
    if (a) return { tool: 'approvals', args: { address: a } };
  }
  if (addrs[0] && /\bbalance\b|how much|holdings|\bholds?\b|what'?s in|portfolio/i.test(q)) {
    const tokenA = addrs[1] || null;
    return { tool: 'balance', args: tokenA ? { address: addrs[0], token: tokenA } : { address: addrs[0] } };
  }
  return null;
}

/* ---------- answer cleaning ---------- */
const DISCLAIM = /((financial|investment|trading|legal|tax) advice|\bnfa\b|\bdyor\b|do your own research|consult (with )?(a|your) (licensed |qualified )?(financial )?(advisor|adviser|professional|expert)|i('m| am) not a (financial|licensed)|this (is not|isn't) (advice|a recommendation)|past performance|invest(ing)? (at your own risk|only what you can afford)|as an ai( language model)?|i (cannot|can't|can not) (give|provide|offer) (financial|investment) advice|no promise of profit|always be careful|be cautious when investing)/i;
export function cleanAnswer(text) {
  let s = String(text || '').replace(/\r/g, '');
  s = s.replace(/```[\s\S]*?```/g, ' ').replace(/\*\*|__|`/g, '').replace(/^\s*#{1,6}\s*/gm, '').replace(/^\s*[-*•]\s+/gm, '').replace(/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/gu, '');
  s = s.replace(/0x[0-9a-fA-F]{64}(?![0-9a-fA-F])|0x[0-9a-fA-F]{40}(?![0-9a-fA-F])/g, (h) => h.slice(0, 6) + '…' + h.slice(-4));   // short forms read better
  s = s.replace(/\s+/g, ' ').trim();
  const parts = s.split(/(?<=[.!?])\s+/);   // sentence ends are punctuation + space, so 0.5 and 1.2M stay whole
  const keep = parts.map((p) => p.trim()).filter((p) => p && !DISCLAIM.test(p) && !BAD_WORD.test(p));
  s = keep.join(' ').replace(/!+/g, '.').replace(/\.{2,}/g, '.').replace(/\s+([.,;:])/g, '$1').trim();
  if (s.length > 900) { const cut = s.slice(0, 900); const e = Math.max(cut.lastIndexOf('. '), cut.lastIndexOf('? ')); s = e > 300 ? cut.slice(0, e + 1) : cut.replace(/\s+\S*$/, '') + '…'; }
  return s;
}

/* ---------- "never invent numbers" ---------- */
// numbers in `answer` that do not appear in `source` (exact, or as the leading digits of a source number, which covers rounding
// like 241 ← 241000000 or 24.1 ← 24.13). Single digits, hex addresses and hashes are ignored.
export function unknownNumbers(answer, source) {
  const strip = (t) => String(t || '').replace(/0x[0-9a-fA-F]{4,}(…|\.\.\.)?([0-9a-fA-F]{2,})?/g, ' ').replace(/(\d),(?=\d{3}\b)/g, '$1');
  const src = strip(source);
  const sigs = [...new Set((src.match(/\d+(?:\.\d+)?/g) || []).map((x) => x.replace('.', '').replace(/^0+/, '')).filter(Boolean))];
  const exact = new Set(src.match(/\d+(?:\.\d+)?/g) || []);
  const bad = [];
  for (const m of strip(answer).matchAll(/\d+(?:\.\d+)?/g)) {
    const raw = m[0], sig = raw.replace('.', '').replace(/^0+/, '');
    if (sig.length <= 1 || exact.has(raw)) continue;
    const head = sig.slice(0, Math.min(3, sig.length));
    if (sigs.some((x) => x.startsWith(head))) continue;
    // ±1 in the last kept digit (rounding up: 0.996 → 1.0, 2398 → 2.4k)
    const n = Number(head), alt = [String(n - 1), String(n + 1)].filter((x) => x.length === head.length);
    if (alt.some((h) => sigs.some((x) => x.startsWith(h)))) continue;
    bad.push(raw);
  }
  return [...new Set(bad)];
}

/* ---------- text for speech ---------- */
const spell = (h) => h.split('').join(' ');
export function speakable(text, max = 360) {
  let s = String(text || '').replace(/[\u0000-\u001f]/g, ' ');
  s = s.replace(/0x[0-9a-fA-F]{64}(?![0-9a-fA-F])/g, (h) => 'the transaction ending in ' + spell(h.slice(-4)));
  s = s.replace(/0x[0-9a-fA-F]{40}(?![0-9a-fA-F])/g, (a) => 'the address ending in ' + spell(a.slice(-4)));
  s = s.replace(/0x[0-9a-fA-F]{3,6}\s*(…|\.\.\.)\s*([0-9a-fA-F]{3,6})/g, (_, __, t) => 'the address ending in ' + spell(t.slice(-4)));
  s = s.replace(/https?:\/\/\S+/g, '').replace(/[*_`#>|]/g, '').replace(/\$([A-Z][A-Z0-9]{1,15})\b/g, '$1').replace(/\s+/g, ' ').trim();
  if (s.length > max) { const cut = s.slice(0, max); const e = Math.max(cut.lastIndexOf('. '), cut.lastIndexOf('? '), cut.lastIndexOf('; ')); s = e > max * 0.4 ? cut.slice(0, e + 1) : cut.replace(/\s+\S*$/, '') + '.'; }
  return s;
}

/* ---------- misc ---------- */
export async function sha256hex(s) {
  const b = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s)));
  return [...b].map((x) => x.toString(16).padStart(2, '0')).join('');
}
export const shortA = (a) => (a ? String(a).slice(0, 6) + '…' + String(a).slice(-4) : '');

/* ---------- tiers and burn passes (Roadmap 3) ----------
   A burn pass: the account's own wallet sends $KINO to the dead address 0x…dEaD (a plain ERC-20 transfer) or burns it with the
   token's burn() (Transfer to the zero address), then claims the tx hash. These pure checks decide the claim; the engine reads
   the receipt and block time from Robinhood Chain, and D1's primary key on the tx hash makes each burn count once. */
export const TIER_RANK = { free: 0, holder: 1, pro: 2 };
export const maxTier = (...ts) => ts.reduce((m, t) => ((TIER_RANK[t] || 0) > (TIER_RANK[m] || 0) ? t : m), 'free');
export const TRANSFER_TOPIC = '0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef';
export const DEAD_ADDR = '0x000000000000000000000000000000000000dead';
export const ZERO_ADDR = '0x0000000000000000000000000000000000000000';
export const PASS_SEC = 86400, BURN_MAX_AGE = 3600;
const topicAddr = (t) => (typeof t === 'string' && /^0x[0-9a-fA-F]{64}$/.test(t) ? '0x' + t.slice(26).toLowerCase() : null);
const bigHex = (h) => { try { return h && h !== '0x' ? BigInt(h) : 0n; } catch (e) { return 0n; } };
const utcText = (t) => new Date(t * 1000).toISOString().slice(0, 16).replace('T', ' ') + ' UTC';
const fmtN = (n) => Number(n).toLocaleString('en-US', { maximumFractionDigits: 2 });
// raw token units → a plain number of whole tokens (6 decimals at most), for display and the public list
export function tokenAmount(raw, dec = 18) {
  raw = BigInt(raw); const d = 10n ** BigInt(dec), whole = raw / d, frac = (raw % d).toString().padStart(dec, '0').slice(0, 6).replace(/0+$/, '');
  return Number(whole.toString() + (frac ? '.' + frac : ''));
}
// Transfer logs emitted by the token `ca` itself that end at the dead or the zero address → [{ from, to, raw }]
export function burnLogs(rc, ca) {
  const out = [], token = String(ca || '').toLowerCase();
  for (const l of (rc && Array.isArray(rc.logs) ? rc.logs : [])) {
    if (!l || l.removed || String(l.address || '').toLowerCase() !== token) continue;
    const t = Array.isArray(l.topics) ? l.topics : [];
    if (t.length !== 3 || String(t[0]).toLowerCase() !== TRANSFER_TOPIC) continue;
    const from = topicAddr(t[1]), to = topicAddr(t[2]);
    if (!from || (to !== DEAD_ADDR && to !== ZERO_ADDR)) continue;
    const raw = bigHex(l.data);
    if (raw > 0n) out.push({ from, to, raw });
  }
  return out;
}
// One claim. o = { tx, rc (receipt | null), blockTime (unix s), now, ca, decimals, linked: [address], used: [tx] | Set,
// holderBurn, proBurn (whole tokens), maxAge (s) } → { ok: true, tx, from, to, raw, amount, pass, burnedAt, block }
// or { ok: false, status, code, message, … }. Order: hash, reuse, found, success, a burn of the token, age, linked wallet, amount.
export function judgeBurn(o) {
  const no = (status, code, message, extra) => ({ ok: false, status, code, message, ...(extra || {}) });
  const tx = String((o && o.tx) || '').trim().toLowerCase();
  if (!HASH_RE.test(tx)) return no(400, 'bad_tx', 'Send the burn transaction hash: 0x followed by 64 hex characters.');
  const used = o.used instanceof Set ? o.used : new Set((o.used || []).map((x) => String(x).toLowerCase()));
  if (used.has(tx)) return no(409, 'tx_used', 'This burn has already been used for a pass. Each burn counts once.');
  const rc = o.rc;
  if (!rc || !rc.blockNumber) return no(404, 'tx_not_found', 'Robinhood Chain does not show this transaction yet. If you just sent it, wait a few seconds and claim again.');
  if (!(rc.status === '0x1' || rc.status === 1 || rc.status === '1')) return no(400, 'tx_failed', 'This transaction failed on-chain, so nothing was burned.');
  const logs = burnLogs(rc, o.ca);
  if (!logs.length) return no(400, 'no_burn', 'This transaction sends no $KINO to the dead address 0x…dEaD.');
  const block = Number(bigHex(rc.blockNumber)), burnedAt = Math.floor(Number(o.blockTime) || 0);
  if (!(burnedAt > 0)) return no(502, 'no_block_time', 'The time of this block could not be read. Try again in a minute.');
  const maxAge = o.maxAge || BURN_MAX_AGE;
  if (o.now - burnedAt > maxAge) return no(400, 'too_old', `This burn is from ${utcText(burnedAt)}, more than ${Math.round(maxAge / 60)} minutes ago. A pass has to be claimed within 1 hour of its burn.`, { from: logs[0].from, burnedAt, block });
  const linked = new Set((o.linked || []).map((a) => String(a).toLowerCase()));
  const mine = logs.filter((l) => linked.has(l.from));
  if (!mine.length) return no(403, 'not_linked', `This burn came from ${shortA(logs[0].from)}, which is not linked to your Kinotape account. Sign in with that wallet or link it, then claim again within the hour.`, { from: logs[0].from, burnedAt, block });
  const dec = Number.isInteger(o.decimals) && o.decimals >= 0 && o.decimals <= 36 ? o.decimals : 18, unit = 10n ** BigInt(dec);
  const raw = mine.reduce((s, l) => s + l.raw, 0n), amount = tokenAmount(raw, dec);
  const needH = BigInt(Math.ceil(Number(o.holderBurn))) * unit, needP = BigInt(Math.ceil(Number(o.proBurn))) * unit;
  if (!(Number(o.holderBurn) > 0) || !(Number(o.proBurn) > 0)) return no(503, 'no_price', 'Pass prices are not set right now.');
  if (raw < needH) return no(400, 'too_small', `This burn is ${fmtN(amount)} $KINO. A Holder pass needs ${fmtN(o.holderBurn)} and a Pro pass ${fmtN(o.proBurn)}.`, { from: mine[0].from, amount, burnedAt, block });
  return { ok: true, tx, from: mine[0].from, to: mine[0].to, raw: raw.toString(), amount, pass: raw >= needP ? 'pro' : 'holder', burnedAt, block };
}
// rows: the account's passes [{ pass, starts, until }]. A new pass of `tier` starts now, or when the unbroken run of the
// account's passes of the same or a higher tier ends (burning again stacks another 24 h instead of overlapping).
export function passWindow(rows, tier, now, sec = PASS_SEC) {
  const r = TIER_RANK[tier] || 0;
  let start = now, moved = true;
  while (moved) { moved = false; for (const p of rows || []) if ((TIER_RANK[p.pass] || 0) >= r && p.starts <= start && p.until > start) { start = p.until; moved = true; } }
  return { starts: start, until: start + sec };
}
// the pass in force at `now` → { tier, until (end of the unbroken run at that tier or higher), tx } or null
export function passNow(rows, now) {
  const list = rows || [];
  for (const t of ['pro', 'holder']) {
    const r = TIER_RANK[t], on = list.filter((p) => (TIER_RANK[p.pass] || 0) >= r && p.starts <= now && p.until > now);
    if (!on.length) continue;
    let end = now, moved = true;
    while (moved) { moved = false; for (const p of list) if ((TIER_RANK[p.pass] || 0) >= r && p.starts <= end && p.until > end) { end = p.until; moved = true; } }
    const head = on.sort((a, b) => (TIER_RANK[b.pass] || 0) - (TIER_RANK[a.pass] || 0) || b.until - a.until)[0];
    return { tier: t, until: end, tx: head.tx || null };
  }
  return null;
}
