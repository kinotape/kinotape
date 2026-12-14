/* KINOTAPE home: the hero sky, the live wordmark (8 letters = the 8 newest Pons launches; each letter stands as tall as its
   volume against the busiest of the eight), the film-strip tape, the NOW SHOWING board (fresh / closest to graduation / trending frames + KPIs),
   the X-ray ticket form, the sticky bar, reveals and the live Robinhood Chain block.
   Data: /api/pons/radar (our worker reads the Pons public API). Numbers only, straight from Pons; nothing is made up. */
import { mountSky } from './kino-sky.js?v=5331dda1c7';

const D = document, $ = (s, r = D) => r.querySelector(s), $$ = (s, r = D) => [...r.querySelectorAll(s)];
const CA_RE = /0x[0-9a-fA-F]{40}/;
const CFG = window.KINOTAPE || {};
const RPCS = (CFG.rpc || ['https://robinhood-rpc.publicnode.com', 'https://robinhood.drpc.org']).filter((u) => !/mainnet\.chain\.robinhood/.test(u));
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const usd = (v) => (v == null || !isFinite(v) ? '–' : v >= 1e6 ? '$' + (v / 1e6).toFixed(2) + 'M' : v >= 1e3 ? '$' + (v / 1e3).toFixed(1) + 'K' : '$' + Math.round(v));
const now = () => Date.now() / 1000;
const ago = (t) => { if (!t) return '–'; const s = Math.max(0, now() - t); return s < 60 ? Math.floor(s) + 's' : s < 3600 ? Math.floor(s / 60) + 'm' : s < 86400 ? Math.floor(s / 3600) + 'h' : Math.floor(s / 86400) + 'd'; };
const pct = (p) => (p == null || !isFinite(p) ? null : Math.max(0, Math.min(100, p * 100)));
const hue = (ca) => parseInt(String(ca).slice(2, 8), 16) % 360;
const sym = (x) => '$' + esc(String(x.symbol || '?').slice(0, 12));
const art = (u) => { const m = String(u || '').match(/^(?:ipfs:\/\/(?:ipfs\/)?|https?:\/\/[^/]+\/ipfs\/)?([A-Za-z0-9]{40,80})$/); return m ? m[1] : ''; };
const ARROW = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12h14M13 6l6 6-6 6"/></svg>';
const N = (v) => { const n = +v; return isFinite(n) ? n : null; };
const clean = (x) => ({ ...x, createdAt: N(x.createdAt), progress: N(x.progress), marketCapUsd: N(x.marketCapUsd), volumeUsd: N(x.volumeUsd), trades: N(x.trades) });

let items = [], nearL = [], hotL = [], at = 0, tab = 'fresh';

