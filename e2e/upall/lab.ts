/**
 * TEST ONLY (task KagGf). In the page: which step of the water's shader gives a pixel that is no number, how often, and in which views.
 * Everything is drawn into a buffer of the test's own, in the format that the game's own picture has (half floats).
 */
export interface Cam { level: string; size: string; view: string; w: number; h: number; world: number[]; proj: number[]; time?: number }

/** Finds the open level's water and the glow's first step, and makes the tools. */
export const LAB = `async () => {
  const st = window.__taps.three(), gl = st.gl, L = (window.__lab = {});
  let RT = null, lum = null; const realSet = gl.setRenderTarget, realRender = gl.render;
  gl.setRenderTarget = function (t, ...r) { if (t && t.isWebGLRenderTarget && t.texture.type === 1016 && !RT) RT = t.constructor; return realSet.call(this, t, ...r); };
  gl.render = function (s, c) { const m = s.children && s.children[0] && s.children[0].material; if (m && m.name === 'LuminanceMaterial') lum = m; return realRender.call(this, s, c); };
  for (let i = 0; i < 300 && !(RT && lum); i++) await new Promise((r) => setTimeout(r, 100));
  gl.setRenderTarget = realSet; gl.render = realRender;
  if (!RT) return { err: 'no buffer of the game seen' };
  const FRES = /float (fres\\w*) = pow\\(1\\.0 - (?:max\\((dot\\([^()]*\\)|viewDir\\.y), 0\\.0\\)|abs\\((dot\\([^()]*\\))\\)|clamp\\((dot\\([^()]*\\)), 0\\.0, 1\\.0\\)|min\\(abs\\((dot\\([^()]*\\))\\), 1\\.0\\)), ([\\d.]+)\\);/g;
  const waters = []; st.scene.traverse((o) => { if (o.material && o.material.isShaderMaterial && o.material.fragmentShader.search(FRES) >= 0) waters.push(o); });
  L.newTarget = (w, h) => new RT(w, h, { type: 1016, depthBuffer: false });
  L.waters = waters; L.lum = lum; L.was = waters.map((o) => o.material.fragmentShader); L.lumWas = lum && lum.fragmentShader;
  const F = (h) => { const e = (h >> 10) & 31, m = h & 1023, s = h & 32768 ? -1 : 1; return e === 31 ? (m ? NaN : s * Infinity) : s * (e ? 2 ** (e - 15) * (1 + m / 1024) : 2 ** -14 * (m / 1024)); };
  L.set = (f) => waters.forEach((o, i) => { o.material.fragmentShader = f(L.was[i]); o.material.needsUpdate = true; });
  L.time = (t) => waters.forEach((o) => { if (o.material.uniforms.uTime) o.material.uniforms.uTime.value = t; });
  L.times = () => waters.map((o) => o.material.uniforms.uTime && o.material.uniforms.uTime.value);
  const others = []; st.scene.traverse((o) => { if ((o.isMesh || o.isPoints || o.isLine || o.isSprite) && !waters.includes(o)) others.push(o); });
  const bufs = new Map();
  /** One drawing: all of the scene, or only the water. */
  L.draw = (cam, w, h, onlyWater) => {
    const k = w + 'x' + h; if (!bufs.has(k)) { bufs.forEach((b) => b.t.dispose()); bufs.clear(); bufs.set(k, { t: new RT(w, h, { type: 1016, depthBuffer: true }), px: new Uint16Array(w * h * 4) }); }
    const b = bufs.get(k), was = gl.getRenderTarget(), auto = gl.autoClear, masks = onlyWater ? others.map((o) => o.layers.mask) : null;
    if (masks) others.forEach((o) => (o.layers.mask = 0));
    gl.autoClear = true; gl.setRenderTarget(b.t); gl.render(st.scene, cam); gl.readRenderTargetPixels(b.t, 0, 0, w, h, b.px); gl.setRenderTarget(was); gl.autoClear = auto;
    if (masks) others.forEach((o, i) => (o.layers.mask = masks[i]));
    return b.px;
  };
  L.bad = (px, w) => { const at = []; let n = 0; for (let i = 0; i < px.length; i += 4) if ((px[i] & 31744) === 31744 || (px[i + 1] & 31744) === 31744 || (px[i + 2] & 31744) === 31744) { n++; if (at.length < 4) at.push([(i >> 2) % w, Math.floor((i >> 2) / w)]); } return { n, at }; };
  L.camOf = (c) => { const k = st.camera.clone(); k.matrixAutoUpdate = false; k.matrixWorldAutoUpdate = false; k.parent = null; k.matrixWorld.fromArray(c.world); k.matrix.copy(k.matrixWorld); k.matrixWorld.decompose(k.position, k.quaternion, k.scale); k.matrixWorldInverse.copy(k.matrixWorld).invert(); k.projectionMatrix.fromArray(c.proj); k.projectionMatrixInverse.copy(k.projectionMatrix).invert(); return k; };
  L.size = () => { const c = gl.domElement; return [c.width, c.height]; };
  /** Red: how far the dot is over 1, times a million. Green: 1 where pow() of it is no number. Blue: 1 where the dot is over 1. */
  L.probe = (f) => f.replace(FRES, (m, name, a, b, c, d) => { const x = a || c || 'abs(' + (b || d) + ')'; return m + ' { float lab = ' + x + ' - 1.0; float back = pow(1.0 - max(' + x + ', 0.0), 2.5); uint bits = floatBitsToUint(' + name + '); labOut = vec4(lab * 1.0e6, (bits & 0x7f800000u) == 0x7f800000u ? 1.0 : 0.0, lab > 0.0 ? 1.0 : 0.0, 1.0); }'; }).replace('void main() {', 'vec4 labOut = vec4(-1.0, 0.0, 0.0, 1.0);\\nvoid main() {').replace(/\\}\\s*$/, '  gl_FragColor = labOut;\\n}');
  L.at = (px, w, p) => [0, 1, 2].map((k) => F(px[(p[1] * w + p[0]) * 4 + k]));
  L.F = F; L.FRES = FRES; L.st = st;
  const g = gl.getContext(), d = g.getExtension('WEBGL_debug_renderer_info');
  return { waters: waters.length, lum: !!lum, guarded: /floatBitsToUint/.test(L.lumWas || ''), clamped: L.was.map((f) => /clamp\\(dot|min\\(abs\\(dot/.test(f)), times: L.times(), size: L.size(), gpu: d ? g.getParameter(d.UNMASKED_RENDERER_WEBGL) : g.getParameter(g.RENDERER) };
}`;

