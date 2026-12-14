/* KINOTAPE — the synth field: one living figure drawn in lit, dithered pixels that re-forms into the things it does.
   three.js r169 (MIT, /vendor). ES module.

   import { mountSynthField } from '/assets/js/synth-field.js';
   const f = mountSynthField(el, { quality: 'auto' });     // 'auto' | 'high' | 'low' | 'off'
   await f.ready;
   f.setScene(a, b, t);   // morph shape a → b (0 head · 1 wallet · 2 launch chart · 3 chain · 4 coin), t 0..1 (scrub with scroll)
   f.setPlace(i, { x, y, s, ry });  // where shape i sits: x/y in viewport halves (-1..1), s = height share of the viewport
   f.pulse();             // the eye line flares once (used when the synth "answers")
   f.pause(); f.resume(); f.dispose();

   Every point is lit live (key light, cool rim, a specular glint), then snapped to a pixel grid and dithered (ordered 4×4
   Bayer) into four sizes, so the figure reads like a printed pixel portrait that turns, breathes and follows the pointer.
   The eye line glows signal-lime, a scan band sweeps the surface, pixels near the pointer scatter and light up.
   The head points come from assets/img/synth-head.bin (tools/head_prep.mjs, model credit in CREDITS.md);
   the other shapes are built here. No WebGL / q=off → assets/img/synth-still.(webp|png). Reduced motion → still frame. */
import { THREE, wantedQuality, stillHandle, makeRenderer, adaptiveDpr, makeLoop, clamp, lerp, damp, REDUCED } from './synth-runtime.js?v=432bf6575f';