/* ---------------------------------------------------------------- wordmark: fit + live heights */
function fitWord() {
  const w = $('[data-word]'); if (!w) return;
  const box = w.parentElement, pad = parseFloat(getComputedStyle(box).paddingLeft) || 0, avail = box.clientWidth - pad * 2;
  const ctx = (fitWord.c ||= D.createElement('canvas').getContext('2d'));
  ctx.font = "200px 'Kino Display'"; const asc200 = ctx.measureText('KINOTAPE').actualBoundingBoxAscent || 140;
  const capH = Math.min(avail * 0.17, innerHeight * 0.27);             // cap height of the word
  const fs = 200 * capH / asc200;
  w.style.transform = 'none'; w.style.marginTop = '0px'; w.style.fontSize = fs + 'px';
  let probe = w.querySelector('.bl'); if (!probe) { probe = D.createElement('i'); probe.className = 'bl'; probe.style.cssText = 'display:inline-block;width:0;height:0;vertical-align:baseline'; w.firstElementChild.appendChild(probe); }
  const sr = w.firstElementChild.getBoundingClientRect(), base = probe.getBoundingClientRect().top - sr.top;   // baseline inside a letter box
  const capTop = base - capH;
  w.style.marginTop = (-capTop) + 'px';
  w.style.setProperty('--bl', base + 'px');
  box.style.height = (parseFloat(getComputedStyle(box).paddingTop) || 0) + capH + 'px';
  const nat = w.getBoundingClientRect().width;
  w.style.transform = 'scaleX(' + (avail / nat) + ')';
}
function wordLive() {
  const L = $$('[data-word] > span'); if (!L.length) return;
  const fresh = items.slice().sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0)).slice(0, L.length);
  const top = Math.max(1, ...fresh.map((x) => x.volumeUsd || 0));
  L.forEach((el, i) => {
    const x = fresh[i];
    if (!x) { el.style.setProperty('--k', 1); el.removeAttribute('data-tip'); return; }
    const k = 0.7 + 0.3 * Math.sqrt(Math.max(0, x.volumeUsd || 0) / top);   // each letter stands as tall as its launch's volume vs. the busiest of the eight
    el.style.setProperty('--k', k.toFixed(3));
    el.dataset.tip = '$' + String(x.symbol || '?').slice(0, 10) + ' · vol ' + usd(x.volumeUsd) + ' · ' + ago(x.createdAt) + ' old';
  });
}
function wordIdle() {   // until data arrives: a slow wave, like a meter warming up
  const L = $$('[data-word] > span'); let t = 0;
  const id = setInterval(() => { if (items.length) return clearInterval(id); t += 1; L.forEach((el, i) => el.style.setProperty('--k', (0.8 + 0.2 * Math.sin(t * 0.9 + i * 0.8)).toFixed(3))); }, 700);
}