/** What this machine's pow() and normalize() make of the numbers in question. The numbers come in as uniforms, so nothing is worked out beforehand. */
export const POWS = `() => {
  const L = window.__lab, w = L.waters[0], st = L.st, gl = st.gl, Mat = w.material.constructor, Mesh = w.constructor, out = {};
  let quad = null; st.scene.traverse((o) => { if (!quad && o.geometry && o.geometry.type === 'PlaneGeometry') quad = o.geometry.constructor; });
  const t = new (st.scene.constructor)(), run = (expr, x) => {
    const m = new Mat({ uniforms: { x: { value: x } }, depthTest: false, depthWrite: false, vertexShader: 'void main() { gl_Position = vec4(position.xy * 2.0, 0.0, 1.0); }', fragmentShader: 'uniform float x; void main() { float r = ' + expr + '; uint b = floatBitsToUint(r); gl_FragColor = vec4((b & 0x7f800000u) == 0x7f800000u ? ((b & 0x7fffffu) != 0u ? 2.0 : 3.0) : 1.0, r > 0.0 ? 1.0 : r < 0.0 ? -1.0 : 0.0, r != r ? 1.0 : 0.0, 1.0); }' });
    const q = new Mesh(new quad(1, 1), m); q.frustumCulled = false; t.add(q);
    const px = L.drawScene(t); t.remove(q); m.dispose(); q.geometry.dispose();
    const v = [0, 1, 2].map((k) => L.F(px[k]));
    return (v[0] === 2 ? 'NaN' : v[0] === 3 ? 'Inf' : v[1] > 0 ? 'above 0' : v[1] < 0 ? 'below 0' : '0') + (v[2] ? ' (r != r)' : '');
  };
  const T = L.newTarget(2, 2), px = new Uint16Array(16);
  L.drawScene = (s) => { const was = gl.getRenderTarget(); gl.setRenderTarget(T); gl.render(s, st.camera); gl.readRenderTargetPixels(T, 0, 0, 2, 2, px); gl.setRenderTarget(was); return px; };
  const tiny = -1.1920928955078125e-7;
  for (const e of ['1.5', '2.0', '2.5', '3.0', '4.0']) { out['pow(-1.19e-7, ' + e + ')'] = run('pow(x, ' + e + ')', tiny); out['pow(-0.5, ' + e + ')'] = run('pow(x, ' + e + ')', -0.5); out['pow(0, ' + e + ')'] = run('pow(x, ' + e + ')', 0); }
  out['clamped pow(1 - 1.0000001, 2.5)'] = run('pow(1.0 - clamp(x, 0.0, 1.0), 2.5)', 1.0000001192092896);
  out['unclamped pow(1 - 1.0000001, 2.5)'] = run('pow(1.0 - max(x, 0.0), 2.5)', 1.0000001192092896);
  out['normalize(0)'] = run('normalize(vec2(x, x)).x', 0); out['sqrt(-0.5)'] = run('sqrt(x)', -0.5); out['1/0'] = run('1.0 / x', 0);
  return out;
}`;

