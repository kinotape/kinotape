/* KINOTAPE — /app shell: hash router (#synth · #ask · #xray[/<ca>] · #auto · #watch · #swap · #account), header with
   account chip + Logout always visible while connected, wrong-network banner, EXAMPLE banner on previews, first-visit connect
   modal (dismissable: read-only parts stay public), reload-safe session. Views register on window.BAPP.views. */
(() => {
  'use strict';
  const X = window.BX, W = window.BW, A = window.BA, { $, $$, esc } = X;
  const APP = window.BAPP = window.BAPP || { views: {} };
  const VIEWS = ['synth', 'ask', 'xray', 'auto', 'watch', 'swap', 'account'];
  let cur = null;

  function parse() {
    const h = decodeURIComponent(location.hash.replace(/^#\/?/, ''));
    const q = new URLSearchParams(location.search);
    const [v, ...rest] = h.split('/');
    return { view: VIEWS.includes(v) ? v : 'synth', arg: rest.join('/') || null };
  }
  APP.go = (view, arg) => { const h = '#' + view + (arg ? '/' + encodeURIComponent(arg) : ''); if (location.hash === h) route(); else location.hash = h; };

  function route() {
    const r = parse();
    const same = cur && cur.view === r.view && cur.arg === r.arg;
    if (cur && !same) { const v = APP.views[cur.view]; if (v && v.leave) try { v.leave(); } catch (e) { console.error(e); } }
    document.body.dataset.view = r.view;
    $$('[data-v]').forEach((s) => { s.hidden = s.dataset.v !== r.view; });
    $$('[data-nav]').forEach((a) => { const on = a.dataset.nav === r.view; a.classList.toggle('is-on', on); if (on) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current'); });
    const titles = { synth: 'Your agent', ask: 'Ask your agent', xray: 'Launch X-ray', auto: 'Autopilot', watch: 'Watch', swap: 'Swap', account: 'Holder pass' };
    document.title = (titles[r.view] || 'App') + ' · Kinotape';
    const el = $('#v-' + r.view), v = APP.views[r.view];
    if (!same) { if (v) { try { v.render(el, r.arg); } catch (e) { console.error(e); el.innerHTML = X.errorBox(e, () => route()); } } window.scrollTo({ top: 0, behavior: 'instant' in window ? 'instant' : 'auto' }); }
    cur = r;
  }
  addEventListener('hashchange', route);

  /* ---------- header + banners ---------- */
  function paintHeader() {
    const on = !!W.addr;
    $$('[data-connect]').forEach((b) => { b.hidden = on; });
    $('[data-acct]').hidden = !on;
    if (on) {
      $('[data-short]').textContent = X.short(W.addr);
      const s = A.session();
      $('[data-acct-sub]').textContent = s ? 'Signed in' : W.provider ? 'Connected' : 'Not attached';
      const ic = $('[data-wicon]'); if (W.wallet && W.wallet.icon) ic.src = W.wallet.icon;
    }
    $('[data-wrongnet]').hidden = !(on && W.provider && W.chainId != null && !W.onChain());
    $('[data-noprov]').hidden = !(on && !W.provider);
  }
  X.on('example', (v) => { $('[data-example]').hidden = !v; });
  document.addEventListener('click', async (e) => {
    if (e.target.closest('[data-connect]')) { e.preventDefault(); await A.openConnect(); }
    else if (e.target.closest('[data-logout]')) { e.preventDefault(); await W.logout(); X.toast('Logged out. Your wallet is disconnected from Kinotape.'); }
    else if (e.target.closest('[data-switch]')) { e.preventDefault(); const ok = await W.switchChain(); if (!ok) X.toast('Your wallet did not switch. Open it and pick Robinhood Chain.', 'warn'); paintHeader(); }
    else if (e.target.closest('[data-reconnect]')) { e.preventDefault(); await A.openConnect(); }
  });
  W.on((t) => { paintHeader(); X.emit('wallet', t); });
  A.on(() => { paintHeader(); X.emit('session'); });


  /* ---------- boot ---------- */
  async function boot() {
    paintHeader();
    const had = await W.restore();
    paintHeader();
    route();
    // first visit: offer to connect (the desk stays public; the modal can be dismissed)
    if (!had && !X.store.sget('kinotape:asked') && !/[?&]noconnect=1/.test(location.search)) {
      X.store.sset('kinotape:asked', 1);
      setTimeout(() => { if (!W.addr) A.openConnect({ browse: true, title: 'Connect wallet', text: 'Connect to fund your agent, ask it questions and swap. Connecting shares your address only. Nothing is signed when you connect, and X-ray and Watch work without it.' }); }, 500);
    }
    document.addEventListener('visibilitychange', () => { if (!document.hidden) X.emit('visible'); });
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot); else boot();
})();
