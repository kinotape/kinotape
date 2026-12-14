/* KINOTAPE home · live trader layer: the Pons tape under the nav, the hero ALPHA FEED, the alpha board (fresh launches /
   closest to graduation / most traded + four KPIs), the "fresh on Pons" chips and the hero CA → X-ray form.
   Data: /api/pons/radar (the site worker reads the Pons public API, newest 40 launches, 15 s cache). Numbers only, straight
   from Pons. When the feed does not answer, the panels say so; nothing is made up. Polls every 15 s while the tab is visible. */
const D = document, $ = (s, r = D) => r.querySelector(s), $$ = (s, r = D) => [...r.querySelectorAll(s)];
const CA_RE = /^0x[0-9a-fA-F]{40}$/;
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const usd = (v) => (v == null || !isFinite(v) ? '–' : v >= 1e6 ? '$' + (v / 1e6).toFixed(2) + 'M' : v >= 1e3 ? '$' + (v / 1e3).toFixed(1) + 'K' : '$' + Math.round(v));
const now = () => Date.now() / 1000;
const ago = (t) => { if (!t) return '–'; const s = Math.max(0, now() - t); return s < 60 ? Math.floor(s) + 's' : s < 3600 ? Math.floor(s / 60) + 'm' : s < 86400 ? Math.floor(s / 3600) + 'h' : Math.floor(s / 86400) + 'd'; };
const pct = (p) => (p == null || !isFinite(p) ? null : Math.max(0, Math.min(100, p * 100)));
const hue = (ca) => parseInt(String(ca).slice(2, 8), 16) % 360;
const sym = (x) => '$' + esc(String(x.symbol || '?').slice(0, 12));
const href = (x) => '/app#xray/' + esc(x.ca);
const ARROW = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12h14M13 6l6 6-6 6"/></svg>';

let items = [], nearL = [], hotL = [], at = 0, seen = new Set(), first = true;

/* ---------------- render ---------------- */
function feed() {
  const el = $('[data-feed]'); if (!el) return;
  const list = items.slice().sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0)).slice(0, 6);
  if (!list.length) { el.innerHTML = '<li class="gx-empty">The Pons feed did not answer. Trying again in 15 s.</li>'; return; }
  el.innerHTML = list.map((x) => {
    const p = pct(x.progress), fresh = !first && !seen.has(x.ca);
    return `<li${fresh ? ' class="is-new"' : ''}><a href="${href(x)}" title="X-ray ${esc(x.name)}"><i class="gx-av" style="--h:${hue(x.ca)}"></i><b>${sym(x)}</b><span class="gx-age" data-ago="${x.createdAt || 0}">${ago(x.createdAt)}</span>` +
      `<span class="gx-meta"><span>${usd(x.marketCapUsd)}</span><span class="gx-bar"><i style="width:${p ?? 0}%"></i></span><span>${p == null ? '–' : p.toFixed(0) + '%'}</span></span></a></li>`;
  }).join('');
}
function rows(kind, list) {
  return list.map((x) => {
    const p = pct(x.progress);
    const v = kind === 'near' ? `<span class="gx-v">${p == null ? '–' : p.toFixed(1) + '%'}<span class="gx-bar"><i style="width:${p ?? 0}%"></i></span></span>`
      : kind === 'hot' ? `<span class="gx-v">${x.trades ?? '–'} trades<small>${usd(x.volumeUsd)} vol</small></span>`
        : `<span class="gx-v"><span data-ago="${x.createdAt || 0}">${ago(x.createdAt)}</span><small>${usd(x.marketCapUsd)} mcap</small></span>`;
    return `<li><a href="${href(x)}" title="X-ray ${esc(x.name)}"><i class="gx-av" style="--h:${hue(x.ca)}"></i><span class="gx-who"><b>${sym(x)}</b><span>${esc(x.name)}</span></span>${v}<span class="gx-go">X-RAY</span></a></li>`;
  }).join('') || '<li class="gx-empty">Nothing here right now.</li>';
}
function board() {
  const L = (k) => $('[data-list="' + k + '"]');
  if (!items.length) { ['fresh', 'near', 'hot'].forEach((k) => { const e = L(k); if (e) e.innerHTML = '<li class="gx-empty">The Pons feed did not answer. Trying again in 15 s.</li>'; }); return; }
  const fresh = items.slice().sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0)).slice(0, 6);
  const near = (nearL.length ? nearL : items.filter((x) => x.stage !== 'graduated')).filter((x) => x.progress != null).sort((a, b) => b.progress - a.progress).slice(0, 6);
  const hot = (hotL.length ? hotL : items).slice().sort((a, b) => (b.trades || 0) - (a.trades || 0)).slice(0, 6);
  if (L('fresh')) L('fresh').innerHTML = rows('fresh', fresh);
  if (L('near')) L('near').innerHTML = rows('near', near);
  if (L('hot')) L('hot').innerHTML = rows('hot', hot);
  const n1h = items.filter((x) => x.createdAt && now() - x.createdAt < 3600).length;
  const K = (k, v) => { const e = $('[data-kpi="' + k + '"]'); if (e) e.textContent = v; };
  K('new', n1h >= items.length && items.length >= 40 ? '40+' : String(n1h));
  K('near', String((nearL.length ? nearL : items).filter((x) => x.stage !== 'graduated' && (x.progress || 0) >= 0.5).length));
  K('vol', usd(items.reduce((s, x) => s + (x.volumeUsd || 0), 0)));
  K('trades', items.reduce((s, x) => s + (x.trades || 0), 0).toLocaleString('en-US'));
}
function tape() {
  const el = $('[data-tape]'); if (!el) return;
  if (!items.length) { el.innerHTML = '<span class="gx-tape__i">Pons tape reconnecting…</span>'.repeat(4); return; }
  const fresh = items.slice().sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0)).slice(0, 8);
  const near = (nearL.length ? nearL : items).filter((x) => x.stage !== 'graduated' && (x.progress || 0) >= 0.3).sort((a, b) => b.progress - a.progress).slice(0, 5);
  const n1h = items.filter((x) => x.createdAt && now() - x.createdAt < 3600).length;
  const parts = [`<span class="gx-tape__i">New on Pons (1h) <b class="up">${n1h}</b></span>`]
    .concat(fresh.map((x) => `<span class="gx-tape__i"><a href="${href(x)}">New <b>${sym(x)}</b> <span class="up">${ago(x.createdAt)}</span> mcap <b>${usd(x.marketCapUsd)}</b></a></span>`))
    .concat(near.map((x) => `<span class="gx-tape__i"><a href="${href(x)}">Near graduation <b>${sym(x)}</b> <span class="au">${pct(x.progress).toFixed(1)}%</span></a></span>`));
  const html = parts.join('');
  el.innerHTML = html + html;   // twice for a seamless loop (the track slides -50%)
}
function tryChips() {
  const el = $('[data-try]'); if (!el) return;
  const fresh = items.slice().sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0)).slice(0, 3);
  el.innerHTML = '<span class="gx-try__k">Fresh on Pons</span>' + (fresh.length ? fresh.map((x) => `<a href="${href(x)}">${sym(x)} <small>${ago(x.createdAt)} old</small></a>`).join('') : '<span>feed reconnecting…</span>');
}
function stamp() {
  const t = at ? Math.max(0, Math.round(now() - at)) : null;
  const txt = t == null ? 'connecting' : t < 3 ? 'live · just now' : 'live · ' + t + 's ago';
  $$('[data-board-at]').forEach((e) => (e.textContent = txt));
  const f = $('[data-feed-at]'); if (f) f.textContent = t == null ? 'LIVE' : t < 3 ? 'LIVE · NOW' : 'LIVE · ' + t + 'S';
  $$('[data-ago]').forEach((e) => { const v = +e.dataset.ago; if (v) e.textContent = ago(v); });
}

