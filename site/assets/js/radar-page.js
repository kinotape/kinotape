/* KINOTAPE /radar · Launch Radar: the newest Pons launches on Robinhood Chain, read from /api/pons/radar (the site worker slims
   ponsfamily.com/api/launches?sort=newest), refreshed every 15 s while the tab is visible. Older pages load on demand.
   Every coin links to its Pons page, the explorer and Launch X-ray (/app#xray/<ca>). Plain script, no dependencies.
   Synth Score: read lazily from /api/pons/score (≤ 6 coins a call, one call at a time, kept 3 min; partial scores re-read after
   30 s); the badge opens the checklist (each factor with its points and raw value). */
(() => {
  const D = document, $ = (k) => D.querySelector('[data-rd="' + k + '"]');
  const list = $('list'); if (!list) return;
  const EXPLORER = 'https://robinhoodchain.blockscout.com';
  const OURS = String(((window.KINOTAPE || window.SITE_CONFIG || {}).contractAddress) || '').toLowerCase();
  const SC = new Map(), open = new Set(), inView = new Set();
  let scBusy = false;
  // score only the rows that have been on screen (the explorer behind the score has a small shared budget)
  const io = 'IntersectionObserver' in window ? new IntersectionObserver((es) => { let add = false; for (const e of es) if (e.isIntersecting && e.target.dataset.ca && !inView.has(e.target.dataset.ca)) { inView.add(e.target.dataset.ca); add = true; } if (add) pullScores(); }, { rootMargin: '120px 0px' }) : null;
  const byCa = new Map(), seen = new Set();
  let cursor = null, firstLoad = true, sort = 'new', busy = false;
  const st = { curve: false, nowl: false, q: '' };

  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const usd = (n) => (n == null ? '–' : n >= 1e6 ? '$' + (n / 1e6).toFixed(2) + 'M' : n >= 1e3 ? '$' + (n / 1e3).toFixed(1) + 'K' : '$' + Math.round(n));
  const int = (n) => (n == null ? '–' : Math.round(n).toLocaleString('en-US'));
  const short = (a) => (a ? a.slice(0, 6) + '…' + a.slice(-4) : '');
  const age = (t) => {
    if (!t) return '–';
    const s = Math.max(0, Math.floor(Date.now() / 1000 - t));
    if (s < 60) return s + 's'; if (s < 3600) return Math.floor(s / 60) + 'm';
    if (s < 86400) { const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60); return h + 'h' + (m ? ' ' + m + 'm' : ''); }
    return Math.floor(s / 86400) + 'd';
  };
  const okUrl = (u) => (typeof u === 'string' && /^https:\/\/[^\s"'<>]+$/i.test(u) ? u : null);
  const artUrl = (a) => {
    if (typeof a !== 'string') return null;
    const m = a.match(/^ipfs:\/\/(?:ipfs\/)?([A-Za-z0-9]+)(\/[A-Za-z0-9._-]*)?$/); if (m) return 'https://ipfs.io/ipfs/' + m[1] + (m[2] || '');
    return okUrl(a);
  };
  const qa = (n, q) => (n == null ? '–' : (q || 'ETH') === 'ETH' ? (+n).toFixed(n >= 1 ? 1 : 3) : Math.round(n).toLocaleString('en-US'));
  const grad = (c) => c.stage === 'graduated' || !!c.graduatedAt;
  const pct = (c) => (grad(c) ? 100 : c.progress != null ? c.progress * 100 : c.raisedEth != null && c.thresholdEth ? (c.raisedEth / c.thresholdEth) * 100 : 0);

  function tags(c) {
    const t = [];
    if (OURS && c.ca.toLowerCase() === OURS) t.push(['ok', 'this is $KINO']);
    if (c.whitelisted > 0) t.push(['warn', c.whitelisted + ' whitelisted']);
    else if (c.whitelisted === 0) t.push(['', 'no whitelist']);
    if (c.creatorTaxBps > 0) t.push(['', 'tax ' + (c.creatorTaxBps / 100).toFixed(c.creatorTaxBps % 100 ? 1 : 0) + '%']);
    if (c.buyback) t.push(['cool', 'buyback on']);
    if (c.feesTo && c.feesTo !== 'creator') t.push(['ok', 'creator fee → ' + c.feesTo]);
    if (c.quote && c.quote !== 'ETH') t.push(['cool', 'paired with ' + c.quote]);
    const s = c.socials || {}; if (!okUrl(s.x) && !okUrl(s.tg) && !okUrl(s.web)) t.push(['dim', 'no socials']);
    if (c.lastTradeAt && Date.now() / 1000 - c.lastTradeAt > 1800) t.push(['dim', 'quiet ' + age(c.lastTradeAt)]);
    return t.map(([k, v]) => `<span class="rd-tag ${k}">${esc(v)}</span>`).join('');
  }
  function socials(c) {
    const s = c.socials || {}, out = [];
    if (okUrl(s.x)) out.push(`<a href="${esc(s.x)}" target="_blank" rel="noopener noreferrer nofollow">X</a>`);
    if (okUrl(s.tg)) out.push(`<a href="${esc(s.tg)}" target="_blank" rel="noopener noreferrer nofollow">TG</a>`);
    if (okUrl(s.web)) out.push(`<a href="${esc(s.web)}" target="_blank" rel="noopener noreferrer nofollow">Web</a>`);
    return out.length ? ' · ' + out.join(' · ') : '';
  }
  function row(c, isNew) {
    const p = pct(c), g = grad(c), art = artUrl(c.art), sym = (c.symbol || '?').toUpperCase();
    const cv = g ? '<span><b>Migrated</b> · Uniswap v4 pool</span>'
      : `<span><b>${p.toFixed(1)}%</b> · ${qa(c.raisedEth, c.quote)} of ${qa(c.thresholdEth || 4.2, c.quote)} ${esc(c.quote || 'ETH')}</span>`;
    return `<li class="rd-row${isNew ? ' is-new' : ''}" data-ca="${c.ca.toLowerCase()}">
      <div class="rd-coin"><span class="rd-art" data-l="${esc(sym.slice(0, 1))}">${art ? `<img src="${esc(art)}" alt="" loading="lazy" decoding="async" referrerpolicy="no-referrer">` : esc(sym.slice(0, 1))}</span>
        <div class="rd-nm"><b>$${esc(sym)}</b><small>${esc(c.name || '')} · <a href="${EXPLORER}/token/${c.ca}" target="_blank" rel="noopener noreferrer">${short(c.ca)}</a>${socials(c)}</small></div></div>
      <div class="rd-meta"><span class="rd-age" data-t="${c.createdAt || ''}" title="Launched ${c.createdAt ? new Date(c.createdAt * 1000).toISOString().replace('T', ' ').slice(0, 16) + ' UTC' : ''}">${age(c.createdAt)}</span>
        <span class="rd-mc"><b>${usd(c.marketCapUsd)}</b></span></div>
      <div class="rd-cv${g ? ' is-grad' : ''}" style="--p:${Math.max(0, Math.min(100, p)).toFixed(1)}%"><i></i>${cv}</div>
      <div class="rd-tr">${int(c.trades)} trades<small>${usd(c.volumeUsd)} volume</small></div>
      <div class="rd-tags">${tags(c)}</div>
      <div class="rd-act">${badge(c.ca)}<a class="x" href="/app#xray/${c.ca}" title="Replay the first hour of this launch">X-ray</a><a href="https://ponsfamily.com/launchpad/${c.ca}" target="_blank" rel="noopener noreferrer">Pons ↗</a></div>
      ${open.has(c.ca.toLowerCase()) ? panel(c.ca) : ''}
    </li>`;
  }
  // Synth Score
  const band = (v) => (v >= 60 ? 'hi' : v >= 40 ? 'mid' : 'lo');
  function badge(ca) {
    const k = ca.toLowerCase(), s = SC.get(k), v = s && s.v, o = open.has(k);
    if (!s) return `<button type="button" class="sc-b wait" data-sc="${k}" aria-expanded="${o}" title="Alpha Score: reading…">··</button>`;
    if (!v) return `<button type="button" class="sc-b wait" data-sc="${k}" aria-expanded="${o}" title="Alpha Score: not readable right now">–</button>`;
    return `<button type="button" class="sc-b ${band(v.score)}${v.partial ? ' part' : ''}" data-sc="${k}" aria-expanded="${o}" title="Alpha Score ${v.score}/100${v.partial ? ' (partial)' : ''}: open the checklist">${v.score}<small>/100</small></button>`;
  }
  function panel(ca) {
    const k = ca.toLowerCase(), s = SC.get(k), v = s && s.v;
    if (!v) return `<div class="sc-panel" data-scp="${k}"><p class="rd-empty">${s ? 'The Alpha Score could not be read right now.' : 'Reading the Alpha Score…'}</p></div>`;
    return `<div class="sc-panel" data-scp="${k}"><div class="sc-head"><b>Alpha Score ${v.score}/100</b><span>${v.partial ? 'Partial: ' + v.unknown.length + ' fact(s) not readable yet. ' : ''}A snapshot of public facts, never a safety guarantee. <a href="/docs#score">Formula</a> · <a href="/api/pons/score?ca=${k}" target="_blank" rel="noopener">JSON</a></span></div><ol class="sc-list">` +
      v.factors.map((f) => `<li class="sc-f${f.known ? '' : ' is-unk'}"><span class="sc-l">${esc(f.label)}</span><span class="sc-v">${esc(f.value)}</span><span class="sc-p"><i style="--w:${((f.pts / f.max) * 100).toFixed(0)}%"></i>${f.pts}/${f.max}</span></li>`).join('') + '</ol></div>';
  }
  function paintScores() {
    for (const b of list.querySelectorAll('.sc-b[data-sc]')) { const t = D.createElement('div'); t.innerHTML = badge(b.dataset.sc); b.replaceWith(t.firstChild); }
    for (const p of list.querySelectorAll('.sc-panel[data-scp]')) { const t = D.createElement('div'); t.innerHTML = panel(p.dataset.scp); p.replaceWith(t.firstChild); }
  }
  async function pullScores() {
    if (scBusy) return; scBusy = true;
    try {
      for (let guard = 0; guard < 20; guard++) {
        const now = Date.now();
        const need = view().map((c) => c.ca.toLowerCase()).filter((k) => { if (io && !inView.has(k)) return false; const s = SC.get(k); return !s || now - s.at > (s.v && !s.v.partial ? 180000 : 45000); }).slice(0, 6);
        if (!need.length) break;
        const r = await fetch('/api/pons/score?ca=' + need.join(','), { cache: 'no-store' });
        if (!r.ok) break;   // busy or rate-limited: try again on the next refresh
        const d = await r.json();
        for (const x of d.items || []) if (x && x.ca) SC.set(String(x.ca).toLowerCase(), { at: Date.now(), v: x.missing ? null : x });
        for (const k of need) if (!SC.has(k)) SC.set(k, { at: Date.now(), v: null });
        paintScores();
      }
    } catch (e) { /* next refresh */ } finally { scBusy = false; }
  }
  list.addEventListener('click', (e) => {
    const b = e.target.closest && e.target.closest('.sc-b[data-sc]'); if (!b) return;
    const k = b.dataset.sc; if (open.has(k)) open.delete(k); else open.add(k);
    const li = b.closest('.rd-row'), cur = li && li.querySelector('.sc-panel');
    if (cur) cur.remove(); else if (li) li.insertAdjacentHTML('beforeend', panel(k));
    b.setAttribute('aria-expanded', String(open.has(k)));
  });

  function view() {
    let a = [...byCa.values()];
    if (st.curve) a = a.filter((c) => !grad(c));
    if (st.nowl) a = a.filter((c) => !(c.whitelisted > 0));
    if (st.q) { const q = st.q.toLowerCase(); a = a.filter((c) => (c.symbol || '').toLowerCase().includes(q) || (c.name || '').toLowerCase().includes(q) || c.ca.toLowerCase().includes(q)); }
    const k = { new: (c) => -(c.createdAt || 0), hot: (c) => -(c.trades || 0), mc: (c) => -(c.marketCapUsd || 0), mig: (c) => (grad(c) ? 1e9 : -pct(c)) }[sort];
    return a.sort((x, y) => k(x) - k(y));
  }
  function render(fresh) {
    const a = view();
    list.innerHTML = a.length ? a.map((c) => row(c, fresh && fresh.has(c.ca))).join('') : `<li class="rd-empty">${byCa.size ? 'No launch matches these filters.' : 'Reading Pons…'}</li>`;
    if (io) { io.disconnect(); for (const li of list.querySelectorAll('.rd-row[data-ca]')) io.observe(li); }
    for (const img of list.querySelectorAll('.rd-art img')) img.addEventListener('error', () => { const s = img.parentNode; s.textContent = s.dataset.l || '?'; }, { once: true });
    const all = [...byCa.values()];
    $('n').textContent = int(all.length);
    $('curve').textContent = int(all.filter((c) => !grad(c)).length);
    $('grad').textContent = int(all.filter(grad).length);
    $('wl').textContent = int(all.filter((c) => c.whitelisted > 0).length);
    const nw = all.reduce((m, c) => Math.max(m, c.createdAt || 0), 0); $('newest').textContent = nw ? age(nw) + ' ago' : '–';
  }
  async function load(more) {
    if (busy) return; busy = true;
    const btn = $('more');
    try {
      const r = await fetch('/api/pons/radar' + (more && cursor ? '?cursor=' + encodeURIComponent(cursor) : ''), { cache: 'no-store' });
      const d = await r.json();
      if (!r.ok || d.error) { $('at').textContent = (d.error && d.error.message) || d.error || 'Pons did not answer. Retrying…'; return; }
      const fresh = new Set();
      for (const c of d.items || []) { if (!seen.has(c.ca) && !firstLoad && !more) fresh.add(c.ca); seen.add(c.ca); byCa.set(c.ca, c); }
      if (more || firstLoad) cursor = d.nextCursor;
      firstLoad = false;
      render(fresh);
      if (btn) btn.hidden = !cursor;
      $('at').textContent = 'Updated ' + new Date((d.at || Date.now() / 1000) * 1000).toISOString().slice(11, 19) + ' UTC · refreshes every 15 s';
      pullScores();
    } catch (e) { $('at').textContent = 'Could not reach Pons right now. Retrying…'; }
    finally { busy = false; }
  }

  for (const b of D.querySelectorAll('[data-sort]')) b.addEventListener('click', () => {
    sort = b.dataset.sort; for (const x of D.querySelectorAll('[data-sort]')) x.setAttribute('aria-selected', String(x === b)); render(); pullScores();
  });
  for (const i of D.querySelectorAll('[data-f]')) i.addEventListener(i.type === 'checkbox' ? 'change' : 'input', () => { st[i.dataset.f] = i.type === 'checkbox' ? i.checked : i.value.trim(); render(); });
  const more = $('more'); if (more) more.addEventListener('click', () => load(true));
  setInterval(() => { for (const e of list.querySelectorAll('.rd-age[data-t]')) e.textContent = age(+e.dataset.t); const nw = [...byCa.values()].reduce((m, c) => Math.max(m, c.createdAt || 0), 0); if (nw) $('newest').textContent = age(nw) + ' ago'; }, 10000);
  load(false);
  setInterval(() => { if (D.visibilityState === 'visible') load(false); }, 15000);
})();
