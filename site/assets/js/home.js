/* KINOTAPE home: the fixed pixel field (synth-field.js) follows the scroll — each section with data-shape owns a shape and a
   place; between two sections the field morphs from one to the other. Also: hero entrance, the "self." scramble, the live
   Robinhood Chain block/gas ticker (public RPC, every 2.5 s while visible), terminal typing, count-ups, the readability veil. */
import { mountAlpha } from './giga-alpha3d.js?v=4872b40097';

const D = document, $ = (s, r = D) => r.querySelector(s), $$ = (s, r = D) => [...r.querySelectorAll(s)];
const REDUCE = matchMedia('(prefers-reduced-motion: reduce)').matches;
const CFG = window.KINOTAPE || {};
const RPCS = (CFG.rpc || ['https://robinhood-rpc.publicnode.com', 'https://robinhood.drpc.org']).filter((u) => !/mainnet\.chain\.robinhood/.test(u));

/* ---------------------------------------------------------------- the field + scroll choreography */
const narrow = () => innerWidth < 900;
// where each section puts its shape (x/y in viewport halves, s = height share). Mobile: the shape sits in the upper half.
const PLACE = {
  top: { d: { x: 0.24, y: 0.02, s: 0.4, ry: 0 }, m: { x: 0, y: 0.56, s: 0.26, ry: 0 } },
  wallet: { d: { x: -0.5, y: 0.16, s: 0.44, ry: 0 }, m: { x: 0, y: 0.62, s: 0.22, ry: 0 } },
  xray: { d: { x: 0.52, y: 0.06, s: 0.5, ry: 0 }, m: { x: 0, y: 0.6, s: 0.26, ry: 0 } },
  receipts: { d: { x: -0.5, y: 0.14, s: 0.5, ry: 0 }, m: { x: 0, y: 0.6, s: 0.26, ry: 0 } },
  voice: { d: { x: 0.5, y: 0.0, s: 0.86, ry: -0.3 }, m: { x: 0, y: 0.5, s: 0.42, ry: 0 } },
  token: { d: { x: -0.5, y: 0.04, s: 0.5, ry: 0 }, m: { x: 0, y: 0.6, s: 0.24, ry: 0 } },
  end: { d: { x: 0, y: 0.2, s: 0.78, ry: 0 }, m: { x: 0, y: 0.3, s: 0.56, ry: 0 } },
};
const VEIL = { top: '20%', wallet: '74%', xray: '26%', receipts: '74%', voice: '26%', token: '74%', end: '50%' };

let field = null;
const stops = [];
function measure() {
  stops.length = 0;
  $$('section[data-shape]').forEach((s) => {
    const r = s.getBoundingClientRect(), top = r.top + scrollY;
    const off = s.id === 'top' ? 0 : narrow() ? Math.min(r.height * 0.42, innerHeight * 0.5) : r.height * 0.42;
    stops.push({ id: s.id, shape: +s.dataset.shape, at: top + off, el: s });
  });
}
let lastPair = '';
function onScroll() {
  if (!field || !stops.length) return;
  // the giga brain lives behind the hero only: fade it out (and stop drawing it) as the alpha board comes up
  const fEl = $('#field'), fade = Math.max(0, 1 - scrollY / (innerHeight * 0.85));
  if (fEl) fEl.style.opacity = fade.toFixed(3);
  if (fade <= 0.01) { if (!field._off) { field.pause(); field._off = 1; } } else if (field._off) { field.resume(); field._off = 0; }
  const y = scrollY + innerHeight * 0.5;
  let i = 0;
  while (i < stops.length - 1 && y > stops[i + 1].at) i++;
  const a = stops[i], b = stops[Math.min(i + 1, stops.length - 1)];
  let t = a === b ? 0 : (y - a.at) / (b.at - a.at);
  t = Math.min(1, Math.max(0, t));
  // hold each shape while its section is on screen, morph in the gap between
  const k = t < 0.35 ? 0 : t > 0.85 ? 1 : (t - 0.35) / 0.5;
  const pa = PLACE[a.id][narrow() ? 'm' : 'd'], pb = PLACE[b.id][narrow() ? 'm' : 'd'];
  const pair = a.id + '>' + b.id;
  if (a.shape === b.shape) {
    // same shape in both sections (head → head): glide the place instead of morphing
    const e = k * k * (3 - 2 * k);
    field.setPlace(a.shape, { x: pa.x + (pb.x - pa.x) * e, y: pa.y + (pb.y - pa.y) * e, s: pa.s + (pb.s - pa.s) * e, ry: pa.ry + (pb.ry - pa.ry) * e });
    field.setScene(a.shape, a.shape, 0);
  } else {
    if (pair !== lastPair) { field.setPlace(a.shape, pa); field.setPlace(b.shape, pb); }
    field.setScene(a.shape, b.shape, k);
  }
  lastPair = pair;
  D.documentElement.style.setProperty('--vx', k < 0.5 ? VEIL[a.id] : VEIL[b.id]);
}
function startField() {
  const el = $('#field'); if (!el) return;
  field = mountAlpha(el);
  window.SY_FIELD = field;
  field.ready.then(() => { measure(); onScroll(); }).catch(() => {});
  addEventListener('scroll', onScroll, { passive: true });
  addEventListener('resize', () => { measure(); lastPair = ''; onScroll(); });
  addEventListener('load', () => { measure(); onScroll(); });
  // the synth "answers" when the voice section arrives
  const v = $('#voice');
  if (v && 'IntersectionObserver' in window) new IntersectionObserver((es) => es.forEach((e) => { if (e.isIntersecting) field.pulse(); }), { threshold: 0.5 }).observe(v);
}

