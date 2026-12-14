/* KINOTAPE trader desk (home). Reads /api/kino/* (our worker over the Pons API + the Robinhood Chain explorer). Numbers only.
   · frame facts: first 10 s buys, dev holding now + record, top 10, tax/fee, socials, price line, graduation ETA, burst
   · token drawer (#t/<ca>): live tape (5 s), whale + dev trades marked, chart, actions
   · replay (#replay/<ca>): the first 5 minutes of a launch in 15 seconds
   · P&L poster: one wallet's Pons trades in one coin as a movie poster (PNG)
   · watchlist + alerts (this tab only): 70/90% curve, graduated, dev sold, big buy, burst
   · box office, the regulars (early wallets across graduated launches), wallet X-ray, keyboard */
const D = document, $ = (s, r = D) => r.querySelector(s), $$ = (s, r = D) => [...r.querySelectorAll(s)];
const ADDR = /0x[0-9a-fA-F]{40}/;
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const usd = (v) => (v == null || !isFinite(v) ? '–' : v >= 1e6 ? '$' + (v / 1e6).toFixed(2) + 'M' : v >= 1e3 ? '$' + (v / 1e3).toFixed(1) + 'K' : '$' + Math.round(v));
const eth = (q) => (q == null || !isFinite(q) ? '–' : (Math.abs(q) < 0.001 ? q.toFixed(5) : Math.abs(q) < 1 ? q.toFixed(3) : q.toFixed(2)) + ' ETH');
const pc = (x) => (x == null || !isFinite(x) ? '–' : (x >= 10 ? x.toFixed(1) : x.toFixed(2)) + '%');
const num = (v) => (v == null || !isFinite(v) ? '–' : v >= 1e9 ? (v / 1e9).toFixed(2) + 'B' : v >= 1e6 ? (v / 1e6).toFixed(2) + 'M' : v >= 1e3 ? (v / 1e3).toFixed(1) + 'K' : v.toFixed(v < 10 ? 2 : 0));
const short = (a) => (a ? a.slice(0, 6) + '…' + a.slice(-4) : '–');
const ago = (t) => { if (!t) return '–'; const s = Math.max(0, Date.now() / 1000 - t); return s < 60 ? Math.floor(s) + 's' : s < 3600 ? Math.floor(s / 60) + 'm' : s < 86400 ? Math.floor(s / 3600) + 'h' : Math.floor(s / 86400) + 'd'; };
const etaS = (m) => (m == null || !isFinite(m) || m > 1440 ? null : m < 1 ? 'under 1 min' : m < 60 ? '~' + Math.round(m) + ' min' : '~' + (m / 60).toFixed(1) + ' h');
const art = (c) => (c ? '/api/kino/art/' + c : '');
const PONS = (ca) => 'https://ponsfamily.com/launchpad/' + ca;
const EXP = 'https://robinhoodchain.blockscout.com';
const WHALE = 0.25;
const ARR = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12h14M13 6l6 6-6 6"/></svg>';
const LS = { get: (k, d) => { try { const v = JSON.parse(localStorage.getItem(k)); return v == null ? d : v; } catch (e) { return d; } }, set: (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} } };
async function api(path) { const r = await fetch('/api/kino/' + path, { headers: { accept: 'application/json' } }); const j = await r.json().catch(() => null); if (!r.ok) throw new Error((j && j.error && j.error.message) || 'The feed did not answer.'); return j; }

