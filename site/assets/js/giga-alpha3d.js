/* KINOTAPE hero · a polished-metal alpha (α): one calligraphic tube along the α stroke (thick in the middle, tapered tails),
   lit by a procedural studio (PMREM of soft light panels, one tinted by the skin accent), slow turn + pointer tilt, a soft glow
   under it. Same small API as the pixel field (ready, setScene, setPlace, pause, resume, pulse) so home.js can drive it.
   Colours come from CSS: --hero-metal (the metal), --hero-accent (tinted light + glow). Decoration only, no data claims. */
import * as THREE from '../../vendor/three.module.min.js';

export function mountAlpha(el, opts = {}) {
  const W = window, D = document;
  const place = { x: 0.2, y: 0, s: 0.6 };
  let run = true, raf = 0, vis = true;
  const api = { ready: Promise.resolve(), mode: 'webgl', setScene() {}, pulse() {}, setPlace(i, p) { Object.assign(place, p); },
    pause() { run = false; }, resume() { if (!run) { run = true; kick(); } } };
  let renderer;
  try { renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: 'high-performance' }); }
  catch (e) { api.mode = 'still'; return api; }
  renderer.setClearColor(0x000000, 0);
  renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = 1.3;
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  const cv = renderer.domElement; cv.setAttribute('aria-hidden', 'true');
  cv.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;display:block;pointer-events:none';
  el.appendChild(cv);

  const css = (k, d) => (getComputedStyle(D.documentElement).getPropertyValue(k).trim() || d);
  const METAL = new THREE.Color(css('--hero-metal', '#e6e8ec')), ACC = new THREE.Color(css('--hero-accent', '#ffffff'));

  const scene = new THREE.Scene();
  const cam = new THREE.PerspectiveCamera(30, 1, 0.1, 100); cam.position.set(0, 0, 9);

  // studio: a big soft key top-left, two strip lights, a warm/cool fill and one accent-tinted panel low right
  const env = new THREE.Scene(); env.background = new THREE.Color(0x030303);
  const panel = (w, h, col, k, x, y, z) => {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ color: new THREE.Color(col).multiplyScalar(k), side: THREE.DoubleSide }));
    m.position.set(x, y, z); m.lookAt(0, 0, 0); env.add(m);
  };
  panel(7, 4, 0xffffff, 3.2, -5, 5, 4);
  panel(1.2, 9, 0xffffff, 2.4, 7, 0, 1);
  panel(1.2, 9, 0xffffff, 1.4, -7, -1, -2);
  panel(10, 2, 0xffffff, 0.6, 0, -6, 2);
  panel(5, 3, ACC, 2.6, 5, -4, 3);
  panel(6, 6, ACC, 0.5, 0, 2, -8);
  const pm = new THREE.PMREMGenerator(renderer);
  scene.environment = pm.fromScene(env, 0.035).texture;

  // the α stroke: upper tail → crossing → loop on the left → crossing (behind) → lower tail
  const P = [[1.12, 0.74, 0], [0.74, 0.4, 0.12], [0.36, 0, 0.21], [-0.04, -0.38, 0.12], [-0.5, -0.6, 0.02], [-0.96, -0.46, -0.04], [-1.16, 0, -0.06],
    [-0.96, 0.46, -0.04], [-0.5, 0.6, 0.02], [-0.04, 0.38, -0.12], [0.36, 0, -0.21], [0.74, -0.4, -0.12], [1.12, -0.74, 0]].map((p) => new THREE.Vector3(...p));
  const curve = new THREE.CatmullRomCurve3(P, false, 'centripetal');
  const SEG = 520, RAD = 48, R0 = 0.17;
  const tube = new THREE.TubeGeometry(curve, SEG, R0, RAD, false);
  const pos = tube.attributes.position, c = new THREE.Vector3(), v = new THREE.Vector3();
  for (let i = 0; i <= SEG; i++) {
    const t = i / SEG, k = 0.34 + 0.66 * Math.pow(Math.sin(Math.PI * t), 0.55);   // calligraphic: tapered tails
    curve.getPointAt(t, c);
    for (let j = 0; j <= RAD; j++) {
      const ix = i * (RAD + 1) + j; v.fromBufferAttribute(pos, ix).sub(c).multiplyScalar(k).add(c); pos.setXYZ(ix, v.x, v.y, v.z);
    }
  }
  tube.computeVertexNormals();
  const mat = new THREE.MeshPhysicalMaterial({ color: METAL, metalness: 1, roughness: 0.16, clearcoat: 1, clearcoatRoughness: 0.06, envMapIntensity: 1.25 });
  const g = new THREE.Group();
  g.add(new THREE.Mesh(tube, mat));
  const capR = R0 * 0.34;
  [0, 1].forEach((t) => { const s = new THREE.Mesh(new THREE.SphereGeometry(capR, 32, 24), mat); curve.getPointAt(t, s.position); g.add(s); });
  scene.add(g);

  // soft glow behind/under the sculpture (accent tinted)
  const gc = D.createElement('canvas'); gc.width = gc.height = 256;
  const gx = gc.getContext('2d'), gr = gx.createRadialGradient(128, 128, 0, 128, 128, 128);
  gr.addColorStop(0, 'rgba(255,255,255,.55)'); gr.addColorStop(0.4, 'rgba(255,255,255,.14)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
  gx.fillStyle = gr; gx.fillRect(0, 0, 256, 256);
  const glow = new THREE.Sprite(new THREE.SpriteMaterial({ map: new THREE.CanvasTexture(gc), color: ACC, transparent: true, opacity: 0.32, depthWrite: false, blending: THREE.AdditiveBlending }));
  glow.position.set(0, -0.1, -1.4); glow.scale.set(5.2, 4.2, 1); g.add(glow);

  // size + placement (x/y in viewport halves, s = height share, like the pixel field)
  let vw = 1, vh = 1;
  const size = () => {
    const r = el.getBoundingClientRect(); vw = Math.max(1, r.width); vh = Math.max(1, r.height);
    renderer.setPixelRatio(Math.min(1.75, W.devicePixelRatio || 1)); renderer.setSize(vw, vh, false);
    cam.aspect = vw / vh; cam.updateProjectionMatrix();
  };
  size(); W.addEventListener('resize', size);

  let px = 0, py = 0, tx = 0, ty = 0;
  W.addEventListener('pointermove', (e) => { tx = e.clientX / W.innerWidth - 0.5; ty = e.clientY / W.innerHeight - 0.5; }, { passive: true });
  if ('IntersectionObserver' in W) new IntersectionObserver((es) => { vis = es[0].isIntersecting; kick(); }).observe(el);
  D.addEventListener('visibilitychange', kick);
  const REDUCE = W.matchMedia && W.matchMedia('(prefers-reduced-motion: reduce)').matches;

  const t0 = performance.now();
  function frame(now) {
    raf = 0;
    const t = (now - t0) / 1000;
    px += (tx - px) * 0.05; py += (ty - py) * 0.05;
    const hh = 2 * Math.tan((cam.fov * Math.PI) / 360) * cam.position.z, hw = hh * cam.aspect;
    const sc = (place.s * hh) / 1.75;
    g.scale.setScalar(sc);
    g.position.set(place.x * hw / 2, place.y * hh / 2 + Math.sin(t * 0.8) * 0.05, 0);
    g.rotation.set(Math.sin(t * 0.27) * 0.1 + py * 0.22, Math.sin(t * 0.33) * 0.42 + px * 0.5, Math.sin(t * 0.21) * 0.04);
    renderer.render(scene, cam);
    if (!REDUCE) kick();
  }
  function kick() { if (raf || !run || !vis || D.hidden) return; raf = requestAnimationFrame(frame); }
  requestAnimationFrame(frame);
  el.classList.add('is-on');
  return api;
}
