/* KINOTAPE: the token page extras (ES module; an inline script would be blocked by the CSP).
   1. Our wallets: renders config.js devWallets ({ address, role, rule }) into [data-wallets], each linked to the explorer.
   1b. Burns: config.js burns ({ tx, amount, at, from }) into [data-burns], each linked to its transaction.
   2. The hero coin: the synth field (synth-field.js) holding its coin shape, turning slowly; nothing shows without WebGL. */
import { mountSynthField } from './synth-field.js?v=dc13d53af6';
const D = document;
function wallets() {
  const c = window.KINOTAPE || {}, u = D.querySelector('[data-wallets]'), w = c.devWallets || [];
  if (!u || !w.length) return;
  u.textContent = '';
  for (const x of w) {
    const li = D.createElement('li'), b = D.createElement('b'), a = D.createElement('a'), p = D.createElement('span');
    b.textContent = x.role || 'Wallet'; a.textContent = x.address; a.href = (c.explorer || '') + '/address/' + x.address; a.target = '_blank'; a.rel = 'noopener noreferrer';
    p.textContent = x.rule || '';
    li.append(b, a, p); u.append(li);
  }
}
function burns() {
  const c = window.KINOTAPE || {}, u = D.querySelector('[data-burns]'), list = c.burns || [];
  if (!u || !list.length) return;
  u.textContent = '';
  let total = 0;
  for (const x of list) {
    total += +x.amount || 0;
    const li = D.createElement('li'), b = D.createElement('b'), a = D.createElement('a'), p = D.createElement('span');
    b.textContent = 'Burn'; a.textContent = x.tx.slice(0, 10) + '…' + x.tx.slice(-6); a.href = (c.explorer || '') + '/tx/' + x.tx; a.target = '_blank'; a.rel = 'noopener noreferrer';
    p.textContent = Number(x.amount).toLocaleString('en-US') + ' $KINO from the ' + (x.from || 'creator').toLowerCase() + ' wallet · ' + (x.at || '').replace('T', ' ').replace(':00Z', ' UTC');
    li.append(b, a, p); u.append(li);
  }
  const li = D.createElement('li'), b = D.createElement('b'), p = D.createElement('span');
  b.textContent = 'Total'; p.textContent = total.toLocaleString('en-US') + ' $KINO burned (' + (total / 1e7).toFixed(2) + '% of supply)';
  li.append(b, p); u.append(li);
}
function coin() {
  const el = D.getElementById('coin'); if (!el) return;
  const f = mountSynthField(el, { quality: new URLSearchParams(location.search).get('q') || 'auto', count: innerWidth < 760 ? 70000 : 140000, cell: 2.4, dust: false });
  f.ready.then(() => { f.setPlace(4, { x: 0, y: 0, s: 0.78, ry: 0 }); f.setScene(4, 4, 0); }).catch(() => {});
}
// 1c. Burn pass: prices from config.js (passHolderBurn / passProBurn) and the public count of claimed pass burns (engine list)
async function pass() {
  const c = window.KINOTAPE || {}, n = (v) => Number(v).toLocaleString('en-US');
  for (const el of D.querySelectorAll('[data-pass]')) { const v = el.dataset.pass === 'pro' ? c.passProBurn : c.passHolderBurn; if (Number(v) > 0) el.textContent = n(v); }
  const out = D.querySelector('[data-pass-count]'); if (!out) return;
  try {
    const r = await fetch('/api/pass/burns', { cache: 'no-store' }), j = await r.json();
    if (r.ok && j && typeof j.count === 'number') out.textContent = j.count ? ` (${n(j.count)} so far, ${n(Math.round(j.totalBurned || 0))} $KINO)` : ' (none yet)';
  } catch (e) {}
}
function boot() { wallets(); burns(); pass(); coin(); }
if (D.readyState === 'loading') D.addEventListener('DOMContentLoaded', boot); else boot();
