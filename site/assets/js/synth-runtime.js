/* KINOTAPE — shared 3D runtime helpers (three.js r169, MIT, /vendor): quality, renderer + GPU tier, adaptive pixel ratio, the
   on-screen render loop, still images, sprite textures. Used by synth-field.js.
   ES module. */
import * as THREE from '../../vendor/three.module.min.js';

export { THREE };

/* ------------------------------------------------------------- runtime helpers ------------------------------------------------------------- */
const IMG = (n) => new URL('../img/' + n, import.meta.url).href;
export const REDUCED = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
export const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);
export const lerp = (a, b, k) => a + (b - a) * k;
export const damp = (a, b, lambda, dt) => lerp(a, b, 1 - Math.exp(-lambda * dt));
export const sstep = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
export const bump = (x, c, w) => { const d = (x - c) / w; return Math.exp(-d * d); };

/** 'off' | 'high' | 'low' | 'auto' — the URL (?q=) wins over the option. */
export function wantedQuality(opts) {
  let q = '';
  try { q = new URLSearchParams(location.search).get('q') || ''; } catch (e) { /* no location */ }
  q = q.toLowerCase();
  if (q === 'off' || q === 'high' || q === 'low') return q;
  const o = String((opts && opts.quality) || 'auto').toLowerCase();
  return o === 'off' || o === 'high' || o === 'low' ? o : 'auto';
}

/** The PNG/WebP still in the element (no WebGL, q=off, context lost). */
export function stillHandle(el, name, alt) {
  const pic = document.createElement('picture');
  pic.className = 'hd3d-still';
  const ext = /\.[a-z]+$/.test(name);   // 'giga-still.jpg' = one file, no webp twin
  const src = document.createElement('source'); src.type = 'image/webp'; src.srcset = IMG(name + '.webp');
  const img = document.createElement('img'); img.src = IMG(ext ? name : name + '.png'); img.alt = alt || ''; img.decoding = 'async'; img.loading = 'eager';
  img.draggable = false;
  img.style.cssText = 'width:100%;height:100%;object-fit:contain;display:block;pointer-events:none;user-select:none';
  pic.style.cssText = 'position:absolute;inset:0;display:block';
  if (ext) pic.append(img); else pic.append(src, img);
  if (getComputedStyle(el).position === 'static') el.style.position = 'relative';
  el.appendChild(pic);
  return { mode: 'still', destroy: () => pic.remove() };
}

/** WebGL2 renderer on a fresh transparent canvas inside el; picks the tier (Intel / mobile / software GPU → 'low'). Throws without WebGL2. */
export function makeRenderer(el, quality) {
  const canvas = document.createElement('canvas');
  const attrs = { alpha: true, antialias: true, premultipliedAlpha: true, depth: true, stencil: false, powerPreference: 'high-performance', preserveDrawingBuffer: false };
  let gl = null;
  try { gl = canvas.getContext('webgl2', attrs); } catch (e) { gl = null; }
  if (!gl) throw new Error('webgl2 unavailable');
  const dbg = gl.getExtension('WEBGL_debug_renderer_info');
  const gpu = String(dbg ? gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER) || '');
  const weak = /intel|swiftshader|llvmpipe|software|mali|adreno|powervr|videocore|microsoft basic/i.test(gpu) || (navigator.deviceMemory && navigator.deviceMemory <= 4);
  const tier = quality === 'high' || quality === 'low' ? quality : (weak ? 'low' : 'high');
  const renderer = new THREE.WebGLRenderer({ canvas, context: gl, alpha: true, antialias: true, premultipliedAlpha: true });
  renderer.setClearColor(0x000000, 0);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.NeutralToneMapping;
  renderer.toneMappingExposure = 1.0;
  const maxDpr = Math.min(window.devicePixelRatio || 1, 2);
  renderer.setPixelRatio(maxDpr);
  canvas.setAttribute('aria-hidden', 'true');
  canvas.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;display:block;outline:none;-webkit-tap-highlight-color:transparent';
  if (getComputedStyle(el).position === 'static') el.style.position = 'relative';
  el.appendChild(canvas);
  return { renderer, canvas, gl, gpu, tier, maxDpr };
}

