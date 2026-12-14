// Unit tests for src/pure.js (sanitising, tool parsing/routing, answer cleaning, number check, speech text).
// run: ~/launch-kit/node-v22.23.4-darwin-x64/bin/node tests/pure.test.mjs
import assert from 'node:assert/strict';
import { clean, fit, parseTool, normTool, routeTool, cleanAnswer, unknownNumbers, speakable, looksLikeTool, burnLogs, judgeBurn, passWindow, passNow, maxTier, tokenAmount, TRANSFER_TOPIC, DEAD_ADDR, ZERO_ADDR } from '../src/pure.js';

let n = 0; const t = (name, f) => { f(); n++; console.log('ok', name); };
const LTNS = '0x6c29b040f7d139c93d22f8d6e29b1528e3ca4bf9', HASH = '0x' + 'ab'.repeat(32);

t('clean drops null/undefined/NaN/Infinity and empty values', () => {
  const c = clean({ a: null, b: undefined, c: NaN, d: Infinity, e: '', f: 'null', g: 'fee ≈ null ETH', h: [], i: {}, j: [null, 1, NaN], k: 'ok', l: 0, m: false, n: 'NaN%', o: 'undefined' });
  assert.deepEqual(c, { j: [1], k: 'ok', l: 0, m: false });
  assert.equal(JSON.stringify(c).match(/null|undefined|NaN/), null);
});
t('clean keeps "null address", caps strings/arrays/depth, strips bad keys', () => {
  const c = clean({ s: 'minted from the null address', long: 'x'.repeat(1000), arr: Array.from({ length: 100 }, (_, i) => i), deep: { a: { b: { c: { d: { e: { f: 1 } } } } } }, __proto__x: 1, 'we ird<k>': 2 });
  assert.equal(c.s, 'minted from the null address');
  assert.equal(c.long.length, 400);
  assert.equal(c.arr.length, 25);
  assert.equal(c.deep, undefined);   // the only leaf is below the depth cap, so the whole branch goes
  assert.equal(c.weirdk, 2);
});
t('clean rounds floats, keeps big ints, bigint → string', () => {
  const c = clean({ x: 0.1 + 0.2, y: 241000000, z: 10n ** 30n });
  assert.equal(c.x, 0.3); assert.equal(c.y, 241000000); assert.equal(c.z, '1000000000000000000000000000000');
});
t('fit trims to the size cap and keeps toolResult', () => {
  const big = { toolResult: { tool: 'xray', summary: 'ok' }, watch: Array.from({ length: 200 }, (_, i) => ({ line: 'event ' + i + ' ' + 'y'.repeat(300) })), synth: { name: 'Vera' } };
  const r = fit(big, 3000);
  assert.ok(r.json.length <= 3000, 'size ' + r.json.length);
  assert.equal(r.value.toolResult.summary, 'ok');
  assert.equal(r.trimmed, true);
  assert.equal(fit(null).json, '{}');
});
t('parseTool: plain, fenced, llama-native, string args, aliases, invalid', () => {
  assert.deepEqual(parseTool(`{"tool":"xray","args":{"ca":"${LTNS.toUpperCase().replace('0X', '0x')}"}}`), { tool: 'xray', args: { ca: LTNS } });
  assert.deepEqual(parseTool('```json\n{"tool":"tx","args":{"hash":"' + HASH + '"}}\n```'), { tool: 'tx', args: { hash: HASH } });
  assert.deepEqual(parseTool(`{"type":"function","name":"balance","parameters":{"address":"${LTNS}"}}`), { tool: 'balance', args: { address: LTNS } });
  assert.deepEqual(parseTool(`Sure. {"name":"x-ray","arguments":"{\\"ca\\":\\"${LTNS}\\"}"}`), { tool: 'xray', args: { ca: LTNS } });
  assert.equal(parseTool('{"tool":"xray","args":{"ca":"0x123"}}'), null);
  assert.equal(parseTool('{"tool":"send","args":{"to":"' + LTNS + '"}}'), null);
  assert.equal(parseTool('I see 3 buyers {not json}'), null);
  assert.equal(normTool('approvals', { owner: LTNS }).args.address, LTNS);
  assert.ok(looksLikeTool('{"tool": "xray"}')); assert.ok(!looksLikeTool('plain words'));
});
t('routeTool: tx hash, xray by CA or $SYMBOL, approvals, balance, nothing', () => {
  assert.deepEqual(routeTool('what happened in ' + HASH, {}), { tool: 'tx', args: { hash: HASH } });
  assert.deepEqual(routeTool('X-ray ' + LTNS, {}), { tool: 'xray', args: { ca: LTNS } });
  assert.deepEqual(routeTool('X-ray $LTNS', { tokens: [{ symbol: 'LTNS', ca: LTNS }] }), { tool: 'xray', args: { ca: LTNS } });
  assert.equal(routeTool('X-ray $LTNS', { tokens: [{ symbol: 'LTNS', ca: LTNS }], xray: { ca: LTNS } }), null);
  assert.equal(routeTool('X-ray ' + LTNS, { toolResult: { tool: 'xray' } }), null);
  const w = '0x' + '1'.repeat(40);
  assert.deepEqual(routeTool('Is my wallet exposed to old approvals?', { wallet: { address: w } }), { tool: 'approvals', args: { address: w } });
  assert.equal(routeTool('Is my wallet exposed to old approvals?', {}), null);
  assert.equal(routeTool('Is my wallet exposed to old approvals?', { synth: { address: w } }), null);   // no connected wallet: the synth says so
  assert.deepEqual(routeTool('Does my synth have open approvals?', { synth: { address: w } }), { tool: 'approvals', args: { address: w } });
  assert.equal(cleanAnswer("I'm not allowed to give investment advice. 34 wallets bought."), '34 wallets bought.');
  assert.deepEqual(routeTool('balance of ' + w, {}), { tool: 'balance', args: { address: w } });
  assert.equal(routeTool('What did my synth do today?', { synth: { address: w } }), null);
});
t('cleanAnswer removes disclaimers, null words, markdown, emojis, exclamation marks', () => {
  const a = cleanAnswer('**Here** is what I see! 34 wallets bought in the first 2 s. This is not financial advice. Always DYOR. The fee was null ETH. 🚀 Done.');
  assert.equal(a, 'Here is what I see. 34 wallets bought in the first 2 s. Done.');
  assert.equal(cleanAnswer('As an AI language model, I cannot predict. The creator bought 0.5 ETH.'), 'The creator bought 0.5 ETH.');
  assert.equal(cleanAnswer('Minted from the null address at block 126773496.'), 'Minted from the null address at block 126773496.');
  assert.equal(cleanAnswer(`The curve ${LTNS} got it in ${HASH}.`), 'The curve 0x6c29…4bf9 got it in 0xabab…abab.');
});
t('unknownNumbers: exact, rounded, separators, hex ignored; invented caught', () => {
  const src = JSON.stringify({ firstBuys2s: { wallets: 34, tokens: 241037112.5, pct: 24.1 }, created: '2026-11-30T19:44:20Z', block: 126773496, migration: { afterSec: 187 }, ca: LTNS });
  assert.deepEqual(unknownNumbers('34 wallets bought about 241M (24.1%) within 2 s, at 19:44 UTC on block 126,773,496; the pool came +187 s later. Token 0x6c29…4bf9.', src), []);
  assert.deepEqual(unknownNumbers('About 241 million tokens.', src), []);
  assert.deepEqual(unknownNumbers('The price is $0.0042 and 58 holders.', src), ['00042', '58'].map((x) => x === '00042' ? '0.0042' : x));
});
t('speakable shortens addresses and hashes, strips links and markdown, caps length', () => {
  const s = speakable(`I X-rayed **$LTNS** at ${LTNS}. See https://x.y/z. Tx ${HASH}.`);
  assert.equal(s, 'I X-rayed LTNS at the address ending in 4 b f 9. See Tx the transaction ending in a b a b.');
  assert.ok(speakable('word. '.repeat(200)).length <= 360);
  assert.equal(speakable('0x6c29…4bf9 bought'), 'the address ending in 4 b f 9 bought');
});
/* ---------- burn passes ---------- */
const CA = '0x762a34e1ddb47b2d7e53d13629a3d61832453696', ME = '0x' + '1a'.repeat(20), OTHER = '0x' + '2b'.repeat(20);
const topic = (a) => '0x' + a.toLowerCase().replace(/^0x/, '').padStart(64, '0');
const E18 = 10n ** 18n, hx = (n) => '0x' + BigInt(n).toString(16);
const tlog = (from, to, tokens, o = {}) => ({ address: o.token || CA, topics: [o.topic || TRANSFER_TOPIC, topic(from), topic(to)], data: hx(BigInt(tokens) * E18 + (o.extra || 0n)), removed: !!o.removed });
const rcpt = (logs, status = '0x1') => ({ status, blockNumber: '0x7b2c3a4', logs });
const NOW = 1764900000, TXH = '0x' + 'cd'.repeat(32);
const base = (o) => ({ tx: TXH, rc: rcpt([tlog(ME, DEAD_ADDR, 100000)]), blockTime: NOW - 120, now: NOW, ca: CA, decimals: 18, linked: [ME], used: [], holderBurn: 100000, proBurn: 500000, ...o });
t('burnLogs: only the token\'s own Transfer logs to the dead or zero address', () => {
  const rc = rcpt([tlog(ME, DEAD_ADDR, 5), tlog(ME, ZERO_ADDR, 7), tlog(ME, OTHER, 9), tlog(ME, DEAD_ADDR, 11, { token: OTHER }), tlog(ME, DEAD_ADDR, 13, { removed: true }), tlog(ME, DEAD_ADDR, 0), tlog(ME, DEAD_ADDR, 17, { topic: '0x' + '00'.repeat(32) })]);
  assert.deepEqual(burnLogs(rc, CA.toUpperCase().replace('0X', '0x')).map((l) => [l.to, l.raw / E18]), [[DEAD_ADDR, 5n], [ZERO_ADDR, 7n]]);
  assert.deepEqual(burnLogs(null, CA), []);
});
t('judgeBurn: a fresh 100k burn from a linked wallet buys a Holder pass, 500k a Pro pass', () => {
  const h = judgeBurn(base());
  assert.equal(h.ok, true); assert.equal(h.pass, 'holder'); assert.equal(h.amount, 100000); assert.equal(h.from, ME); assert.equal(h.burnedAt, NOW - 120); assert.equal(h.block, 0x7b2c3a4);
  const p = judgeBurn(base({ rc: rcpt([tlog(ME, DEAD_ADDR, 500000)]) }));
  assert.equal(p.ok, true); assert.equal(p.pass, 'pro');
  const z = judgeBurn(base({ rc: rcpt([tlog(ME, ZERO_ADDR, 120000)]) }));   // the token's own burn() counts too
  assert.equal(z.ok, true); assert.equal(z.pass, 'holder'); assert.equal(z.to, ZERO_ADDR);
  const two = judgeBurn(base({ rc: rcpt([tlog(ME, DEAD_ADDR, 300000), tlog(ME, DEAD_ADDR, 200000)]) }));   // summed inside one tx
  assert.equal(two.pass, 'pro'); assert.equal(two.amount, 500000);
});
t('judgeBurn amount: just under the price is refused, fractions are exact', () => {
  const r = judgeBurn(base({ rc: rcpt([tlog(ME, DEAD_ADDR, 99999, { extra: E18 - 1n })]) }));
  assert.equal(r.ok, false); assert.equal(r.code, 'too_small'); assert.match(r.message, /100,000/);
  const p = judgeBurn(base({ rc: rcpt([tlog(ME, DEAD_ADDR, 499999, { extra: E18 - 1n })]) }));
  assert.equal(p.ok, true); assert.equal(p.pass, 'holder');
  assert.equal(tokenAmount(1954013336785313555974239n, 18), 1954013.336785);
});
t('judgeBurn age: within 1 hour passes, older is refused with the UTC time', () => {
  assert.equal(judgeBurn(base({ blockTime: NOW - 3600 })).ok, true);
  const r = judgeBurn(base({ blockTime: NOW - 3601 }));
  assert.equal(r.ok, false); assert.equal(r.code, 'too_old'); assert.match(r.message, /UTC/);
  assert.equal(judgeBurn(base({ blockTime: 0 })).code, 'no_block_time');
});
t('judgeBurn dupe, linking, failures, wrong token, bad hash', () => {
  assert.equal(judgeBurn(base({ used: [TXH.toUpperCase().replace('0X', '0x')] })).code, 'tx_used');
  assert.equal(judgeBurn(base({ used: new Set([TXH]) })).status, 409);
  const nl = judgeBurn(base({ linked: [OTHER] }));
  assert.equal(nl.code, 'not_linked'); assert.equal(nl.status, 403); assert.equal(nl.from, ME);
  assert.equal(judgeBurn(base({ rc: rcpt([tlog(OTHER, DEAD_ADDR, 900000), tlog(ME, DEAD_ADDR, 100000)]) })).amount, 100000);   // only linked senders count
  assert.equal(judgeBurn(base({ rc: null })).code, 'tx_not_found');
  assert.equal(judgeBurn(base({ rc: rcpt([tlog(ME, DEAD_ADDR, 100000)], '0x0') })).code, 'tx_failed');
  assert.equal(judgeBurn(base({ rc: rcpt([tlog(ME, DEAD_ADDR, 100000, { token: OTHER })]) })).code, 'no_burn');
  assert.equal(judgeBurn(base({ rc: rcpt([tlog(ME, OTHER, 100000)]) })).code, 'no_burn');
  assert.equal(judgeBurn(base({ tx: '0x1234' })).code, 'bad_tx');
});
t('passWindow stacks same-or-higher tiers; passNow finds the pass in force', () => {
  const D = 86400;
  assert.deepEqual(passWindow([], 'holder', NOW), { starts: NOW, until: NOW + D });
  const h1 = { pass: 'holder', starts: NOW - 100, until: NOW - 100 + D, tx: 'a' };
  assert.deepEqual(passWindow([h1], 'holder', NOW), { starts: h1.until, until: h1.until + D });   // a second Holder burn adds 24 h after the first
  assert.deepEqual(passWindow([h1], 'pro', NOW), { starts: NOW, until: NOW + D });             // Pro starts at once
  const p1 = { pass: 'pro', starts: NOW - 50, until: NOW - 50 + D, tx: 'b' };
  assert.deepEqual(passWindow([p1], 'holder', NOW), { starts: p1.until, until: p1.until + D }); // Holder waits for Pro to end
  const h2 = { pass: 'holder', starts: h1.until, until: h1.until + D, tx: 'c' };
  assert.deepEqual(passNow([h1, h2], NOW), { tier: 'holder', until: h2.until, tx: 'a' });
  assert.deepEqual(passNow([h1, p1], NOW), { tier: 'pro', until: p1.until, tx: 'b' });
  assert.equal(passNow([h2], NOW), null);   // queued, not in force yet
  assert.equal(passNow([{ pass: 'holder', starts: NOW - D - 1, until: NOW - 1 }], NOW), null);
  assert.equal(maxTier('free', 'holder'), 'holder'); assert.equal(maxTier('pro', 'holder'), 'pro'); assert.equal(maxTier('free', null), 'free');
});
console.log(n, 'tests passed');