/* ---------------- data ---------------- */
let busy = false;
async function pull() {
  if (busy || D.hidden) return; busy = true;
  try {
    const get = (q) => fetch('/api/pons/radar' + q, { headers: { accept: 'application/json' } }).then((r) => r.json()).catch(() => null);
    const ok = (j) => (j && Array.isArray(j.items) ? j.items.filter((x) => x && CA_RE.test(x.ca || '')) : []);
    const [a, b, c] = await Promise.all([get(''), get('?sort=progress&stage=curve'), get('?sort=trending&stage=curve')]);
    if (ok(a).length) { items = ok(a); at = a.at || now(); }
    if (ok(b).length) nearL = ok(b);
    if (ok(c).length) hotL = ok(c);
  } catch (e) { /* keep the last good read */ }
  busy = false;
  feed(); board(); tape(); tryChips(); stamp();
  items.forEach((x) => seen.add(x.ca)); first = false;
}

/* ---------------- hero form: paste a CA → the app's X-ray ---------------- */
function wireForm() {
  const f = $('[data-xr]'); if (!f) return;
  const inp = f.querySelector('input'), err = $('[data-xr-err]');
  const go = () => {
    const v = (inp.value || '').trim().match(/0x[0-9a-fA-F]{40}/);
    if (!v) { f.classList.remove('is-bad'); void f.offsetWidth; f.classList.add('is-bad'); if (err) { err.hidden = false; err.textContent = 'That is not a contract address. It starts with 0x and has 40 more characters.'; } return; }
    if (err) err.hidden = true;
    location.href = '/app#xray/' + v[0];
  };
  f.addEventListener('submit', (e) => { e.preventDefault(); go(); });
  inp.addEventListener('paste', () => setTimeout(() => { if (/0x[0-9a-fA-F]{40}/.test(inp.value)) go(); }, 30));
  addEventListener('keydown', (e) => { if (e.key === '/' && D.activeElement !== inp && !/input|textarea/i.test(D.activeElement?.tagName || '')) { e.preventDefault(); inp.focus(); } });
}

wireForm();
pull();
setInterval(pull, 15000);
setInterval(stamp, 1000);
D.addEventListener('visibilitychange', () => { if (!D.hidden) pull(); });
