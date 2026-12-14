/* KINOTAPE app — the synth (#synth) and window.SYNTH: an AI agent with its own self-custody wallet on Robinhood Chain.
   The key is made in this browser (lib/synth-key.js), sealed with the owner's passphrase and stored only here. Unlock keeps it in
   memory until Lock, a reload, or 15 min without activity. Fund (one eth_sendTransaction from the connected wallet), Send (the synth
   signs locally after the spend rules allow it and the gas is shown), Withdraw all to the owner (the owner is the address the synth
   signed at creation), Rules (daily cap, per-action cap, allow-list; signed by the synth), Export key, sealed backup, Delete.
   Every action gets a receipt: canonical JSON {v,synth,kind,data,at} signed with EIP-191, checkable at /verify.
   Public: window.SYNTH = { receipt(kind, data) → receipt|null, state(), activity(n), receipts(n), link(r), avatar(canvas, addr, o),
   avatarUrl(addr, px, o), lock(), on(fn), say(text) (no-op unless the Ask view sets it), autoTx (Autopilot live),
   linkToAccount() (the synth signs the engine's link message so its address joins the signed-in account: tier badge + burn pass),
   linked(), burnTx({ ca, raw, amount, pass }) (a $KINO transfer to 0x…dEaD for a burn pass) }. Needs BX, BW, SK (+ BA for connect). */