/** Keeps the 3D sharp unless a lower pixel ratio really buys smoothness: below ~24 fps it steps 2 → 1.75 → 1.5 → 1.25 → 1;
    a step that does not make frames ≥ 12% faster is undone and it stops. tick(dt, t) once per rendered frame. */
export function adaptiveDpr(renderer, maxDpr, onChange, warm = 1.5) {
  const steps = [2, 1.75, 1.5, 1.25, 1].filter((v) => v <= maxDpr);
  let ix = 0, acc = 0, n = 0, prev = 0, done = steps.length < 2;
  const set = (i) => { ix = i; renderer.setPixelRatio(steps[i]); if (onChange) onChange(steps[i]); };
  return function tick(dt, t) {
    if (done || t < warm || dt > 0.25) return;
    acc += dt; n++;
    if (n < 60) return;
    const avg = acc / n; acc = 0; n = 0;
    if (prev && avg > prev * 0.88) { set(ix - 1); done = true; return; }
    if (avg > 1 / 24 && ix < steps.length - 1) { prev = avg; set(ix + 1); } else done = true;
  };
}

/** rAF loop, paused off-screen (IntersectionObserver), on a hidden tab and on demand. frame(dt, t) */
export function makeLoop(el, frame) {
  let raf = 0, last = 0, t = 0, onScreen = true, tabOn = !document.hidden, paused = false, dead = false;
  const want = () => !dead && onScreen && tabOn && !paused;
  const tick = (now) => {
    raf = 0;
    if (!want()) return;
    const dt = last ? Math.min(0.05, (now - last) / 1000) : 1 / 60;
    last = now; t += dt;
    frame(dt, t);
    raf = requestAnimationFrame(tick);
  };
  const kick = () => { if (want() && !raf) { last = 0; raf = requestAnimationFrame(tick); } };
  const io = 'IntersectionObserver' in window ? new IntersectionObserver((es) => { onScreen = es[es.length - 1].isIntersecting; kick(); }, { rootMargin: '80px' }) : null;
  if (io) io.observe(el);
  const vis = () => { tabOn = !document.hidden; kick(); };
  document.addEventListener('visibilitychange', vis);
  kick();
  return {
    get time() { return t; },
    get running() { return !!raf; },
    pause() { paused = true; if (raf) { cancelAnimationFrame(raf); raf = 0; } },
    resume() { paused = false; kick(); },
    kick,
    destroy() { dead = true; if (raf) cancelAnimationFrame(raf); raf = 0; if (io) io.disconnect(); document.removeEventListener('visibilitychange', vis); },
  };
}

/** soft round sprite texture */
export function glowTexture(n = 128, stops = [[0, 'rgba(255,255,255,1)'], [0.35, 'rgba(255,255,255,.45)'], [1, 'rgba(255,255,255,0)']]) {
  const cv = document.createElement('canvas'); cv.width = cv.height = n;
  const x = cv.getContext('2d');
  const g = x.createRadialGradient(n / 2, n / 2, 0, n / 2, n / 2, n / 2);
  stops.forEach(([o, c]) => g.addColorStop(o, c));
  x.fillStyle = g; x.fillRect(0, 0, n, n);
  const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
/** four-point star glint texture (warm) */
export function glintTexture(n = 128) {
  const cv = document.createElement('canvas'); cv.width = cv.height = n;
  const x = cv.getContext('2d'), c = n / 2;
  const g = x.createRadialGradient(c, c, 0, c, c, c * 0.5);
  g.addColorStop(0, 'rgba(255,250,235,1)'); g.addColorStop(0.3, 'rgba(255,214,140,.55)'); g.addColorStop(1, 'rgba(255,194,75,0)');
  x.fillStyle = g; x.fillRect(0, 0, n, n);
  x.globalCompositeOperation = 'lighter';
  for (const [w, h] of [[c * 0.95, c * 0.06], [c * 0.06, c * 0.95]]) {
    const lg = x.createRadialGradient(c, c, 0, c, c, Math.max(w, h));
    lg.addColorStop(0, 'rgba(255,248,230,1)'); lg.addColorStop(1, 'rgba(255,194,75,0)');
    x.fillStyle = lg; x.beginPath(); x.ellipse(c, c, w, h, 0, 0, Math.PI * 2); x.fill();
  }
  const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

