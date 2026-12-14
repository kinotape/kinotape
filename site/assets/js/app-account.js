/* KINOTAPE app — #account: the holder pass and the burn pass.
   - Tier: signed in, the ENGINE decides it (/api/me): $KINO summed over every wallet linked to the account (balanceOf on
     Robinhood Chain, refreshed every 10 min) or a burn pass in force, whichever is higher. Not signed in, this view reads the
     connected wallet's balance itself. Nothing is staked or locked.
   - Burn pass: one ERC-20 transfer of $KINO to 0x…dEaD (no key exists for it: nothing goes to the team) from the connected
     wallet (the wallet asks you to confirm) or from the synth (signed in this browser), then POST /api/pass/claim {tx}: the engine
     checks the receipt on-chain and gives the account that tier for 24 h. A burn not yet claimed is kept here (1 h) to claim later.
   - APP.tier(force) → the engine's answer for other views (Autopilot live gate, Watch slots), cached 2 min. */
(() => {
  'use strict';
  const X = window.BX, W = window.BW, A = window.BA, C = window.BC, { $, esc } = X;
  const APP = window.BAPP = window.BAPP || { views: {} };
  const CFG = () => window.KINOTAPE || {};
  const SY = () => window.SYNTH;
  const DEAD = '0x000000000000000000000000000000000000dEaD';
  const PENDING = 'kinotape:pass:pending';
  const LIM = { free: { asks: 15, watch: 3, autoLive: 0 }, holder: { asks: 60, watch: 10, autoLive: 3 }, pro: { asks: 200, watch: 25, autoLive: 10 } };
  const NAME = { free: 'Free', holder: 'Holder', pro: 'Pro' };
  const holderMin = () => Number(CFG().holderMin) || 1000000, proMin = () => Number(CFG().proMin) || 5000000;
  const priceOf = (t) => (t === 'pro' ? Number(CFG().passProBurn) || 500000 : Number(CFG().passHolderBurn) || 100000);
  const fmtN = (v) => Number(v).toLocaleString('en-US', { maximumFractionDigits: 2 });
  const tick = () => '$' + esc(CFG().ticker || 'KINOTAPE');
  const validCa = () => /^0x[0-9a-fA-F]{40}$/.test(CFG().contractAddress || '');
  let el = null, seq = 0;
  const S = { pick: 'holder', src: 'wallet', busy: false, step: '', err: '', done: null, hash: '' };

  /* ---------- the engine's tier (shared with other views) ---------- */
  const TC = { at: 0, v: null, tok: null, p: null };
  APP.tier = async (force) => {
    const s = A && A.session && A.session();
    if (!s) return { signedIn: false, tier: 'free', limits: LIM.free, autopilot: { live: false, maxLive: 0 }, pass: null };
    if (!force && TC.v && TC.tok === s.token && Date.now() - TC.at < 120000) return TC.v;
    if (!force && TC.p && TC.tok === s.token) return TC.p;
    TC.tok = s.token;
    TC.p = X.api('/me', { timeout: 12000 }).then((me) => {
      const tier = me.tier || (me.plan && me.plan.tier) || 'free';
      const v = { signedIn: true, tier, via: me.via || 'balance', pass: me.pass || null, queued: me.queuedPasses || [], limits: me.limits || LIM[tier] || LIM.free,
        autopilot: me.autopilot || { live: (me.limits && me.limits.autoLive > 0) || false, maxLive: (me.limits && me.limits.autoLive) || 0 },
        balance: me.plan ? me.plan.balance : null, balanceTier: (me.plan && (me.plan.balanceTier || me.plan.tier)) || 'free', readAt: me.plan && me.plan.readAt, live: !!(me.plan && me.plan.live),
        wallets: ((me.account && me.account.wallets) || []).map((w) => w.address), usage: me.usage, me };
      TC.v = v; TC.at = Date.now(); X.emit('tier', v); return v;
    }).finally(() => { TC.p = null; });
    return TC.p;
  };
  APP.tierReset = () => { TC.v = null; TC.at = 0; };

  /* ---------- chain reads ---------- */
  async function tokenRaw(ca, who) {
    const [dec, bal] = await Promise.all([
      C.rpc('eth_call', [{ to: ca, data: C.ERC.decimals }, 'latest']).catch(() => '0x12'),
      C.rpc('eth_call', [{ to: ca, data: C.ERC.balanceOf(who) }, 'latest']),
    ]);
    const d = Number(C.big(dec || '0x12')) || 18;
    return { raw: C.big(bal || '0x0'), dec: d };
  }
  const whole = (raw, d) => Number(raw / 10n ** BigInt(Math.max(0, d - 4))) / 1e4;
  const tierFor = (bal) => (bal >= proMin() ? 'pro' : bal >= holderMin() ? 'holder' : 'free');

  /* ---------- tier table ---------- */
  function table(cur) {
    const rows = [
      { id: 'free', how: '0', sub: 'everyone', li: [`${LIM.free.asks} questions a day`, `${LIM.free.watch} watch slots`, 'Autopilot in paper mode', 'Agent wallet, receipts, X-ray, Radar, swap'] },
      { id: 'holder', how: fmtN(holderMin()) + '+', sub: `held · or burn ${fmtN(priceOf('holder'))} for 24 h`, li: [`${LIM.holder.asks} questions a day`, `${LIM.holder.watch} watch slots`, `Autopilot live mode, up to ${LIM.holder.autoLive} open positions`, 'Holder badge on your public agent', 'Everything in Free'] },
      { id: 'pro', how: fmtN(proMin()) + '+', sub: `held · or burn ${fmtN(priceOf('pro'))} for 24 h`, li: [`${LIM.pro.asks} questions a day`, `${LIM.pro.watch} watch slots`, `Autopilot live mode, up to ${LIM.pro.autoLive} open positions`, 'Pro badge on your public agent', 'Everything in Holder'] },
    ];
    return `<div class="acc-tiers">${rows.map((t) => `
      <div class="acc-tier ${cur === t.id ? 'is-on' : ''}">
        <span class="acc-tier__n">${NAME[t.id]}${cur === t.id ? ' <i>· yours</i>' : ''}</span>
        <b>${t.how}</b><small>${t.id === 'free' ? t.sub : tick() + ' ' + t.sub}</small>
        <ul>${t.li.map((x) => `<li>${esc(x)}</li>`).join('')}</ul>
      </div>`).join('')}</div>`;
  }

  /* ---------- paint ---------- */
  const head = () => `<div class="acc-head"><div><p class="acc-k">HOLDER PASS</p><h1 class="acc-t">What your agent can do</h1>
    <p class="acc-sub">Your tier is your ${tick()} on Robinhood Chain, summed over the wallets linked to your account, or a 24-hour pass you buy by burning ${tick()}. Nothing to stake, nothing to lock.</p></div></div>`;
  function paint() {
    if (!el) return;
    seq++;
    el.innerHTML = head() + `<div class="acc-grid"><div class="bx-card acc-card tick" data-acc="me">${X.skeleton(3)}</div><div class="bx-card acc-card tick" id="burn" data-acc="burn"></div></div>
      <div data-acc="table">${table(null)}</div>
      <div class="bx-card acc-card tick" data-usage><p class="acc-k">TODAY</p><div data-usage-body class="acc-usage">${X.skeleton(1)}</div></div>
      <div class="bx-card acc-card tick" data-acc="burns"><p class="acc-k">PASS BURNS · PUBLIC</p><div data-acc="burnlist">${X.skeleton(2)}</div></div>`;
    paintMe(seq); paintBurn(); paintBurns(seq);
  }
  async function paintMe(my) {
    const box = el && $('[data-acc="me"]', el); if (!box) return;
    const ca = CFG().contractAddress || '', addr = W.addr, s = A.session && A.session();
    const setTable = (t) => { const tb = $('[data-acc="table"]', el); if (tb) tb.innerHTML = table(t); };
    if (!addr) {
      box.innerHTML = `<p class="acc-k">YOUR TIER</p><p class="acc-note">Connect a wallet to see your tier. Connecting shares your address only.</p><button class="bx-btn bx-btn--ember" type="button" data-connect>Connect wallet</button>`;
      fillUsage(my); return;
    }
    if (!validCa()) {
      box.innerHTML = `<p class="acc-k">YOUR TIER</p><p class="acc-row"><span>Wallet</span><b class="mono">${esc(X.short(addr))}</b></p><p class="acc-row"><span>Your tier</span><b>Free</b></p>
        <p class="acc-note">${tick()} does not exist on chain yet, so everyone uses the free limits.</p>`;
      setTable('free'); fillUsage(my); return;
    }
    if (s) {
      try {
        const t = await APP.tier(true);
        if (my !== seq) return;
        const pass = t.pass, nWal = (t.wallets || []).length || 1;
        box.innerHTML = `<p class="acc-k">YOUR TIER · READ BY THE ENGINE</p>
          <p class="acc-row"><span>Account tier</span><b class="acc-pass">${NAME[t.tier] || t.tier}</b></p>
          <p class="acc-row"><span>${tick()} on ${nWal} linked wallet${nWal === 1 ? '' : 's'}</span><b class="mono">${t.live && t.balance != null ? fmtN(t.balance) : '–'}</b></p>
          <p class="acc-row"><span>From the balance</span><b>${NAME[t.balanceTier] || 'Free'}</b></p>
          <p class="acc-row"><span>Burn pass</span><b>${pass ? `${NAME[pass.tier]} until ${esc(X.utc(pass.until))}` : 'none'}</b></p>
          ${(t.queued || []).length ? `<p class="acc-note">Queued: ${t.queued.map((q) => `${NAME[q.tier]} pass from ${esc(X.utc(q.starts))}`).join(' · ')}.</p>` : ''}
          <p class="acc-note">${t.tier === 'pro' ? 'Top tier.' : t.tier === 'holder' ? `${fmtN(Math.max(0, proMin() - (t.balance || 0)))} more ${tick()} for Pro, or burn ${fmtN(priceOf('pro'))} for a 24-hour Pro pass.` : `Hold ${fmtN(holderMin())} ${tick()} across your linked wallets, or burn ${fmtN(priceOf('holder'))} for a 24-hour Holder pass.`} Balance read ${t.readAt ? esc(X.utc(t.readAt)) : 'just now'}, refreshed every 10 min.</p>
          <div class="acc-btns"><button class="bx-btn bx-btn--quiet bx-btn--sm" type="button" data-acc-link>Link another wallet</button><a class="bx-btn bx-btn--out bx-btn--sm" href="${esc(X.tokenUrl(ca))}" target="_blank" rel="noopener noreferrer">Token on explorer</a><a class="bx-btn bx-btn--ember bx-btn--sm" href="https://ponsfamily.com/launchpad/${esc(ca)}" target="_blank" rel="noopener noreferrer">Buy on Pons</a></div>`;
        setTable(t.tier); fillUsage(my, t); return;
      } catch (e) {
        if (my !== seq) return;
        if (!(A.session && A.session())) { paintMe(my); return; }   // the session ended (401): show the signed-out view
        box.innerHTML = `<p class="acc-k">YOUR TIER</p>${X.errorBox(e, () => paintMe(seq))}`; return;
      }
    }
    box.innerHTML = `<p class="acc-k">YOUR TIER · THIS WALLET</p>${X.skeleton(2)}`;
    try {
      const { raw, dec } = await tokenRaw(ca, addr), bal = whole(raw, dec), t = tierFor(bal);
      if (my !== seq) return;
      box.innerHTML = `<p class="acc-k">YOUR TIER · THIS WALLET</p>
        <p class="acc-row"><span>Wallet</span><b class="mono">${esc(X.short(addr))}</b></p>
        <p class="acc-row"><span>${tick()} balance</span><b class="mono">${fmtN(bal)}</b></p>
        <p class="acc-row"><span>Tier from this wallet</span><b class="acc-pass">${NAME[t]}</b></p>
        <p class="acc-note">Sign in to use your whole account: the engine sums ${tick()} over every wallet you link and adds any burn pass. Signing is free and moves nothing.</p>
        <div class="acc-btns"><button class="bx-btn bx-btn--ember bx-btn--sm" type="button" data-acc-signin>Sign in</button><a class="bx-btn bx-btn--out bx-btn--sm" href="https://ponsfamily.com/launchpad/${esc(ca)}" target="_blank" rel="noopener noreferrer">Buy on Pons</a></div>`;
      setTable(t); fillUsage(my);
    } catch (e) { if (my !== seq) return; box.innerHTML = `<p class="acc-k">YOUR TIER</p>${X.errorBox(e, () => paintMe(seq))}`; }
  }
  async function fillUsage(my, t) {
    const box = el && $('[data-usage-body]', el); if (!box) return;
    if (!(A && A.session && A.session())) { box.innerHTML = `<p class="acc-note">Usage shows here once you sign in and ask your agent a question.</p>`; return; }
    try {
      const v = t || await APP.tier();
      if (my !== seq) return;
      const used = v.usage && v.usage.asks, lim = v.limits && v.limits.asks;
      box.innerHTML = used != null && lim ? `<p class="acc-row"><span>Questions asked today</span><b class="mono">${used} / ${lim}</b></p><p class="acc-note">Resets at 00:00 UTC.</p>` : `<p class="acc-note">Usage shows here once you ask your agent a question.</p>`;
    } catch (e) { box.innerHTML = `<p class="acc-note">Usage is not available right now. Your limits above still apply.</p>`; }
  }

  /* ---------- burn pass ---------- */
  function paintBurn() {
    const box = el && $('[data-acc="burn"]', el); if (!box) return;
    const st = SY() && SY().state ? SY().state() : null, hasSynth = !!(st && st.address);
    if (!hasSynth && S.src === 'synth') S.src = 'wallet';
    const pend = X.store.get(PENDING, null), pendOk = pend && pend.tx && Date.now() - pend.at < 3600000;
    const amt = priceOf(S.pick);
    box.innerHTML = `<p class="acc-k">BURN PASS · 24 HOURS</p>
      <p class="acc-note">Burn ${tick()} from a wallet linked to your account and the engine gives the account that tier for 24 hours. The tokens go to <span class="mono">0x…dEaD</span>, an address nobody has a key for: <b>nothing is sent to the team</b>. Burning again adds another 24 hours.</p>
      <div class="acc-pick" role="radiogroup" aria-label="Pass">
        ${['holder', 'pro'].map((t) => `<label class="${S.pick === t ? 'is-on' : ''}"><input type="radio" name="acc-pick" value="${t}" data-acc-pick ${S.pick === t ? 'checked' : ''} ${S.busy ? 'disabled' : ''}><b>${NAME[t]} pass</b><small>burn ${fmtN(priceOf(t))} ${tick()} · 24 h</small></label>`).join('')}
      </div>
      <div class="acc-pick acc-pick--src" role="radiogroup" aria-label="Burn from">
        <label class="${S.src === 'wallet' ? 'is-on' : ''}"><input type="radio" name="acc-src" value="wallet" data-acc-src ${S.src === 'wallet' ? 'checked' : ''} ${S.busy ? 'disabled' : ''}><b>Connected wallet</b><small>${W.addr ? esc(X.short(W.addr)) + ' · your wallet asks you to confirm' : 'connect first'}</small></label>
        <label class="${S.src === 'agent' ? 'is-on' : ''} ${hasSynth ? '' : 'is-off'}"><input type="radio" name="acc-src" value="agent" data-acc-src ${S.src === 'agent' ? 'checked' : ''} ${hasSynth && !S.busy ? '' : 'disabled'}><b>Your agent</b><small>${hasSynth ? esc(X.short(st.address)) + (st.unlocked ? ' · signs here, links itself first' : ' · unlock it first') : 'make an agent first'}</small></label>
      </div>
      <button class="bx-btn bx-btn--ember bx-btn--block" type="button" data-acc-burn ${S.busy ? 'disabled' : ''}>${S.busy ? '<span class="bx-spin"></span>' + esc(S.step || 'Working…') : `Burn ${fmtN(amt)} ${tick()} for a ${NAME[S.pick]} pass`}</button>
      ${S.err ? `<p class="bx-err" role="alert">${esc(S.err)}</p>` : ''}
      ${S.done ? `<p class="acc-ok" role="status">${S.done}</p>` : ''}
      ${pendOk && !S.busy ? `<p class="acc-note">A burn from ${esc(X.utc(pend.at))} is not claimed yet. <button class="bx-linkbtn" type="button" data-acc-claim-pend>Claim it now</button></p>` : ''}
      <details class="acc-claim"><summary>Already burned? Claim with the transaction hash</summary>
        <div class="acc-claim__row"><input class="bx-in bx-in--sm mono" data-acc-tx placeholder="0x… (66 characters)" spellcheck="false" autocomplete="off" value="${esc(S.hash)}"><button class="bx-btn bx-btn--out bx-btn--sm" type="button" data-acc-claim ${S.busy ? 'disabled' : ''}>Claim</button></div>
      </details>
      <p class="acc-fine">Claim within 1 hour of the burn. The engine checks it on Robinhood Chain: the transaction succeeded, it moved ${tick()} from a wallet linked to your account to 0x…dEaD, the amount, and that this transaction never claimed a pass before. Every claimed burn is listed below and at <a href="/api/pass/burns" target="_blank" rel="noopener">/api/pass/burns</a>.</p>`;
  }
  const setStep = (t) => { S.step = t; paintBurn(); };
  const transferData = (raw) => '0xa9059cbb' + DEAD.slice(2).toLowerCase().padStart(64, '0') + raw.toString(16).padStart(64, '0');
  async function waitRc(hash) { return window.SK.waitReceipt(hash, { timeout: 180000 }); }
  async function claim(hash) {
    let last;
    for (let i = 0; i < 6; i++) {
      try {
        const r = await X.api('/pass/claim', { method: 'POST', body: { tx: hash } });
        X.store.del(PENDING); APP.tierReset();
        const p = r.pass || {};
        S.done = `${NAME[p.tier] || 'Pass'} pass for your account${p.startsLater ? ` from ${esc(X.utc(p.starts))}` : ''} until <b>${esc(X.utc(p.until))}</b> · ${fmtN(p.amount)} ${tick()} burned · <a href="${esc(X.txUrl(p.tx || hash))}" target="_blank" rel="noopener noreferrer">tx ↗</a>`;
        X.toast(`${NAME[p.tier] || 'Pass'} pass active until ${X.utc(p.until)}`);
        X.emit('session');
        return r;
      } catch (e) {
        last = e;
        if (e.code === 'tx_used') { X.store.del(PENDING); }
        if (e.code === 'tx_not_found' && i < 5) { setStep('Waiting for the engine to see the block…'); await X.sleep(3000); continue; }
        throw e;
      }
    }
    throw last;
  }
  async function doBurn() {
    if (S.busy) return;
    S.err = ''; S.done = null;
    const ca = CFG().contractAddress || '';
    if (!validCa()) { S.err = 'The $KINO contract is not set yet.'; paintBurn(); return; }
    const tier = S.pick, amt = priceOf(tier);
    S.busy = true; setStep('Signing in…');
    let hash = null;
    try {
      if (!(A.session && A.session())) await A.ensure('Sign in so the pass goes to your account. Signing is free and moves nothing.');
      let from;
      if (S.src === 'synth') {
        const sy = SY(), st = sy && sy.state();
        if (!st || !st.address) throw new Error('Make your agent first (Agent tab).');
        if (!st.unlocked) throw new Error('Unlock your agent first (Agent tab): it signs the burn.');
        if (!sy.linked()) { setStep('Linking your agent to your account…'); await sy.linkToAccount(); }
        from = st.address;
      } else {
        if (!W.addr || !W.provider) throw new Error('Connect your wallet first.');
        if (!(await W.switchChain())) throw new Error('Switch your wallet to Robinhood Chain (4663) first.');
        from = W.addr;
      }
      setStep('Reading the balance…');
      const { raw: bal, dec } = await tokenRaw(ca, from), raw = BigInt(Math.round(amt)) * 10n ** BigInt(dec);
      if (bal < raw) throw new Error(`${X.short(from)} holds ${fmtN(whole(bal, dec))} $KINO: not enough to burn ${fmtN(amt)}.`);
      setStep('Waiting for your confirmation…');
      const ok = await X.confirmBox({ title: `Burn ${fmtN(amt)} $KINO for a ${NAME[tier]} pass?`, ok: 'Burn and claim', danger: true,
        html: `<div class="acc-review">
          <p><span>From</span><b class="mono">${esc(from)}</b></p>
          <p><span>Token</span><b class="mono">${esc(ca)}</b></p>
          <p><span>To</span><b class="mono">${DEAD}</b></p>
          <p><span>Amount</span><b>${fmtN(amt)} $KINO</b></p>
          <p><span>You get</span><b>${NAME[tier]} tier for your account, 24 hours</b></p></div>
          <p class="bx-modal__p">This is a plain token transfer to the dead address. Burned tokens are gone for good and nothing is sent to the team: 0x…dEaD has no key. ${S.src === 'agent' ? 'Your agent signs it here; it pays a little ETH for gas.' : 'Your wallet shows the transfer; check it there before you confirm.'}</p>` });
      if (!ok) { S.busy = false; S.step = ''; paintBurn(); return; }
      if (S.src === 'synth') {
        setStep('Your agent is burning…');
        hash = (await SY().burnTx({ ca, raw, amount: fmtN(amt), pass: tier })).hash;
        X.store.set(PENDING, { tx: hash, at: Date.now() });
      } else {
        setStep('Confirm the transfer in your wallet…');
        hash = await W.send({ to: ca, data: transferData(raw), value: 0 });
        X.store.set(PENDING, { tx: hash, at: Date.now() });
        setStep('Waiting for the block…');
        const rc = await waitRc(hash);
        if (rc.status !== '0x1') throw new Error('The transfer failed on-chain. Only gas was spent; nothing was burned.');
      }
      setStep('The engine is checking the burn…');
      await claim(hash);
    } catch (e) {
      if (!(e && e.code === 'CLOSED')) S.err = X.errText(e) + (hash && e.code !== 'tx_used' ? ' Your burn is saved here: claim it again within the hour.' : '');
    } finally { S.busy = false; S.step = ''; paint(); }
  }
  async function doClaim(tx) {
    if (S.busy) return;
    S.err = ''; S.done = null;
    tx = String(tx || '').trim();
    if (!/^0x[0-9a-fA-F]{64}$/.test(tx)) { S.err = 'A transaction hash is 0x followed by 64 hex characters.'; paintBurn(); return; }
    S.hash = tx; S.busy = true; setStep('Signing in…');
    try {
      if (!(A.session && A.session())) await A.ensure('Sign in so the pass goes to your account. Signing is free and moves nothing.');
      setStep('The engine is checking the burn…');
      await claim(tx); S.hash = '';
    } catch (e) { if (!(e && e.code === 'CLOSED')) S.err = X.errText(e); }
    finally { S.busy = false; S.step = ''; paint(); }
  }
  async function paintBurns(my) {
    const box = el && $('[data-acc="burnlist"]', el); if (!box) return;
    try {
      const r = await X.api('/pass/burns', { auth: false, timeout: 12000 });
      if (my !== seq) return;
      const list = (r.burns || []).slice(0, 8);
      box.innerHTML = list.length ? `<p class="acc-note">${fmtN(r.count || list.length)} pass burn${(r.count || list.length) === 1 ? '' : 's'} · ${fmtN(r.totalBurned || 0)} ${tick()} sent to 0x…dEaD in total.</p>
        <ol class="acc-burns">${list.map((b) => `<li><b>${NAME[b.pass] || b.pass}</b><span>${fmtN(b.amount)} ${tick()}</span><span class="mono">${esc(X.short(b.from))}</span><span>${esc(X.utc(b.at))}</span><a href="${esc(X.txUrl(b.tx))}" target="_blank" rel="noopener noreferrer">tx ↗</a></li>`).join('')}</ol>`
        : `<p class="acc-note">No pass burns yet. Each one shows here with its transaction once it is claimed.</p>`;
    } catch (e) { if (my !== seq) return; box.innerHTML = `<p class="acc-note">The list is not available right now (${esc(X.errText(e))}).</p>`; }
  }

  /* ---------- wiring ---------- */
  function wire(node) {
    if (node.dataset.wired) return; node.dataset.wired = '1';
    node.addEventListener('click', async (e) => {
      const t = e.target;
      if (t.closest('[data-acc-burn]')) doBurn();
      else if (t.closest('[data-acc-claim]')) { const i = $('[data-acc-tx]', node); doClaim(i && i.value); }
      else if (t.closest('[data-acc-claim-pend]')) { const p = X.store.get(PENDING, null); if (p && p.tx) doClaim(p.tx); }
      else if (t.closest('[data-acc-signin]')) { try { await A.ensure(); } catch (x) {} paint(); }
      else if (t.closest('[data-acc-link]')) { try { await A.link(); APP.tierReset(); } catch (x) {} paint(); }
    });
    node.addEventListener('change', (e) => {
      const p = e.target.closest('[data-acc-pick]'), s = e.target.closest('[data-acc-src]');
      if (p) { S.pick = p.value === 'pro' ? 'pro' : 'holder'; paintBurn(); }
      if (s) { S.src = s.value === 'synth' ? 'synth' : 'wallet'; paintBurn(); }
    });
    node.addEventListener('input', (e) => { if (e.target.closest('[data-acc-tx]')) S.hash = e.target.value; });
  }
  // deep link: /app#account/burn scrolls to the burn card
  APP.views.account = {
    render(node, arg) { el = node; wire(node); paint(); if (arg === 'burn') setTimeout(() => { const b = $('#burn', el); if (b) b.scrollIntoView({ block: 'start' }); }, 60); },
    leave() { seq++; },
  };
  W.on(() => { APP.tierReset(); if (el && document.body.dataset.view === 'account' && !S.busy) paint(); });
  A.on && A.on(() => { APP.tierReset(); if (el && document.body.dataset.view === 'account' && !S.busy) paint(); });
  X.on('synth', () => { if (el && document.body.dataset.view === 'account' && !S.busy) paintBurn(); });
  document.addEventListener('hd:ca', () => { if (el && document.body.dataset.view === 'account') paint(); });
})();
