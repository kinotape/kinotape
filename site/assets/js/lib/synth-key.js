/* KINOTAPE — synth keys (window.SK): a self-custody secp256k1 key made in THIS browser and never sent anywhere.
   New key (crypto.getRandomValues, checked against the curve order), address (keccak, EIP-55 checksum), passphrase sealing
   (WebCrypto PBKDF2-SHA256 600,000 rounds → AES-256-GCM, random salt + iv, address bound as AAD), EIP-191 personal_sign + recover,
   EIP-1559 (type 2) transactions for Robinhood Chain (chain id 4663): RLP, signing hash, raw tx, and the RPC calls around them
   (nonce, fees, gas, eth_sendRawTransaction, receipt). Receipts: canonical JSON {v,synth,kind,data,at} signed with EIP-191.
   Spend rules (daily cap, per-action cap, allow-list) are checked here too, as pure functions.
   Needs /vendor/noble.js first (window.QHNoble: @noble/curves secp256k1 + @noble/hashes keccak_256). Plain script, no deps.
   Unit tests: tools/tests/synth-key.test.mjs (Node 22, viem as the reference). */
(() => {
  'use strict';
  const G = typeof window !== 'undefined' ? window : globalThis;
  const NB = () => { const n = G.QHNoble; if (!n || !n.secp256k1 || !n.keccak_256) throw new Error('The signing library did not load. Reload the page.'); return n; };
  const CHAIN = 4663;
  const ORDER = 0xfffffffffffffffffffffffffffffffebaaedce6af48a03bbfd25e8cd0364141n;
  const ITER = 600000, ITER_MIN = 310000, ITER_MAX = 5000000;
  const ETH = 10n ** 18n;
  const te = new TextEncoder();
  const fail = (msg, code, extra) => Object.assign(new Error(msg), { code }, extra || {});

  /* ---------- bytes ---------- */
  const strip = (h) => String(h).replace(/^0x/i, '');
  const isHex = (h) => typeof h === 'string' && /^0x[0-9a-fA-F]*$/.test(h);
  const HX = Array.from({ length: 256 }, (_, i) => i.toString(16).padStart(2, '0'));
  const hex = (b) => { let s = '0x'; for (let i = 0; i < b.length; i++) s += HX[b[i]]; return s; };
  function bytes(h) {
    if (h instanceof Uint8Array) return h;
    let s = strip(h); if (!/^[0-9a-fA-F]*$/.test(s)) throw fail('This is not hex: ' + String(h).slice(0, 24), 'BAD_HEX');
    if (s.length % 2) s = '0' + s;
    const out = new Uint8Array(s.length / 2); for (let i = 0; i < out.length; i++) out[i] = parseInt(s.substr(i * 2, 2), 16); return out;
  }
  function concat(...a) { let n = 0; for (const x of a) n += x.length; const o = new Uint8Array(n); let i = 0; for (const x of a) { o.set(x, i); i += x.length; } return o; }
  const toBytesBig = (v) => { v = BigInt(v); if (v < 0n) throw fail('Negative numbers cannot be encoded.', 'BAD_NUM'); if (v === 0n) return new Uint8Array(0); let h = v.toString(16); if (h.length % 2) h = '0' + h; return bytes(h); };
  const fromBytesBig = (b) => (b.length ? BigInt(hex(b)) : 0n);
  const pad32 = (v) => { const b = toBytesBig(v); if (b.length > 32) throw fail('Number too big for 32 bytes.', 'BAD_NUM'); const o = new Uint8Array(32); o.set(b, 32 - b.length); return o; };
  function big(v, what = 'value') { // bigint | safe integer | "123" | "0x7b" → bigint ≥ 0
    if (typeof v === 'bigint') { if (v < 0n) throw fail(what + ' cannot be negative.', 'BAD_NUM'); return v; }
    if (typeof v === 'number') { if (!Number.isSafeInteger(v) || v < 0) throw fail(what + ' must be a whole number.', 'BAD_NUM'); return BigInt(v); }
    if (typeof v === 'string' && (/^0x[0-9a-fA-F]+$/.test(v) || /^\d+$/.test(v))) return BigInt(v);
    if (v === '0x') return 0n;
    throw fail(what + ' is missing or not a number.', 'BAD_NUM');
  }
  const qty = (v) => '0x' + big(v).toString(16);
  const kec = (b) => NB().keccak_256(b instanceof Uint8Array ? b : te.encode(String(b)));
  const rand = (n) => { const b = new Uint8Array(n); G.crypto.getRandomValues(b); return b; };
  // base64 (storage) and base64url (receipts in a URL hash)
  function b64(b) { let s = ''; for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode.apply(null, b.subarray(i, i + 0x8000)); return G.btoa(s); }
  function unb64(s) { s = String(s || '').replace(/-/g, '+').replace(/_/g, '/').replace(/\s+/g, ''); while (s.length % 4) s += '='; const t = G.atob(s), o = new Uint8Array(t.length); for (let i = 0; i < t.length; i++) o[i] = t.charCodeAt(i); return o; }
  const b64url = (b) => b64(b).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

  /* ---------- RLP ---------- */
  function lenHead(len, off) { if (len < 56) return Uint8Array.of(off + len); const lb = toBytesBig(len); return concat(Uint8Array.of(off + 55 + lb.length), lb); }
  function rlp(x) { // Uint8Array | bigint | number | hex string | plain string | array
    if (Array.isArray(x)) { const body = concat(...x.map(rlp)); return concat(lenHead(body.length, 0xc0), body); }
    let b;
    if (x instanceof Uint8Array) b = x;
    else if (typeof x === 'bigint' || typeof x === 'number') b = toBytesBig(x);
    else if (isHex(x)) b = bytes(x);
    else if (typeof x === 'string') b = te.encode(x);
    else if (x == null) b = new Uint8Array(0);
    else throw fail('RLP cannot encode this value.', 'BAD_RLP');
    if (b.length === 1 && b[0] < 0x80) return b;
    return concat(lenHead(b.length, 0x80), b);
  }

  /* ---------- keys + addresses ---------- */
  function keyBytes(k) {
    const b = k instanceof Uint8Array ? k : bytes(k);
    if (b.length !== 32) throw fail('A private key is 32 bytes (64 hex characters).', 'BAD_KEY');
    const v = fromBytesBig(b); if (v === 0n || v >= ORDER) throw fail('This is not a valid secp256k1 private key.', 'BAD_KEY');
    return b;
  }
  const isKey = (k) => { try { keyBytes(k); return true; } catch (e) { return false; } };
  function newKey() { for (let i = 0; i < 64; i++) { const b = rand(32), v = fromBytesBig(b); if (v > 0n && v < ORDER) return hex(b); } throw fail('This browser could not make a random key.', 'NO_RANDOM'); }
  function checksum(a) {
    const s = strip(a).toLowerCase(); if (!/^[0-9a-f]{40}$/.test(s)) throw fail('This is not an address (0x + 40 hex characters).', 'BAD_ADDR');
    const h = hex(kec(te.encode(s))).slice(2); let o = '0x';
    for (let i = 0; i < 40; i++) o += parseInt(h[i], 16) >= 8 ? s[i].toUpperCase() : s[i];
    return o;
  }
  const isAddr = (a) => /^0x[0-9a-fA-F]{40}$/.test(String(a == null ? '' : a).trim());
  const validChecksum = (a) => { a = String(a || '').trim(); if (!isAddr(a)) return false; const b = strip(a); return b === b.toLowerCase() || b === b.toUpperCase() || checksum(a) === a; };
  const sameAddr = (a, b) => isAddr(a) && isAddr(b) && a.toLowerCase() === b.toLowerCase();
  const pubToAddress = (pub) => checksum(hex(kec(pub.slice(1)).slice(12)));
  const address = (k) => pubToAddress(NB().secp256k1.getPublicKey(keyBytes(k), false));

  /* ---------- EIP-191 personal_sign ---------- */
  function msgBytes(m) {
    if (m instanceof Uint8Array) return m;
    if (m && typeof m === 'object' && m.raw != null) return bytes(m.raw);
    return te.encode(String(m == null ? '' : m));
  }
  const hashMessage = (m) => { const b = msgBytes(m); return kec(concat(te.encode('\x19Ethereum Signed Message:\n' + b.length), b)); };
  function signHash(k, h) { const s = NB().secp256k1.sign(h, keyBytes(k), { lowS: true }); return { r: s.r, s: s.s, yParity: s.recovery }; }
  const joinSig = (s) => hex(concat(pad32(s.r), pad32(s.s), Uint8Array.of(27 + s.yParity)));
  const signMessage = (k, m) => joinSig(signHash(k, hashMessage(m)));
  function splitSig(sig) {
    let b; try { b = bytes(String(sig).trim()); } catch (e) { throw fail('The signature is not hex.', 'BAD_SIG'); }
    if (b.length === 65) { let v = b[64]; if (v >= 27) v -= 27; if (v !== 0 && v !== 1) throw fail('The signature ends with an unknown recovery byte.', 'BAD_SIG'); return { r: fromBytesBig(b.slice(0, 32)), s: fromBytesBig(b.slice(32, 64)), yParity: v }; }
    if (b.length === 64) { const vs = fromBytesBig(b.slice(32)); return { r: fromBytesBig(b.slice(0, 32)), s: vs & ((1n << 255n) - 1n), yParity: Number(vs >> 255n) }; } // EIP-2098
    throw fail('A signature is 65 bytes: 0x + 130 hex characters. This one has ' + b.length + ' bytes.', 'BAD_SIG');
  }
  function recoverHash(h, sig) {
    const p = typeof sig === 'string' ? splitSig(sig) : sig;
    try { const S = NB().secp256k1.Signature; return pubToAddress(new S(p.r, p.s).addRecoveryBit(p.yParity).recoverPublicKey(h).toRawBytes(false)); }
    catch (e) { throw fail('The signature does not fit the curve: it is broken or was changed.', 'BAD_SIG'); }
  }
  const recoverMessage = (m, sig) => recoverHash(hashMessage(m), sig);
  const verifyMessage = (m, sig, addr) => { try { return sameAddr(recoverMessage(m, sig), addr); } catch (e) { return false; } };

  /* ---------- EIP-1559 transactions (type 2) ---------- */
  function txFields(t) {
    if (!t || typeof t !== 'object') throw fail('No transaction fields.', 'BAD_TX');
    const f = {
      chainId: big(t.chainId == null ? CHAIN : t.chainId, 'chainId'), nonce: big(t.nonce, 'nonce'),
      maxPriorityFeePerGas: big(t.maxPriorityFeePerGas == null ? 0 : t.maxPriorityFeePerGas, 'maxPriorityFeePerGas'), maxFeePerGas: big(t.maxFeePerGas, 'maxFeePerGas'),
      gas: big(t.gas == null ? t.gasLimit : t.gas, 'gas'), to: t.to == null || t.to === '' ? null : t.to, value: big(t.value == null ? 0 : t.value, 'value'),
      data: t.data == null || t.data === '' ? '0x' : t.data, accessList: t.accessList || [],
    };
    if (f.to != null && !isAddr(f.to)) throw fail('The recipient is not an address.', 'BAD_ADDR');
    if (!isHex(f.data)) throw fail('Transaction data must be hex.', 'BAD_HEX');
    if (f.maxPriorityFeePerGas > f.maxFeePerGas) throw fail('The priority fee cannot be above the max fee.', 'BAD_FEE');
    if (f.gas < 21000n) throw fail('The gas limit is below 21,000.', 'BAD_GAS');
    return f;
  }
  const txList = (f) => [f.chainId, f.nonce, f.maxPriorityFeePerGas, f.maxFeePerGas, f.gas, f.to ? bytes(f.to) : new Uint8Array(0), f.value, bytes(f.data),
    f.accessList.map((e) => [bytes(e.address), (e.storageKeys || []).map((k) => bytes(k))])];
  function serializeTx(t, sig) {
    const l = txList(txFields(t));
    if (sig) l.push(sig.yParity ? 1n : 0n, sig.r, sig.s);
    return hex(concat(Uint8Array.of(2), rlp(l)));
  }
  const txSigningHash = (t) => kec(bytes(serializeTx(t)));
  function signTx(k, t) {
    const sig = signHash(k, txSigningHash(t)), raw = serializeTx(t, sig);
    return { raw, hash: hex(kec(bytes(raw))), from: address(k), sig };
  }
  const txHash = (raw) => hex(kec(bytes(raw)));

  /* ---------- ETH amounts (exact, 18 decimals) ---------- */
  function parseEth(str) { // "0.05" → wei bigint; null if not a plain positive decimal with ≤ 18 decimals
    str = String(str == null ? '' : str).trim().replace(/,/g, '.');
    if (!/^\d*\.?\d*$/.test(str) || str === '' || str === '.') return null;
    const [i, f = ''] = str.split('.');
    if (f.length > 18) return null;
    return BigInt(i || '0') * ETH + BigInt((f + '0'.repeat(18)).slice(0, 18));
  }
  function fmtEth(wei, max = 18) { // exact decimal, trailing zeros trimmed; max = decimals shown (rounded down)
    let b = big(wei); const i = b / ETH; let f = (b % ETH).toString().padStart(18, '0').slice(0, max).replace(/0+$/, '');
    return i.toString() + (f ? '.' + f : '');
  }

  /* ---------- spend rules ---------- */
  function normRules(r) {
    r = r || {};
    const cap = (v) => { const w = v === '' || v == null ? null : parseEth(v); return w == null || w === 0n ? '' : fmtEth(w); };
    const allow = []; const seen = new Set();
    for (const a of Array.isArray(r.allow) ? r.allow : []) { if (!isAddr(a)) continue; const c = checksum(a); if (!seen.has(c.toLowerCase())) { seen.add(c.toLowerCase()); allow.push(c); } }
    return { daily: cap(r.daily), per: cap(r.per), allowOn: !!r.allowOn, allow };
  }
  // → null when the spend is allowed, else { code, text } with the reason in plain words
  function checkSpend(rules, o) {
    const R = normRules(rules), value = big(o.value || 0n), spent = big(o.spent24 || 0n), to = o.to;
    if (R.per) { const cap = parseEth(R.per); if (value > cap) return { code: 'PER_CAP', text: `This send is ${fmtEth(value)} ETH. Your rule allows at most ${R.per} ETH per action.` }; }
    if (R.daily) {
      const cap = parseEth(R.daily);
      if (spent + value > cap) { const left = cap > spent ? cap - spent : 0n; return { code: 'DAILY_CAP', text: `Your agent already sent ${fmtEth(spent)} ETH in the last 24 hours. ${fmtEth(value)} ETH more would pass the daily cap of ${R.daily} ETH (${fmtEth(left)} ETH left).` }; }
    }
    if (R.allowOn && !(o.owner && sameAddr(o.owner, to)) && !R.allow.some((a) => sameAddr(a, to))) return { code: 'NOT_ALLOWED', text: `${isAddr(to) ? checksum(to) : 'This address'} is not on your allow-list. Add it under Rules, or turn the allow-list off.` };
    return null;
  }

  /* ---------- sealing the key with a passphrase ---------- */
  const subtle = () => { const s = G.crypto && G.crypto.subtle; if (!s) throw fail('This browser cannot encrypt here (WebCrypto needs https).', 'NO_CRYPTO'); return s; };
  const aad = (addr) => te.encode('kinotape-key:v1:' + addr.toLowerCase());
  async function deriveKey(pass, salt, iter) {
    const base = await subtle().importKey('raw', te.encode(String(pass).normalize('NFKC')), 'PBKDF2', false, ['deriveKey']);
    return subtle().deriveKey({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations: iter }, base, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
  }
  async function encrypt(k, pass, o = {}) {
    if (typeof pass !== 'string' || !pass.length) throw fail('Type a passphrase first.', 'NO_PASS');
    const iter = Math.min(ITER_MAX, Math.max(ITER_MIN, Math.floor(o.iter || ITER)));
    const kb = keyBytes(k), addr = address(kb), salt = rand(16), iv = rand(12);
    const ck = await deriveKey(pass, salt, iter);
    const ct = new Uint8Array(await subtle().encrypt({ name: 'AES-GCM', iv, additionalData: aad(addr) }, ck, kb));
    return { v: 1, kdf: 'PBKDF2-SHA256', iter, cipher: 'AES-256-GCM', salt: b64(salt), iv: b64(iv), ct: b64(ct), addr };
  }
  function checkBox(box) {
    if (!box || box.v !== 1 || box.kdf !== 'PBKDF2-SHA256' || box.cipher !== 'AES-256-GCM' || !isAddr(box.addr)) throw fail('This sealed key is not in a format Kinotape knows.', 'BAD_BOX');
    const iter = Number(box.iter); if (!Number.isSafeInteger(iter) || iter < ITER_MIN || iter > ITER_MAX) throw fail('This sealed key has an unsafe round count.', 'BAD_BOX');
    return iter;
  }
  async function decrypt(box, pass) { // → Uint8Array(32): the caller zeroes it when done
    const iter = checkBox(box);
    if (typeof pass !== 'string' || !pass.length) throw fail('Type your passphrase.', 'NO_PASS');
    let pt;
    try { const ck = await deriveKey(pass, unb64(box.salt), iter); pt = new Uint8Array(await subtle().decrypt({ name: 'AES-GCM', iv: unb64(box.iv), additionalData: aad(box.addr) }, ck, unb64(box.ct))); }
    catch (e) { throw fail('Wrong passphrase. The seal did not open and nothing was unlocked. Check caps lock and try again.', 'BAD_PASS'); }
    let a; try { a = address(pt); } catch (e) { pt.fill(0); throw fail('The sealed key opened but is not a valid key. The stored copy is damaged.', 'BAD_BOX'); }
    if (!sameAddr(a, box.addr)) { pt.fill(0); throw fail('The sealed key opened to a different address than stored. The stored copy was changed.', 'BAD_BOX'); }
    return pt;
  }

  /* ---------- receipts: canonical JSON signed with EIP-191 ---------- */
  function canon(v) { // keys sorted, no spaces, bigint → decimal string, undefined dropped (RFC 8785 style)
    if (v === null) return 'null';
    switch (typeof v) {
      case 'bigint': return JSON.stringify(v.toString());
      case 'number': if (!Number.isFinite(v)) throw fail('A receipt cannot hold NaN or Infinity.', 'BAD_RECEIPT'); return JSON.stringify(v);
      case 'string': case 'boolean': return JSON.stringify(v);
      case 'object':
        if (Array.isArray(v)) return '[' + v.map((x) => (x === undefined || typeof x === 'function' ? 'null' : canon(x))).join(',') + ']';
        return '{' + Object.keys(v).filter((k) => v[k] !== undefined && typeof v[k] !== 'function').sort().map((k) => JSON.stringify(k) + ':' + canon(v[k])).join(',') + '}';
      default: throw fail('A receipt cannot hold a ' + typeof v + '.', 'BAD_RECEIPT');
    }
  }
  const KIND = /^[a-z][a-z0-9_-]{0,23}$/;
  const MAX_DATA = 6000;
  const receiptBody = (r) => ({ v: r.v, synth: r.synth, kind: r.kind, data: r.data === undefined ? null : r.data, at: r.at });
  const receiptText = (r) => canon(receiptBody(r));
  function makeReceipt(k, kind, data, at) {
    if (!KIND.test(String(kind || ''))) throw fail('A receipt kind is a short lowercase word (a–z, 0–9, - or _).', 'BAD_RECEIPT');
    const t = at == null ? new Date() : new Date(at); if (isNaN(t)) throw fail('The receipt time is not a date.', 'BAD_RECEIPT');
    const body = { v: 1, synth: address(k), kind, data: data === undefined ? null : JSON.parse(canon(data === undefined ? null : data)), at: t.toISOString() };
    const text = canon(body); if (text.length > MAX_DATA + 200) throw fail('This receipt is too large (max about 6 KB of data).', 'BAD_RECEIPT');
    return { ...body, sig: signMessage(k, text) };
  }
  // accepts a receipt object, its JSON, its base64url code, or a /verify#r=… link → receipt object (throws with a plain reason)
  function readReceipt(x) {
    if (x && typeof x === 'object') return x;
    let s = String(x == null ? '' : x).trim();
    if (!s) throw fail('Paste a receipt first.', 'EMPTY');
    const m = s.match(/[#&?]r=([A-Za-z0-9_-]+)/); if (m) s = m[1];
    if (s[0] === '{') { try { return JSON.parse(s); } catch (e) { throw fail('This looks like JSON but does not parse: ' + e.message.replace(/^JSON\.parse: /, ''), 'BAD_JSON'); } }
    if (/^[A-Za-z0-9_-]+$/.test(s)) { try { return JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(unb64(s))); } catch (e) { throw fail('This code is not a Kinotape receipt (it does not decode to JSON). Was it cut short when copied?', 'BAD_CODE'); } }
    throw fail('This is not a receipt. Paste the JSON, the receipt code, or a /verify link.', 'BAD_INPUT');
  }
  const packReceipt = (r) => b64url(te.encode(JSON.stringify(r)));
  // → { ok, signer, synth, body, text, reason, extra }
  function verifyReceipt(x) {
    let r; try { r = readReceipt(x); } catch (e) { return { ok: false, reason: e.message, code: e.code }; }
    const out = { ok: false, receipt: r };
    if (!r || typeof r !== 'object' || Array.isArray(r)) return { ...out, reason: 'A receipt is a JSON object.', code: 'BAD_SHAPE' };
    if (r.v !== 1) return { ...out, reason: 'Unknown receipt version (expected v: 1).', code: 'BAD_VERSION' };
    if (!isAddr(r.synth)) return { ...out, reason: 'The receipt does not name an agent address.', code: 'BAD_SHAPE' };
    if (!KIND.test(String(r.kind || ''))) return { ...out, reason: 'The receipt kind is missing or not a short lowercase word.', code: 'BAD_SHAPE' };
    if (typeof r.at !== 'string' || isNaN(Date.parse(r.at))) return { ...out, reason: 'The receipt time is missing or not a date.', code: 'BAD_SHAPE' };
    if (typeof r.sig !== 'string') return { ...out, reason: 'The receipt has no signature (sig).', code: 'NO_SIG' };
    let text; try { text = receiptText(r); } catch (e) { return { ...out, reason: e.message, code: 'BAD_SHAPE' }; }
    out.text = text; out.body = receiptBody(r); out.synth = checksum(r.synth);
    out.extra = Object.keys(r).filter((k) => !['v', 'synth', 'kind', 'data', 'at', 'sig'].includes(k));
    let signer; try { signer = recoverMessage(text, r.sig); } catch (e) { return { ...out, reason: e.message, code: e.code || 'BAD_SIG' }; }
    out.signer = signer;
    if (!sameAddr(signer, r.synth)) return { ...out, reason: `The signature is real math, but it was made by ${signer}, not by the agent this receipt names (${out.synth}). The receipt was changed after signing, or signed by another key.`, code: 'WRONG_SIGNER' };
    out.ok = true; return out;
  }

  /* ---------- Robinhood Chain RPC (public nodes, publicnode first) ---------- */
  const NODES = () => { const c = (G.KINOTAPE && G.KINOTAPE.rpc) || []; return c.length ? c.slice() : ['https://robinhood-rpc.publicnode.com', 'https://robinhood.drpc.org', 'https://robinhood.daybreak-rpc.network']; };
  let rid = 0;
  async function post(url, body, ms) {
    const ctl = new AbortController(), t = setTimeout(() => ctl.abort(), ms);
    try {
      const r = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body), signal: ctl.signal, cache: 'no-store' });
      if (r.status === 429) throw fail('The chain node is busy (rate limit). Wait a few seconds.', 'RATE', { retryAfter: Number(r.headers.get('retry-after')) || 10 });
      if (!r.ok) throw fail('Chain node error ' + r.status + '.', 'HTTP', { status: r.status });
      return await r.json();
    } catch (e) { if (e && e.name === 'AbortError') throw fail('The chain node took too long to answer.', 'TIMEOUT'); throw e; }
    finally { clearTimeout(t); }
  }
  async function rpc(method, params, o = {}) {
    let last;
    for (const u of o.nodes || NODES()) {
      let j; try { j = await post(u, { jsonrpc: '2.0', id: ++rid, method, params: params || [] }, o.timeout || 15000); } catch (e) { last = e; continue; }
      if (j && j.error) throw fail(j.error.message || 'The chain node refused this call.', 'RPC', { rpc: j.error, node: u });
      if (!j || !('result' in j)) { last = fail('The chain node sent an empty answer.', 'EMPTY'); continue; }
      return j.result;
    }
    throw last || fail('No Robinhood Chain node answered. Check your connection.', 'NO_NODE');
  }
  const balance = async (addr) => big(await rpc('eth_getBalance', [addr, 'latest']));
  const nonce = async (addr) => big(await rpc('eth_getTransactionCount', [addr, 'pending']));
  async function fees() { // base fee of the next block (eth_feeHistory) + tip (eth_maxPriorityFeePerGas, 0 on this chain); max = 2 × base + tip
    const [fh, tip, gp] = await Promise.all([rpc('eth_feeHistory', ['0x4', 'latest', []]).catch(() => null), rpc('eth_maxPriorityFeePerGas', []).catch(() => '0x0'), rpc('eth_gasPrice', []).catch(() => null)]);
    const bases = fh && Array.isArray(fh.baseFeePerGas) ? fh.baseFeePerGas.map((x) => big(x)) : [];
    let base = bases.length ? bases[bases.length - 1] : gp != null ? big(gp) : null;
    if (base == null) throw fail('Could not read the gas price from Robinhood Chain.', 'NO_FEE');
    const t = big(tip || '0x0');
    return { baseFee: base, maxPriorityFeePerGas: t, maxFeePerGas: base * 2n + t };
  }
  async function estimateGas(tx) { return big(await rpc('eth_estimateGas', [{ from: tx.from, to: tx.to, value: qty(tx.value || 0n), data: tx.data || '0x' }])); }
  // a ready-to-sign type-2 tx from live chain data; cost.likely ≈ what is charged, cost.max = the most it can cost
  async function prepare({ from, to, value = 0n, data = '0x', gasBuffer = 115 }) {
    if (!isAddr(from) || !isAddr(to)) throw fail('Both addresses must be 0x + 40 hex characters.', 'BAD_ADDR');
    const [n, f, est] = await Promise.all([nonce(from), fees(), estimateGas({ from, to, value, data })]);
    let gas = (est * BigInt(gasBuffer)) / 100n; if (gas < 21000n) gas = 21000n;
    const tx = { chainId: CHAIN, nonce: n, maxPriorityFeePerGas: f.maxPriorityFeePerGas, maxFeePerGas: f.maxFeePerGas, gas, to: checksum(to), value: big(value), data };
    return { tx, est, baseFee: f.baseFee, cost: { likely: est * (f.baseFee + f.maxPriorityFeePerGas), max: gas * f.maxFeePerGas } };
  }
  async function sendRaw(raw) {
    const h = txHash(raw);
    try { const r = await rpc('eth_sendRawTransaction', [raw]); return r || h; }
    catch (e) { if (/already known|known transaction|already imported/i.test(e.message)) return h; throw e; }
  }
  async function waitReceipt(hash, o = {}) {
    const t0 = Date.now(), ms = o.timeout || 120000; let wait = 600;
    while (Date.now() - t0 < ms) {
      if (o.signal && o.signal.aborted) throw fail('Stopped waiting.', 'ABORT');
      try { const r = await rpc('eth_getTransactionReceipt', [hash]); if (r && r.blockNumber) return r; } catch (e) {}
      await new Promise((res) => setTimeout(res, wait)); wait = Math.min(3000, Math.round(wait * 1.4));
    }
    throw fail('No block yet after ' + Math.round(ms / 1000) + ' s. Check the explorer link: it may still land.', 'TIMEOUT');
  }
  // chain / node errors → one plain sentence
  function explain(e) {
    const m = String((e && (e.message || e.reason)) || e || '');
    if (/insufficient funds/i.test(m)) return 'The agent does not hold enough ETH for this amount plus gas.';
    if (/nonce too low/i.test(m)) return 'Another transaction from this agent used the same slot. Wait a few seconds and try again.';
    if (/replacement transaction underpriced/i.test(m)) return 'A transaction from this agent is still waiting. Wait for it to land, then try again.';
    if (/intrinsic gas too low|gas limit.*(low|exceed)/i.test(m)) return 'The gas limit was too low for this network. Try again: the estimate is refreshed each time.';
    if (/execution reverted|revert/i.test(m)) return 'The receiving address is a contract that refused this transfer.';
    if (/max fee per gas less than block base fee|fee cap/i.test(m)) return 'Gas got more expensive while you were reviewing. Try again for a fresh price.';
    return m.length > 220 ? m.slice(0, 220) + '…' : m || 'Something went wrong.';
  }

  /* ---------- the synth's face: a symmetric, dithered 24×24 pixel portrait, the same for an address everywhere ---------- */
  const FACE_N = 24;
  const PAL = { deep: [16, 22, 44], ink: [42, 58, 107], mid: [110, 128, 188], silk: [238, 243, 255], lime: [200, 255, 58], cool: [124, 200, 255], dim: [70, 84, 118] };
  const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];
  function face(addr, o = {}) { // → { n, data: Uint8ClampedArray(n*n*4) } (RGBA, transparent background)
    const s = kec(te.encode('kinotape-face:' + String(addr || 'kinotape').toLowerCase()));
    const N = FACE_N, C = N / 2, px = new Uint8ClampedArray(N * N * 4);
    const put = (x, y, c, a = 255) => { if (x < 0 || x >= C || y < 0 || y >= N) return; for (const xx of [x, N - 1 - x]) { const i = (y * N + xx) * 4; px[i] = c[0]; px[i + 1] = c[1]; px[i + 2] = c[2]; px[i + 3] = a; } };
    const mix = (a, b, t) => a.map((v, i) => Math.round(v + (b[i] - v) * t));
    const hw = 6.4 + (s[0] % 5) * 0.4, top = 3 + (s[1] % 3), chin = 18 + (s[2] % 2), cy = (top + chin) / 2, hh = (chin - top) / 2;
    const pw = 2.3 + (s[3] % 4) * 0.5, taper = 0.12 + (s[4] % 4) * 0.08, gain = 0.92 + (s[9] % 3) * 0.08;
    const head = (x, y) => { let nx = (x + 0.5 - C) / hw; const ny = (y + 0.5 - cy) / hh; if (ny > 0) nx /= 1 - taper * ny; return [Math.pow(Math.abs(nx), pw) + Math.pow(Math.abs(ny), pw), nx, ny]; };
    const LV = [PAL.deep, PAL.ink, PAL.mid, PAL.silk];
    for (let y = 0; y < N; y++) for (let x = 0; x < C; x++) {
      const [d, nx, ny] = head(x, y), b = BAYER[(y % 4) * 4 + (x % 4)] / 16;
      if (d <= 1) { // lit from above-front, snapped to 4 tones with ordered (Bayer 4×4) dithering
        const nz = Math.sqrt(1 - Math.min(1, nx * nx + ny * ny));
        const lum = Math.min(1, (0.1 + 0.9 * Math.max(0, -0.48 * ny + 0.88 * nz)) * gain);
        put(x, y, LV[Math.max(0, Math.min(3, Math.floor(lum * 3.2 + b - 0.62)))]);
      } else if (y > chin) { // neck + shoulders
        const w = y <= chin + 1 ? 2.6 : 3 + (y - chin - 1) * 1.7;
        if (C - (x + 0.5) <= w) put(x, y, (y - chin) / 6 + b > 0.9 ? PAL.ink : PAL.deep);
      } else if (d <= 1.32 && b < 0.2) put(x, y, PAL.cool, 80); // dotted halo
    }
    const ey = Math.round(top + (chin - top) * 0.42) + (s[10] % 2), style = s[5] % 4, eyes = [];
    if (style === 0) { const vw = 3 + (s[11] % 3); for (let x = C - vw; x < C; x++) { eyes.push([x, ey]); put(x, ey - 1, PAL.deep); } if (s[12] % 2) for (let x = C - vw + 1; x < C; x++) eyes.push([x, ey + 1]); }
    else if (style === 1) { const ox = C - 3 - (s[11] % 2); for (const [dx, dy] of [[0, 0], [-1, 0], [0, 1], [-1, 1]]) eyes.push([ox + dx, ey + dy]); }
    else if (style === 2) { for (let x = C - 5; x <= C - 3; x++) { eyes.push([x, ey]); put(x, ey - 1, PAL.deep); } }
    else { eyes.push([C - 1, ey], [C - 1, ey + 1]); put(C - 2, ey, PAL.deep); put(C - 2, ey + 1, PAL.deep); put(C - 4, ey, PAL.cool); }
    const low = Math.max(...eyes.map((e) => e[1]));
    for (const [x, y] of eyes) put(x, y, o.blink ? (y === low ? PAL.deep : PAL.ink) : o.awake ? PAL.lime : PAL.dim);
    if (o.awake && !o.blink) for (const [x, y] of eyes) if (y === low) put(x, y + 1, mix(PAL.ink, PAL.lime, 0.38));
    const my = ey + 4 + (s[13] % 2), mouth = s[6] % 3;
    if (mouth === 1) for (let x = C - 2 - (s[14] % 2); x < C; x++) put(x, my, PAL.deep);
    else if (mouth === 2) for (const x of [C - 1, C - 3]) { put(x, my, PAL.deep); put(x, my + 1, PAL.deep); }
    const crest = s[7] % 4;
    if (crest === 1) { for (let y = top - 3; y < top; y++) put(C - 1, y, PAL.mid); put(C - 1, top - 4, o.awake ? PAL.lime : PAL.cool); }
    else if (crest === 2) for (const y of [ey - 1, ey, ey + 1]) { let lx = 0; while (lx < C && head(lx, y)[0] > 1) lx++; put(lx - 1, y, PAL.ink); if (y === ey) put(lx - 2, y, PAL.mid); }
    else if (crest === 3) for (let y = top - 1; y <= top + 1; y++) put(C - 1, y, y < top ? PAL.cool : PAL.silk);
    if (s[8] % 3 === 0) put(C - 5, ey + 2, PAL.cool);
    if (s[15] % 3 === 0) put(C - 1, top + 2, PAL.cool);
    return { n: N, data: px };
  }
  function drawFace(cv, addr, o) { // paints onto a canvas (CSS scales it with image-rendering: pixelated)
    const f = face(addr, o); if (cv.width !== f.n) { cv.width = f.n; cv.height = f.n; }
    const cx = cv.getContext('2d'); cx.clearRect(0, 0, f.n, f.n); cx.putImageData(new ImageData(f.data, f.n, f.n), 0, 0); return cv;
  }
  function faceUrl(addr, size = 96, o) { // crisp PNG data URL at any size
    const src = drawFace(document.createElement('canvas'), addr, o), out = document.createElement('canvas');
    out.width = out.height = size; const cx = out.getContext('2d'); cx.imageSmoothingEnabled = false; cx.drawImage(src, 0, 0, size, size); return out.toDataURL('image/png');
  }

  G.SK = {
    CHAIN, ITER, ITER_MIN, ETH, face, drawFace, faceUrl,
    hex, bytes, concat, rlp, kec, b64, unb64, b64url, big, qty,
    newKey, isKey, address, checksum, isAddr, validChecksum, sameAddr,
    hashMessage, signMessage, recoverMessage, verifyMessage, splitSig, recoverHash,
    serializeTx, txSigningHash, signTx, txHash,
    parseEth, fmtEth, normRules, checkSpend,
    encrypt, decrypt,
    canon, makeReceipt, readReceipt, verifyReceipt, receiptText, packReceipt,
    rpc, balance, nonce, fees, estimateGas, prepare, sendRaw, waitReceipt, explain, nodes: NODES,
  };
})();