const IMG = (n) => new URL('../img/' + n, import.meta.url).href;
const rng = (seed) => () => { seed |= 0; seed = (seed + 0x6D2B79F5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };

/* ---------------------------------------------------------------- head points ---------------------------------------------------------------- */
async function loadHead(url) {
  const r = await fetch(url, { cache: 'force-cache' });
  if (!r.ok) throw new Error('head ' + r.status);
  const b = await r.arrayBuffer(), dv = new DataView(b);
  if (String.fromCharCode(dv.getUint8(0), dv.getUint8(1), dv.getUint8(2), dv.getUint8(3)) !== 'SYN1') throw new Error('bad head file');
  const n = dv.getUint32(4, true);
  const p16 = new Int16Array(b, 12, n * 3), n8 = new Int8Array(b, 12 + n * 6, n * 4);
  const pos = new Float32Array(n * 3), nrm = new Float32Array(n * 3);
  for (let i = 0; i < n * 3; i++) pos[i] = (p16[i] / 32767) * 1.2;
  for (let i = 0; i < n; i++) { nrm[i * 3] = n8[i * 4] / 127; nrm[i * 3 + 1] = n8[i * 4 + 1] / 127; nrm[i * 3 + 2] = n8[i * 4 + 2] / 127; }
  return { n, pos, nrm };
}

/* ---------------------------------------------------------------- 0 · the giga brain ---------------------------------------------------------------- */
/* Two folded hemispheres (meandering sulci from warped sine fields), a deep midline fissure, temporal lobes, a cerebellum with
   fine folia and a short stem. Normals come from finite differences of the displaced surface. Baked in a three-quarter view. */
function brainShape(n, r) {
  const pos = new Float32Array(n * 3), nrm = new Float32Array(n * 3);
  const sulci = (x, y, z) => {
    const a = Math.sin(x * 13 + 2.6 * Math.sin(z * 8 + y * 5)) + Math.sin(z * 11.5 + 2.4 * Math.sin(y * 9 - x * 6)) + 0.8 * Math.sin(y * 12.5 + 2.2 * Math.sin(x * 7 + z * 6));
    return Math.exp(-(a * a) / 0.09);
  };
  const cer = (dx, dy, dz, o) => {
    let x = dx * 0.66, y = dy * 0.52, z = dz * 0.86;
    x *= 1 - 0.1 * Math.max(0, dz);
    if (y < -0.18) y = -0.18 + (y + 0.18) * 0.55;
    const tb = Math.exp(-((dz - 0.15) ** 2) / 0.12 - ((dy + 0.55) ** 2) / 0.08);
    x *= 1 + 0.12 * tb; y -= 0.06 * tb;
    let d = 0.03 - 0.055 * sulci(x, y, z);
    d -= 0.16 * Math.exp(-(x * x) / 0.0016) * (y > -0.1 ? 1 : 0.3);
    const k = 1 + d; o[0] = x * k; o[1] = y * k + 0.05; o[2] = z * k;
  };
  const cbl = (dx, dy, dz, o) => {
    let x = dx * 0.36, y = dy * 0.2, z = dz * 0.27;
    const d = -0.012 * Math.abs(Math.sin(dy * 22)) - 0.03 * Math.exp(-(x * x) / 0.0025);
    const k = 1 + d; o[0] = x * k; o[1] = y * k - 0.3; o[2] = z * k - 0.55;
  };
  const stem = (dx, dy, dz, o) => {   // a short tilted cylinder (dir used for angle + height)
    const a = Math.atan2(dz, dx), h = (dy * 0.5 + 0.5);
    o[0] = Math.cos(a) * 0.085; o[2] = Math.sin(a) * 0.085 - 0.22 - h * 0.12; o[1] = -0.28 - h * 0.34;
  };
  const P0 = [0, 0, 0], P1 = [0, 0, 0], P2 = [0, 0, 0];
  const ry = -1.08, rx = 0.26, cy = Math.cos(ry), sy = Math.sin(ry), cx = Math.cos(rx), sx = Math.sin(rx), S = 1.28;
  const rot = (v, i, out) => {   // bake the three-quarter view: yaw, then tilt the top towards the camera
    const x1 = v[0] * cy + v[2] * sy, z1 = -v[0] * sy + v[2] * cy, y1 = v[1];
    out[i] = x1 * S; out[i + 1] = (y1 * cx - z1 * sx) * S; out[i + 2] = (y1 * sx + z1 * cx) * S;
  };
  const tmp = new Float32Array(3);
  for (let i = 0; i < n; i++) {
    const u = r() * 2 - 1, t = r() * Math.PI * 2, q = Math.sqrt(1 - u * u);
    let dx = q * Math.cos(t), dy = u, dz = q * Math.sin(t);
    const w = r(), f = w < 0.86 ? cer : w < 0.97 ? cbl : stem;
    f(dx, dy, dz, P0);
    // tangent frame on the unit sphere → two nearby surface points → normal
    let tx = -dz, tz = dx; const tl = Math.hypot(tx, tz) || 1; tx /= tl; tz /= tl;
    const bx = dy * tz, by = dz * tx - dx * tz, bz = -dy * tx, e = 0.004;
    const nn = (ax, ay, az, o) => { const l = Math.hypot(ax, ay, az); f(ax / l, ay / l, az / l, o); };
    nn(dx + tx * e, dy, dz + tz * e, P1); nn(dx + bx * e, dy + by * e, dz + bz * e, P2);
    const ax = P1[0] - P0[0], ay = P1[1] - P0[1], az = P1[2] - P0[2], cx2 = P2[0] - P0[0], cy2 = P2[1] - P0[1], cz2 = P2[2] - P0[2];
    let nx = ay * cz2 - az * cy2, ny = az * cx2 - ax * cz2, nz = ax * cy2 - ay * cx2;
    const ox = P0[0], oy = P0[1] - (f === cbl ? -0.3 : f === stem ? -0.5 : 0.05), oz = P0[2] - (f === cbl ? -0.55 : f === stem ? -0.28 : 0);
    if (nx * ox + ny * oy + nz * oz < 0) { nx = -nx; ny = -ny; nz = -nz; }
    const nl = Math.hypot(nx, ny, nz) || 1; tmp[0] = nx / nl; tmp[1] = ny / nl; tmp[2] = nz / nl;
    rot(P0, i * 3, pos);
    const a0 = tmp[0], a1 = tmp[1], a2 = tmp[2];
    const x1 = a0 * cy + a2 * sy, z1 = -a0 * sy + a2 * cy;
    nrm[i * 3] = x1; nrm[i * 3 + 1] = a1 * cx - z1 * sx; nrm[i * 3 + 2] = a1 * sx + z1 * cx;
  }
  return { n, pos, nrm };
}

/* thin out to the wanted count while keeping the spread (stride with a random phase) */
function pick(src, want, r) {
  if (src.n <= want) return src;
  const pos = new Float32Array(want * 3), nrm = new Float32Array(want * 3), step = src.n / want;
  for (let i = 0; i < want; i++) { const j = Math.min(src.n - 1, Math.floor((i + r()) * step)); pos.set(src.pos.subarray(j * 3, j * 3 + 3), i * 3); nrm.set(src.nrm.subarray(j * 3, j * 3 + 3), i * 3); }
  return { n: want, pos, nrm };
}

/* ---------------------------------------------------------------- built shapes ---------------------------------------------------------------- */
/* a box surface sampler: picks a face by area, returns point + normal; bump(x, y, face) can tilt the normal for engraving */
function boxSampler(cx, cy, cz, w, h, d, r) {
  const faces = [[w * h, 0, 0, 1], [w * h, 0, 0, -1], [h * d, 1, 0, 0], [h * d, -1, 0, 0], [w * d, 0, 1, 0], [w * d, 0, -1, 0]];
  const tot = faces.reduce((a, f) => a + f[0], 0);
  return (out, o) => {
    let k = r() * tot, f = faces[0];
    for (const q of faces) { if ((k -= q[0]) <= 0) { f = q; break; } }
    const u = r() - 0.5, v = r() - 0.5;
    let x, y, z;
    if (f[3]) { x = u * w; y = v * h; z = f[3] * d / 2; } else if (f[1]) { x = f[1] * w / 2; y = u * h; z = v * d; } else { x = u * w; y = f[2] * h / 2; z = v * d; }
    out.pos[o] = cx + x; out.pos[o + 1] = cy + y; out.pos[o + 2] = cz + z;
    out.nrm[o] = f[1]; out.nrm[o + 1] = f[2]; out.nrm[o + 2] = f[3];
  };
}
function mix(parts, n, r) { // parts: [[weight, sampler]]
  const out = { n, pos: new Float32Array(n * 3), nrm: new Float32Array(n * 3), acc: new Float32Array(n) };
  const tot = parts.reduce((a, p) => a + p[0], 0);
  for (let i = 0; i < n; i++) { let k = r() * tot, s = parts[0][1]; for (const p of parts) { if ((k -= p[0]) <= 0) { s = p[1]; break; } } s(out, i * 3); }
  return out;
}
const accent = (out, o, v) => { out.acc[o / 3] = v; };   // signal-lime share of a point (0..1)
function tiltN(out, o, ax, ay) { // tilt a normal (engraving / ridges), renormalise
  const x = out.nrm[o] + ax, y = out.nrm[o + 1] + ay, z = out.nrm[o + 2], l = Math.hypot(x, y, z) || 1;
  out.nrm[o] = x / l; out.nrm[o + 1] = y / l; out.nrm[o + 2] = z / l;
}

/* 1 · the wallet: a leather-like card wallet with a strap and a round clasp, a keyhole ring pressed into the front */
function walletShape(n, r) {
  const W = 1.9, H = 1.25, D = 0.22;
  const body = boxSampler(0, 0, 0, W, H, D, r);
  const strap = boxSampler(0.48, 0.0, D / 2 + 0.03, 0.95, 0.42, 0.06, r);
  const clasp = (out, o) => { const a = r() * Math.PI * 2, rr = Math.sqrt(r()) * 0.13; out.pos[o] = 0.74 + Math.cos(a) * rr; out.pos[o + 1] = Math.sin(a) * rr; out.pos[o + 2] = D / 2 + 0.07; out.nrm[o] = Math.cos(a) * rr * 2.4; out.nrm[o + 1] = Math.sin(a) * rr * 2.4; out.nrm[o + 2] = 1; tiltN(out, o, 0, 0); accent(out, o, rr < 0.085 ? 1 : 0.35); };
  const front = (out, o) => { // stitched front with a pressed key ring on the left
    const x = (r() - 0.5) * W, y = (r() - 0.5) * H; out.pos[o] = x; out.pos[o + 1] = y; out.pos[o + 2] = D / 2 + 0.001; out.nrm[o] = 0; out.nrm[o + 1] = 0; out.nrm[o + 2] = 1;
    const ex = Math.abs(Math.abs(x) - (W / 2 - 0.07)) < 0.012 || Math.abs(Math.abs(y) - (H / 2 - 0.07)) < 0.012; // stitches
    if (ex && Math.sin((x + y) * 120) > 0) { out.pos[o + 2] += 0.012; tiltN(out, o, 0.35, 0.35); }
    const kx = x + 0.5, ky = y, kr = Math.hypot(kx, ky);
    if (Math.abs(kr - 0.2) < 0.025 || (Math.abs(kx) < 0.022 && ky < -0.2 && ky > -0.42)) { out.pos[o + 2] -= 0.02; tiltN(out, o, -kx * 2.5, -ky * 2.5); accent(out, o, 0.8); }
  };
  return mix([[0.38, body], [0.36, front], [0.18, strap], [0.08, clasp]], n, r);
}

/* 2 · the launch chart: candles rising like a launch, wicks, and a faint floor grid */
function chartShape(n, r) {
  const parts = [];
  const C = 11, x0 = -1.05, dx = 0.21;
  for (let i = 0; i < C; i++) {
    const t = i / (C - 1), base = -0.82 + Math.pow(t, 1.8) * 1.15, len = 0.18 + Math.sin(i * 1.7) * 0.05 + t * 0.22;
    const up = i % 4 !== 2, bot = up ? base : base + len * 0.3, h = up ? len : len * 0.55;
    const bs = boxSampler(x0 + i * dx, bot + h / 2, 0, 0.13, h, 0.13, r), hot = i >= C - 3 ? 0.55 + (i - (C - 3)) * 0.22 : 0;
    parts.push([0.12 * (0.6 + h), hot ? (out, o) => { bs(out, o); accent(out, o, hot); } : bs]);
    parts.push([0.012, boxSampler(x0 + i * dx, bot + h / 2, 0, 0.018, h + 0.22, 0.018, r)]);
  }
  const floor = (out, o) => { const gx = Math.round((r() - 0.5) * 12) / 12 * 2.4, gz = (r() - 0.5) * 0.9; const along = r() < 0.5; out.pos[o] = along ? (r() - 0.5) * 2.4 : gx; out.pos[o + 1] = -0.95; out.pos[o + 2] = along ? Math.round(gz * 6) / 6 : gz; out.nrm[o] = 0; out.nrm[o + 1] = 1; out.nrm[o + 2] = 0.25; tiltN(out, o, 0, 0); };
  parts.push([0.16, floor]);
  return mix(parts, n, r);
}

/* 3 · the chain: blocks on an arc, each linked to the next */
function chainShape(n, r) {
  const parts = [], B = 6, S = 0.44;
  for (let i = 0; i < B; i++) {
    const a = (i / (B - 1) - 0.5) * 1.9, x = Math.sin(a) * 1.35, y = (i / (B - 1) - 0.5) * 1.15, z = Math.cos(a) * 0.5 - 0.5;
    const bx = boxSampler(x, y, z, S, S, S, r);
    parts.push([1, i === B - 1 ? (out, o) => { bx(out, o); accent(out, o, 0.95); } : bx]);
    if (i < B - 1) {
      const a2 = ((i + 1) / (B - 1) - 0.5) * 1.9, x2 = Math.sin(a2) * 1.35, y2 = ((i + 1) / (B - 1) - 0.5) * 1.15, z2 = Math.cos(a2) * 0.5 - 0.5;
      const link = (out, o) => { const t = r(), ang = r() * Math.PI * 2, rad = 0.035; const px = lerp(x, x2, t), py = lerp(y, y2, t), pz = lerp(z, z2, t); out.pos[o] = px; out.pos[o + 1] = py + Math.cos(ang) * rad; out.pos[o + 2] = pz + Math.sin(ang) * rad; out.nrm[o] = 0; out.nrm[o + 1] = Math.cos(ang); out.nrm[o + 2] = Math.sin(ang); };
      parts.push([0.12, link]);
    }
  }
  return mix(parts, n, r);
}

/* 4 · the coin: ridged faces, reeded edge, a raised ring and the Kinotape mark (two lobes and a gold core) struck in the middle */
const MARK = ['...XXXXXX...', '..XXXXXXXX..', '.XXXXXXXXXX.', '.XXXXXXXXXX.', '.XXXXXXXXXX.', '.LLLLLLLLLL.', '.XXXXXXXXXX.', '.XXXXXXXXXX.', '..XXXXXXXX..', '...XXXXXX...', '....XXXX....', '....XXXX....'];
function coinShape(n, r) {
  const R = 1.0, T = 0.16;
  const face = (out, o) => {
    const s = r() < 0.72 ? 1 : -1, a = r() * Math.PI * 2, rr = Math.sqrt(r()) * R;
    out.pos[o] = Math.cos(a) * rr; out.pos[o + 1] = Math.sin(a) * rr; out.pos[o + 2] = s * T / 2; out.nrm[o] = 0; out.nrm[o + 1] = 0; out.nrm[o + 2] = s;
    const ridge = Math.sin(rr * 46) * 0.16 * (rr > 0.72 ? 1 : 0.35);
    tiltN(out, o, Math.cos(a) * ridge, Math.sin(a) * ridge);
    if (Math.abs(rr - 0.62) < 0.035) { out.pos[o + 2] += s * 0.03; tiltN(out, o, Math.cos(a) * (rr - 0.62) * 9, Math.sin(a) * (rr - 0.62) * 9); }
    const y = out.pos[o + 1], x = out.pos[o];
    // the Kinotape mark struck in the middle: two raised lobes (half ovals) with a gap, and a gold core between them
    const ex = Math.abs(x) - 0.035, e2 = (ex * ex) / 0.1089 + (y * y) / 0.16, rc = Math.hypot(x, y);
    if (ex > 0 && e2 < 1 && rc > 0.14) {
      out.pos[o + 2] += s * 0.05;
      if (e2 > 0.8) tiltN(out, o, Math.sign(x) * (ex / 0.33) * 0.7, (y / 0.4) * 0.7);   // bevel on the outer rim
      else if (ex < 0.022) tiltN(out, o, -Math.sign(x) * 0.6, 0);                       // bevel along the middle gap
    }
    if (rc < 0.095) { out.pos[o + 2] += s * 0.08; accent(out, o, 1); }
  };
  const edge = (out, o) => { const a = r() * Math.PI * 2, z = (r() - 0.5) * T; out.pos[o] = Math.cos(a) * R; out.pos[o + 1] = Math.sin(a) * R; out.pos[o + 2] = z; out.nrm[o] = Math.cos(a); out.nrm[o + 1] = Math.sin(a); out.nrm[o + 2] = 0; tiltN(out, o, -Math.sin(a) * Math.sin(a * 140) * 0.3, Math.cos(a) * Math.sin(a * 140) * 0.3); };
  return mix([[0.86, face], [0.14, edge]], n, r);
}

/* ---------------------------------------------------------------- shaders ---------------------------------------------------------------- */
const VERT = /* glsl */ `
precision highp float;
uniform float uTime, uMix, uFrom, uTo, uCell, uDpr, uScan, uGlow, uPtrOn, uIntro, uSplat, uCut;
uniform vec2 uRes, uPtr, uFit;
uniform mat4 uMA, uMB;
uniform vec3 uEye;            // head-space eye line: y, half height, min z
attribute vec3 aN0, aP1, aN1, aP2, aN2, aP3, aN3, aP4, aN4;
attribute vec4 aR;
attribute vec4 aK;            // signal-lime share per built shape (wallet, chart, chain, coin)
varying float vB;             // brightness level 0..1
varying float vAcc;           // signal-lime share
varying float vCool;          // in-flight share (morph trail, Robinhood green)

const float BY[16] = float[16](0.,8.,2.,10.,12.,4.,14.,6.,3.,11.,1.,9.,15.,7.,13.,5.);

void shape(float i, out vec3 p, out vec3 n) {
  if (i < 0.5) { p = position; n = aN0; }
  else if (i < 1.5) { p = aP1; n = aN1; }
  else if (i < 2.5) { p = aP2; n = aN2; }
  else if (i < 3.5) { p = aP3; n = aN3; }
  else { p = aP4; n = aN4; }
}
float eyeMask(float i, vec3 p) {
  if (i > 3.5) return aK.w; if (i > 2.5) return aK.z; if (i > 1.5) return aK.y; if (i > 0.5) return aK.x;
  // the giga brain: a gold "thought" wave sweeps across it and synapses fire at random
  float wave = exp(-pow((p.x + 1.4 - mod(uTime * 0.42, 3.4)) / 0.045, 2.));
  float fire = step(0.9962, fract(aR.y * 91.7 + floor(uTime * 2.2 + aR.z * 7.) * 0.618));
  return max(wave * 0.8, fire);
}

void main() {
  vec3 pa, na, pb, nb;
  shape(uFrom, pa, na); shape(uTo, pb, nb);
  float d = aR.x * 0.38 + (pa.y * 0.5 + 0.5) * 0.12;
  float e = smoothstep(0., 1., clamp((uMix - d) / 0.5, 0., 1.));
  vec4 wa = uMA * vec4(pa, 1.), wb = uMB * vec4(pb, 1.);
  vec3 w = mix(wa.xyz, wb.xyz, e);
  float trav = sin(3.14159 * e);
  // travel swirl + the intro (pixels fall in from scattered)
  vec3 sw = vec3(sin(aR.y * 31. + uTime * 0.9), cos(aR.z * 27. + uTime * 0.7), sin(aR.w * 23. + uTime * 0.8));
  w += sw * (trav * 0.55 + uIntro * 2.6 * (0.4 + aR.y));
  // the back of the head frays into drifting data
  float fray = (1. - e) * (uFrom < 0.5 ? 1. : 0.) + e * (uTo < 0.5 ? 1. : 0.);
  vec3 lp = mix(pa, pb, e);
  float back = smoothstep(-0.05, -0.55, lp.z) * fray;
  w += vec3(0., 0.25, -0.6) * back * (0.4 + 0.6 * fract(aR.x * 7.3 + uTime * 0.05)) * 0.35;
  // idle breath
  w.y += sin(uTime * 1.1 + aR.x * 0.3) * 0.004;
  // the bust dissolves towards the bottom (head stays whole): pixels drift down and away like falling data
  float low = mix(smoothstep(uCut - 0.42, uCut, pa.y), 1., step(0.5, uFrom)) * (1. - e) + mix(smoothstep(uCut - 0.42, uCut, pb.y), 1., step(0.5, uTo)) * e;
  float keep = step(fract(aR.z * 17.3), low * low * low * 0.96 + 0.025);
  w.y -= (1. - low) * fract(aR.w * 5.1 + uTime * 0.04) * 0.25 * length(uMA[1].xyz);

  vec3 n = normalize(mix(mat3(uMA) * na, mat3(uMB) * nb, e));
  vec3 V = vec3(0., 0., 1.);
  vec3 L = normalize(vec3(-0.5, 0.55, 0.78));
  vec3 L2 = normalize(vec3(0.85, 0.05, 0.5));
  float lam = max(dot(n, L), 0.);
  float fill = max(dot(n, L2), 0.);
  float rim = pow(1. - max(dot(n, V), 0.), 2.4);
  float spec = pow(max(dot(reflect(-L, n), V), 0.), 18.);
  float lum = 0.03 + 0.98 * pow(lam, 1.05) + 0.2 * fill + 0.48 * rim + 0.62 * spec;
  // scan band (world y, sweeping down)
  float sb = exp(-pow((w.y - uScan) / 0.07, 2.));
  lum += sb * 0.55;
  float eye = mix(eyeMask(uFrom, pa), eyeMask(uTo, pb), e);
  vAcc = eye * (0.75 + 0.25 * sin(uTime * 2.3)) + eye * uGlow;
  vCool = clamp(trav * 1.35, 0., 1.) * (0.55 + 0.45 * fract(aR.y * 7.7 + uTime * 0.6));

  vec4 clip = projectionMatrix * viewMatrix * vec4(w, 1.);
  vec2 ndc = clip.xy / clip.w;
  // pointer: pixels near it scatter outwards and light up
  vec2 asp = vec2(uRes.x / uRes.y, 1.);
  vec2 dp = (ndc - uPtr) * asp;
  float pf = exp(-dot(dp, dp) / 0.018) * uPtrOn;
  ndc += normalize(dp + 1e-5) / asp * pf * 0.035;
  vAcc = max(vAcc, pf * 0.85);
  lum += pf * 0.35;

  lum *= mix(0.6, 1., low);
  vB = clamp(lum, 0., 1.6) / 1.6;
  vB = max(vB, back * 0.22);
  // splat into the low-res buffer (one texel = one final pixel cell)
  gl_Position = vec4((ndc * 0.5 + 0.5) * uFit * 2. - 1., clip.z / clip.w, 1.);
  gl_PointSize = keep < 0.5 ? 0. : uSplat;
}`;

/* drifting pixel dust: a few thousand single cells floating through the whole view, a few of them lime */
const DUST_VERT = /* glsl */ `
precision highp float;
uniform float uTime;
uniform vec2 uFit, uHalf;
attribute vec4 aR;
varying float vB, vAcc, vCool;
void main() {
  vec3 p = vec3(position.x * uHalf.x * 1.15, position.y * uHalf.y * 1.1, position.z * 1.6);
  p.y = mod(p.y + uTime * (0.025 + aR.x * 0.05) + uHalf.y * 1.1, uHalf.y * 2.2) - uHalf.y * 1.1;
  p.x += sin(uTime * 0.2 + aR.y * 6.283) * 0.08;
  vec4 clip = projectionMatrix * viewMatrix * vec4(p, 1.);
  vec2 ndc = clip.xy / clip.w;
  float tw = 0.5 + 0.5 * sin(uTime * (0.6 + aR.z * 1.4) + aR.w * 6.283);
  vB = 0.2 + 0.34 * tw * aR.z;
  vAcc = step(0.94, aR.w) * tw;
  vCool = 0.;
  gl_Position = vec4((ndc * 0.5 + 0.5) * uFit * 2. - 1., clip.z / clip.w, 1.);
  gl_PointSize = 1.;
}`;

/* pass 1 writes light (r), signal (g), rim (b) and coverage (a) per pixel cell */
const FRAG = /* glsl */ `
precision highp float;
varying float vB, vAcc, vCool;
void main() { gl_FragColor = vec4(vB, clamp(vAcc, 0., 1.), vCool, 1.); }`;

/* pass 2 turns every cell into a dithered square: four sizes by an ordered 4×4 Bayer threshold, with a slow shimmer */
const POST_V = /* glsl */ `varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0., 1.); }`;
const POST_F = /* glsl */ `
precision highp float;
uniform sampler2D uBuf;
uniform vec2 uGrid;          // buffer size in texels (= cells)
uniform float uTime, uGap, uCellPx;
uniform vec3 uInk, uSilk, uSignal, uCool, uRH;
varying vec2 vUv;
const float BY[16] = float[16](0.,8.,2.,10.,12.,4.,14.,6.,3.,11.,1.,9.,15.,7.,13.,5.);
float h21(vec2 p) { return fract(sin(dot(p, vec2(41.3, 289.1))) * 43758.5453); }
uniform sampler2D uGlowT;
uniform float uGlowK;
void main() {
  vec2 g = gl_FragCoord.xy / uCellPx, c = floor(g), f = fract(g);
  vec4 s = texture2D(uBuf, (c + 0.5) / uGrid);
  vec4 gw = texture2D(uGlowT, g / uGrid);            // soft halo (bilinear, from the low-res glow pass)
  float lg = gw.r * 1.9 * uGlowK, wg = gw.g * 0.55 * uGlowK, tg = gw.b * 2.6 * uGlowK;
  vec4 halo = vec4(uSignal * lg + uCool * wg * 0.5 + uRH * tg, clamp(lg + wg * 0.55 + tg, 0., 0.9));
  if (s.a < 0.5) { gl_FragColor = halo; return; }
  vec2 m = mod(c, 4.);
  float th = (BY[int(m.y) * 4 + int(m.x)] + 0.5) / 16.;
  th += 0.07 * sin(uTime * 1.7 + h21(c) * 6.283);
  float v = s.r * 1.16 + (th - 0.5) * 0.4 + s.g * 0.45;
  float size = v < 0.17 ? 0. : v < 0.36 ? 0.36 : v < 0.58 ? 0.64 : 0.92;
  vec2 d = abs(f - 0.5);
  if (size <= 0. || max(d.x, d.y) > size * 0.5) { gl_FragColor = halo; return; }
  vec3 base = mix(uInk, uSilk, smoothstep(0.32, 0.92, v));
  base = mix(base, uRH * 1.15 + vec3(0.05), clamp(s.b, 0., 1.));
  vec3 col = mix(base, uSignal, clamp(s.g * 1.1, 0., 1.));
  col += uSignal * lg * 0.25 + uRH * tg * 0.35;
  gl_FragColor = vec4(min(col, vec3(1.)), 1.);
}`;

/* glow pass at cell resolution: a 7×7 gaussian of the lime share (r) and of the brightest silk (g) */
const GLOW_F = /* glsl */ `
precision highp float;
uniform sampler2D uBuf;
uniform vec2 uGrid;
varying vec2 vUv;
void main() {
  vec2 px = 1. / uGrid; float a = 0., b = 0., c = 0., w = 0.;
  for (int y = -3; y <= 3; y++) for (int x = -3; x <= 3; x++) {
    vec2 o = vec2(float(x), float(y)); float k = exp(-dot(o, o) / 6.);
    vec4 s = texture2D(uBuf, vUv + o * px * 1.6);
    a += s.g * s.a * k; b += pow(s.r, 4.) * s.a * k; c += s.b * s.a * k; w += k;
  }
  gl_FragColor = vec4(a / w, b / w, c / w, 1.);
}`;

/* ---------------------------------------------------------------- mount ---------------------------------------------------------------- */
export const FIELD_COLORS = { ink: '#3A2318', silk: '#F2ECDD', signal: '#FF5B1F', cool: '#F2C59A', rh: '#00C805' };
export const SHAPES = ['head', 'wallet', 'chart', 'chain', 'coin'];

export function mountSynthField(el, opts = {}) {
  const q = wantedQuality(opts);
  let api = { ready: Promise.resolve(), setScene() {}, setPlace() {}, pulse() {}, pause() {}, resume() {}, dispose() {}, mode: 'still' };
  const still = () => { const h = stillHandle(el, 'giga-still.jpg', 'The Kinotape giga brain, drawn in pixels'); api.mode = 'still'; api.dispose = h.destroy; return api; };
  if (q === 'off') return still();
  let R;
  try { R = makeRenderer(el, q); } catch (e) { return still(); }
  const { renderer, canvas, tier, maxDpr } = R;
  // super HD: a fine pixel grid and enough points to fill it (desktop 300k / Intel 220k / phones 110k)
  const PHONE = innerWidth < 760;
  const COUNT = opts.count || (PHONE ? 130000 : tier === 'high' ? 420000 : 320000);
  const CELL = opts.cell || (PHONE ? 1.9 : 2.1);
  const scene = new THREE.Scene();
  const cam = new THREE.PerspectiveCamera(30, 1, 0.1, 50);
  cam.position.set(0, 0, 6.5);
  const uni = {
    uTime: { value: 0 }, uMix: { value: 0 }, uFrom: { value: 0 }, uTo: { value: 0 }, uCell: { value: CELL }, uDpr: { value: 1 },
    uScan: { value: 3 }, uGlow: { value: 0 }, uPtrOn: { value: 0 }, uIntro: { value: REDUCED ? 0 : 1 },
    uRes: { value: new THREE.Vector2(1, 1) }, uPtr: { value: new THREE.Vector2(9, 9) }, uFit: { value: new THREE.Vector2(1, 1) }, uHalf: { value: new THREE.Vector2(2, 1) },
    uMA: { value: new THREE.Matrix4() }, uMB: { value: new THREE.Matrix4() },
    uEye: { value: new THREE.Vector3(opts.eyeY ?? 0.47, opts.eyeH ?? 0.045, opts.eyeZ ?? 0.3) },
    uInk: { value: new THREE.Color(FIELD_COLORS.ink) }, uSilk: { value: new THREE.Color(FIELD_COLORS.silk) },
    uSignal: { value: new THREE.Color(FIELD_COLORS.signal) }, uCool: { value: new THREE.Color(FIELD_COLORS.cool) }, uRH: { value: new THREE.Color(FIELD_COLORS.rh) },
  };
  uni.uSplat = { value: opts.splat || 3 };
  uni.uCut = { value: opts.cut ?? (opts.head ? -0.12 : -0.62) };   // head-space y where the bust starts to dissolve
  const mat = new THREE.ShaderMaterial({ vertexShader: VERT, fragmentShader: FRAG, uniforms: uni, depthTest: true, depthWrite: true, transparent: false });
  // the low-res light buffer (one texel per pixel cell) and the dither pass that draws it
  const buf = new THREE.WebGLRenderTarget(2, 2, { minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter, depthBuffer: true, type: THREE.UnsignedByteType, generateMipmaps: false });
  const post = new THREE.ShaderMaterial({
    vertexShader: POST_V, fragmentShader: POST_F, transparent: true, depthTest: false, depthWrite: false,
    uniforms: { uBuf: { value: buf.texture }, uGlowT: { value: null }, uGlowK: { value: opts.glow ?? 1 }, uGrid: { value: new THREE.Vector2(2, 2) }, uTime: uni.uTime, uGap: { value: 0.1 }, uCellPx: { value: 8 }, uInk: uni.uInk, uSilk: uni.uSilk, uSignal: uni.uSignal, uCool: uni.uCool, uRH: uni.uRH },
  });
  const postScene = new THREE.Scene(), postCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  postScene.add(new THREE.Mesh(new THREE.PlaneGeometry(2, 2), post));
  // the glow buffer: same cell grid, filtered, read bilinear by the post pass
  const glowRT = new THREE.WebGLRenderTarget(2, 2, { minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, depthBuffer: false, type: THREE.UnsignedByteType, generateMipmaps: false });
  const glowMat = new THREE.ShaderMaterial({ vertexShader: POST_V, fragmentShader: GLOW_F, depthTest: false, depthWrite: false, uniforms: { uBuf: { value: buf.texture }, uGrid: post.uniforms.uGrid } });
  const glowScene = new THREE.Scene(); glowScene.add(new THREE.Mesh(new THREE.PlaneGeometry(2, 2), glowMat));
  post.uniforms.uGlowT.value = glowRT.texture;
  const places = SHAPES.map((_, i) => ({ x: i === 0 ? 0.42 : -0.42, y: 0, s: i === 0 ? 0.86 : 0.6, ry: 0 }));
  const look = { x: 0, y: 0, tx: 0, ty: 0 };
  const ptr = { x: 9, y: 9, on: 0, ton: 0, last: 0 };
  let from = 0, to = 0, t = 0, glow = 0, points = null, dead = false;

  const ready = (async () => {
    const r = rng(7);
    const head = opts.head ? pick(await loadHead(opts.headUrl || IMG(COUNT > 140000 ? 'synth-head-hd.bin' : 'synth-head.bin')), COUNT, r) : brainShape(COUNT, r);
    const n = head.n;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(head.pos, 3));
    g.setAttribute('aN0', new THREE.BufferAttribute(head.nrm, 3));
    const shapes = [walletShape(n, r), chartShape(n, r), chainShape(n, r), coinShape(n, r)];
    shapes.forEach((s, k) => { g.setAttribute('aP' + (k + 1), new THREE.BufferAttribute(s.pos, 3)); g.setAttribute('aN' + (k + 1), new THREE.BufferAttribute(s.nrm, 3)); });
    const kk = new Float32Array(n * 4); shapes.forEach((s, k) => { for (let i = 0; i < n; i++) kk[i * 4 + k] = s.acc[i]; });
    g.setAttribute('aK', new THREE.BufferAttribute(kk, 4));
    const rr = new Float32Array(n * 4); for (let i = 0; i < n * 4; i++) rr[i] = r();
    g.setAttribute('aR', new THREE.BufferAttribute(rr, 4));
    g.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 50);
    points = new THREE.Points(g, mat);
    points.frustumCulled = false;
    scene.add(points);
    if (opts.dust !== false) {
      const nd = PHONE ? 2200 : tier === 'high' ? 6000 : 4200, dg = new THREE.BufferGeometry(), dp = new Float32Array(nd * 3), dr = new Float32Array(nd * 4);
      for (let i = 0; i < nd; i++) { dp[i * 3] = r() * 2 - 1; dp[i * 3 + 1] = r() * 2 - 1; dp[i * 3 + 2] = r() * 2 - 1; for (let k = 0; k < 4; k++) dr[i * 4 + k] = r(); }
      dg.setAttribute('position', new THREE.BufferAttribute(dp, 3)); dg.setAttribute('aR', new THREE.BufferAttribute(dr, 4));
      dg.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 50);
      const dm = new THREE.ShaderMaterial({ vertexShader: DUST_VERT, fragmentShader: FRAG, uniforms: { uTime: uni.uTime, uFit: uni.uFit, uHalf: uni.uHalf }, depthTest: true, depthWrite: false });
      const dust = new THREE.Points(dg, dm); dust.frustumCulled = false; scene.add(dust);
    }
  })();

  const size = () => {
    const w = el.clientWidth || innerWidth, h = el.clientHeight || innerHeight;
    renderer.setSize(w, h, false);
    cam.aspect = w / h; cam.updateProjectionMatrix();
    const dpr = renderer.getPixelRatio(); uni.uDpr.value = dpr; uni.uRes.value.set(w * dpr, h * dpr);
    const cell = Math.max(2, Math.round(uni.uCell.value * dpr)), gx = Math.ceil((w * dpr) / cell), gy = Math.ceil((h * dpr) / cell);
    buf.setSize(gx, gy); glowRT.setSize(gx, gy);
    // the buffer is a whole number of cells, a little larger than the canvas: pass 1 maps the canvas onto its first w/cell texels
    post.uniforms.uGrid.value.set(gx, gy); post.uniforms.uCellPx.value = cell;
    uni.uFit.value.set((w * dpr) / cell / gx, (h * dpr) / cell / gy);
    const hh = Math.tan((cam.fov * Math.PI) / 360) * cam.position.z; uni.uHalf.value.set(hh * cam.aspect, hh);
  };
  size();
  const ro = new ResizeObserver(size); ro.observe(el);
  const dprTick = adaptiveDpr(renderer, maxDpr, size);

  // world half extents at z = 0
  const half = () => { const hh = Math.tan((cam.fov * Math.PI) / 360) * cam.position.z; return [hh * cam.aspect, hh]; };
  const M = new THREE.Matrix4(), Q = new THREE.Quaternion(), E = new THREE.Euler(), P = new THREE.Vector3(), S = new THREE.Vector3();
  function matFor(i, out, time) {
    const [hx, hy] = half(), pl = places[i];
    const s = (pl.s * hy * 2) / 2;            // shapes are ~2 units tall
    P.set(pl.x * hx, pl.y * hy, 0);
    if (i === 0) E.set(-look.y * 0.32 + Math.sin(time * 0.5) * 0.015, look.x * 0.55 + Math.sin(time * 0.31) * 0.06 + (pl.ry || 0), Math.sin(time * 0.4) * 0.012);
    else E.set(0.18 + Math.sin(time * 0.6 + i) * 0.05, (pl.ry || 0) - 0.55 + Math.sin(time * 0.35 + i) * 0.35 + look.x * 0.25, Math.sin(time * 0.3) * 0.04);
    Q.setFromEuler(E); S.set(s, s, s);
    return out.compose(P, Q, S);
  }

  const onMove = (ev) => {
    const b = canvas.getBoundingClientRect();
    ptr.x = ((ev.clientX - b.left) / b.width) * 2 - 1; ptr.y = -(((ev.clientY - b.top) / b.height) * 2 - 1);
    ptr.ton = 1; ptr.last = performance.now();
    look.tx = clamp(ptr.x, -1, 1); look.ty = clamp(ptr.y, -1, 1);
  };
  const onLeave = () => { ptr.ton = 0; look.tx = 0; look.ty = 0; };
  addEventListener('pointermove', onMove, { passive: true });
  document.addEventListener('pointerleave', onLeave);

  let scanT = 0;
  const loop = makeLoop(el, (dt, time) => {
    if (!points) return;
    dprTick(dt, time);
    look.x = damp(look.x, look.tx, 2.6, dt); look.y = damp(look.y, look.ty, 2.6, dt);
    if (performance.now() - ptr.last > 2400) ptr.ton = 0;
    ptr.on = damp(ptr.on, ptr.ton, 6, dt);
    uni.uPtr.value.set(ptr.x, ptr.y); uni.uPtrOn.value = ptr.on;
    uni.uIntro.value = damp(uni.uIntro.value, 0, 1.25, dt);
    glow = damp(glow, 0, 2.2, dt); uni.uGlow.value = glow;
    scanT += dt; const cyc = 7.5; const ph = (scanT % cyc) / cyc;
    const [, hy] = half(); uni.uScan.value = ph < 0.42 ? lerp(hy * 1.1, -hy * 1.1, ph / 0.42) : 99;
    uni.uTime.value = time;
    uni.uFrom.value = from; uni.uTo.value = to; uni.uMix.value = t;
    matFor(from, uni.uMA.value, time); matFor(to, uni.uMB.value, time);
    renderer.setRenderTarget(buf); renderer.setClearColor(0x000000, 0); renderer.clear(true, true, false);
    renderer.render(scene, cam);
    renderer.setRenderTarget(glowRT); renderer.render(glowScene, postCam);
    renderer.setRenderTarget(null); renderer.clear(true, true, false);
    renderer.render(postScene, postCam);
  });
  if (REDUCED) { uni.uIntro.value = 0; }

  api = {
    mode: 'webgl', tier, ready, get count() { return COUNT; },
    setScene(a, b, k) { from = a | 0; to = b | 0; t = clamp(+k || 0, 0, 1); if (!loop.running) loop.kick(); },
    setPlace(i, p) { Object.assign(places[i], p); },
    pulse() { glow = 1.2; },
    pause: () => loop.pause(), resume: () => loop.resume(),
    dispose() {
      if (dead) return; dead = true; loop.destroy(); ro.disconnect();
      removeEventListener('pointermove', onMove); document.removeEventListener('pointerleave', onLeave);
      if (points) points.geometry.dispose(); mat.dispose(); post.dispose(); buf.dispose(); glowMat.dispose(); glowRT.dispose(); renderer.dispose(); canvas.remove();
    },
  };
  return api;
}