/* ---------------------------------------------------------------- frame facts */
const FC = new Map();   // ca → { at, v }
async function facts(cas) {
  const need = cas.filter((c) => !FC.has(c) || Date.now() - FC.get(c).at > 45000);
  for (let i = 0; i < need.length; i += 5) {
    try { const j = await api('frames?ca=' + need.slice(i, i + 5).join(',')); for (const v of j.items || []) FC.set(v.ca, { at: Date.now(), v }); } catch (e) { /* keep old */ }
  }
  return cas.map((c) => FC.get(c) && FC.get(c).v).filter(Boolean);
}
function spark(svg, pts) {
  if (!svg || !pts || pts.length < 2) return;
  const lo = Math.min(...pts), hi = Math.max(...pts), r = hi - lo || hi || 1;
  const d = pts.map((p, i) => `${((i / (pts.length - 1)) * 100).toFixed(2)},${(22 - ((p - lo) / r) * 20).toFixed(2)}`).join(' ');
  svg.setAttribute('viewBox', '0 0 100 24'); svg.setAttribute('preserveAspectRatio', 'none');
  svg.innerHTML = `<polyline points="${d}" fill="none" stroke="${pts[pts.length - 1] >= pts[0] ? '#9FE3C9' : '#FF7A45'}" stroke-width="1.6" vector-effect="non-scaling-stroke"/>`;
}
function factRows(v, tab) {
  const s = v.score && v.score.raw, out = [];
  if (tab === 'near' && v.pace) { const e = etaS(v.pace.etaMin); out.push(['ETA to pool', e ? e + ' at the last ' + Math.max(1, Math.round(v.pace.windowMin)) + ' min pace' : v.stage === 'graduated' ? 'in a pool' : 'pace too slow to say']); }
  if ((tab === 'hot' || tab === 'burst') && v.burst != null) out.push(['Burst', v.burst.toFixed(1) + '× its usual trade rate']);
  if (s && s.early) out.push(['First 10 s', pc(s.early.sharePct) + ' · ' + s.early.wallets + ' wallet' + (s.early.wallets === 1 ? '' : 's')]);
  if (s && s.creator) { const c = s.creator; out.push(['Dev holds', pc(c.nowPct) + (c.launchBuyPct > 0 && c.keptPct != null && c.keptPct < 90 ? ' · sold/moved' : '')]); }
  if (s && s.top10Pct != null) out.push(['Top 10', pc(s.top10Pct) + (s.holders != null ? ' · ' + Math.round(s.holders).toLocaleString('en-US') + ' holder' + (s.holders === 1 ? '' : 's') : '')]);
  if (v.tax != null) out.push(['Tax', v.tax / 100 + '% → ' + (v.feesTo || 'creator') + (v.buyback ? ' · buyback' : '')]);
  if (v.dev && v.dev.launched != null) out.push(['Dev record', v.dev.launched + ' launched · ' + (v.dev.graduated || 0) + ' graduated']);
  return out;
}
function soc(v) {
  const s = v.socials || {}, L = [['X', s.x], ['TG', s.tg], ['WEB', s.web]].filter((x) => x[1]);
  return L.length ? L.map(([k, u]) => `<a class="kd-soc" href="${esc(u)}" target="_blank" rel="noopener noreferrer nofollow">${k}</a>`).join('') : '<span class="kd-soc is-none">no socials</span>';
}
async function enrich(cas, tab) {
  const list = await facts(cas);
  for (const v of list) {
    const card = $(`.kn-frame[data-ca="${v.ca}"]`); if (!card) continue;
    spark($('[data-spark]', card), v.spark);
    const x = $('[data-x]', card); if (x) x.innerHTML = factRows(v, tab).slice(0, 4).map(([k, d]) => `<div><dt>${esc(k)}</dt><dd>${esc(d)}</dd></div>`).join('');
    const so = $('[data-soc]', card); if (so) so.innerHTML = soc(v);
    if (v.burst != null && v.burst >= 2.5) card.classList.add('is-burst');
  }
  return list;
}
function burstSort(list) { return list.slice().sort((a, b) => ((FC.get(b.ca) || {}).v?.burst || 0) - ((FC.get(a.ca) || {}).v?.burst || 0)); }