/* ---------------------------------------------------------------- tape + board */
function tape() {
  const el = $('[data-tape]'); if (!el) return;
  if (!items.length) { el.innerHTML = '<span>Pons tape reconnecting…</span>'.repeat(6); return; }
  const fresh = items.slice().sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0)).slice(0, 10);
  const near = (nearL.length ? nearL : items).filter((x) => (x.progress || 0) >= 0.3).sort((a, b) => b.progress - a.progress).slice(0, 5);
  const hot = (hotL.length ? hotL : items).slice().sort((a, b) => (b.trades || 0) - (a.trades || 0)).slice(0, 4);
  const parts = [
    ...fresh.map((x) => `<span><em>new</em> <b>${sym(x)}</b> ${ago(x.createdAt)} old · mcap ${usd(x.marketCapUsd)}</span>`),
    ...near.map((x) => `<span><em>curve</em> <b>${sym(x)}</b> ${pct(x.progress).toFixed(1)}% filled</span>`),
    ...hot.map((x) => `<span><em>hot</em> <b>${sym(x)}</b> ${x.trades ?? '–'} trades · ${usd(x.volumeUsd)} vol</span>`),
  ].join('');
  el.innerHTML = parts + parts;
}
function listFor(k) {
  if (k === 'near') return (nearL.length ? nearL : items).filter((x) => x.progress != null).sort((a, b) => b.progress - a.progress).slice(0, 10);
  if (k === 'hot') return (hotL.length ? hotL : items).slice().sort((a, b) => (b.trades || 0) - (a.trades || 0)).slice(0, 10);
  return items.slice().sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0)).slice(0, 10);
}
function frames() {
  const el = $('[data-frames]'); if (!el) return;
  let L = listFor(tab === 'burst' ? 'hot' : tab);
  if (tab === 'burst' && window.KD) L = window.KD.burstSort(L);
  if (!L.length) { el.innerHTML = `<p class="kn-frames__empty">${items.length ? 'Nothing here right now.' : 'The Pons feed did not answer. Trying again in 15 s.'}</p>`; return; }
  el.innerHTML = L.map((x, i) => {
    const p = pct(x.progress), img = art(x.art);
    const right = tab === 'hot' || tab === 'burst' ? `${x.trades ?? '–'} trades` : tab === 'near' ? `${p == null ? '–' : p.toFixed(1) + '%'} filled` : `<span data-ago="${x.createdAt || 0}">${ago(x.createdAt)}</span> old`;
    const left = tab === 'hot' || tab === 'burst' ? `${usd(x.volumeUsd)} vol` : `${usd(x.marketCapUsd)} mcap`;
    return `<article class="kn-frame" data-ca="${esc(x.ca)}" data-sym="${esc(String(x.symbol || '?').slice(0, 12))}" tabindex="0" style="--h:${hue(x.ca)}" aria-label="Open $${esc(x.symbol)}">` +
      `<div class="kn-frame__k"><span>Frame ${String(i + 1).padStart(2, '0')}</span><button type="button" class="kn-star" data-watch="${esc(x.ca)}" aria-label="Watch $${esc(x.symbol)}">☆</button></div>` +
      `<div class="kn-frame__img"><span class="kn-frame__ph">${esc(String(x.symbol || '?').slice(0, 1))}</span>${img ? `<img src="/api/kino/art/${esc(img)}" alt="" loading="lazy" decoding="async" onerror="this.remove()">` : ''}<svg class="kn-frame__spark" data-spark aria-hidden="true"></svg></div>` +
      `<div class="kn-frame__sym">${sym(x)}</div><div class="kn-frame__name">${esc(x.name)}</div>` +
      `<div class="kn-frame__row"><span>${left}</span><span>${right}</span></div>` +
      `<div class="kn-frame__bar"><i style="width:${p ?? 0}%"></i></div>` +
      `<dl class="kn-frame__x" data-x><div><dt>reading</dt><dd>first seconds, dev, holders…</dd></div></dl>` +
      `<div class="kn-frame__soc" data-soc></div>` +
      `<div class="kn-frame__acts"><a class="kn-frame__go" href="/app#xray/${esc(x.ca)}">X-ray${ARROW}</a><a class="kn-frame__buy" href="https://ponsfamily.com/launchpad/${esc(x.ca)}" target="_blank" rel="noopener noreferrer">Buy on Pons</a></div></article>`;
  }).join('');
  if (window.KD) { window.KD.paintStars(); window.KD.enrich(L.map((x) => x.ca), tab).then(() => { if (tab === 'burst' && !frames._re) { frames._re = 1; frames(); frames._re = 0; } }); }
}
function kpis() {
  const K = (k, v) => { const e = $('[data-kpi="' + k + '"]'); if (e) e.textContent = v; };
  if (!items.length) return;
  const n1h = items.filter((x) => x.createdAt && now() - x.createdAt < 3600).length;
  K('new', n1h >= items.length && items.length >= 40 ? '40+' : String(n1h));
  K('near', String((nearL.length ? nearL : items).filter((x) => x.stage !== 'graduated' && (x.progress || 0) >= 0.5).length));
  K('vol', usd(items.reduce((s, x) => s + (x.volumeUsd || 0), 0)));
  K('trades', items.reduce((s, x) => s + (x.trades || 0), 0).toLocaleString('en-US'));
}
function tries() {
  const el = $('[data-try]'); if (!el) return;
  const L = items.slice().sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0)).slice(0, 3);
  if (!L.length) return;
  el.innerHTML = '<span>Fresh on Pons</span>' + L.map((x) => `<a href="/app#xray/${esc(x.ca)}">${sym(x)}<small data-ago="${x.createdAt || 0}">${ago(x.createdAt)}</small></a>`).join('');
}
function stamp() {
  $$('[data-ago]').forEach((e) => { e.textContent = ago(+e.dataset.ago); });
  const b = $('[data-board-at]'); if (b) b.textContent = at ? 'live · updated ' + ago(at) + ' ago' : 'connecting';
}
async function get(q) {
  const r = await fetch('/api/pons/radar' + q, { headers: { accept: 'application/json' } });
  if (!r.ok) throw new Error('http ' + r.status);
  const j = await r.json(); return (j.items || []).map(clean);
}
let busy = false;
async function pull() {
  if (busy || D.hidden) return; busy = true;
  const [a, b, c] = await Promise.allSettled([get(''), get('?sort=progress&stage=curve'), get('?sort=trending&stage=curve')]);
  if (a.status === 'fulfilled' && a.value.length) { items = a.value; at = now(); }
  if (b.status === 'fulfilled') nearL = b.value;
  if (c.status === 'fulfilled') hotL = c.value;
  tape(); frames(); kpis(); tries(); wordLive(); stamp();
  busy = false;
}