(() => {
  'use strict';
  const X = window.BX, W = window.BW, SK = window.SK, APP = window.BAPP = window.BAPP || { views: {} };
  if (!X || !SK) { console.error('app-synth: load app-util.js, vendor/noble.js and lib/synth-key.js first'); return; }
  const { $, $$, esc, I } = X;
  const CFG = () => window.KINOTAPE || {};
  const IDLE_MS = 15 * 60 * 1000, POLL_MS = 30000, DAY = 86400000, MAXLOG = 300;
  const RK = 'kinotape:synth', LK = (a) => 'kinotape:synth:log:' + a.toLowerCase(), CK = (a) => 'kinotape:synth:receipts:' + a.toLowerCase(), QK = (a) => 'kinotape:synth:queue:' + a.toLowerCase();
  const ZERO = /^0x0{40}$/i;
  const sv = (d, w = 2) => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
  const IC = {
    key: sv('<circle cx="8" cy="15" r="4"/><path d="M11 12l9-9M17 6l3 3M14 9l2 2"/>'),
    unlock: sv('<rect x="4" y="10" width="16" height="11" rx="2"/><path d="M8 10V7a4 4 0 0 1 7.6-1.8"/>'),
    down: sv('<path d="M12 4v11M7 10l5 5 5-5M5 20h14"/>'),
    up: sv('<path d="M12 20V9M7 14l5-5 5 5M5 4h14"/>'),
    eye: sv('<path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>'),
    rules: sv('<path d="M4 6h16M4 12h10M4 18h6"/><path d="M17 15l2 2 3-4"/>'),
    receipt: sv('<path d="M6 3h12v18l-3-2-3 2-3-2-3 2z"/><path d="M9 8h6M9 12h6"/>'),
    fund: sv('<path d="M12 3v12M7 10l5 5 5-5"/><rect x="3" y="17" width="18" height="4" rx="1.5"/>'),
    out: sv('<path d="M12 21V9M7 14l5-5 5 5"/><rect x="3" y="3" width="18" height="4" rx="1.5"/>'),
  };
  const fmt = (wei, d = 6) => { const v = Number(SK.fmtEth(wei)); return v > 0 && v < 10 ** -d ? '<' + (10 ** -d).toFixed(d) : X.num(v, d); };
  const exact = (wei) => SK.fmtEth(wei);
  const short = (a) => X.short(a, 4);
  const ethUsd = (wei) => { const p = window.BC && window.BC.priceOf ? window.BC.priceOf(X.NATIVE) : 0; return p ? X.usd(Number(SK.fmtEth(wei)) * p) : ''; };

  /* ================= state ================= */
  let rec = readRec(), key = null, lastAct = Date.now(), el = null, mode = null;
  const S = { tab: ['fund', 'send', 'withdraw', 'rules', 'key'].includes(X.store.get('kinotape:synth:tab')) ? X.store.get('kinotape:synth:tab') : 'fund', bal: null, tok: null, balAt: 0, balErr: null, balBusy: false, seq: 0, flows: 0, busy: '', form: { fund: '', to: '', amt: '' }, err: {}, ownBal: null, track: null };
  const vcache = new Map();
  function readRec() { const r = X.store.get(RK); return r && r.v === 1 && SK.isAddr(r.addr) && r.box && SK.sameAddr(r.box.addr, r.addr) ? r : null; }
  const save = () => { if (rec) X.store.set(RK, rec); };
  const signed = (r, kind) => {
    if (!r || r.kind !== kind || !rec || !SK.sameAddr(r.synth, rec.addr)) return false;
    if (!vcache.has(r.sig)) vcache.set(r.sig, SK.verifyReceipt(r).ok);
    return vcache.get(r.sig);
  };
  const birthOk = () => signed(rec && rec.birth, 'create') && SK.isAddr(rec.birth.data && rec.birth.data.owner);
  const owner = () => (birthOk() ? SK.checksum(rec.birth.data.owner) : null);
  const name = () => (birthOk() && rec.birth.data.name ? String(rec.birth.data.name) : String((rec && rec.name) || 'Synth'));
  const rulesOk = () => signed(rec && rec.rules, 'rules');
  const rules = () => SK.normRules(rec && rec.rules && rec.rules.data);
  const logs = () => (rec ? X.store.get(LK(rec.addr), []) : []);
  const receipts = () => (rec ? X.store.get(CK(rec.addr), []) : []);
  const queued = () => (rec ? X.store.get(QK(rec.addr), []) : []);
  function spent24() { const now = Date.now(); let s = 0n; for (const e of logs()) if ((e.kind === 'send' || e.kind === 'auto') && e.status !== 'failed' && now - e.at < DAY && e.wei) try { s += BigInt(e.wei); } catch (x) {} return s; }

  /* ---------- events for other views ---------- */
  const subs = [];
  let emitT = null;
  function emit() { clearTimeout(emitT); emitT = setTimeout(() => { const s = state(); subs.forEach((f) => { try { f(s); } catch (e) { console.error(e); } }); X.emit('synth', s); }, 30); }
  function state() {
    if (!rec) return { address: null, name: null, owner: null, unlocked: false, rules: null, rulesSigned: false, balances: null, receipts: 0 };
    return {
      address: rec.addr, name: name(), owner: owner(), created: rec.created, unlocked: !!key, rules: rules(), rulesSigned: rulesOk(),
      balances: { eth: S.bal != null ? SK.fmtEth(S.bal) : null, ethWei: S.bal != null ? S.bal.toString() : null, token: S.tok ? X.units(S.tok.raw, S.tok.d) : null, tokenSymbol: 'KINOTAPE', at: S.balAt || null },
      spent24h: SK.fmtEth(spent24()), receipts: receipts().length,
    };
  }

  /* ---------- log + receipts ---------- */
  function addLog(e) {
    if (!rec) return null;
    const L = logs(), x = { id: Date.now().toString(36) + Math.random().toString(36).slice(2, 6), at: Date.now(), status: 'info', ...e };
    L.unshift(x); X.store.set(LK(rec.addr), L.slice(0, MAXLOG)); paintLog(); emit(); return x.id;
  }
  function updLog(id, patch) { if (!rec || !id) return; const L = logs(), i = L.findIndex((x) => x.id === id); if (i < 0) return; L[i] = { ...L[i], ...patch }; X.store.set(LK(rec.addr), L); paintLog(); emit(); }
  function signRc(kind, data, at) {
    const r = SK.makeReceipt(key, kind, data, at);
    const L = receipts(); L.unshift(r); X.store.set(CK(rec.addr), L.slice(0, MAXLOG)); paintRc(); paintStats(); emit(); return r;
  }
  function receiptFor(kind, data) { // sign now, or keep it until the next unlock (the time stays the time it happened)
    if (!rec) return null;
    if (key) return signRc(kind, data);
    const Q = queued(); Q.push({ kind, data, at: new Date().toISOString() }); X.store.set(QK(rec.addr), Q.slice(-50)); paintRc(); return null;
  }
  function flushQueue() { const Q = queued(); if (!Q.length || !key) return; X.store.del(QK(rec.addr)); for (const q of Q) { try { signRc(q.kind, q.data, q.at); } catch (e) { console.warn('agent: queued receipt skipped', e); } } }

  /* ---------- lock / unlock / idle ---------- */
  let idleT = null;
  const touch = () => { lastAct = Date.now(); };
  ['pointerdown', 'keydown', 'wheel', 'touchstart'].forEach((t) => addEventListener(t, touch, { passive: true, capture: true }));
  function startIdle() { clearInterval(idleT); idleT = setInterval(() => { const left = IDLE_MS - (Date.now() - lastAct); if (left <= 0) lock('idle'); else paintIdle(left); }, 1000); }
  document.addEventListener('visibilitychange', () => { if (!document.hidden && key && Date.now() - lastAct > IDLE_MS) lock('idle'); if (!document.hidden && el && !el.hidden) refresh(); });
  function lock(why) {
    if (!key) return;
    key.fill(0); key = null; clearInterval(idleT); idleT = null;
    if (why === 'idle') { addLog({ kind: 'lock', text: 'Locked itself after 15 min without activity' }); X.toast('Your agent locked itself after 15 minutes without activity.'); }
    else if (why !== 'quiet') addLog({ kind: 'lock', text: 'Locked' });
    paintAll(); emit();
  }
  async function unlock(pass) {
    const kb = await SK.decrypt(rec.box, pass);
    if (!SK.sameAddr(SK.address(kb), rec.addr)) { kb.fill(0); throw new Error('The sealed key belongs to another address. The stored copy was changed.'); }
    if (key) key.fill(0);
    key = kb; touch(); startIdle();
    addLog({ kind: 'unlock', text: 'Unlocked in this browser' });
    flushQueue(); paintAll(); emit(); blink();
  }
  function needKey(then) { if (key) return true; openUnlock(then); return false; }

  /* ---------- balances (read-only RPC) ---------- */
  let pollT = null;
  async function tokenBal(ca, addr) {
    if (!S.dec || S.dec.ca !== ca) { const d = await SK.rpc('eth_call', [{ to: ca, data: '0x313ce567' }, 'latest']); const n = Number(SK.big(d)); S.dec = { ca, d: n > 0 && n <= 36 ? n : 18 }; }
    const r = await SK.rpc('eth_call', [{ to: ca, data: '0x70a08231' + rec.addr.slice(2).toLowerCase().padStart(64, '0') }, 'latest']);
    return { raw: SK.big(r && r.length > 66 ? r.slice(0, 66) : r), d: S.dec.d };
  }
  async function refresh() {
    if (!rec) return;
    const addr = rec.addr, my = ++S.seq; S.balBusy = true; paintStats();
    try {
      const ca = CFG().contractAddress;
      const [eth, tok] = await Promise.all([SK.balance(addr), SK.isAddr(ca) ? tokenBal(ca, addr).catch(() => null) : Promise.resolve(null)]);
      if (my !== S.seq || !rec || rec.addr !== addr) return;
      S.bal = eth; S.tok = tok; S.balAt = Date.now(); S.balErr = null;
      noticeFunds(eth);
    } catch (e) { if (my === S.seq) S.balErr = e; }
    finally { if (my === S.seq) { S.balBusy = false; paintStats(); paintLive(); emit(); } }
  }
  function noticeFunds(eth) { // ETH that arrived from anywhere (also while this page was closed) → log + receipt
    if (S.flows > 0) return;
    let prev = null; try { prev = rec.seenBal != null ? BigInt(rec.seenBal) : null; } catch (e) {}
    if (prev != null && eth > prev) {
      const d = eth - prev;
      addLog({ kind: 'fund', status: 'ok', wei: d.toString(), text: `Received ${fmt(d)} ETH · balance ${fmt(eth)} ETH` });
      receiptFor('fund', { amount: exact(d), balance: exact(eth), seen: 'balance' });
      if (el && !el.hidden) X.toast(`Your agent received ${fmt(d)} ETH.`);
    }
    if (prev == null || eth !== prev) { rec.seenBal = eth.toString(); save(); }
  }
  async function settle() { try { const b = await SK.balance(rec.addr); rec.seenBal = b.toString(); save(); S.bal = b; S.balAt = Date.now(); } catch (e) {} paintStats(); paintLive(); emit(); }
  async function resumePending() { // a tx that was still pending when the page closed
    for (const e of logs().filter((x) => x.status === 'pending' && x.tx).slice(0, 5)) {
      try { const r = await SK.rpc('eth_getTransactionReceipt', [e.tx]); if (r && r.blockNumber) updLog(e.id, { status: r.status === '0x1' ? 'ok' : 'failed' }); } catch (x) {}
    }
  }
  function startPoll() { stopPoll(); pollT = setInterval(() => { if (!document.hidden) refresh(); }, POLL_MS); }
  function stopPoll() { clearInterval(pollT); pollT = null; }

  /* ---------- the face ---------- */
  let blinkT = null;
  function paintFace() { const cv = el && $('[data-face]', el); if (cv && rec) SK.drawFace(cv, rec.addr, { awake: !!key }); }
  function blink() {
    clearTimeout(blinkT);
    if (!key || !el || el.hidden || X.REDUCE) return;
    blinkT = setTimeout(() => {
      const cv = el && $('[data-face]', el); if (!cv || !key || !rec) return;
      SK.drawFace(cv, rec.addr, { awake: true, blink: true });
      setTimeout(() => { if (rec) SK.drawFace(cv, rec.addr, { awake: !!key }); blink(); }, 140);
    }, 3500 + Math.random() * 4000);
  }

  /* ================= views ================= */
  const TABS = [['fund', 'Fund', IC.fund], ['send', 'Send', I.send], ['withdraw', 'Withdraw', IC.out], ['rules', 'Rules', IC.rules], ['key', 'Key', IC.key]];
  function shellEmpty() {
    return `<div class="sy-hero"><span class="sy-kick"><i></i>Agent · self-custody</span><h1 class="bx-h1">An agent with alpha.</h1>
      <p class="bx-lead">An agent is an AI agent with its own wallet. Its key is made and sealed in this browser and never leaves it. It moves funds only under your rules and signs a receipt for everything it does.</p></div>
      <div class="sy-empty">
        <section class="sy-panel sy-ticks sy-meet">
          <div class="sy-av sy-av--ghost"><canvas data-ghost width="24" height="24" role="img" aria-label="An unmade agent"></canvas><span class="sy-av__scan" aria-hidden="true"></span><span class="sy-av__q" aria-hidden="true">?</span></div>
          <div class="sy-meet__t">
            <span class="sy-lbl">No agent in this browser</span>
            <h2 class="sy-h2">Make your agent</h2>
            <p class="sy-p">It gets a fresh address on Robinhood Chain, a face drawn from that address, and a key that only your passphrase opens. Kinotape never sees the key or the passphrase.</p>
            <div class="sy-row"><button class="bx-btn bx-btn--ember bx-btn--lg" type="button" data-create>${I.plus}<span>Create my agent</span></button>
              <label class="bx-btn bx-btn--quiet bx-btn--lg sy-file">${IC.up}<span>Restore a backup</span><input type="file" accept=".json,application/json" data-restore></label></div>
            <p class="bx-fine" data-owner-note>${I.wallet}<span>${W.addr ? `Owner will be your connected wallet <b class="mono">${esc(short(W.addr))}</b>: the only address "Withdraw all" can pay.` : 'Connect a wallet first: it becomes the owner, the only address "Withdraw all" can pay.'}</span></p>
          </div>
        </section>
        ${factsHtml()}
      </div>`;
  }
  function factsHtml() {
    return `<section class="sy-panel sy-facts"><span class="sy-lbl">How an agent works</span><ol>
      <li><b>Its key is made here.</b> <span>Your browser draws 32 random bytes. The key never goes to a server, and Kinotape cannot see it.</span></li>
      <li><b>Sealed with your passphrase.</b> <span>PBKDF2-SHA256 with ${X.num(SK.ITER)} rounds, then AES-256-GCM. Wrong passphrase, nothing opens. Lost passphrase, nobody can open it.</span></li>
      <li><b>Rules before every spend.</b> <span>A daily cap, a per-action cap and an allow-list. The agent checks them before it signs, and refuses with the reason.</span></li>
      <li><b>A receipt for everything.</b> <span>Each action is signed by the agent's key (EIP-191). Anyone can check one at <a href="/verify">/verify</a>.</span></li></ol></section>`;
  }
  function shellSynth() {
    return `<div class="sy-grid">
        <section class="sy-id sy-panel sy-ticks" data-id>
          <div class="sy-id__av"><div class="sy-av"><canvas data-face width="24" height="24" role="img" aria-label="Pixel face of the agent, drawn from its address"></canvas><span class="sy-av__scan" aria-hidden="true"></span></div><span class="sy-state" data-st></span></div>
          <div class="sy-id__main">
            <span class="sy-lbl">Agent · Robinhood Chain</span>
            <h1 class="sy-name" data-name></h1>
            <div class="sy-addr"><code class="mono" data-addr></code><button class="bx-ib" type="button" data-copy="" data-copy-msg="Agent address copied" aria-label="Copy the agent address" data-addr-copy>${I.copy}</button><a class="bx-ib" data-addr-link target="_blank" rel="noopener" aria-label="Open the agent on the explorer">${I.ext}</a></div>
            <p class="sy-owner" data-owner></p>
          </div>
          <div class="sy-stats" data-stats></div>
          <div class="sy-lockbar" data-lockbar></div>
        </section>
        <section class="sy-act sy-panel" data-act>
          <div class="sy-tabs" role="tablist" aria-label="Agent actions">${TABS.map(([k, t, ic]) => `<button type="button" role="tab" data-tabk="${k}">${ic}<span>${t}</span></button>`).join('')}</div>
          <div class="sy-tabbody" data-tab role="tabpanel"></div>
        </section>
      </div>
      <div class="sy-grid2">
        <section class="sy-panel sy-term" data-log></section>
        <section class="sy-panel sy-rcpts" data-rc></section>
      </div>
      ${factsHtml()}`;
  }

  function paintAll() {
    if (!el) return;
    const m = rec ? 'synth' : 'empty';
    if (m !== mode) { mode = m; el.innerHTML = m === 'synth' ? shellSynth() : shellEmpty(); }
    if (m === 'empty') { const g = $('[data-ghost]', el); if (g) SK.drawFace(g, 'kinotape:unmade', {}); paintOwnerNote(); return; }
    paintId(); paintStats(); paintTab(); paintLog(); paintRc();
  }
  function paintOwnerNote() {
    const n = el && $('[data-owner-note] span', el); if (!n) return;
    n.innerHTML = W.addr ? `Owner will be your connected wallet <b class="mono">${esc(short(W.addr))}</b>: the only address "Withdraw all" can pay.` : 'Connect a wallet first: it becomes the owner, the only address "Withdraw all" can pay.';
  }
  function paintId() {
    const box = el && $('[data-id]', el); if (!box || !rec) return;
    box.classList.toggle('is-awake', !!key);
    $('[data-name]', box).textContent = name();
    $('[data-addr]', box).textContent = rec.addr;
    $('[data-addr-copy]', box).dataset.copy = rec.addr;
    $('[data-addr-link]', box).href = X.addrUrl(rec.addr);
    $('[data-st]', box).innerHTML = key ? '<i></i>Awake' : '<i></i>Locked';
    const ow = owner();
    $('[data-owner]', box).innerHTML = ow
      ? `<span class="sy-k">Owner</span><a class="mono" href="${X.addrUrl(ow)}" target="_blank" rel="noopener">${esc(short(ow))}</a>${W.addr && SK.sameAddr(W.addr, ow) ? '<span class="bx-pill bx-pill--ok">connected</span>' : W.addr ? '<span class="bx-pill">another wallet is connected</span>' : ''}<span class="sy-born"><span class="sy-k">Born</span> <span class="mono">${esc(X.day(rec.created))} UTC</span></span>`
      : `<span class="sy-warn">${I.alert}The owner record is not signed by this agent. Withdraw all is blocked until you restore a good backup.</span>`;
    paintFace(); paintLock();
  }
  function paintLock() {
    const b = el && $('[data-lockbar]', el); if (!b) return;
    b.innerHTML = key
      ? `<button class="bx-btn bx-btn--quiet" type="button" data-lock>${I.lock}<span>Lock now</span></button><span class="sy-idle" data-idle>Locks itself in <b class="mono">15:00</b> without activity</span>`
      : `<button class="bx-btn bx-btn--ember" type="button" data-unlock>${IC.unlock}<span>Unlock</span></button><span class="sy-idle">Sealed: PBKDF2 ${X.num(rec.box.iter)} rounds · AES-256-GCM. Unlock to send, withdraw, change rules or sign.</span>`;
    if (key) paintIdle(IDLE_MS - (Date.now() - lastAct));
  }
  function paintIdle(left) {
    const s = el && !el.hidden && $('[data-idle] b', el); if (!s) return;
    const t = Math.max(0, Math.ceil(left / 1000)); s.textContent = `${Math.floor(t / 60)}:${String(t % 60).padStart(2, '0')}`;
  }
  function paintStats() {
    const b = el && $('[data-stats]', el); if (!b || !rec) return;
    const ca = CFG().contractAddress, R = rules(), sp = spent24();
    const sk = '<span class="sy-skel" aria-hidden="true"></span>';
    const eth = S.bal == null ? (S.balErr ? `<b class="mono sy-dimv">–</b><small class="sy-bad">${esc(SK.explain(S.balErr))} <button class="sy-link" type="button" data-refresh>Retry</button></small>` : `<b class="mono">${sk}</b><small>Reading Robinhood Chain…</small>`)
      : `<b class="mono" title="${esc(exact(S.bal))} ETH">${fmt(S.bal)}</b><small>${ethUsd(S.bal) ? '≈ ' + ethUsd(S.bal) + ' · ' : ''}read ${S.balAt ? X.ago(S.balAt) : ''} <button class="sy-link" type="button" data-refresh aria-label="Read the balance again">${S.balBusy ? 'reading…' : 'refresh'}</button></small>`;
    const tok = !SK.isAddr(ca) ? `<b class="mono sy-dimv">–</b><small>The token contract is not live yet</small>` : S.tok == null ? (S.bal == null ? `<b class="mono">${sk}</b><small>Reading…</small>` : `<b class="mono sy-dimv">–</b><small>Could not read it right now</small>`) : `<b class="mono">${X.num(Number(X.units(S.tok.raw, S.tok.d)))}</b><small>held by the agent</small>`;
    const cap = R.daily ? `<b class="mono">${fmt(sp)}<i> / ${esc(R.daily)}</i></b><small>ETH sent in 24 h, of the daily cap</small><span class="sy-bar"><i style="width:${Math.min(100, (Number(SK.fmtEth(sp)) / Number(R.daily)) * 100)}%"></i></span>` : `<b class="mono">${fmt(sp)}</b><small>ETH sent in 24 h · no daily cap</small>`;
    const n = receipts().length, q = queued().length;
    b.innerHTML = `<div><span class="sy-k">ETH</span>${eth}</div><div><span class="sy-k">$KINO</span>${tok}</div><div><span class="sy-k">Spent</span>${cap}</div><div><span class="sy-k">Receipts</span><b class="mono">${n}</b><small>${q ? q + ' waiting for unlock to be signed' : 'signed by this agent'}</small></div>`;
  }

  /* ---------- action tabs ---------- */
  function paintTab() {
    const box = el && $('[data-tab]', el); if (!box || !rec) return;
    $$('[data-tabk]', el).forEach((b) => { const on = b.dataset.tabk === S.tab; b.classList.toggle('is-on', on); b.setAttribute('aria-selected', on ? 'true' : 'false'); });
    box.innerHTML = ({ fund: tabFund, send: tabSend, withdraw: tabWithdraw, rules: tabRules, key: tabKey }[S.tab] || tabFund)();
    paintLive(); if (S.tab === 'fund' && W.addr && !(S.ownBal && S.ownBal.a === W.addr && Date.now() - S.ownBal.t < 30000)) ownBal();
  }
  const lockedNote = (what) => `<div class="sy-note">${I.lock}<span><b>Locked.</b> Unlock to ${what}: your agent signs in this browser, with its own key.</span><button class="bx-btn bx-btn--ember bx-btn--sm" type="button" data-unlock>Unlock</button></div>`;
  const stepsHtml = () => (S.track ? `<ol class="bx-steps sy-steps">${S.track.steps.map((s) => `<li class="${s.st || ''}"><i>${s.st === 'ok' ? I.check : s.st === 'bad' ? '!' : s.st === 'run' ? '<span class="bx-spin"></span>' : ''}</i><span><b>${esc(s.t)}</b><small>${s.h ? `<a href="${X.txUrl(s.h)}" target="_blank" rel="noopener">${esc(short(s.h))} ${I.ext}</a> ` : ''}${esc(s.d || '')}</small></span></li>`).join('')}</ol>` : '');
  function tabFund() {
    const conn = W.addr && W.provider;
    return `<div class="sy-tabh"><h2 class="sy-h3">Fund your agent</h2><p class="sy-p">Send ETH from your connected wallet to the agent. Your wallet shows the transaction and you confirm it there.</p></div>
      ${!W.addr ? `<div class="sy-note">${I.wallet}<span>Connect a wallet to fund from it. You can also send ETH on Robinhood Chain to <b class="mono">${esc(short(rec.addr))}</b> from anywhere.</span><button class="bx-btn bx-btn--ember bx-btn--sm" type="button" data-connect>Connect</button></div>`
        : `<label class="bx-lbl" for="sy-fund">Amount (ETH)</label><div class="sy-amt"><input class="bx-in mono" id="sy-fund" inputmode="decimal" autocomplete="off" placeholder="0.01" value="${esc(S.form.fund)}" data-f="fund"><span>ETH</span></div>
          <div class="sy-chips">${['0.001', '0.005', '0.01', '0.05'].map((v) => `<button class="bx-mini" type="button" data-fundv="${v}">${v}</button>`).join('')}</div>
          <p class="sy-sub" data-live="ownbal">From <b class="mono">${esc(short(W.addr))}</b>${S.ownBal && S.ownBal.a === W.addr && S.ownBal.v != null ? ` · holds <b class="mono">${fmt(S.ownBal.v)}</b> ETH on Robinhood Chain` : ''}</p>
          ${errP('fund')}
          <button class="bx-btn bx-btn--ember bx-btn--lg bx-btn--block" type="button" data-dofund ${S.busy ? 'disabled' : ''}>${!conn ? 'Reconnect your wallet' : S.busy === 'fund' ? 'Waiting for your wallet…' : 'Fund from my wallet'}</button>`}
      ${S.track && S.track.k === 'fund' ? stepsHtml() : ''}
      <p class="bx-fine">${I.info}<span>While this page is open the agent checks its balance every 30 s. ETH that arrives from anywhere gets a log line and a signed receipt.</span></p>`;
  }
  function rulesLine() {
    const R = rules(), p = [];
    p.push(R.per ? `≤ <b class="mono">${esc(R.per)}</b> ETH per action` : 'no per-action cap');
    p.push(R.daily ? `<b class="mono">${esc(R.daily)}</b> ETH per 24 h` : 'no daily cap');
    p.push(R.allowOn ? `allow-list on (${R.allow.length} + owner)` : 'any recipient');
    return p.join(' · ');
  }
  function tabSend() {
    return `<div class="sy-tabh"><h2 class="sy-h3">Send from the agent</h2><p class="sy-p">The agent checks your rules, shows the gas, then signs in this browser and sends it to Robinhood Chain.</p></div>
      ${!key ? lockedNote('send') : ''}
      <label class="bx-lbl" for="sy-to">To</label><input class="bx-in mono" id="sy-to" autocomplete="off" spellcheck="false" placeholder="0x… recipient on Robinhood Chain" value="${esc(S.form.to)}" data-f="to">
      <label class="bx-lbl" for="sy-amt">Amount (ETH)</label><div class="sy-amt"><input class="bx-in mono" id="sy-amt" inputmode="decimal" autocomplete="off" placeholder="0.005" value="${esc(S.form.amt)}" data-f="amt"><button class="bx-mini" type="button" data-max>Max</button></div>
      <p class="sy-sub">Rules: ${rulesLine()} <button class="sy-link" type="button" data-tabgo="rules">edit</button></p>
      ${!rulesOk() ? `<p class="sy-warn">${I.alert}<span>The stored rules do not carry your synth's signature, so they may have been edited outside Kinotape. Sends are blocked until you save the rules again.</span></p>` : ''}
      ${errP('send')}
      <button class="bx-btn bx-btn--ember bx-btn--lg bx-btn--block" type="button" data-dosend ${S.busy ? 'disabled' : ''}>${S.busy === 'send' ? 'Working…' : key ? 'Review send' : 'Unlock to send'}</button>
      ${S.track && S.track.k === 'send' ? stepsHtml() : ''}`;
  }
  function tabWithdraw() {
    const ow = owner();
    return `<div class="sy-tabh"><h2 class="sy-h3">Withdraw all to the owner</h2><p class="sy-p">Moves the synth's whole ETH balance, minus gas, back to the owner it signed at creation. The caps do not apply: funds can only go home.</p></div>
      ${!key ? lockedNote('withdraw') : ''}
      <dl class="sy-dl"><div><dt>Owner</dt><dd class="mono">${ow ? `<a href="${X.addrUrl(ow)}" target="_blank" rel="noopener">${esc(ow)}</a>` : '<span class="sy-bad">not signed: blocked</span>'}</dd></div>
        <div><dt>Synth holds</dt><dd class="mono" data-live="bal">${S.bal == null ? '…' : fmt(S.bal) + ' ETH'}</dd></div></dl>
      ${errP('withdraw')}
      <button class="bx-btn bx-btn--ember bx-btn--lg bx-btn--block" type="button" data-dowithdraw ${S.busy || !ow ? 'disabled' : ''}>${S.busy === 'withdraw' ? 'Working…' : key ? 'Review withdrawal' : 'Unlock to withdraw'}</button>
      ${S.track && S.track.k === 'withdraw' ? stepsHtml() : ''}
      <p class="bx-fine">${I.info}<span>A tiny amount can stay behind: gas is reserved at the most it could cost, and the unused part never leaves the synth.</span></p>`;
  }
  function tabRules() {
    const R = rules(), dis = key ? '' : 'disabled', r = rec.rules;
    return `<div class="sy-tabh"><h2 class="sy-h3">Spend rules</h2><p class="sy-p">Checked before every send. If a send breaks one, the synth refuses and says which rule. Leave a cap empty for no cap.</p></div>
      ${!key ? lockedNote('change the rules') : ''}
      <div class="sy-two"><div><label class="bx-lbl" for="sy-daily">Daily cap (ETH per 24 h)</label><input class="bx-in mono" id="sy-daily" inputmode="decimal" autocomplete="off" placeholder="no cap" value="${esc(R.daily)}" ${dis} data-r="daily"></div>
        <div><label class="bx-lbl" for="sy-per">Per-action cap (ETH)</label><input class="bx-in mono" id="sy-per" inputmode="decimal" autocomplete="off" placeholder="no cap" value="${esc(R.per)}" ${dis} data-r="per"></div></div>
      <label class="sy-check"><input type="checkbox" ${R.allowOn ? 'checked' : ''} ${dis} data-r="allowOn"><span><b>Allow-list</b> Only these addresses (and the owner) can receive.</span></label>
      <textarea class="bx-in bx-ta mono sy-allow" rows="4" spellcheck="false" placeholder="0x… one address per line" ${dis} data-r="allow" aria-label="Allowed recipients">${esc(R.allow.join('\n'))}</textarea>
      ${errP('rules')}
      <button class="bx-btn bx-btn--ember bx-btn--block" type="button" data-saverules ${dis}>Save and sign rules</button>
      <p class="sy-sub">${rulesOk() ? `${I.check}<span>Signed by your agent ${esc(X.ago(Date.parse(r.at)))} (${esc(X.utc(r.at))}).</span>` : `${I.alert}<span>Not signed by this agent: sends are blocked until you save them again.</span>`}</p>`;
  }
  /* ---------- public profile (/synths): publish the receipts this agent signed; a fresh signed 'profile' receipt is the consent ---------- */
  const PK = (a) => 'kinotape:agent:pub:' + a.toLowerCase();
  const pubOn = () => !!(rec && X.store.get(PK(rec.addr), false));
  async function publishProfile(btn) {
    if (!rec) return;
    if (!key) { X.toast('Unlock your agent first: its key signs the profile.', 'warn'); return; }
    if (btn) { btn.disabled = true; btn.textContent = 'Publishing…'; }
    const was = pubOn();
    try {
      const prof = signRc('profile', { name: name(), public: true });
      const seen = new Set([prof.sig]), all = [];
      for (const r of [rec.birth, rec.rules].concat(receipts())) if (r && r.sig && r.v === 1 && !seen.has(r.sig) && r.kind !== 'unpublish' && SK.verifyReceipt(r).ok) { seen.add(r.sig); all.push(r); }
      let out = null;
      for (let i = 0; i === 0 || i < Math.min(all.length, 288); i += 24) out = await X.api('/synth/publish', { method: 'POST', auth: false, body: { receipts: [prof].concat(all.slice(i, i + 24)) } });
      X.store.set(PK(rec.addr), true);
      addLog({ kind: 'receipt', status: 'ok', text: `Public profile ${was ? 'updated' : 'published'} · ${out ? out.stored : 0} receipts at /synths` });
      X.toast(`Public profile live · ${out ? out.stored : 0} receipts`);
    } catch (e) { X.toast(X.errText(e), 'warn'); }
    paintTab();
  }
  async function unpublishProfile(btn) {
    if (!rec) return;
    if (!key) { X.toast('Unlock your agent first: its key signs the removal.', 'warn'); return; }
    if (btn) { btn.disabled = true; btn.textContent = 'Removing…'; }
    try {
      const r = signRc('unpublish', { public: false });
      await X.api('/synth/unpublish', { method: 'POST', auth: false, body: { receipt: r } });
      X.store.set(PK(rec.addr), false);
      addLog({ kind: 'receipt', status: 'ok', text: 'Public profile removed from /synths' });
      X.toast('Public profile removed');
    } catch (e) { X.toast(X.errText(e), 'warn'); }
    paintTab();
  }
  function tabKey() {
    return `<div class="sy-tabh"><h2 class="sy-h3">Key and backup</h2><p class="sy-p">The synth lives in this browser only. Clearing site data deletes it, unless you keep a backup or the key.</p></div>
      <div class="sy-keyrows">
        <div class="sy-keyrow"><span class="sy-keyrow__ic">${IC.receipt}</span><div><b>Public profile</b><p>${pubOn() ? `Live at <a href="/synths?a=${esc(rec.addr.toLowerCase())}" target="_blank" rel="noopener">kinotape.xyz/synths</a>. Publish again to add new receipts; remove it any time with a signed request.` : 'Publish the receipts this agent signed (birth, rules, funds, sends, X-rays) to a public page and the leaderboard. Anyone re-checks every signature in their browser. Never the key, never the passphrase.'}</p></div><span class="sy-keyrow__b">${pubOn() ? `<button class="bx-btn bx-btn--quiet bx-btn--sm" type="button" data-unpublish>Remove</button>` : ''}<button class="bx-btn bx-btn--ember bx-btn--sm" type="button" data-publish ${key ? '' : 'disabled title="Unlock first"'}>${pubOn() ? 'Update' : 'Publish'}</button></span></div>
        <div class="sy-keyrow"><span class="sy-keyrow__ic">${IC.key}</span><div><b>Link to your account</b><p>${linked() ? 'Linked to your signed-in Kinotape account. Its public profile shows your account\'s Holder or Pro badge while the account qualifies, and it can burn $KINO for a pass.' : 'Joins this agent\'s address to your signed-in Kinotape account, so its public profile can show your Holder or Pro badge and it can burn $KINO for a pass. The agent signs a free message; nothing moves.'}</p></div><span class="sy-keyrow__b"><button class="bx-btn bx-btn--${linked() ? 'quiet' : 'ember'} bx-btn--sm" type="button" data-linkacct ${key && !linked() ? '' : 'disabled'} ${key ? '' : 'title="Unlock first"'}>${linked() ? 'Linked' : window.BA && window.BA.session && window.BA.session() ? 'Link' : 'Sign in and link'}</button></span></div>
        <div class="sy-keyrow"><span class="sy-keyrow__ic">${IC.down}</span><div><b>Download a sealed backup</b><p>A .json file with the sealed key, the signed owner and rules, and the receipts. Restore it on any browser; it opens only with your passphrase.</p></div><button class="bx-btn bx-btn--quiet bx-btn--sm" type="button" data-backup>Download</button></div>
        <div class="sy-keyrow"><span class="sy-keyrow__ic">${IC.eye}</span><div><b>Export the private key</b><p>Shows the raw key after your passphrase, so you can import the synth into another wallet. Anyone who sees it controls the funds.</p></div><button class="bx-btn bx-btn--quiet bx-btn--sm" type="button" data-export>Export key</button></div>
        <div class="sy-keyrow is-danger"><span class="sy-keyrow__ic">${I.trash}</span><div><b>Delete this synth</b><p>Removes the key, rules, log and receipts from this browser. Without a backup or the exported key, its funds are gone for good.</p></div><button class="bx-btn bx-btn--danger bx-btn--sm" type="button" data-delete>Delete</button></div>
      </div>`;
  }
  function paintLive() { // small parts that change with balances, without rebuilding forms
    if (!el || !rec) return;
    const b = $('[data-live="bal"]', el); if (b) b.textContent = S.bal == null ? '…' : fmt(S.bal) + ' ETH';
    const o = $('[data-live="ownbal"]', el); if (o && W.addr) o.innerHTML = `From <b class="mono">${esc(short(W.addr))}</b>${S.ownBal && S.ownBal.a === W.addr && S.ownBal.v != null ? ` · holds <b class="mono">${fmt(S.ownBal.v)}</b> ETH on Robinhood Chain` : ''}`;
  }
  async function ownBal() { const a = W.addr; if (!a) return; S.ownBal = { a, v: S.ownBal && S.ownBal.a === a ? S.ownBal.v : null, t: Date.now() }; try { const v = await SK.balance(a); if (a === W.addr) { S.ownBal = { a, v, t: Date.now() }; paintLive(); } } catch (e) {} }
  function showErr(k, msg) { S.err[k] = msg || ''; const e = el && $(`[data-err="${k}"]`, el); if (!e) { if (msg) X.toast(msg, 'warn'); return; } e.hidden = !msg; e.textContent = msg || ''; }
  const errP = (k) => `<p class="bx-err" data-err="${k}" role="alert" ${S.err[k] ? '' : 'hidden'}>${esc(S.err[k] || '')}</p>`;

  /* ---------- log + receipts panels ---------- */
  const TAG = { fund: 'FUND', send: 'SEND', withdraw: 'WITHDRAW', rules: 'RULES', create: 'BORN', unlock: 'UNLOCK', lock: 'LOCK', refuse: 'REFUSED', export: 'EXPORT', restore: 'RESTORE', receipt: 'SIGNED', xray: 'X-RAY', profile: 'PUBLIC', unpublish: 'PRIVATE', auto: 'AUTOPILOT', autorules: 'AUTO RULES', burn: 'BURN', link: 'LINKED' };
  function paintLog() {
    const b = el && $('[data-log]', el); if (!b || !rec) return;
    const L = logs().slice(0, 60);
    const t = (ms) => { const d = new Date(ms), p = (n) => String(n).padStart(2, '0'); return `${p(d.getUTCMonth() + 1)}-${p(d.getUTCDate())} ${p(d.getUTCHours())}:${p(d.getUTCMinutes())}`; };
    b.innerHTML = `<div class="sy-term__h"><span class="sy-lbl">Activity log</span><span class="sy-sub">${L.length ? L.length + (L.length === 1 ? ' line · ' : ' lines · ') : ''}stored in this browser · UTC</span></div>
      ${L.length ? `<ol class="sy-log">${L.map((e) => `<li class="is-${esc(e.status)}"><time>${t(e.at)}</time><b class="sy-tag sy-tag--${esc(e.kind)}">${esc(TAG[e.kind] || String(e.kind).toUpperCase())}</b><span>${esc(e.text)}</span>${e.tx ? `<a href="${X.txUrl(e.tx)}" target="_blank" rel="noopener" aria-label="Transaction on the explorer">tx ${I.ext}</a>` : '<em></em>'}${e.status === 'pending' ? '<i class="sy-st">pending</i>' : e.status === 'failed' ? '<i class="sy-st sy-st--bad">failed</i>' : e.status === 'ok' && e.tx ? '<i class="sy-st sy-st--ok">ok</i>' : '<i></i>'}</li>`).join('')}</ol>`
        : `<p class="sy-log0"><span>&gt;</span> waiting for the first action<i class="sy-cursor" aria-hidden="true"></i></p>`}`;
  }
  const rcSummary = (r) => {
    const d = r.data || {};
    switch (r.kind) {
      case 'create': return `Born · owner ${short(d.owner || '')}`;
      case 'fund': return `${d.amount || '?'} ETH in${d.from ? ' from ' + short(d.from) : ''}`;
      case 'send': return `${d.amount || '?'} ETH → ${short(d.to || '')}`;
      case 'withdraw': return `${d.amount || '?'} ETH → owner ${short(d.to || '')}`;
      case 'rules': return `Rules: ${d.per ? '≤ ' + d.per + ' ETH/action' : 'no per-action cap'}, ${d.daily ? d.daily + ' ETH/24 h' : 'no daily cap'}${d.allowOn ? ', allow-list ' + (d.allow || []).length : ''}`;
      case 'xray': return `X-ray of ${short(d.ca || '')}${d.summary ? ': ' + String(d.summary).slice(0, 80) : ''}`;
      case 'profile': return `Went public as "${String(d.name || '').slice(0, 40)}"`;
      case 'unpublish': return 'Public profile removed';
      case 'auto': return `Autopilot (${d.mode || 'paper'}) ${d.action || ''} $${String(d.symbol || '?').slice(0, 16)}${d.pnlPct != null ? ' · ' + (d.pnlPct >= 0 ? '+' : '') + d.pnlPct + '%' : ''}${d.why ? ' · ' + String(d.why).slice(0, 60) : ''}`;
      case 'autorules': return `Autopilot rules (${d.mode || 'paper'}): ${d.buy || '?'} ETH a buy, TP +${d.tp}%, SL −${d.sl}%`;
      default: return typeof d === 'object' && d ? Object.keys(d).slice(0, 3).map((k) => k + ' ' + String(typeof d[k] === 'object' ? '…' : d[k]).slice(0, 24)).join(', ') : String(d).slice(0, 60);
    }
  };
  function paintRc() {
    const b = el && $('[data-rc]', el); if (!b || !rec) return;
    const L = receipts().slice(0, 40), q = queued();
    b.innerHTML = `<div class="sy-term__h"><span class="sy-lbl">Receipts</span><a class="sy-sub" href="/verify">Check one at /verify ${I.ext}</a></div>
      ${q.length ? `<p class="sy-note sy-note--slim">${I.lock}<span>${q.length} event${q.length > 1 ? 's' : ''} will be signed when you unlock.</span></p>` : ''}
      ${L.length ? `<ul class="sy-rlist">${L.map((r) => `<li><b class="sy-tag sy-tag--${esc(r.kind)}">${esc(TAG[r.kind] || r.kind.toUpperCase())}</b><span class="sy-rlist__t"><span>${esc(rcSummary(r))}</span><small class="mono">${esc(X.utc(r.at))} · sig ${esc(r.sig.slice(0, 10))}…</small></span><span class="sy-rlist__a"><button class="bx-ib" type="button" data-rcopy="${esc(r.sig)}" aria-label="Copy receipt">${I.copy}</button><a class="bx-ib" href="${esc(link(r))}" target="_blank" rel="noopener" aria-label="Open in /verify">${I.shield}</a></span></li>`).join('')}</ul>`
        : X.empty({ icon: IC.receipt, title: 'No receipts yet', text: 'Each fund, send, withdrawal, rule change and X-ray gets one, signed by your agent.' })}`;
  }
  const link = (r) => '/verify#r=' + SK.packReceipt(r);

  /* ================= flows ================= */
  async function doFund() {
    showErr('fund', '');
    if (!W.addr || !W.provider) { if (window.BA) window.BA.openConnect(); return; }
    S.track = null;
    const v = SK.parseEth(S.form.fund);
    if (v == null) return showErr('fund', 'Type an amount like 0.01 (a dot for decimals, at most 18 decimals).');
    if (v === 0n) return showErr('fund', 'The amount must be above 0.');
    S.busy = 'fund'; paintTab();
    const from = W.addr;
    S.track = { k: 'fund', steps: [{ t: 'Robinhood Chain', d: 'Your wallet switches to chain 4663', st: 'run' }, { t: 'Confirm in your wallet', d: `${exact(v)} ETH to your synth` }, { t: 'On-chain', d: 'Waiting for the block' }] };
    const step = (i, st, d, h) => { const s = S.track.steps[i]; s.st = st; if (d != null) s.d = d; if (h) s.h = h; paintTab(); };
    let id = null;
    S.flows++;
    try {
      if (!(await W.switchChain())) throw new Error('Your wallet did not switch to Robinhood Chain. Open it, pick Robinhood Chain (4663), and try again.');
      step(0, 'ok', 'Your wallet is on Robinhood Chain');
      const have = await SK.balance(from);
      S.ownBal = { a: from, v: have, t: Date.now() };
      if (v >= have) throw new Error(`Your wallet holds ${fmt(have)} ETH on Robinhood Chain. Keep a little for gas: fund less than that.`);
      step(1, 'run');
      const h = await W.send({ to: rec.addr, value: v });
      step(1, 'ok', 'Sent from your wallet', h); step(2, 'run');
      id = addLog({ kind: 'fund', status: 'pending', tx: h, wei: v.toString(), text: `Funding ${fmt(v)} ETH from ${short(from)}` });
      const rc = await SK.waitReceipt(h, { timeout: 180000 });
      if (rc.status !== '0x1') { updLog(id, { status: 'failed', text: `Funding of ${fmt(v)} ETH failed on-chain` }); throw new Error('The funding transaction failed on-chain. Only gas was spent.'); }
      updLog(id, { status: 'ok', text: `Funded ${fmt(v)} ETH from ${short(from)}` });
      step(2, 'ok', 'In block ' + Number(rc.blockNumber).toLocaleString('en-US'));
      receiptFor('fund', { from: SK.checksum(from), amount: exact(v), tx: h });
      S.form.fund = '';
      X.toast(`Your synth received ${fmt(v)} ETH.`);
    } catch (e) {
      const m = X.errText(e); const run = S.track.steps.find((s) => s.st === 'run'); if (run) { run.st = 'bad'; run.d = 'Stopped here'; }
      showErr('fund', m);
    } finally { S.flows--; S.busy = ''; await settle(); paintTab(); }
  }

  function checkTo(to) {
    to = String(to || '').trim();
    if (!to) return 'Type the address to send to.';
    if (!SK.isAddr(to)) return 'That is not a full address: 0x followed by 40 letters and digits.';
    if (!SK.validChecksum(to)) return 'This address has a typo: its capital letters do not match its checksum. Copy it again from the source.';
    if (ZERO.test(to)) return 'The zero address burns whatever you send. Pick a real address.';
    if (SK.sameAddr(to, rec.addr)) return 'That is your agent\'s own address.';
    return null;
  }
  async function reviewSend() {
    showErr('send', ''); S.track = null;
    if (!needKey(reviewSend)) return;
    const to = S.form.to.trim(), v = SK.parseEth(S.form.amt);
    const bad = checkTo(to); if (bad) return showErr('send', bad);
    if (v == null) return showErr('send', 'Type an amount like 0.005 (a dot for decimals, at most 18 decimals).');
    if (v === 0n) return showErr('send', 'The amount must be above 0.');
    if (!rulesOk()) return showErr('send', 'Sends are blocked: the stored rules are not signed by your agent. Open Rules and save them again.');
    const no = SK.checkSpend(rules(), { to, value: v, spent24: spent24(), owner: owner() });
    if (no) { addLog({ kind: 'refuse', text: `Refused ${fmt(v)} ETH to ${short(to)}: ${no.code === 'PER_CAP' ? 'per-action cap' : no.code === 'DAILY_CAP' ? 'daily cap' : 'not on the allow-list'}` }); say('I did not send it. ' + no.text); return showErr('send', no.text); }
    S.busy = 'send'; paintTab();
    let p, bal;
    try { [bal, p] = await Promise.all([SK.balance(rec.addr), SK.prepare({ from: rec.addr, to, value: v })]); }
    catch (e) { S.busy = ''; paintTab(); return showErr('send', /insufficient funds/i.test(e.message) ? `The synth does not hold ${fmt(v)} ETH plus gas.` + (S.bal != null ? ` It holds ${fmt(S.bal)} ETH.` : '') : 'Could not prepare the send: ' + SK.explain(e)); }
    S.busy = ''; S.bal = bal; paintTab(); paintStats();
    if (v + p.cost.max > bal) { const mx = bal > p.cost.max ? bal - p.cost.max : 0n; return showErr('send', `Not enough ETH: ${fmt(v)} plus up to ${fmt(p.cost.max, 9)} for gas is more than the ${fmt(bal)} ETH the synth holds.${mx > 0n ? ' The most you can send now is ' + fmt(mx) + ' ETH.' : ''}`); }
    const R = rules(), sp = spent24();
    const ok = await X.confirmBox({ title: `Send ${fmt(v)} ETH?`, ok: 'Sign and send', html: reviewHtml(p, [['To', `<span class="mono sy-break">${esc(SK.checksum(to))}</span>`], ['Amount', `<b class="mono">${esc(exact(v))} ETH</b>${ethUsd(v) ? ' <small>≈ ' + ethUsd(v) + '</small>' : ''}`]], R.daily ? `Within your rules: ${fmt(sp + v)} of ${esc(R.daily)} ETH used in 24 h after this.` : 'Within your rules.') });
    if (!ok) return;
    await exec(p, 'send');
  }
  function reviewHtml(p, rows, rulesNote) {
    const fee = p.cost.likely, mx = p.cost.max;
    return `<dl class="bx-fees sy-review">${rows.map(([k, v]) => `<div><dt>${k}</dt><dd>${v}</dd></div>`).join('')}
      <div><dt>Network fee</dt><dd class="mono">≈ ${esc(fmt(fee, 10))} ETH${ethUsd(fee) ? ' <small>' + ethUsd(fee) + '</small>' : ''}<small> · at most ${esc(fmt(mx, 10))}</small></dd></div>
      <div><dt>Gas</dt><dd class="mono">${esc(p.est.toString())} est. · limit ${esc(p.tx.gas.toString())} · ${esc(X.num(Number(p.baseFee) / 1e9, 4))} gwei</dd></div>
      <div><dt>Nonce</dt><dd class="mono">#${esc(p.tx.nonce.toString())} · chain 4663</dd></div></dl>
      ${rulesNote ? `<p class="bx-okline">${I.check}<span>${rulesNote}</span></p>` : ''}
      <p class="bx-fine">${I.lock}<span>Your synth signs this in this browser and sends it to Robinhood Chain. A sent transaction cannot be undone.</span></p>`;
  }
  async function exec(p, kind) {
    const tab = kind;
    S.track = { k: tab, steps: [{ t: 'Sign in this browser', d: 'With the agent\'s own key', st: 'run' }, { t: 'Send to Robinhood Chain', d: 'eth_sendRawTransaction' }, { t: 'On-chain', d: 'Waiting for the block' }] };
    const step = (i, st, d, h) => { const s = S.track.steps[i]; s.st = st; if (d != null) s.d = d; if (h) s.h = h; if (S.tab === tab) paintTab(); };
    S.busy = kind; S.flows++; paintTab();
    let id = null;
    const to = p.tx.to, v = p.tx.value;
    try {
      if (!key) throw new Error('Your agent locked itself before signing. Unlock and try again.');
      if (kind === 'send') { const no = SK.checkSpend(rules(), { to, value: v, spent24: spent24(), owner: owner() }); if (no) throw new Error(no.text); }
      const s = SK.signTx(key, p.tx); touch();
      step(0, 'ok', 'Signed by ' + short(s.from)); step(1, 'run');
      let h;
      try { h = await SK.sendRaw(s.raw); }
      catch (e) { addLog({ kind, status: 'failed', wei: '0', text: `Not sent (${fmt(v)} ETH to ${short(to)}): ${SK.explain(e)}` }); throw new Error(SK.explain(e)); }
      step(1, 'ok', 'Accepted by the node', h); step(2, 'run');
      id = addLog({ kind, status: 'pending', tx: h, wei: v.toString(), to, text: `${kind === 'withdraw' ? 'Withdrawing' : 'Sending'} ${fmt(v)} ETH to ${kind === 'withdraw' ? 'owner ' : ''}${short(to)}` });
      receiptFor(kind, { to, amount: exact(v), tx: h, nonce: Number(p.tx.nonce) });
      const rc = await SK.waitReceipt(h, { timeout: 180000 });
      if (rc.status !== '0x1') { updLog(id, { status: 'failed', text: `${kind === 'withdraw' ? 'Withdrawal' : 'Send'} of ${fmt(v)} ETH failed on-chain` }); throw new Error('The transaction failed on-chain. Only gas was spent.'); }
      updLog(id, { status: 'ok', text: `${kind === 'withdraw' ? 'Withdrew' : 'Sent'} ${fmt(v)} ETH to ${kind === 'withdraw' ? 'owner ' : ''}${short(to)}` });
      step(2, 'ok', 'In block ' + Number(rc.blockNumber).toLocaleString('en-US'));
      if (kind === 'send') { S.form.amt = ''; }
      X.toast(kind === 'withdraw' ? `Withdrew ${fmt(v)} ETH to your owner wallet.` : `Sent ${fmt(v)} ETH.`);
      say(kind === 'withdraw' ? `Done. ${fmt(v)} ETH is back with my owner.` : `Sent ${fmt(v)} ETH.`);
    } catch (e) {
      const m = e && e.message ? e.message : String(e); const run = S.track.steps.find((x) => x.st === 'run'); if (run) { run.st = 'bad'; run.d = 'Stopped here'; }
      showErr(kind, m);
    } finally { S.flows--; S.busy = ''; await settle(); if (S.tab === tab) paintTab(); }
  }
  async function reviewWithdraw() {
    showErr('withdraw', ''); S.track = null;
    if (!needKey(reviewWithdraw)) return;
    const ow = owner(); if (!ow) return showErr('withdraw', 'Blocked: the owner record is not signed by this agent.');
    S.busy = 'withdraw'; paintTab();
    let bal, p;
    try { bal = await SK.balance(rec.addr); S.bal = bal; if (bal === 0n) throw Object.assign(new Error('Nothing to withdraw: the agent holds 0 ETH.'), { plain: true }); p = await SK.prepare({ from: rec.addr, to: ow, value: 0n, gasBuffer: 120 }); }
    catch (e) { S.busy = ''; paintTab(); return showErr('withdraw', e.plain ? e.message : 'Could not prepare the withdrawal: ' + SK.explain(e)); }
    S.busy = ''; paintTab(); paintStats();
    const v = bal - p.cost.max;
    if (v <= 0n) return showErr('withdraw', `The synth holds ${fmt(bal, 10)} ETH, less than the up to ${fmt(p.cost.max, 10)} ETH this transfer may need for gas.`);
    p.tx.value = v;
    const ok = await X.confirmBox({ title: `Withdraw ${fmt(v)} ETH to the owner?`, ok: 'Sign and withdraw', html: reviewHtml(p, [['To (owner)', `<span class="mono sy-break">${esc(ow)}</span>`], ['Amount', `<b class="mono">${esc(exact(v))} ETH</b>${ethUsd(v) ? ' <small>≈ ' + ethUsd(v) + '</small>' : ''}`], ['Stays behind', `<span class="mono">≈ ${esc(fmt(p.cost.max - p.cost.likely, 10))} ETH</span> <small>unused gas reserve</small>`]], 'Caps do not apply: this can only pay the owner.') });
    if (!ok) return;
    await exec(p, 'withdraw');
  }
  function saveRules() {
    showErr('rules', '');
    if (!needKey()) return;
    const v = (k) => { const n = $(`[data-r="${k}"]`, el); return n ? (n.type === 'checkbox' ? n.checked : n.value.trim()) : ''; };
    const daily = v('daily'), per = v('per'), allowOn = v('allowOn');
    for (const [k, val, lbl] of [['daily', daily, 'Daily cap'], ['per', per, 'Per-action cap']]) {
      if (val === '') continue; const w = SK.parseEth(val);
      if (w == null) return showErr('rules', `${lbl}: type an ETH amount like 0.05, or leave it empty for no cap.`);
      if (w === 0n) return showErr('rules', `${lbl}: 0 would block every send. Leave it empty for no cap, or type an amount above 0.`);
      void k;
    }
    const lines = String(v('allow')).split(/[\s,;]+/).filter(Boolean), allow = [];
    for (let i = 0; i < lines.length; i++) {
      const a = lines[i];
      if (!SK.isAddr(a)) return showErr('rules', `Allow-list entry ${i + 1} is not an address: "${a.slice(0, 20)}${a.length > 20 ? '…' : ''}".`);
      if (!SK.validChecksum(a)) return showErr('rules', `Allow-list entry ${i + 1} has a typo: its capital letters do not match its checksum.`);
      if (SK.sameAddr(a, rec.addr)) return showErr('rules', `Allow-list entry ${i + 1} is the synth itself.`);
      allow.push(a);
    }
    if (allow.length > 50) return showErr('rules', 'The allow-list holds at most 50 addresses.');
    const R = SK.normRules({ daily, per, allowOn, allow });
    const r = signRc('rules', R);
    rec.rules = r; save(); vcache.clear();
    addLog({ kind: 'rules', text: `Rules signed: ${R.per ? '≤ ' + R.per + ' ETH/action' : 'no per-action cap'}, ${R.daily ? R.daily + ' ETH/24 h' : 'no daily cap'}, ${R.allowOn ? 'allow-list ' + R.allow.length + ' + owner' : 'any recipient'}` });
    X.toast('Rules saved and signed by your agent.');
    paintTab(); paintStats();
  }

  /* ---------- modals: create, unlock, export, delete ---------- */
  const BLOCK = ['password', 'passphrase', '1234567890', 'qwertyuiop', 'kinotape', 'iloveyou'];
  function strength(p) {
    if (!p) return { score: 0, label: '' };
    let pool = 0; if (/[a-z]/.test(p)) pool += 26; if (/[A-Z]/.test(p)) pool += 26; if (/\d/.test(p)) pool += 10; if (/[^A-Za-z0-9]/.test(p)) pool += 33;
    let bits = Math.min(p.length, new Set(p).size * 1.6) * Math.log2(Math.max(pool, 2));
    if (BLOCK.some((w) => p.toLowerCase().includes(w))) bits = Math.min(bits, 30);
    const score = bits < 40 ? 1 : bits < 55 ? 2 : bits < 75 ? 3 : 4;
    return { score, bits, label: ['', 'Weak', 'Fair', 'Good', 'Strong'][score] };
  }
  const NAME_RE = /^[\p{L}\p{N}][\p{L}\p{N} ._-]{0,23}$/u;
  function openCreate() {
    if (rec) return;
    if (!W.addr) { X.toast('Connect a wallet first: it becomes your agent\'s owner.'); if (window.BA) window.BA.openConnect(); return; }
    const d = { k: SK.newKey(), step: 1, name: '', busy: false };
    const m = X.modal('sy-create', '<div class="sy-m" data-cm></div>', { sticky: true, wide: true, onClose: () => { d.k = null; } });
    const box = $('[data-cm]', m);
    const draw = () => {
      if (d.step === 1) {
        const a = SK.address(d.k);
        box.innerHTML = `<span class="sy-lbl">Step 1 of 3 · Meet your synth</span><h2 class="sy-mh">A fresh address, a face of its own</h2>
          <div class="sy-meetrow"><div class="sy-av sy-av--md"><canvas data-cf width="24" height="24" role="img" aria-label="Your agent's face"></canvas><span class="sy-av__scan" aria-hidden="true"></span></div>
            <div><span class="sy-k">Address on Robinhood Chain</span><p class="mono sy-break sy-mono">${esc(a)}</p><button class="bx-btn bx-btn--quiet bx-btn--xs" type="button" data-reroll>${I.dice}<span>Another one</span></button></div></div>
          <label class="bx-lbl" for="sy-name">Name</label><input class="bx-in" id="sy-name" maxlength="24" autocomplete="off" spellcheck="false" placeholder="e.g. Vesper" value="${esc(d.name)}" autofocus>
          <p class="sy-sub">Owner: <b class="mono">${esc(SK.checksum(W.addr))}</b> (your connected wallet). The synth signs this at birth; Withdraw all can only pay this address.</p>
          <p class="bx-err" data-e hidden></p>
          <div class="bx-modal__act"><button class="bx-btn bx-btn--quiet" type="button" data-close>Cancel</button><button class="bx-btn bx-btn--ember" type="button" data-next>Next</button></div>`;
        SK.drawFace($('[data-cf]', box), a, { awake: true });
        $('[data-reroll]', box).onclick = () => { d.name = $('#sy-name', box).value; d.k = SK.newKey(); draw(); };
        $('[data-next]', box).onclick = () => {
          const n = $('#sy-name', box).value.trim();
          if (!NAME_RE.test(n)) { const e = $('[data-e]', box); e.hidden = false; e.textContent = n ? 'Use 1 to 24 letters, digits, spaces, dots, dashes or underscores, starting with a letter or digit.' : 'Give your agent a name.'; return; }
          d.name = n; d.step = 2; draw();
        };
        $('#sy-name', box).addEventListener('keydown', (e) => { if (e.key === 'Enter') $('[data-next]', box).click(); });
      } else if (d.step === 2) {
        box.innerHTML = `<span class="sy-lbl">Step 2 of 3 · Seal its key</span><h2 class="sy-mh">Pick a passphrase for ${esc(d.name)}</h2>
          <p class="sy-p">It seals the key in this browser. Kinotape never sees it and <b>cannot reset it</b>. Four or more random words work well.</p>
          <label class="bx-lbl" for="sy-p1">Passphrase</label><div class="sy-pw"><input class="bx-in" id="sy-p1" type="password" autocomplete="new-password" autofocus><button class="bx-ib" type="button" data-peek aria-label="Show passphrase">${IC.eye}</button></div>
          <div class="sy-meter" data-meter><i></i><i></i><i></i><i></i><span></span></div>
          <label class="bx-lbl" for="sy-p2">Type it again</label><input class="bx-in" id="sy-p2" type="password" autocomplete="new-password">
          <div class="sy-warnbox">${I.alert}<div><b>Read this before you fund it</b>
            <label class="sy-check"><input type="checkbox" data-ack><span>If I lose this passphrase, the synth's funds are gone. Nobody, Kinotape included, can open the key without it.</span></label>
            <label class="sy-check"><input type="checkbox" data-ack><span>The synth lives in this browser only. I will download a backup or export the key before I fund it.</span></label></div></div>
          <p class="bx-err" data-e hidden></p>
          <div class="bx-modal__act"><button class="bx-btn bx-btn--quiet" type="button" data-back>Back</button><button class="bx-btn bx-btn--ember" type="button" data-seal disabled>Seal and create</button></div>`;
        const p1 = $('#sy-p1', box), p2 = $('#sy-p2', box), btn = $('[data-seal]', box), err = $('[data-e]', box);
        const check = () => {
          const s = strength(p1.value), mt = $('[data-meter]', box);
          mt.dataset.s = s.score; $('span', mt).textContent = p1.value ? s.label + (p1.value.length < 10 ? ' · at least 10 characters' : '') : 'At least 10 characters';
          const acks = $$('[data-ack]', box).every((c) => c.checked);
          btn.disabled = !(p1.value.length >= 10 && s.score >= 2 && p1.value === p2.value && acks);
          err.hidden = !(p2.value && p1.value !== p2.value && p2.value.length >= p1.value.length); err.textContent = 'The two passphrases do not match.';
        };
        [p1, p2].forEach((i) => i.addEventListener('input', check)); $$('[data-ack]', box).forEach((c) => c.addEventListener('change', check)); check();
        $('[data-peek]', box).onclick = () => { const t = p1.type === 'password' ? 'text' : 'password'; p1.type = t; p2.type = t; };
        $('[data-back]', box).onclick = () => { d.step = 1; draw(); };
        btn.onclick = async () => {
          if (btn.disabled || d.busy) return; d.busy = true;
          btn.disabled = true; btn.innerHTML = `<span class="bx-spin"></span><span>Sealing · ${X.num(SK.ITER)} rounds…</span>`;
          try { await create(d.k, d.name, p1.value); p1.value = ''; p2.value = ''; d.step = 3; d.busy = false; draw(); }
          catch (e) { d.busy = false; err.hidden = false; err.textContent = 'Could not create the agent: ' + (e && e.message); btn.disabled = false; btn.textContent = 'Seal and create'; }
        };
      } else {
        box.innerHTML = `<span class="sy-lbl">Step 3 of 3 · Back it up now</span><h2 class="sy-mh">${esc(d.name)} is awake.</h2>
          <p class="sy-p">Before you send it any ETH, keep a copy somewhere safe. Without one, clearing this browser's data deletes the synth.</p>
          <div class="sy-keyrows">
            <div class="sy-keyrow"><span class="sy-keyrow__ic">${IC.down}</span><div><b>Sealed backup file</b><p>Opens only with your passphrase. Restore it here on any browser.</p></div><button class="bx-btn bx-btn--ember bx-btn--sm" type="button" data-bk>Download</button></div>
            <div class="sy-keyrow"><span class="sy-keyrow__ic">${IC.eye}</span><div><b>Private key</b><p>For importing the synth into another wallet. Write it down offline; never paste it into a site or chat.</p></div><button class="bx-btn bx-btn--quiet bx-btn--sm" type="button" data-show>Show key</button></div>
          </div>
          <div class="sy-keyout" data-ko hidden></div>
          <div class="bx-modal__act"><button class="bx-btn bx-btn--ember" type="button" data-done>Open my synth</button></div>`;
        $('[data-bk]', box).onclick = () => { download(); $('[data-bk]', box).textContent = 'Downloaded'; };
        $('[data-show]', box).onclick = () => { if (!key) return; showKey($('[data-ko]', box), SK.hex(key)); };
        $('[data-done]', box).onclick = () => { X.close(m); };
      }
    };
    draw();
  }
  async function create(k, nm, pass) {
    const kb = SK.bytes(k), addr = SK.address(kb), ow = SK.checksum(W.addr);
    const box = await SK.encrypt(kb, pass);
    const birth = SK.makeReceipt(kb, 'create', { name: nm, owner: ow });
    const rl = SK.makeReceipt(kb, 'rules', SK.normRules({}));
    rec = { v: 1, kind: 'kinotape-synth', name: nm, addr, created: birth.at, box, birth, rules: rl, seenBal: null };
    if (!X.store.set(RK, rec)) { rec = null; throw new Error('This browser blocked storage (private mode?). Nothing was saved.'); }
    X.store.set(CK(addr), [rl, birth]); X.store.set(LK(addr), []);
    key = new Uint8Array(kb); touch(); startIdle();
    addLog({ kind: 'create', text: `Born as ${nm} · owner ${short(ow)} · key sealed in this browser` });
    S.tab = 'key'; mode = null; S.bal = null; S.track = null; vcache.clear();
    paintAll(); emit(); refresh(); startPoll(); blink();
  }
  function showKey(box, hx) {
    box.hidden = false;
    box.innerHTML = `<p class="sy-warn">${I.alert}<span>Anyone with this key controls the synth's funds. Kinotape will never ask you for it.</span></p>
      <div class="sy-keyval is-blur" data-kv><code class="mono sy-break">${esc(hx)}</code></div>
      <div class="sy-row"><button class="bx-btn bx-btn--quiet bx-btn--sm" type="button" data-rev>${IC.eye}<span>Reveal</span></button><button class="bx-btn bx-btn--quiet bx-btn--sm" type="button" data-kc>${I.copy}<span>Copy</span></button></div>`;
    $('[data-rev]', box).onclick = () => { const v = $('[data-kv]', box); v.classList.toggle('is-blur'); $('[data-rev] span', box).textContent = v.classList.contains('is-blur') ? 'Reveal' : 'Hide'; };
    $('[data-kc]', box).onclick = async () => { const ok = await X.copy(hx); X.toast(ok ? 'Key copied. Clear your clipboard after you paste it.' : 'Copy failed: reveal it and copy by hand.'); };
  }
  function openUnlock(then) {
    if (!rec) return;
    const m = X.modal('sy-unlock', `<div class="sy-m"><div class="sy-meetrow sy-meetrow--sm"><div class="sy-av sy-av--sm"><canvas data-uf width="24" height="24" aria-hidden="true"></canvas></div><div><span class="sy-lbl">Unlock</span><h2 class="sy-mh">${esc(name())}</h2><p class="mono sy-sub">${esc(short(rec.addr))}</p></div></div>
      <label class="bx-lbl" for="sy-up">Passphrase</label><input class="bx-in" id="sy-up" type="password" autocomplete="current-password" autofocus>
      <p class="bx-err" data-e hidden></p>
      <p class="bx-fine">${I.clock}<span>The key stays in this tab's memory until you lock it, reload, or leave it 15 minutes without activity.</span></p>
      <div class="bx-modal__act"><button class="bx-btn bx-btn--quiet" type="button" data-close>Cancel</button><button class="bx-btn bx-btn--ember" type="button" data-go>${IC.unlock}<span>Unlock</span></button></div></div>`, { focus: '#sy-up' });
    SK.drawFace($('[data-uf]', m), rec.addr, {});
    const inp = $('#sy-up', m), go = $('[data-go]', m), err = $('[data-e]', m);
    const run = async () => {
      if (go.disabled) return;
      if (!inp.value) { err.hidden = false; err.textContent = 'Type your passphrase.'; return; }
      go.disabled = true; go.innerHTML = '<span class="bx-spin"></span><span>Opening the seal…</span>'; err.hidden = true;
      try { await unlock(inp.value); inp.value = ''; X.close(m); X.toast(`${name()} is awake.`); if (typeof then === 'function') then(); }
      catch (e) { err.hidden = false; err.textContent = e.message; go.disabled = false; go.innerHTML = `${IC.unlock}<span>Unlock</span>`; inp.select(); }
    };
    go.onclick = run; inp.addEventListener('keydown', (e) => { if (e.key === 'Enter') run(); });
  }
  function openExport() {
    let kb = null;
    const m = X.modal('sy-export', `<div class="sy-m"><span class="sy-lbl">Export key</span><h2 class="sy-mh">Show the private key of ${esc(name())}</h2>
      <p class="sy-p">Type the passphrase again, even if the synth is unlocked. The key is shown only on this screen.</p>
      <div data-ask><label class="bx-lbl" for="sy-ep">Passphrase</label><input class="bx-in" id="sy-ep" type="password" autocomplete="current-password" autofocus><p class="bx-err" data-e hidden></p>
      <div class="bx-modal__act"><button class="bx-btn bx-btn--quiet" type="button" data-close>Cancel</button><button class="bx-btn bx-btn--ember" type="button" data-go>Show key</button></div></div>
      <div class="sy-keyout" data-ko hidden></div></div>`, { focus: '#sy-ep', onClose: () => { if (kb) kb.fill(0); kb = null; const o = $('[data-ko]', m); if (o) o.innerHTML = ''; } });
    const inp = $('#sy-ep', m), go = $('[data-go]', m), err = $('[data-e]', m);
    const run = async () => {
      if (go.disabled) return;
      go.disabled = true; go.textContent = 'Opening…'; err.hidden = true;
      try {
        kb = await SK.decrypt(rec.box, inp.value); inp.value = '';
        $('[data-ask]', m).hidden = true; showKey($('[data-ko]', m), SK.hex(kb));
        const k2 = $('[data-ko]', m); k2.insertAdjacentHTML('beforeend', '<div class="bx-modal__act"><button class="bx-btn bx-btn--ember" type="button" data-close>Done, hide it</button></div>');
        addLog({ kind: 'export', text: 'Private key shown on this screen (export)' });
      } catch (e) { err.hidden = false; err.textContent = e.message; go.disabled = false; go.textContent = 'Show key'; }
    };
    go.onclick = run; inp.addEventListener('keydown', (e) => { if (e.key === 'Enter') run(); });
  }
  function openDelete() {
    const held = S.bal != null && S.bal > 0n;
    const m = X.modal('sy-delete', `<div class="sy-m"><span class="sy-lbl sy-bad">Delete synth</span><h2 class="sy-mh">Delete ${esc(name())} from this browser?</h2>
      ${held ? `<div class="sy-warnbox is-bad">${I.alert}<div><b>It still holds ${esc(fmt(S.bal))} ETH.</b><p>Withdraw it to the owner first, or keep the exported key or a backup. Otherwise those funds are gone for good.</p></div></div>` : `<p class="sy-p">Its key, rules, log and receipts are removed from this browser. Keep a backup if you may want it back.</p>`}
      <label class="bx-lbl" for="sy-del">Type DELETE to confirm</label><input class="bx-in mono" id="sy-del" autocomplete="off" spellcheck="false" autofocus>
      <div class="bx-modal__act">${held ? '<button class="bx-btn bx-btn--quiet" type="button" data-wd>Withdraw first</button>' : '<button class="bx-btn bx-btn--quiet" type="button" data-close>Cancel</button>'}<button class="bx-btn bx-btn--danger" type="button" data-go disabled>Delete forever</button></div></div>`, { focus: '#sy-del' });
    const inp = $('#sy-del', m), go = $('[data-go]', m);
    inp.addEventListener('input', () => { go.disabled = inp.value.trim() !== 'DELETE'; });
    const wd = $('[data-wd]', m); if (wd) wd.onclick = () => { X.close(m); S.tab = 'withdraw'; X.store.set('kinotape:agent:tab', S.tab); paintTab(); };
    go.onclick = () => {
      if (inp.value.trim() !== 'DELETE') return;
      const a = rec.addr; lock('quiet');
      [RK, LK(a), CK(a), QK(a)].forEach((k) => X.store.del(k));
      rec = null; S.bal = null; S.tok = null; S.track = null; mode = null; vcache.clear();
      stopPoll(); X.close(m); paintAll(); emit(); X.toast('The agent was deleted from this browser.');
    };
  }
  function download() {
    if (!rec) return;
    const j = { kinotape: 'synth-backup', v: 1, saved: new Date().toISOString(), note: 'Sealed with your passphrase (PBKDF2-SHA256 + AES-256-GCM). Restore at kinotape.xyz/app#synth. The file alone cannot open the key.', record: { ...rec, seenBal: undefined }, receipts: receipts() };
    const url = URL.createObjectURL(new Blob([JSON.stringify(j, null, 2)], { type: 'application/json' }));
    const a = document.createElement('a'); a.href = url; a.download = `synth-${name().replace(/[^\w.-]+/g, '-').toLowerCase()}-${rec.addr.slice(2, 8).toLowerCase()}.json`;
    document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(url), 4000);
    X.toast('Sealed backup downloaded. Keep it with your passphrase in mind, not next to it.');
  }
  async function restore(file) {
    if (rec) return X.toast('An agent already lives in this browser. Delete it first.', 'warn');
    try {
      if (!file) return;
      if (file.size > 3e6) throw new Error('This file is too big to be an agent backup.');
      let j; try { j = JSON.parse(await file.text()); } catch (e) { throw new Error('This file is not JSON, so it is not an agent backup.'); }
      if (!j || j.kinotape !== 'synth-backup' || j.v !== 1 || !j.record) throw new Error('This is not a Kinotape agent backup.');
      const r = j.record;
      if (r.v !== 1 || !SK.isAddr(r.addr) || !r.box || !SK.sameAddr(r.box.addr, r.addr)) throw new Error('The backup is damaged: its sealed key does not match its address.');
      const bv = SK.verifyReceipt(r.birth || {});
      if (!bv.ok || r.birth.kind !== 'create' || !SK.sameAddr(r.birth.synth, r.addr)) throw new Error('The backup is damaged: the owner record is not signed by this agent.');
      rec = { ...r, seenBal: null }; save();
      const good = (Array.isArray(j.receipts) ? j.receipts : []).filter((x) => x && SK.sameAddr(x.synth, r.addr) && SK.verifyReceipt(x).ok).slice(0, MAXLOG);
      X.store.set(CK(r.addr), good); if (!X.store.get(LK(r.addr))) X.store.set(LK(r.addr), []);
      mode = null; vcache.clear(); addLog({ kind: 'restore', text: `Restored from a backup file · ${good.length} receipts` });
      paintAll(); emit(); refresh(); startPoll(); X.toast('Restored. Unlock it with its passphrase.');
    } catch (e) { X.toast(e.message, 'warn'); }
  }

  /* ---------- wiring (delegated, once) ---------- */
  function wire(root) {
    root.addEventListener('click', (e) => {
      const t = e.target.closest('button, a'); if (!t || !root.contains(t)) return;
      const d = t.dataset;
      if ('create' in d) openCreate();
      else if ('unlock' in d) openUnlock();
      else if ('lock' in d) { lock('user'); X.toast('Locked. The key is gone from memory.'); }
      else if ('refresh' in d) refresh();
      else if (d.tabk || d.tabgo) { S.tab = d.tabk || d.tabgo; X.store.set('kinotape:agent:tab', S.tab); if (S.track && S.track.k !== S.tab) S.track = null; S.err = {}; paintTab(); }
      else if (d.fundv) { S.form.fund = d.fundv; const i = $('#sy-fund', root); if (i) i.value = d.fundv; showErr('fund', ''); }
      else if ('dofund' in d) doFund();
      else if ('dosend' in d) reviewSend();
      else if ('max' in d) maxSend();
      else if ('dowithdraw' in d) reviewWithdraw();
      else if ('saverules' in d) saveRules();
      else if ('backup' in d) download();
      else if ('export' in d) openExport();
      else if ('delete' in d) openDelete();
      else if ('publish' in d) publishProfile(t);
      else if ('unpublish' in d) unpublishProfile(t);
      else if ('linkacct' in d) doLinkAcct(t);
      else if (d.rcopy != null) { const r = receipts().find((x) => x.sig === d.rcopy); if (r) X.copy(JSON.stringify(r, null, 2)).then((ok) => X.toast(ok ? 'Receipt copied (JSON)' : 'Copy failed')); }
    });
    root.addEventListener('input', (e) => {
      const f = e.target.dataset && e.target.dataset.f; if (!f) return;
      if (f === 'fund' || f === 'amt') { let v = e.target.value.replace(',', '.').replace(/[^\d.]/g, ''); const k = v.indexOf('.'); if (k >= 0) v = v.slice(0, k + 1) + v.slice(k + 1).replace(/\./g, ''); if (v !== e.target.value) e.target.value = v; }
      S.form[f] = e.target.value; showErr(f === 'fund' ? 'fund' : 'send', '');
    });
    root.addEventListener('change', (e) => { if (e.target.matches('[data-restore]')) { restore(e.target.files && e.target.files[0]); e.target.value = ''; } });
  }
  async function maxSend() {
    showErr('send', '');
    try {
      const bal = await SK.balance(rec.addr); S.bal = bal;
      const f = await SK.fees(), reserve = 26000n * 2n * f.maxFeePerGas; // estimate ≈ 21–22k on this chain, reserved twice over
      let v = bal > reserve ? bal - reserve : 0n;
      const R = rules();
      if (R.per) { const c = SK.parseEth(R.per); if (v > c) v = c; }
      if (R.daily) { const c = SK.parseEth(R.daily), sp = spent24(), left = c > sp ? c - sp : 0n; if (v > left) v = left; }
      S.form.amt = v > 0n ? exact(v) : ''; const i = $('#sy-amt', el); if (i) i.value = S.form.amt;
      if (v === 0n) showErr('send', bal === 0n ? 'The agent holds 0 ETH.' : 'Nothing can be sent now: the rules or the gas reserve leave 0.');
      paintStats();
    } catch (e) { showErr('send', 'Could not read the balance: ' + SK.explain(e)); }
  }

  /* ---------- other tabs / wallet / storage changes ---------- */
  W && W.on && W.on(() => { if (!el || el.hidden) return; if (mode === 'empty') paintOwnerNote(); else { S.ownBal = null; paintId(); if (S.tab === 'fund') paintTab(); } });
  X.on && X.on('session', () => { if (el && !el.hidden && rec && S.tab === 'key') paintTab(); });
  addEventListener('storage', (e) => {
    if (!e.key || !e.key.startsWith('kinotape:agent')) return;
    const n = readRec();
    if (!n && rec) { lock('quiet'); rec = null; mode = null; paintAll(); emit(); return; }
    if (n && (!rec || n.addr !== rec.addr)) { lock('quiet'); rec = n; mode = null; S.bal = null; paintAll(); emit(); refresh(); return; }
    if (n) { rec = n; vcache.clear(); paintId(); paintStats(); paintLog(); paintRc(); }
  });

  /* ---------- account link + burn pass ---------- */
  // linked = this agent's address is one of the signed-in account's wallets (the session lists them)
  function linked() {
    const A = window.BA, s = A && A.session && A.session();
    if (!rec || !s) return false;
    const a = rec.addr.toLowerCase();
    return s.address === a || (s.wallets || []).some((w) => String(w).toLowerCase() === a);
  }
  // the agent signs the engine's plain-text link message with its own key (free, nothing moves): its address joins the account
  async function linkToAccount() {
    const A = window.BA;
    if (!rec) throw new Error('Make your agent first.');
    if (!key) throw Object.assign(new Error('Unlock your agent first: its key signs the link.'), { code: 'LOCKED' });
    if (!(A && A.session && A.session())) throw Object.assign(new Error('Sign in with your wallet first.'), { code: 'SIGNIN' });
    if (linked()) return { already: true };
    const a = rec.addr.toLowerCase();
    const n = await X.api('/auth/nonce', { method: 'POST', body: { address: a, purpose: 'link' } });
    if (!key) throw Object.assign(new Error('Your agent locked itself before signing.'), { code: 'LOCKED' });
    const signature = SK.signMessage(key, n.message); touch();
    const r = await X.api('/wallets/link', { method: 'POST', body: { address: a, nonce: n.nonce, signature } });
    A.remember([a, ...((r && r.wallets) || []).map((w) => w.address || w)]);
    addLog({ kind: 'link', status: 'ok', text: 'Linked to your Kinotape account (the agent signed a free message; nothing moved)' });
    paintTab(); emit();
    return r;
  }
  async function doLinkAcct(btn) {
    try {
      if (!(window.BA && window.BA.session && window.BA.session())) await window.BA.ensure('Sign in so your agent can join your account.');
      if (btn) { btn.disabled = true; btn.textContent = 'Linking…'; }
      await linkToAccount();
      X.toast('Agent linked to your account. Its profile badge follows your tier.');
    } catch (e) { if (e && e.code !== 'CLOSED') X.toast(X.errText(e), 'warn'); }
    paintTab();
  }
  // a burn for a pass: transfer(0x…dEaD, raw) on the $KINO contract, signed by the agent (no ETH moves, gas only).
  // Logged as 'burn' with a signed 'burn' receipt. Returns { hash, receipt }.
  const DEAD = '0x000000000000000000000000000000000000dEaD';
  async function burnTx({ ca, raw, amount, pass }) {
    if (!rec || !key) throw Object.assign(new Error('Unlock your agent first: it signs the burn.'), { code: 'LOCKED' });
    if (!SK.isAddr(ca)) throw new Error('The $KINO contract address is not set.');
    const v = BigInt(raw); if (v <= 0n) throw new Error('Nothing to burn.');
    const data = '0xa9059cbb' + DEAD.slice(2).toLowerCase().padStart(64, '0') + v.toString(16).padStart(64, '0');
    const [p, bal] = await Promise.all([SK.prepare({ from: rec.addr, to: ca, value: 0n, data, gasBuffer: 130 }), SK.balance(rec.addr)]);
    if (bal < p.cost.max) throw Object.assign(new Error(`The synth holds ${fmt(bal)} ETH: not enough for gas.`), { code: 'FUNDS' });
    if (!key) throw Object.assign(new Error('Your agent locked itself before signing.'), { code: 'LOCKED' });
    const sx = SK.signTx(key, p.tx); touch();
    const label = `Burned ${amount} $KINO to 0x…dEaD for a ${pass === 'pro' ? 'Pro' : 'Holder'} pass`;
    let h;
    try { h = await SK.sendRaw(sx.raw); }
    catch (e) { addLog({ kind: 'burn', status: 'failed', wei: '0', text: `Burn not sent (${SK.explain(e)})` }); throw new Error(SK.explain(e)); }
    const id = addLog({ kind: 'burn', status: 'pending', tx: h, wei: '0', to: ca, text: label + ' · waiting for the block' });
    const rc = await SK.waitReceipt(h, { timeout: 180000 });
    const ok = rc.status === '0x1';
    updLog(id, { status: ok ? 'ok' : 'failed', text: ok ? label : 'Burn failed on-chain (only gas was spent)' });
    settle();
    if (!ok) throw Object.assign(new Error('The burn failed on-chain. Only gas was spent.'), { code: 'REVERTED', hash: h });
    receiptFor('burn', { token: SK.checksum(ca), to: DEAD, amount: String(amount), pass, tx: h });
    return { hash: h, receipt: rc };
  }

  /* ================= public API ================= */
  function say(text) { const f = SY.say; if (!X.store.get('kinotape:voice', false)) return; if (typeof f === 'function' && f !== noop) try { f(text); } catch (e) {} } // only with the voice toggle (Ask) on
  // Autopilot (live): one on-chain call from the agent, checked against the owner's rules when it spends ETH (per action, 24 h,
  // allow-list), with the balance + gas checked first. Logged as 'auto' (counts toward the daily cap). Returns {hash, receipt}.
  async function autoTx({ to, value = 0n, data = '0x', label = 'Autopilot', gasBuffer = 130 }) {
    if (!rec || !key) throw Object.assign(new Error('Your agent is locked. Unlock it to let Autopilot trade.'), { code: 'LOCKED' });
    const v = BigInt(value);
    if (v > 0n) { const no = SK.checkSpend(rules(), { to, value: v, spent24: spent24(), owner: owner() }); if (no) throw Object.assign(new Error(no.text), { code: no.code }); }
    const [p, bal] = await Promise.all([SK.prepare({ from: rec.addr, to, value: v, data, gasBuffer }), SK.balance(rec.addr)]);
    if (bal < v + p.cost.max) throw Object.assign(new Error(`The synth holds ${fmt(bal)} ETH: not enough for ${fmt(v)} ETH plus gas.`), { code: 'FUNDS' });
    if (!key) throw Object.assign(new Error('Your agent locked itself before signing.'), { code: 'LOCKED' });
    const s = SK.signTx(key, p.tx); touch();
    let h;
    try { h = await SK.sendRaw(s.raw); }
    catch (e) { addLog({ kind: 'auto', status: 'failed', wei: '0', text: `${label}: not sent (${SK.explain(e)})` }); throw new Error(SK.explain(e)); }
    const id = addLog({ kind: 'auto', status: 'pending', tx: h, wei: v.toString(), to, text: `${label} · waiting for the block` });
    const rc = await SK.waitReceipt(h, { timeout: 180000 });
    const ok = rc.status === '0x1';
    updLog(id, { status: ok ? 'ok' : 'failed', wei: ok ? v.toString() : '0', text: label + (ok ? '' : ' · failed on-chain (only gas was spent)') });
    settle();
    if (!ok) throw Object.assign(new Error('The transaction failed on-chain. Only gas was spent.'), { code: 'REVERTED', hash: h });
    return { hash: h, receipt: rc };
  }
  const noop = () => {};
  const faces = new Map(), memory = new Map();
  const SY = {
    say: noop,
    // sign a receipt with the unlocked agent (other views: 'xray', …). null when there is no agent or it is locked.
    receipt(kind, data) {
      if (!rec || !key) return null;
      const r = signRc(kind, data);
      addLog({ kind: TAG[kind] ? kind : 'receipt', text: kind === 'xray' && data && data.ca ? `Signed an X-ray of ${short(String(data.ca))}` : `Signed a ${kind} receipt` });
      return r;
    },
    state,
    activity: (n = 20) => logs().slice(0, n).map((e) => ({ at: new Date(e.at).toISOString(), kind: e.kind, text: e.text, tx: e.tx || null, status: e.status })),
    receipts: (n = 20) => receipts().slice(0, n),
    autoTx,
    linkToAccount,
    linked,
    burnTx,
    link,
    verify: (r) => SK.verifyReceipt(r),
    avatar: (cv, addr, o) => SK.drawFace(cv, addr || (rec && rec.addr) || 'kinotape:unmade', o || { awake: !!key }),
    avatarUrl: (addr, px = 96, o) => { const a = addr || (rec && rec.addr) || 'kinotape:unmade', op = o || { awake: !!key }, k = `${a.toLowerCase()}|${px}|${op.awake ? 1 : 0}|${op.blink ? 1 : 0}`; if (!faces.has(k)) { if (faces.size > 24) faces.clear(); faces.set(k, SK.faceUrl(a, px, op)); } return faces.get(k); },
    // short-term memory other views can leave for the Ask view (e.g. the last X-ray), kept in this tab only
    remember: (kind, data) => { if (/^[a-z][a-z0-9_-]{0,23}$/.test(String(kind || ''))) memory.set(kind, { at: Date.now(), data }); },
    recall: (kind) => { const m = memory.get(kind); return m ? m.data : null; },
    lock: () => lock('user'),
    on: (f) => { subs.push(f); },
  };
  // keep one object even if another script assigns window.SYNTH later (only its say() is taken over)
  const prev = window.SYNTH; if (prev && typeof prev.say === 'function') SY.say = prev.say;
  try { Object.defineProperty(window, 'SYNTH', { configurable: true, get: () => SY, set: (v) => { if (v && typeof v.say === 'function' && v !== SY) SY.say = v.say; } }); } catch (e) { window.SYNTH = SY; }

  APP.views.synth = {
    render(root) {
      el = root; el.classList.add('sy');
      if (!el._syWired) { wire(el); el._syWired = true; }
      mode = null; paintAll();
      if (rec) { refresh(); resumePending(); startPoll(); blink(); }
      if (window.BC && window.BC.prices) window.BC.prices().then(() => { paintStats(); }).catch(() => {});
    },
    leave() { stopPoll(); clearTimeout(blinkT); },
  };
  // the balance is useful to other views even before #synth was opened once
  if (rec) setTimeout(() => { if (!S.balAt) refresh(); }, 1500);
})();