/* ---------------------------------------------------------------- overlay shell */
let shell = null;
function overlay(cls, html, onClose) {
  close();
  shell = D.createElement('div'); shell.className = 'kd-ov ' + cls; shell.innerHTML = `<div class="kd-ov__bg" data-x-close></div><div class="kd-ov__in" role="dialog" aria-modal="true">${html}<button class="kd-x" type="button" data-x-close aria-label="Close">✕</button></div>`;
  D.body.appendChild(shell); D.body.classList.add('kd-lock');
  shell._close = onClose;
  shell.addEventListener('click', (e) => { if (e.target.closest('[data-x-close]')) close(); });
  requestAnimationFrame(() => shell && shell.classList.add('is-on'));
  return shell;
}
function close() {
  if (!shell) return; const s = shell; shell = null; s.classList.remove('is-on'); D.body.classList.remove('kd-lock');
  if (s._close) try { s._close(); } catch (e) {}
  setTimeout(() => s.remove(), 300);
  if (/^#(t|replay)\//.test(location.hash)) history.replaceState(null, '', location.pathname + location.search);
}

/* ---------------------------------------------------------------- token drawer */
async function open(ca) {
  ca = String(ca).toLowerCase(); if (!ADDR.test(ca)) return;
  history.replaceState(null, '', '#t/' + ca);
  let timer = 0;
  const s = overlay('kd-drawer', `<div class="kd-dw" data-dw><p class="kd-wait">Reading $… from Pons…</p></div>`, () => clearInterval(timer));
  const [v] = await facts([ca]); const box = $('[data-dw]', s); if (!box || shell !== s) return;
  if (!v) { box.innerHTML = '<p class="kd-wait">Pons did not answer for this coin. Try again in a moment.</p>'; return; }
  const p = v.progress != null ? Math.min(100, v.progress * 100) : null, w = watched(ca);
  box.innerHTML = `
    <header class="kd-dw__h"><div class="kd-dw__img" style="--h:${parseInt(ca.slice(2, 8), 16) % 360}">${v.art ? `<img src="${art(v.art)}" alt="" onerror="this.remove()">` : ''}</div>
      <div><p class="kd-k">${v.stage === 'graduated' ? 'In a pool' : 'On the curve'} · ${ago(v.createdAt)} old</p><h3 class="kd-dw__sym">$${esc(v.symbol)}</h3><p class="kd-dw__name">${esc(v.name)}</p><div class="kd-socs">${soc(v)}</div></div></header>
    <div class="kd-bar"><i style="width:${p ?? 0}%"></i><span>${p == null ? '–' : p.toFixed(1) + '% of the curve'}</span></div>
    <div class="kd-acts"><a class="kd-b kd-b--e" href="${PONS(ca)}" target="_blank" rel="noopener noreferrer">Buy on Pons</a><a class="kd-b" href="/app#xray/${ca}">Full X-ray</a>
      <button class="kd-b" type="button" data-act="watch">${w ? '★ Watching' : '☆ Watch'}</button><button class="kd-b" type="button" data-act="replay">▶ Replay</button><button class="kd-b" type="button" data-act="poster">P&amp;L poster</button></div>
    <dl class="kd-stats"><div><dt>mcap</dt><dd>${usd(v.mcapUsd)}</dd></div><div><dt>volume</dt><dd>${usd(v.volumeUsd)}</dd></div><div><dt>trades</dt><dd>${num(v.trades)}</dd></div><div><dt>price</dt><dd>${v.priceQuote ? v.priceQuote.toExponential(2) + ' ETH' : '–'}</dd></div></dl>
    <svg class="kd-chart" data-spark aria-label="Price over the newest 50 trades"></svg><p class="kd-src">price over the newest 50 Pons trades</p>
    <dl class="kd-facts">${factRows(v, v.stage === 'graduated' ? 'hot' : 'near').map(([k, d]) => `<div><dt>${esc(k)}</dt><dd>${esc(d)}</dd></div>`).join('')}</dl>
    <div class="kd-tape__h"><h4>Live tape</h4><span class="kn-live"><i></i>every 5 s</span></div>
    <ol class="kd-tape" data-ltape><li class="kd-wait">reading trades…</li></ol>
    <p class="kd-src">Straight from Pons trades. Whale = a buy of ${WHALE} ETH or more. Dev = the deployer wallet. No verdict words.</p>`;
  spark($('[data-spark]', box), v.spark);
  box.addEventListener('click', (e) => {
    const a = e.target.closest('[data-act]'); if (!a) return;
    if (a.dataset.act === 'watch') { toggleWatch(ca, v.symbol); a.textContent = watched(ca) ? '★ Watching' : '☆ Watch'; }
    if (a.dataset.act === 'replay') replay(ca);
    if (a.dataset.act === 'poster') poster(ca);
  });
  const tape = async () => {
    if (D.hidden || shell !== s) return;
    try {
      const j = await api('trades?ca=' + ca), el = $('[data-ltape]', box); if (!el) return;
      el.innerHTML = (j.items || []).slice(0, 30).map((t) => {
        const dev = v.deployer && t.w === v.deployer, whale = t.s === 'b' && t.q >= WHALE;
        return `<li class="${t.s === 'b' ? 'is-b' : 'is-s'}${whale ? ' is-whale' : ''}"><span>${ago(t.ts)}</span><b>${t.s === 'b' ? 'BUY' : 'SELL'}</b><span>${eth(t.q)}</span><span>${num(t.t)}</span>` +
          `<a href="${EXP}/address/${t.w}" target="_blank" rel="noopener noreferrer">${dev ? '<em>DEV</em> ' : ''}${short(t.w)}</a>${whale ? '<i>whale</i>' : ''}</li>`;
      }).join('') || '<li class="kd-wait">No trades yet.</li>';
    } catch (e) { const el = $('[data-ltape]', box); if (el && !el.children.length) el.innerHTML = `<li class="kd-wait">${esc(e.message)}</li>`; }
  };
  tape(); timer = setInterval(tape, 5000);
}

/* ---------------------------------------------------------------- replay (15 s) */
async function replay(ca) {
  ca = String(ca).toLowerCase(); history.replaceState(null, '', '#replay/' + ca);
  let raf = 0;
  const s = overlay('kd-replay', `<div class="kd-rp"><canvas width="1280" height="720" data-rp></canvas><div class="kd-rp__bar"><button class="kd-b kd-b--e" type="button" data-again>▶ Play again</button><button class="kd-b" type="button" data-copy>Copy link</button><a class="kd-b" data-share target="_blank" rel="noopener noreferrer">Share on X</a><span class="kd-src" data-rp-note>reading the first 5 minutes from Pons…</span></div></div>`, () => cancelAnimationFrame(raf));
  const cv = $('[data-rp]', s), g = cv.getContext('2d');
  await (D.fonts ? Promise.all([D.fonts.load("400 60px 'Kino Display'"), D.fonts.load("500 20px 'Kino Mono'")]).catch(() => {}) : null);
  let R; try { R = await api('replay?ca=' + ca); } catch (e) { $('[data-rp-note]', s).textContent = e.message; return; }
  if (shell !== s) return;
  const T = R.trades || [], t0 = R.createdAt, dur = 15000, WIN = R.windowS || 300;
  $('[data-rp-note]', s).textContent = T.length ? `${T.length} trades in the first ${WIN / 60} min · read from Pons${R.complete ? '' : ' (busy launch: the earliest part may be missing)'}` : 'No trades in the first 5 minutes.';
  $('[data-share]', s).href = 'https://x.com/intent/post?text=' + encodeURIComponent(`The first 5 minutes of $${R.symbol} on Pons, replayed in 15 seconds:`) + '&url=' + encodeURIComponent(location.origin + '/#replay/' + ca);
  $('[data-copy]', s).onclick = () => { navigator.clipboard && navigator.clipboard.writeText(location.origin + '/#replay/' + ca); $('[data-copy]', s).textContent = 'Copied'; };
  const ps = T.map((x) => x.p).filter((p) => p > 0), lo = Math.min(...ps, Infinity), hi = Math.max(...ps, 0);
  const W = 1280, H = 720, X0 = 70, X1 = 1210, Y0 = 150, Y1 = 560;
  const xOf = (dt) => X0 + (Math.min(WIN, dt) / WIN) * (X1 - X0), yOf = (p) => (hi > lo ? Y1 - ((p - lo) / (hi - lo)) * (Y1 - Y0) : (Y0 + Y1) / 2);
  const img = new Image(); if (R.art) img.src = art(R.art);
  let start = 0;
  const draw = (now) => {
    if (!start) start = now; const k = Math.min(1, (now - start) / dur), tNow = k * WIN;
    g.fillStyle = '#0A0A0B'; g.fillRect(0, 0, W, H);
    const gr = g.createRadialGradient(1050, 120, 10, 1050, 120, 700); gr.addColorStop(0, 'rgba(255,91,31,.22)'); gr.addColorStop(1, 'rgba(255,91,31,0)'); g.fillStyle = gr; g.fillRect(0, 0, W, H);
    g.fillStyle = '#000'; g.fillRect(0, 0, W, 64); g.fillRect(0, H - 64, W, 64);
    g.fillStyle = '#F2ECDD'; g.font = "500 15px 'Kino Mono', monospace"; g.fillText('KINOTAPE PRESENTS · THE FIRST 5 MINUTES OF', X0, 40);
    g.font = "400 64px 'Kino Display', Impact, sans-serif"; g.fillText('$' + String(R.symbol || '?').toUpperCase(), X0, 128);
    if (img.complete && img.naturalWidth) { g.save(); g.globalAlpha = 0.9; g.drawImage(img, X1 - 230, 76, 64, 64); g.restore(); }
    g.strokeStyle = 'rgba(242,236,221,.14)'; g.lineWidth = 1;
    for (let m = 0; m <= WIN; m += 60) { const x = xOf(m); g.beginPath(); g.moveTo(x, Y0 - 10); g.lineTo(x, Y1 + 10); g.stroke(); g.fillStyle = 'rgba(242,236,221,.55)'; g.font = "400 13px 'Kino Mono', monospace"; g.fillText(m / 60 + ':00', x - 14, Y1 + 30); }
    const vis = T.filter((x) => x.ts - t0 <= tNow);
    g.strokeStyle = '#F2ECDD'; g.lineWidth = 2; g.beginPath(); vis.forEach((x, i) => { const px = xOf(x.ts - t0), py = yOf(x.p); i ? g.lineTo(px, py) : g.moveTo(px, py); }); g.stroke();
    let raised = 0; const buyers = new Set(); let sells = 0, devSold = false;
    for (const x of vis) {
      const px = xOf(x.ts - t0), py = yOf(x.p), r = Math.min(26, 3 + Math.sqrt(x.q) * 16), dev = R.deployer && x.w === R.deployer;
      if (x.v === 'curve') raised += x.s === 'b' ? x.q : -x.q;
      if (x.s === 'b') buyers.add(x.w); else { sells++; if (dev) devSold = true; }
      g.beginPath(); g.arc(px, py, r, 0, Math.PI * 2);
      if (x.s === 'b') { g.fillStyle = 'rgba(159,227,201,.55)'; g.fill(); } else { g.strokeStyle = '#FF5B1F'; g.lineWidth = 2; g.stroke(); }
      if (dev) { g.fillStyle = '#FF5B1F'; g.font = "400 18px 'Kino Display', Impact, sans-serif"; g.fillText(x.s === 'b' ? 'DEV BUYS' : 'DEV SELLS', px + r + 4, py - r); }
    }
    const fill = R.threshold ? Math.max(0, Math.min(1, raised / R.threshold)) : 0;
    g.fillStyle = 'rgba(242,236,221,.12)'; g.fillRect(X0, 600, X1 - X0, 16); g.fillStyle = '#FF5B1F'; g.fillRect(X0, 600, (X1 - X0) * fill, 16);
    g.fillStyle = '#F2ECDD'; g.font = "500 14px 'Kino Mono', monospace";
    g.fillText(`CURVE ${(fill * 100).toFixed(1)}%   ·   ${eth(raised)} NET IN   ·   ${buyers.size} BUYERS   ·   ${sells} SELLS${devSold ? '   ·   DEV SOLD' : ''}`, X0, 640);
    const mm = Math.floor(tNow / 60), ss = Math.floor(tNow % 60);
    g.font = "400 56px 'Kino Display', Impact, sans-serif"; g.textAlign = 'right'; g.fillText(`${mm}:${String(ss).padStart(2, '0')}`, X1, 128); g.textAlign = 'left';
    g.font = "500 13px 'Kino Mono', monospace"; g.fillStyle = 'rgba(242,236,221,.6)'; g.fillText('kinotape.xyz · numbers from Pons trades on Robinhood Chain', X0, H - 26);
    if (k >= 1) { g.fillStyle = 'rgba(10,10,11,.55)'; g.fillRect(0, 64, W, H - 128); g.fillStyle = '#F2ECDD'; g.textAlign = 'center'; g.font = "400 96px 'Kino Display', Impact, sans-serif"; g.fillText('THE END?', W / 2, 380); g.font = "500 16px 'Kino Mono', monospace"; g.fillText('The film is still running. Open the drawer for the live tape.', W / 2, 420); g.textAlign = 'left'; return; }
    raf = requestAnimationFrame(draw);
  };
  $('[data-again]', s).onclick = () => { cancelAnimationFrame(raf); start = 0; raf = requestAnimationFrame(draw); };
  raf = requestAnimationFrame(draw);
}

/* ---------------------------------------------------------------- P&L poster */
function poster(ca) {
  const last = LS.get('kino:wallet', '');
  const s = overlay('kd-poster', `<div class="kd-po"><div class="kd-po__f"><h3 class="kn-d">P&amp;L poster</h3>
    <p class="kd-src">Your trades in one Pons coin, read from Pons (the newest 2,000 trades), as a poster. The part you still hold is valued at the current curve price.</p>
    <label>Wallet<input data-pw placeholder="0x… your wallet" value="${esc(last)}" spellcheck="false"></label><label>Coin (CA)<input data-pc placeholder="0x… Pons CA" value="${esc(ca || '')}" spellcheck="false"></label>
    <button class="kd-b kd-b--e" type="button" data-pgo>Make poster</button><p class="kd-src" data-pnote></p>
    <div class="kd-po__acts" hidden data-pacts><a class="kd-b kd-b--e" data-pdl download="kinotape-poster.png">Download PNG</a><a class="kd-b" data-pshare target="_blank" rel="noopener noreferrer">Share on X</a></div></div>
    <canvas width="1080" height="1350" data-pcv></canvas></div>`);
  const cv = $('[data-pcv]', s), g = cv.getContext('2d'), note = $('[data-pnote]', s);
  const go = async () => {
    const w = ($('[data-pw]', s).value.match(ADDR) || [''])[0].toLowerCase(), c = ($('[data-pc]', s).value.match(ADDR) || [''])[0].toLowerCase();
    if (!w || !c) { note.textContent = 'Paste a wallet and a coin CA (0x…).'; return; }
    LS.set('kino:wallet', w); note.textContent = 'Reading the trades from Pons… (big coins take a few seconds)';
    let P; try { P = await api(`pnl?ca=${c}&w=${w}`); } catch (e) { note.textContent = e.message; return; }
    if (!P.buys) { note.textContent = `No buys by ${short(w)} in the ${num(P.scanned)} newest $${P.symbol} trades.`; return; }
    await (D.fonts ? Promise.all([D.fonts.load("400 100px 'Kino Display'"), D.fonts.load("500 20px 'Kino Mono'")]).catch(() => {}) : null);
    const img = new Image(); img.crossOrigin = 'anonymous';
    await new Promise((r) => { if (!P.art) return r(); img.onload = r; img.onerror = r; img.src = art(P.art); setTimeout(r, 6000); });
    drawPoster(g, P, img);
    const up = P.pnlPct >= 0, pct = (up ? '+' : '') + P.pnlPct.toFixed(P.pnlPct > -10 && P.pnlPct < 10 ? 1 : 0) + '%';
    note.textContent = `${P.buys} buys, ${P.sells} sells · ${P.complete ? 'all trades read' : 'the newest ' + num(P.scanned) + ' trades read'}.`;
    $('[data-pacts]', s).hidden = false;
    cv.toBlob((b) => { if (b) $('[data-pdl]', s).href = URL.createObjectURL(b); });
    $('[data-pshare]', s).href = 'https://x.com/intent/post?text=' + encodeURIComponent(`My $${P.symbol} run on Pons: ${pct}. Poster made on`) + '&url=' + encodeURIComponent(location.origin + '/');
  };
  $('[data-pgo]', s).onclick = go;
  if (last && ca) go();
}
function drawPoster(g, P, img) {
  const W = 1080, H = 1350, up = P.pnlPct >= 0;
  g.fillStyle = '#0A0A0B'; g.fillRect(0, 0, W, H);
  const a = g.createRadialGradient(900, 160, 20, 900, 160, 900); a.addColorStop(0, 'rgba(255,91,31,.38)'); a.addColorStop(1, 'rgba(255,91,31,0)'); g.fillStyle = a; g.fillRect(0, 0, W, H);
  const b = g.createRadialGradient(120, 1250, 20, 120, 1250, 800); b.addColorStop(0, 'rgba(40,110,120,.35)'); b.addColorStop(1, 'rgba(40,110,120,0)'); g.fillStyle = b; g.fillRect(0, 0, W, H);
  g.fillStyle = '#F2ECDD'; g.font = "600 22px 'Kino Mono', monospace"; g.textAlign = 'center'; g.fillText('K I N O T A P E   P R E S E N T S', W / 2, 78);
  const S = 560, x = (W - S) / 2, y = 120;
  g.fillStyle = '#000'; g.fillRect(x - 34, y - 34, S + 68, S + 68);
  g.fillStyle = '#F2ECDD'; for (let i = 0; i < 16; i++) { const hx = x - 34 + 14 + i * ((S + 40) / 15.4); g.fillRect(hx, y - 26, 18, 12); g.fillRect(hx, y + S + 14, 18, 12); }
  if (img && img.naturalWidth) { const r = Math.max(S / img.naturalWidth, S / img.naturalHeight), iw = img.naturalWidth * r, ih = img.naturalHeight * r; g.save(); g.beginPath(); g.rect(x, y, S, S); g.clip(); g.drawImage(img, x + (S - iw) / 2, y + (S - ih) / 2, iw, ih); g.restore(); }
  else { g.fillStyle = '#16302f'; g.fillRect(x, y, S, S); g.fillStyle = '#F2ECDD'; g.font = "400 260px 'Kino Display', Impact, sans-serif"; g.fillText(String(P.symbol || '?').slice(0, 1), W / 2, y + S / 2 + 90); }
  const pct = (up ? '+' : '') + P.pnlPct.toFixed(P.pnlPct > -10 && P.pnlPct < 10 ? 1 : 0) + '%';
  g.fillStyle = up ? '#FF5B1F' : '#F2ECDD'; g.font = "400 250px 'Kino Display', Impact, sans-serif"; g.fillText(pct, W / 2, 960, W - 80);
  g.fillStyle = '#F2ECDD'; g.font = "400 96px 'Kino Display', Impact, sans-serif"; g.fillText('$' + String(P.symbol || '?').toUpperCase(), W / 2, 1066, W - 80);
  g.font = "500 22px 'Kino Mono', monospace"; g.fillStyle = 'rgba(242,236,221,.92)';
  g.fillText(`STARRING ${short(P.w).toUpperCase()}`, W / 2, 1130);
  g.fillText(`IN ${eth(P.ethIn)}  ·  OUT ${eth(P.ethOut)}  ·  HOLDING ${num(P.tokensLeft)}`, W / 2, 1168);
  g.fillText(`${P.buys} BUYS  ·  ${P.sells} SELLS  ·  P&L ${P.pnlEth >= 0 ? '+' : ''}${eth(P.pnlEth)}`, W / 2, 1206);
  g.font = "400 16px 'Kino Mono', monospace"; g.fillStyle = 'rgba(242,236,221,.55)';
  g.fillText('Read from Pons trades on Robinhood Chain. Holdings valued at the current curve price.', W / 2, 1262);
  g.fillText('kinotape.xyz', W / 2, 1296); g.textAlign = 'left';
}

/* ---------------------------------------------------------------- watchlist + alerts */
const WK = 'kino:watch', SK = 'kino:wstate', PK = 'kino:wprefs';
const wl = () => LS.get(WK, []), watched = (ca) => wl().some((x) => x.ca === ca);
function toggleWatch(ca, sym) {
  let L = wl(); if (L.some((x) => x.ca === ca)) L = L.filter((x) => x.ca !== ca); else { if (L.length >= 10) L.shift(); L.push({ ca, symbol: sym || '?' }); }
  LS.set(WK, L); paintStars(); paintWatch(); if (L.length) wtick();
}
function paintStars() { $$('[data-watch]').forEach((b) => { const on = watched(b.dataset.watch); b.textContent = on ? '★' : '☆'; b.classList.toggle('is-on', on); b.setAttribute('aria-pressed', String(on)); }); }
let audio = null;
function clack() {
  try { audio = audio || new (window.AudioContext || window.webkitAudioContext)(); const t = audio.currentTime;
    for (const [f, d] of [[1800, 0], [900, 0.07]]) { const o = audio.createOscillator(), gn = audio.createGain(); o.type = 'square'; o.frequency.value = f; gn.gain.setValueAtTime(0.0001, t + d); gn.gain.exponentialRampToValueAtTime(0.18, t + d + 0.005); gn.gain.exponentialRampToValueAtTime(0.0001, t + d + 0.06); o.connect(gn).connect(audio.destination); o.start(t + d); o.stop(t + d + 0.08); } } catch (e) {}
}
function toast(msg) { const t = D.createElement('div'); t.className = 'kd-toast'; t.textContent = msg; D.body.appendChild(t); requestAnimationFrame(() => t.classList.add('is-on')); setTimeout(() => { t.classList.remove('is-on'); setTimeout(() => t.remove(), 400); }, 6000); }
function alert1(v, msg) {
  const pr = LS.get(PK, { sound: true, notify: false }), line = `$${v.symbol}: ${msg}`;
  toast(line); if (pr.sound) clack();
  if (pr.notify && 'Notification' in window && Notification.permission === 'granted') try { new Notification('KINOTAPE · $' + v.symbol, { body: msg, tag: v.ca + msg }); } catch (e) {}
  const st = LS.get(SK, {}); st[v.ca] = Object.assign(st[v.ca] || {}, { lastMsg: msg, lastAt: Date.now() / 1000 }); LS.set(SK, st); paintWatch();
}
async function wtick() {
  const L = wl(); if (!L.length || D.hidden) return;
  const list = await facts(L.map((x) => x.ca)), st = LS.get(SK, {});
  for (const v of list) {
    const o = st[v.ca] || {}, p = v.progress != null ? v.progress * 100 : null, dev = v.score && v.score.raw && v.score.raw.creator ? v.score.raw.creator.nowPct : null;
    if (o.seen) {
      for (const lv of [70, 90]) if (p != null && o.p != null && o.p < lv && p >= lv) alert1(v, `crossed ${lv}% of the curve`);
      if (v.stage === 'graduated' && o.stage !== 'graduated') alert1(v, 'graduated to a pool');
      if (dev != null && o.dev != null && o.dev - dev >= 0.5) alert1(v, `dev wallet dropped from ${pc(o.dev)} to ${pc(dev)}`);
      if (v.bigBuy && v.bigBuy.q >= WHALE && v.bigBuy.ts > (o.bigTs || 0)) alert1(v, `big buy ${eth(v.bigBuy.q)} by ${short(v.bigBuy.w)}`);
      if (v.burst != null && v.burst >= 3 && Date.now() / 1000 - (o.burstAt || 0) > 600) { alert1(v, `trading ${v.burst.toFixed(1)}× its usual rate`); o.burstAt = Date.now() / 1000; }
    }
    const cur = LS.get(SK, {}); cur[v.ca] = Object.assign(cur[v.ca] || {}, { seen: 1, p, stage: v.stage, dev, bigTs: Math.max((v.bigBuy && v.bigBuy.ts) || 0, o.bigTs || 0), burstAt: o.burstAt || cur[v.ca]?.burstAt || 0, symbol: v.symbol }); LS.set(SK, cur);
  }
  paintWatch();
}
function paintWatch() {
  const L = wl(), btn = $('[data-wbtn]'), list = $('[data-wlist]'); if (btn) btn.querySelector('b').textContent = L.length;
  if (!list) return; const st = LS.get(SK, {});
  list.innerHTML = L.length ? L.map((x) => { const o = st[x.ca] || {}; return `<li><button type="button" data-open-ca="${x.ca}"><b>$${esc(x.symbol)}</b><span>${o.p != null ? o.p.toFixed(1) + '%' : '…'}</span></button><small>${o.lastMsg ? esc(o.lastMsg) + ' · ' + ago(o.lastAt) + ' ago' : 'no alerts yet'}</small><button type="button" class="kd-unw" data-watch="${x.ca}" aria-label="Stop watching">✕</button></li>`; }).join('')
    : '<li class="kd-wait">Tap ☆ on any frame to watch it. Alerts: 70% and 90% of the curve, graduation, the dev wallet dropping, a buy of 0.25 ETH or more, a burst.</li>';
}
function watchUI() {
  const pr = LS.get(PK, { sound: true, notify: false });
  const w = D.createElement('div'); w.className = 'kd-watch'; w.innerHTML = `<button class="kd-watch__btn" type="button" data-wbtn aria-expanded="false">★ Watchlist <b>0</b></button>
    <div class="kd-watch__p" hidden data-wpanel><div class="kd-watch__h"><span>Watchlist · this tab, every 20 s</span><label><input type="checkbox" data-wsound ${pr.sound ? 'checked' : ''}> sound</label><label><input type="checkbox" data-wnotify ${pr.notify ? 'checked' : ''}> notify</label></div><ol data-wlist></ol></div>`;
  D.body.appendChild(w);
  $('[data-wbtn]', w).onclick = () => { const p = $('[data-wpanel]', w); p.hidden = !p.hidden; $('[data-wbtn]', w).setAttribute('aria-expanded', String(!p.hidden)); };
  $('[data-wsound]', w).onchange = (e) => { const p = LS.get(PK, {}); p.sound = e.target.checked; LS.set(PK, p); if (p.sound) clack(); };
  $('[data-wnotify]', w).onchange = async (e) => {
    const p = LS.get(PK, {}); p.notify = e.target.checked;
    if (p.notify && 'Notification' in window && Notification.permission !== 'granted') { const r = await Notification.requestPermission().catch(() => 'denied'); if (r !== 'granted') { p.notify = false; e.target.checked = false; toast('Notifications are blocked in this browser.'); } }
    LS.set(PK, p);
  };
  paintWatch(); setInterval(wtick, 20000); wtick();
}

/* ---------------------------------------------------------------- desk sections */
async function boxOffice() {
  const el = $('[data-box]'); if (!el) return;
  try {
    const j = await api('boxoffice');
    el.innerHTML = j.items.map((x, i) => `<li><button type="button" data-open-ca="${x.ca}"><span class="kd-rank">${i + 1}</span><span class="kd-th" style="--h:${parseInt(x.ca.slice(2, 8), 16) % 360}">${x.art ? `<img src="${art(x.art)}" alt="" loading="lazy" onerror="this.remove()">` : ''}</span>` +
      `<span class="kd-t"><b>$${esc(x.symbol)}</b><small>${esc(x.name)}</small></span><span class="kd-g"><b>${usd(x.grossUsd)}</b><small>${num(x.trades)} trades</small></span><span class="kd-s">${x.stage === 'graduated' ? 'in a pool' : pc((x.progress || 0) * 100) + ' curve'}<small>${ago(x.createdAt)} on screen</small></span></button></li>`).join('');
  } catch (e) { el.innerHTML = `<li class="kd-wait">${esc(e.message)}</li>`; }
}
async function regulars() {
  const el = $('[data-regs]'); if (!el) return;
  try {
    const j = await api('smart');
    el.innerHTML = j.wallets.length ? j.wallets.map((r, i) => `<li><button type="button" data-wx-go="${r.w}"><span class="kd-rank">${i + 1}</span><span class="kd-t"><b>${short(r.w)}</b><small>${esc(r.coins.slice(0, 5).map((c) => '$' + c).join(' · '))}</small></span><span class="kd-g"><b>${r.hits} of ${j.launchesRead}</b><small>${eth(r.eth)} in the first minute</small></span></button></li>`).join('')
      : `<li class="kd-wait">No wallet bought in the first minute of two or more of the last ${j.launchesRead} graduated launches.</li>`;
  } catch (e) { el.innerHTML = `<li class="kd-wait">${esc(e.message)}</li>`; }
}
async function walletX(w) {
  const out = $('[data-wx-out]'); if (!out) return; w = w.toLowerCase(); LS.set('kino:wallet', w);
  out.innerHTML = '<p class="kd-wait">Reading the wallet from the explorer and Pons…</p>'; out.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  try {
    const j = await api('wallet?w=' + w);
    const holds = j.holds.filter((x) => x.amount > 0).slice(0, 14), moves = j.moves.slice(0, 14);
    out.innerHTML = `<div class="kd-wx"><div class="kd-wx__h"><b>${short(w)}</b><a href="${EXP}/address/${w}" target="_blank" rel="noopener noreferrer">explorer ↗</a>${j.launched && j.launched.count ? `<span>launched ${j.launched.count} on Pons · ${j.launched.graduated || 0} graduated</span>` : '<span>no Pons launches by this wallet</span>'}</div>
      <div class="kd-wx__cols"><div><h4>Holds now</h4><ol>${holds.map((x) => `<li><span><b>$${esc(x.symbol)}</b> ${num(x.amount)}</span><span><button type="button" data-open-ca="${x.ca}">open</button><button type="button" data-poster="${x.ca}">P&amp;L</button></span></li>`).join('') || '<li class="kd-wait">No ERC-20 balance.</li>'}</ol></div>
      <div><h4>Latest token moves</h4><ol>${moves.map((x) => `<li><span>${ago(x.ts)} <b class="${x.dir === 'in' ? 'is-in' : 'is-out'}">${x.dir.toUpperCase()}</b> ${num(x.amount)} <b>$${esc(x.symbol)}</b></span><a href="${EXP}/tx/${esc(x.tx)}" target="_blank" rel="noopener noreferrer">tx ↗</a></li>`).join('') || '<li class="kd-wait">No token moves.</li>'}</ol></div></div>
      <p class="kd-src">Holdings and moves from the Robinhood Chain explorer; launches from the Pons profile. Tap P&amp;L on a Pons coin for this wallet's poster.</p></div>`;
  } catch (e) { out.innerHTML = `<p class="kd-wait">${esc(e.message)}</p>`; }
}

/* ---------------------------------------------------------------- keyboard */
let sel = -1;
function keys() {
  const frames = () => $$('.kn-frame');
  const pick = (i) => { const F = frames(); if (!F.length) return; sel = (i + F.length) % F.length; F.forEach((f, k) => f.classList.toggle('is-sel', k === sel)); F[sel].scrollIntoView({ behavior: 'smooth', block: 'nearest', inline: 'nearest' }); };
  const cur = () => { const f = frames()[sel]; return f && f.dataset.ca; };
  D.addEventListener('keydown', (e) => {
    if (e.metaKey || e.ctrlKey || e.altKey || /input|textarea|select/i.test(D.activeElement?.tagName || '')) return;
    const k = e.key.toLowerCase();
    if (k === 'escape') return close();
    if (shell && k !== '?') return;
    if (k === 'j') pick(sel + 1); else if (k === 'k') pick(sel - 1);
    else if (k === 'enter' && cur()) open(cur()); else if (k === 'x' && cur()) location.href = '/app#xray/' + cur();
    else if (k === 'b' && cur()) window.open(PONS(cur()), '_blank', 'noopener'); else if (k === 'w' && cur()) toggleWatch(cur(), (FC.get(cur()) || {}).v?.symbol);
    else if (k === 'r' && cur()) replay(cur()); else if (k === 'p') poster(cur() || '');
    else if (k === '?') help(); else return;
    e.preventDefault();
  });
}
function help() {
  overlay('kd-help', `<div class="kd-hp"><h3 class="kn-d">Keys</h3><dl>${[['/', 'paste a CA'], ['J / K', 'next / previous frame'], ['Enter', 'open the frame'], ['X', 'full X-ray'], ['B', 'buy on Pons'], ['W', 'watch'], ['R', 'replay the first 5 min'], ['P', 'P&L poster'], ['Esc', 'close'], ['?', 'this list']].map(([a, b]) => `<div><dt>${a}</dt><dd>${b}</dd></div>`).join('')}</dl></div>`);
}

/* ---------------------------------------------------------------- wiring */
function boot() {
  D.addEventListener('click', (e) => {
    const w = e.target.closest('[data-watch]'); if (w) { e.preventDefault(); e.stopPropagation(); const card = w.closest('[data-ca]'); toggleWatch(w.dataset.watch, card ? card.dataset.sym : (FC.get(w.dataset.watch) || {}).v?.symbol); return; }
    const o = e.target.closest('[data-open-ca]'); if (o) { e.preventDefault(); open(o.dataset.openCa); return; }
    const po = e.target.closest('[data-poster]'); if (po) { e.preventDefault(); poster(po.dataset.poster); return; }
    const wx = e.target.closest('[data-wx-go]'); if (wx) { e.preventDefault(); const i = $('[data-wx-in]'); if (i) i.value = wx.dataset.wxGo; walletX(wx.dataset.wxGo); return; }
    const t = e.target.closest('[data-tool]'); if (t) { e.preventDefault(); ({ poster: () => poster(''), keys: help, watch: () => $('[data-wbtn]')?.click() })[t.dataset.tool]?.(); return; }
    const f = e.target.closest('.kn-frame'); if (f && !e.target.closest('a,button')) { e.preventDefault(); open(f.dataset.ca); }
  });
  const wf = $('[data-wx]'); if (wf) wf.addEventListener('submit', (e) => { e.preventDefault(); const m = ($('[data-wx-in]').value || '').match(ADDR); if (m) walletX(m[0]); else { $('[data-wx-err]').textContent = 'Paste a wallet address (0x…).'; } });
  watchUI(); keys(); paintStars();
  const io = 'IntersectionObserver' in window ? new IntersectionObserver((es) => es.forEach((e) => { if (e.isIntersecting) { io.unobserve(e.target); boxOffice(); regulars(); setInterval(boxOffice, 60000); } }), { rootMargin: '300px' }) : null;
  const desk = $('#desk'); if (desk && io) io.observe(desk); else { boxOffice(); regulars(); }
  const h = location.hash.match(/^#(t|replay)\/(0x[0-9a-fA-F]{40})$/); if (h) setTimeout(() => (h[1] === 'replay' ? replay(h[2]) : open(h[2])), 400);
}
window.KD = { enrich, open, replay, poster, burstSort, paintStars, facts };
D.readyState === 'loading' ? D.addEventListener('DOMContentLoaded', boot) : boot();