/* ---------------------------------------------------------------- "self." scramble */
const GLYPHS = '▓▒░█▚▞▖▗▘▝◆◇01#%&$@';
function scramble(el, text, dur = 1100) {
  if (REDUCE) { el.textContent = text; return; }
  const t0 = performance.now();
  const step = (now) => {
    const p = Math.min(1, (now - t0) / dur);
    let s = '';
    for (let i = 0; i < text.length; i++) s += p * text.length > i + 0.5 ? text[i] : GLYPHS[(Math.random() * GLYPHS.length) | 0];
    el.textContent = s;
    if (p < 1) requestAnimationFrame(step); else el.textContent = text;
  };
  requestAnimationFrame(step);
}
function wireScramble() {
  $$('[data-scramble]').forEach((el) => {
    const text = el.dataset.scramble;
    setTimeout(() => scramble(el, text, 1300), 700);
    el.addEventListener('pointerenter', () => scramble(el, text, 650));
    setInterval(() => { if (!D.hidden) scramble(el, text, 700); }, 9000);
  });
}

/* ---------------------------------------------------------------- hero entrance */
function entrance() {
  const g = window.gsap; if (!g || REDUCE) return;
  g.from('.hero__t .ln > span', { yPercent: 110, duration: 1.2, ease: 'expo.out', stagger: 0.12, delay: 0.15 });
  g.from(['.hero__eye', '.hero__sub', '.hero__cta', '.hero .ca'], { y: 24, opacity: 0, duration: 1, ease: 'expo.out', stagger: 0.08, delay: 0.45 });
  g.from('.hero__card', { y: 40, opacity: 0, duration: 1.2, ease: 'expo.out', delay: 0.8 });
}

/* ---------------------------------------------------------------- live chain ticker (real data) */
let rpcIx = 0;
async function rpc(method, params = []) {
  for (let k = 0; k < RPCS.length; k++) {
    const url = RPCS[(rpcIx + k) % RPCS.length];
    try {
      const r = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }) });
      const j = await r.json();
      if (j && j.result != null) { rpcIx = (rpcIx + k) % RPCS.length; return j.result; }
    } catch (e) { /* next */ }
  }
  throw new Error('rpc');
}
function liveTicker() {
  const bEl = $('[data-live-block]'), gEl = $('[data-live-gas]'), fEl = $('[data-foot-block]');
  let last = 0, busy = false;
  const tick = async () => {
    if (busy || D.hidden) return; busy = true;
    try {
      const [bn, gp] = await Promise.all([rpc('eth_blockNumber'), rpc('eth_gasPrice').catch(() => null)]);
      const n = parseInt(bn, 16);
      if (n && n !== last) {
        last = n;
        const s = '#' + n.toLocaleString('en-US');
        if (bEl) { bEl.textContent = s; bEl.classList.remove('flash'); void bEl.offsetWidth; bEl.classList.add('flash'); }
        if (fEl) fEl.textContent = 'Robinhood Chain block ' + s;
      }
      if (gp && gEl) { const gw = parseInt(gp, 16) / 1e9; gEl.textContent = (gw < 0.01 ? gw.toFixed(4) : gw.toFixed(3)) + ' gwei'; }
    } catch (e) { if (bEl && !last) bEl.textContent = 'chain busy, retrying'; }
    busy = false;
  };
  tick(); setInterval(tick, 2500);
  D.addEventListener('visibilitychange', () => { if (!D.hidden) tick(); });
}

