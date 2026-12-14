/* KINOTAPE hero sky: a cinematic cloud bank drawn in code (WebGL1, one full-screen triangle).
   Teal-and-orange grade, a low sun behind the clouds, light gate weave + flicker like projected film.
   Renders at a reduced resolution, ~30 fps, and stops when the hero is off screen, the tab is hidden or motion is reduced. */
const FRAG = `precision highp float;
uniform vec2 R; uniform float T; uniform vec2 M;
float h(vec2 p){return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453);}
float n(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);
  return mix(mix(h(i),h(i+vec2(1,0)),f.x),mix(h(i+vec2(0,1)),h(i+vec2(1,1)),f.x),f.y);}
float fbm(vec2 p){float v=0.,a=.5;mat2 m=mat2(1.6,1.2,-1.2,1.6);
  for(int i=0;i<6;i++){v+=a*n(p);p=m*p;a*=.5;}return v;}
float dens(vec2 q,float t){
  vec2 w=vec2(fbm(q*1.1+vec2(0.,t*.6)),fbm(q*1.1+vec2(3.1,1.7)-vec2(t*.4,0.)));
  return fbm(q+w*1.35);
}
void main(){
  vec2 uv=gl_FragCoord.xy/R;
  vec2 p=(gl_FragCoord.xy-.5*R)/R.y;
  p+=vec2(sin(T*1.7),cos(T*1.3))*.0009;              // gate weave
  float t=T*.018;
  vec2 sun=vec2(.30+M.x*.04,.02+M.y*.03);
  float sd=length(p-sun);
  // sky behind the clouds
  vec3 top=vec3(.016,.040,.050), hor=vec3(.08,.19,.21);
  vec3 col=mix(hor,top,smoothstep(-.55,.45,p.y));
  col+=vec3(1.,.42,.16)*exp(-sd*4.2)*.62+vec3(1.,.78,.52)*exp(-sd*16.)*.4;
  // far bank (smaller, lighter, slower)
  vec2 qf=p*vec2(2.6,3.4)+vec2(t*.5,0.);
  float df=dens(qf,t*.6);
  float cf=smoothstep(.46,.80,df)*smoothstep(.40,-.10,p.y);
  vec3 farc=mix(vec3(.07,.15,.17),vec3(.95,.50,.26),exp(-sd*3.6)*.85);
  col=mix(col,farc,cf*.85);
  // near bank (big, lit from the sun)
  vec2 q=p*vec2(1.25,1.7)+vec2(t,-.15);
  float d=dens(q,t);
  vec2 ld=normalize(sun-p)*.075;
  float d2=dens(q+ld*vec2(1.25,1.7),t);
  float cov=smoothstep(.36,.74,d);
  float lit=clamp((d-d2)*5.5+.38,0.,1.);
  vec3 shade=vec3(.020,.058,.066), mid=vec3(.15,.29,.31), warm=vec3(1.,.55,.28);
  vec3 cc=mix(shade,mid,lit*lit);
  cc+=warm*pow(lit,2.6)*(exp(-sd*1.9)*1.45+.03);
  cc+=vec3(.35,.62,.66)*pow(lit,3.)*.10;
  cc+=vec3(1.,.42,.16)*smoothstep(.55,.40,d)*exp(-sd*4.)*.5; // silver lining near the sun
  col=mix(col,cc,cov);
  // grade + vignette + flicker + dither
  col=col/(1.+col*.35);
  col*=1.-.62*pow(length((uv-.5)*vec2(1.05,1.25)),2.2);
  col*=1.+.018*sin(T*21.)*sin(T*6.7);
  col+=(h(gl_FragCoord.xy+fract(T)*91.)-.5)*.035;
  gl_FragColor=vec4(pow(max(col,0.),vec3(.92)),1.);
}`;
const VERT = 'attribute vec2 a;void main(){gl_Position=vec4(a,0.,1.);}';

export function mountSky(canvas, { scale = 0.5, fps = 30 } = {}) {
  const gl = canvas.getContext('webgl', { antialias: false, alpha: false, powerPreference: 'low-power', preserveDrawingBuffer: false });
  if (!gl) { canvas.classList.add('is-off'); return null; }
  const sh = (type, src) => { const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s); if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s)); return s; };
  const pr = gl.createProgram();
  gl.attachShader(pr, sh(gl.VERTEX_SHADER, VERT)); gl.attachShader(pr, sh(gl.FRAGMENT_SHADER, FRAG)); gl.linkProgram(pr); gl.useProgram(pr);
  const b = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, b);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  const la = gl.getAttribLocation(pr, 'a'); gl.enableVertexAttribArray(la); gl.vertexAttribPointer(la, 2, gl.FLOAT, false, 0, 0);
  const uR = gl.getUniformLocation(pr, 'R'), uT = gl.getUniformLocation(pr, 'T'), uM = gl.getUniformLocation(pr, 'M');
  const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
  let w = 0, hgt = 0, raf = 0, last = 0, visible = true, mx = 0, my = 0, tx = 0, ty = 0;
  const t0 = performance.now() - 40000 * Math.random();
  const size = () => {
    const r = canvas.getBoundingClientRect(), dpr = Math.min(devicePixelRatio || 1, 2) * scale;
    w = Math.max(2, Math.round(r.width * dpr)); hgt = Math.max(2, Math.round(r.height * dpr));
    if (canvas.width !== w || canvas.height !== hgt) { canvas.width = w; canvas.height = hgt; gl.viewport(0, 0, w, hgt); }
  };
  const draw = (now) => {
    mx += (tx - mx) * 0.04; my += (ty - my) * 0.04;
    gl.uniform2f(uR, w, hgt); gl.uniform1f(uT, (now - t0) / 1000); gl.uniform2f(uM, mx, my);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  };
  const loop = (now) => {
    raf = requestAnimationFrame(loop);
    if (now - last < 1000 / fps - 2) return; last = now; draw(now);
  };
  const start = () => { if (!raf && visible && !document.hidden && !reduce) raf = requestAnimationFrame(loop); };
  const stop = () => { cancelAnimationFrame(raf); raf = 0; };
  size(); draw(performance.now());
  canvas.classList.add('is-on');
  addEventListener('resize', () => { size(); draw(performance.now()); });
  addEventListener('pointermove', (e) => { tx = e.clientX / innerWidth - 0.5; ty = 0.5 - e.clientY / innerHeight; }, { passive: true });
  document.addEventListener('visibilitychange', () => (document.hidden ? stop() : start()));
  if ('IntersectionObserver' in window) new IntersectionObserver((es) => { visible = es[0].isIntersecting; visible ? start() : stop(); }).observe(canvas);
  start();
  return { stop, start };
}