/** The view on the screen now: the bad pixels, and which change of the water's shader takes them away. */
export const STEPS = `() => {
  const L = window.__lab, [w, h] = L.size(), cam = L.st.camera, out = { size: [w, h], times: L.times() };
  const look = (name, f) => { L.set(f); out[name] = L.bad(L.draw(cam, w, h, false), w); };
  look('as built', (f) => f);
  look('fresnel clamped', (f) => f.replace(L.FRES, (m, n, a, b, c, d, e) => 'float ' + n + ' = pow(1.0 - clamp(' + (a || c || 'abs(' + (b || d) + ')') + ', 0.0, 1.0), ' + e + ');'));
  look('fresnel left out', (f) => f.replace(L.FRES, (m, n) => 'float ' + n + ' = 0.0;'));
  look('glints left out', (f) => f.replace(/float glint = pow\\([^;]*;/, 'float glint = 0.0;'));
  look('ripple left out', (f) => f.replace('age > 0.0 && age < 3.5', 'false'));
  look('fog left out', (f) => f.replace('#include <fog_fragment>', ''));
  look('sky left out', (f) => f.replace(/vec3 sky = [^;]*;/, 'vec3 sky = vec3(0.0);'));
  look('as built, again', (f) => f);
  const spots = out['as built'].at;
  L.set(L.probe); const px = L.draw(cam, w, h, true);
  out.probe = { spots: spots.map((p) => ({ at: p, over1TimesMillion: L.at(px, w, p)[0], powIsNaN: L.at(px, w, p)[1], dotOver1: L.at(px, w, p)[2] })), over1: 0, nan: 0 };
  for (let i = 0; i < px.length; i += 4) { if (L.F(px[i + 2]) === 1) out.probe.over1++; if (L.F(px[i + 1]) === 1) out.probe.nan++; }
  L.set((f) => f);
  return out;
}`;

/** Views given as numbers: how many have a bad pixel, in the water alone and in the whole scene. */
export const VIEWS = `(cams) => {
  const L = window.__lab, out = [];
  const t = L.times();
  for (const c of cams) { if (c.time !== undefined) L.time(c.time); const k = L.camOf(c), a = L.bad(L.draw(k, c.w, c.h, true), c.w), r = { view: c.size + ' ' + c.view, water: a.n, at: a.at }; if (a.n) r.whole = L.bad(L.draw(k, c.w, c.h, false), c.w).n; out.push(r); }
  L.waters.forEach((o, i) => { if (o.material.uniforms.uTime) o.material.uniforms.uTime.value = t[i]; });
  return out;
}`;

/** The view on the screen now at many moments of the water: pictures with a bad pixel, and with a dot over 1. */
export const MOMENTS = `(a) => {
  const L = window.__lab, [w, h] = L.size(), cam = L.st.camera, t = L.times(), out = { size: [w, h], waters: L.waters.length, moments: 0, nanWater: 0, nanWhole: 0, over1: 0, first: null };
  const end = performance.now() + a.ms;
  for (let k = 0; k < a.n && performance.now() < end; k++) {
    L.time(5 + k * 0.37); out.moments++;
    L.set((f) => f); const b = L.bad(L.draw(cam, w, h, true), w);
    if (b.n) { out.nanWater++; const c = L.bad(L.draw(cam, w, h, false), w); if (c.n) { out.nanWhole++; out.first = out.first || [5 + k * 0.37, c.at[0]]; } }
    if (a.probe) { L.set(L.probe); const px = L.draw(cam, w, h, true); for (let i = 2; i < px.length; i += 4) if (L.F(px[i]) === 1) { out.over1++; break; } }
  }
  L.set((f) => f); L.waters.forEach((o, i) => { if (o.material.uniforms.uTime) o.material.uniforms.uTime.value = t[i]; });
  return out;
}`;

/** Level 14: three rings on the water, as its own code makes them, at many ages: pow(below zero, 2.0) stands in them. */
export const RINGS = `() => {
  const L = window.__lab, u = L.waters[0].material.uniforms.uRipples; if (!u) return 'no rings here';
  const [w, h] = L.size(), was = u.value.map((v) => v.toArray()); let bad = 0, n = 0;
  for (let age = 0.05; age < 2; age += 0.15) { u.value.forEach((v, i) => v.set(i - 1, i * 0.7 - 0.7, age, 1)); n++; if (L.bad(L.draw(L.st.camera, w, h, true), w).n) bad++; }
  u.value.forEach((v, i) => v.fromArray(was[i]));
  return { pictures: n, bad };
}`;

/** Puts the mended line into the running page, for one part alone: 'water', 'glow', or 'none' for the page as built. */
export const SWAP = `(a) => {
  const L = window.__lab;
  L.set((f) => a.water ? f.replace(L.FRES, (m, n, x, b, c, d, e) => 'float ' + n + ' = pow(1.0 - clamp(' + (x || c || 'abs(' + (b || d) + ')') + ', 0.0, 1.0), ' + e + ');') : f);
  L.lum.fragmentShader = a.glow ? a.glow : L.lumWas; L.lum.needsUpdate = true;
  return true;
}`;