/* ---------------------------------------------------------------- terminal typing + count-ups */
function typing() {
  $$('[data-type] pre').forEach((pre) => {
    if (REDUCE || !('IntersectionObserver' in window)) return;
    const html = pre.innerHTML, lines = html.split('\n');
    pre.innerHTML = '';
    const io = new IntersectionObserver((es) => {
      if (!es.some((e) => e.isIntersecting)) return; io.disconnect();
      let i = 0;
      const next = () => { if (i >= lines.length) return; pre.innerHTML = lines.slice(0, ++i).join('\n'); setTimeout(next, 170 + Math.random() * 160); };
      next();
    }, { threshold: 0.35 });
    io.observe(pre);
  });
}
function countUps() {
  $$('[data-up]').forEach((el) => {
    const to = +el.dataset.up, suf = el.dataset.suffix || '';
    if (REDUCE || !('IntersectionObserver' in window)) return;
    el.textContent = '0' + suf;
    const io = new IntersectionObserver((es) => {
      if (!es.some((e) => e.isIntersecting)) return; io.disconnect();
      const t0 = performance.now(), dur = 1400;
      const step = (now) => { const p = Math.min(1, (now - t0) / dur), e = 1 - Math.pow(1 - p, 3); el.textContent = Math.round(to * e).toLocaleString('en-US') + suf; if (p < 1) requestAnimationFrame(step); };
      requestAnimationFrame(step);
    }, { threshold: 0.5 });
    io.observe(el);
  });
}

/* ---------------------------------------------------------------- reticle cursor + pixel words on reveal */
function reticle() {
  if (REDUCE || !matchMedia('(hover: hover) and (pointer: fine)').matches) return;
  const r = D.createElement('div'); r.className = 'reticle'; r.innerHTML = '<i></i><i></i><i></i><i></i><b data-rc>0000 · 0000</b>'; D.body.appendChild(r);
  let x = innerWidth / 2, y = innerHeight / 2, tx = x, ty = y, on = false;
  const lab = r.querySelector('[data-rc]');
  addEventListener('pointermove', (e) => {
    tx = e.clientX; ty = e.clientY;
    if (!on) { on = true; r.classList.add('on'); }
    const t = e.target.closest && e.target.closest('a, button, summary, [data-scramble]'); r.classList.toggle('hot', !!t);
  }, { passive: true });
  D.addEventListener('pointerleave', () => { on = false; r.classList.remove('on'); });
  const f = () => {
    x += (tx - x) * 0.22; y += (ty - y) * 0.22;
    r.style.transform = 'translate3d(' + x.toFixed(1) + 'px,' + y.toFixed(1) + 'px,0)';
    lab.textContent = String(Math.round(tx)).padStart(4, '0') + ' · ' + String(Math.round(ty + scrollY)).padStart(4, '0');
    requestAnimationFrame(f);
  };
  requestAnimationFrame(f);
}
function pixelWords() {
  if (REDUCE || !('IntersectionObserver' in window)) return;
  $$('.h2 em, .end__t em').forEach((el) => {
    const text = el.textContent;
    const io = new IntersectionObserver((es) => { if (es.some((e) => e.isIntersecting)) { io.disconnect(); setTimeout(() => scrambleKeep(el, text), 350); } }, { threshold: 0.6 });
    io.observe(el);
  });
}
// scramble that keeps the .w word spans core.js made
function scrambleKeep(el, text) {
  const ws = $$('.w', el); if (!ws.length) { scramble(el, text, 900); return; }
  ws.forEach((w, k) => { const t = w.textContent; setTimeout(() => scramble(w, t, 700), k * 120); });
}

/* ---------------------------------------------------------------- boot */
function boot() {
  startField(); wireScramble(); liveTicker(); typing(); countUps(); reticle(); pixelWords();
  if (window.gsap) entrance(); else addEventListener('load', entrance, { once: true });
}
if (D.readyState === 'loading') D.addEventListener('DOMContentLoaded', boot); else boot();
