/* KINOTAPE /proof · every $KINO number with the place it was read. Renders /proof.json (built by the site worker: public RPC,
   Pons API, explorer, engine counters; dev wallets and burn list from config.js), refreshed every 60 s while the tab is visible.
   Plain script, no dependencies; all text from the API goes through esc(). */
(() => {
  const D = document, $ = (k) => D.querySelector('[data-pf="' + k + '"]');
  if (!$('supply')) return;
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const n0 = (x) => (x == null ? '–' : Math.round(x).toLocaleString('en-US'));
  const n2 = (x) => (x == null ? '–' : x.toLocaleString('en-US', { maximumFractionDigits: 2 }));
  const pc = (x, d = 2) => (x == null ? '–' : x.toFixed(d) + '%');
  const eth = (x, d = 4) => (x == null ? '–' : x.toFixed(d) + ' ETH');
  const short = (a) => (a ? a.slice(0, 6) + '…' + a.slice(-4) : '');
  const utc = (t) => { if (t == null) return '–'; const d = typeof t === 'number' ? new Date(t * 1000) : new Date(t); return isNaN(d) ? '–' : d.toISOString().replace('T', ' ').slice(0, 16) + ' UTC'; };
  const ext = (href, label) => (href ? `<a class="pf-src" href="${esc(href)}" target="_blank" rel="noopener noreferrer">${esc(label)} ↗</a>` : '<span class="pf-src">–</span>');
  const row = (k, v, src, cls) => `<li class="pf-row${cls ? ' ' + cls : ''}"><span class="pf-k">${k}</span><b class="pf-v">${v}</b>${src || ''}</li>`;
  const set = (k, html) => { const e = $(k); if (e) e.innerHTML = html; };
  const txt = (k, s) => { const e = $(k); if (e) e.textContent = s; };

  function supply(p) {
    const s = p.supply, t = p.token, rpc = s.sources && s.sources.rpc ? 'RPC: ' + s.sources.rpc.replace(/^https:\/\//, '') : 'no RPC answered';
    set('supply', [
      row('Minted at launch', n0(s.minted), s.mint ? ext(s.mint.link, 'Mint tx · block ' + n0(s.mint.block)) : ''),
      row('<code>totalSupply()</code> now', n2(s.totalSupply), ext(t.readContract, 'Explorer · read contract') + `<small class="pf-how">${esc(rpc)}</small>`),
      row('<code>balanceOf(0x…dEaD)</code>', n2(s.deadBalance), ext(p.explorer + '/address/0x000000000000000000000000000000000000dEaD', '0x…dEaD on the explorer')),
      row('<code>balanceOf(0x0)</code>', n2(s.zeroBalance), ext(p.explorer + '/address/0x0000000000000000000000000000000000000000', '0x0 on the explorer')),
      row('Burned by <code>burn()</code> (minted − totalSupply)', n2(s.burnedViaSupply), ''),
      row('Burned in total', n2(s.burnedTotal) + ` <small>${pc(s.burnedPct, 3)} of minted</small>`, `<small class="pf-how">${esc(s.how)}</small>`, 'is-sum'),
    ].join(''));
  }
  function burns(p) {
    const b = p.burns;
    const one = (x, i) => {
      const c = x.chain || {};
      const chk = !c.checked ? '<span class="pf-tag dim">not re-read (RPC busy)</span>' : c.ok ? `<span class="pf-tag ok">on chain: ${n2(c.amount)} from ${esc(short(c.from))} to ${c.to === '0x0000000000000000000000000000000000000000' ? '0x0' : '0x…dEaD'} · block ${n0(c.block)}</span>` : `<span class="pf-tag warn">${esc(c.reason || 'transaction ' + c.status)}</span>`;
      return row(`Burn ${i + 1} · ${esc(utc(x.at))}`, n0(x.amount) + ' <small>$KINO · ' + esc(String(x.from || 'wallet').toLowerCase()) + '</small>', ext(x.link, short(x.tx)) + chk);
    };
    set('burns', (b.creator.length ? b.creator.map(one).join('') : '<li class="pf-empty">No creator burns listed.</li>') +
      (b.creator.length ? row('Creator burns in total', n0(b.creatorTotal) + (b.creatorOnChainTotal != null ? ` <small>on chain: ${n2(b.creatorOnChainTotal)}</small>` : ''), `<small class="pf-how">${esc(b.source)}</small>`, 'is-sum') : ''));
    const ps = b.pass || { items: [] };
    if (!ps.items.length) set('pass', `<li class="pf-empty">No pass burns yet.${ps.status === 'ok' ? '' : ' (The pass record did not answer.)'} <a href="${esc(ps.source || '/api/pass/burns')}" target="_blank" rel="noopener noreferrer">Source ↗</a></li>`);
    else set('pass', ps.items.map((x, i) => {
      const c = x.chain || {};
      const chk = !c.checked ? '' : c.ok ? `<span class="pf-tag ok">on chain: ${n2(c.amount)} to ${c.to === '0x0000000000000000000000000000000000000000' ? '0x0' : '0x…dEaD'}</span>` : `<span class="pf-tag warn">${esc(c.reason || 'transaction ' + c.status)}</span>`;
      return row(`${esc(x.pass || 'Pass')} pass · ${esc(utc(x.at))}`, n0(x.amount) + ' <small>from ' + esc(short(x.from)) + '</small>', ext(x.link, short(x.tx)) + chk);
    }).join('') + row('Pass burns in total', n0(ps.total), ext(ps.source, 'Engine record'), 'is-sum'));
  }
  function wallets(p) {
    const w = p.devWallets;
    if (!w || !w.items.length) return set('wallets', '<li class="pf-empty">No dev wallets listed.</li>');
    set('wallets', w.items.map((x) => `<li class="tick"><b>${esc(x.role || 'Wallet')}</b><a href="${esc(x.link)}" target="_blank" rel="noopener noreferrer">${esc(x.address)}</a><span class="pf-bal">Holds now: <b>${n2(x.balance)}</b> $KINO</span><span class="pf-rule">${esc(x.rule)}</span></li>`).join('') +
      `<li class="pf-wl-sum"><b>Together</b><span>${n2(w.totalBalance)} $KINO now · ${esc(w.source)}</span></li>`);
  }
  function fees(p) {
    const f = p.creatorFees || {};
    if (f.error) return set('fees', `<li class="pf-empty">${esc(f.error)}</li>`);
    const S = f.sources || {};
    set('fees', [
      row('Creator tax (<code>creatorTaxBps</code>)', f.creatorTaxPct == null ? '–' : f.creatorTaxPct + '% of curve trades', ext(S.launch, 'Pons launch API')),
      row('Fee recipient (<code>fees.recipient</code>)', esc(f.recipient || '–'), ''),
      row('Recipient wallet (<code>fees.creatorRecipient</code>)', f.creatorRecipient ? `<a href="${esc(p.explorer + '/address/' + f.creatorRecipient)}" target="_blank" rel="noopener noreferrer">${esc(short(f.creatorRecipient))}</a>` : '–', f.creatorRecipient ? '<small class="pf-how">the creator wallet listed under Our wallets</small>' : ''),
      row('Distributor (<code>fees.distributor</code>)', f.distributor ? esc(short(f.distributor)) : 'none', ''),
      row('Paid out to holders', `${n0(f.payouts)} payouts · ${eth(f.distributedEth)}`, ''),
      row('Creator earnings (<code>?view=creator-earnings</code>)', eth(f.earningsEth) + (f.earningsLastAt ? ` <small>last ${esc(utc(f.earningsLastAt))}</small>` : ''), ext(S.earnings, 'Pons earnings API')),
      row('Buyback', f.buyback ? 'on' : 'off', `<small class="pf-how">${esc(f.how || '')}</small>`),
    ].join(''));
  }
  function holders(p) {
    const h = p.holders || {}, S = h.sources || {};
    set('holders', [
      row('Holders', n0(h.count), ext(S.counters, 'Explorer counters')),
      row('Transfers', n0(h.transfers), ''),
      row('Pons curve holds', pc(h.curvePct), p.pons && p.pons.curve ? ext(p.explorer + '/address/' + p.pons.curve, 'Curve contract') : ''),
      row('Top 10 holders hold', pc(h.top10Pct), ext(S.page, 'Explorer holders') + `<small class="pf-how">${esc(h.how || '')}</small>`, 'is-sum'),
    ].join(''));
    const t = h.top10 || [];
    set('top', t.map((x) => `<li><a href="${esc(x.link)}" target="_blank" rel="noopener noreferrer">${esc(short(x.address))}</a><b>${pc(x.pct)}</b>${x.dev ? '<span class="pf-tag warn">dev wallet</span>' : ''}</li>`).join(''));
  }
  function product(p) {
    const s = p.product || {}, S = s.sources || {};
    if (s.error) return set('product', `<li class="pf-empty">${esc(s.error)}</li>`);
    const tt = (x) => (x ? n0(x.total) + ` <small>today ${n0(x.today)}</small>` : '–');
    set('product', [
      row('Questions answered', tt(s.asksAnswered), ext(S.stats, '/api/stats')),
      row('X-rays explained', tt(s.xraysExplained), ''),
      row('Voice lines played', tt(s.voicesPlayed), ''),
      row('Wallet sign-ins', tt(s.signIns), ''),
      row('Accounts', n0(s.accounts), ''),
      row('Public agents', n0(s.publicSynths), ext(S.synths, '/api/synths')),
      row('Published receipts', n0(s.publishedReceipts) + ` <small>${n0(s.onchainReceipts)} with a transaction</small>`, ''),
    ].join(''));
  }
  function score(p) {
    const S = p.score;
    if (!S) return set('score', '<p class="pf-empty">The score could not be read right now.</p>');
    set('score', `<div class="sc-panel pf-score"><div class="sc-head"><b class="sc-big ${S.score >= 60 ? 'hi' : S.score >= 40 ? 'mid' : 'lo'}">${S.score}<small>/100</small></b><span>${S.partial ? 'Partial: ' + S.unknown.length + ' fact(s) could not be read. ' : ''}${esc(S.note)} <a href="/api/pons/score?ca=${esc(S.ca)}" target="_blank" rel="noopener">JSON</a></span></div>` +
      '<ol class="sc-list">' + S.factors.map((f) => `<li class="sc-f${f.known ? '' : ' is-unk'}"><span class="sc-l">${esc(f.label)}</span><span class="sc-v">${esc(f.value)}</span><span class="sc-p"><i style="--w:${((f.pts / f.max) * 100).toFixed(0)}%"></i>${f.pts}/${f.max}</span></li>`).join('') + '</ol></div>');
  }
  function reads(p) {
    const r = p.reads || {};
    set('live', (r.live || []).map((x) => `<li>${esc(x)}</li>`).join(''));
    set('cfg', (r.fromConfig || []).map((x) => `<li>${esc(x)}</li>`).join(''));
    txt('at2', 'Last read ' + utc(p.at).replace(' UTC', ':' + new Date(p.at * 1000).toISOString().slice(17, 19) + ' UTC') + ' · ' + (r.cache || ''));
  }
  async function load() {
    try {
      const r = await fetch('/proof.json', { cache: 'no-store' });
      const p = await r.json();
      if (!r.ok || p.error) { txt('at', (p.error && p.error.message) || 'Could not read right now. Retrying…'); return; }
      if (!p.live) { txt('at', p.note || 'Not live yet.'); return; }
      const s = p.supply || {}, w = p.devWallets || {}, h = p.holders || {}, f = p.creatorFees || {};
      txt('s-sup', n0(s.totalSupply)); txt('s-burn', s.burnedTotal == null ? '–' : (s.burnedTotal / 1e6).toFixed(2) + 'M · ' + pc(s.burnedPct)); txt('s-dev', w.totalBalance == null ? '–' : n0(w.totalBalance));
      txt('s-hold', n0(h.count)); txt('s-fee', f.earningsEth == null ? '–' : eth(f.earningsEth, 3));
      for (const [k, fn] of [['supply', supply], ['burns', burns], ['wallets', wallets], ['fees', fees], ['holders', holders], ['product', product], ['score', score], ['reads', reads]]) { try { fn(p); } catch (e) { /* one block failing never blanks the others */ } }
      txt('at', 'Last read ' + new Date(p.at * 1000).toISOString().slice(11, 19) + ' UTC · refreshes every 60 s · every number links to its source');
    } catch (e) { txt('at', 'Could not read right now. Retrying…'); }
  }
  load();
  setInterval(() => { if (D.visibilityState === 'visible') load(); }, 60000);
})();