/* ---------------------------------------------------------------- X-ray ticket */
function form() {
  const f = $('[data-xr]'), inp = $('[data-xr-in]'), err = $('[data-xr-err]'); if (!f) return;
  const go = () => {
    const m = String(inp.value || '').match(CA_RE);
    if (!m) { err.textContent = 'That is not a contract address. Paste a 0x… CA from Pons.'; f.classList.remove('is-bad'); void f.offsetWidth; f.classList.add('is-bad'); inp.focus(); return; }
    err.textContent = 'Opening the X-ray…'; location.href = '/app#xray/' + m[0];
  };
  f.addEventListener('submit', (e) => { e.preventDefault(); go(); });
  inp.addEventListener('paste', () => setTimeout(() => { if (CA_RE.test(inp.value)) go(); }, 30));
  inp.addEventListener('input', () => { err.textContent = ''; });
  D.addEventListener('keydown', (e) => { if (e.key === '/' && !/input|textarea/i.test(D.activeElement?.tagName || '')) { e.preventDefault(); inp.focus(); } });
}

/* ---------------------------------------------------------------- chain block */
let rpcIx = 0;
async function rpc(method) {
  for (let k = 0; k < RPCS.length; k++) {
    const url = RPCS[(rpcIx + k) % RPCS.length];
    try { const r = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params: [] }) }); const j = await r.json(); if (j && j.result != null) { rpcIx = (rpcIx + k) % RPCS.length; return j.result; } } catch (e) { /* next */ }
  }
  throw new Error('rpc');
}
function block() {
  const els = $$('[data-live-block]'), foot = $('[data-foot-block]'); let last = 0;
  const tick = async () => {
    if (D.hidden) return;
    try { const n = parseInt(await rpc('eth_blockNumber'), 16); if (n && n !== last) { last = n; const s = 'block #' + n.toLocaleString('en-US'); els.forEach((e) => { e.textContent = s; }); if (foot) foot.textContent = 'Robinhood Chain · chain id 4663 · ' + s; } }
    catch (e) { if (!last) els.forEach((x) => { x.textContent = 'chain busy, retrying'; }); }
  };
  tick(); setInterval(tick, 3000);
}

/* ---------------------------------------------------------------- bar, tabs, reveals */
function chrome() {
  const bar = $('[data-bar]'), hero = $('.kn-hero');
  const on = () => bar && bar.classList.toggle('is-on', scrollY > (hero ? hero.offsetHeight - 90 : 600));
  addEventListener('scroll', on, { passive: true }); on();
  $$('[data-tab]').forEach((b) => b.addEventListener('click', () => {
    tab = b.dataset.tab; $$('[data-tab]').forEach((x) => x.setAttribute('aria-selected', String(x === b))); frames();
    const fr = $('[data-frames]'); if (fr) fr.scrollTo({ left: 0, behavior: 'smooth' });
  }));
  const rv = $$('[data-rv]');
  if ('IntersectionObserver' in window) { const io = new IntersectionObserver((es) => es.forEach((e) => { if (e.isIntersecting) { e.target.classList.add('is-in'); io.unobserve(e.target); } }), { threshold: 0.12, rootMargin: '0px 0px -6% 0px' }); rv.forEach((e) => io.observe(e)); }
  else rv.forEach((e) => e.classList.add('is-in'));
}

function boot() {
  const sky = $('[data-sky]'); if (sky) { try { mountSky(sky); } catch (e) { console.warn('sky', e); } }
  (D.fonts?.ready || Promise.resolve()).then(fitWord); fitWord();
  let rz = 0; addEventListener('resize', () => { cancelAnimationFrame(rz); rz = requestAnimationFrame(fitWord); });
  wordIdle(); form(); chrome(); block();
  pull(); setInterval(pull, 15000); setInterval(stamp, 1000);
  D.addEventListener('visibilitychange', () => { if (!D.hidden) pull(); });
}
D.readyState === 'loading' ? D.addEventListener('DOMContentLoaded', boot) : boot();
