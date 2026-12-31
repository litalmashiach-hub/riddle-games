/**
 * TEST ONLY (task MuEH4). The moving water of levels 15 and 24 on Apple's graphics. Uses LAB (lab.ts) for its tools.
 */

/** Random views (camera, moment of the water, ring) of the open level: broken pixels as built, and, as a control, with the old unclamped line put back. */
export const SWEEP = `async (a) => {
  const L = window.__lab, st = L.st, [w, h] = L.size(), o = L.waters[0], M = o.material, u = M.uniforms, out = { size: [w, h], views: 0, over1: 0, fresNaN: 0, bad: 0, badAt: [], controlViews: 0, controlWater: 0, controlWhole: 0, timeMoves: null, ringViews: 0 };
  const twin = (f) => { const m = M.clone(); m.uniforms = u; m.fragmentShader = f; return m; };
  const probe = twin(L.probe(M.fragmentShader)), old = twin(M.fragmentShader.replace(L.FRES, (m, n, x, b, c, d, e) => 'float ' + n + ' = pow(1.0 - max(' + (x || c || 'abs(' + (b || d) + ')') + ', 0.0), ' + e + ');'));
  out.controlDiffers = old.fragmentShader !== M.fragmentShader;
  let seed = a.seed || 11; const rnd = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
  const hit = (px, k) => { for (let i = k; i < px.length; i += 4) if (L.F(px[i]) === 1) return true; return false; };
  const cam = st.camera, p0 = cam.position.clone(), dir = cam.getWorldDirection(p0.clone()), T = p0.clone().addScaledVector(dir, p0.length() * 0.95), end = performance.now() + a.ms, t00 = u.uTime ? u.uTime.value : null;
  while (performance.now() < end && out.views < a.max) {
    const t = u.uTime.value, s = u.uSplash.value.clone(), k = cam.clone(); k.parent = null;
    if (out.views % 4) { const x = p0.x - T.x, y = p0.y - T.y, z = p0.z - T.z, R = Math.hypot(x, y, z) * (0.6 + 0.8 * rnd()), A = Math.atan2(x, z) + (rnd() - 0.5) * 1.4, O = rnd() < 0.6 ? 0.25 + 0.5 * rnd() : 0.7 + 0.65 * rnd(); k.position.set(T.x + R * Math.sin(O) * Math.sin(A), T.y + R * Math.cos(O), T.z + R * Math.sin(O) * Math.cos(A)); k.lookAt(T.x, T.y, T.z); }
    k.updateMatrixWorld(true); k.matrixWorldInverse.copy(k.matrixWorld).invert();
    u.uTime.value = rnd() * 600; if (rnd() < 0.6) { out.ringViews++; u.uSplash.value.set((Math.floor(rnd() * 7) - 3) * 1.05, (Math.floor(rnd() * 7) - 3) * 1.05, u.uTime.value - rnd() * 3.5, 1); } else u.uSplash.value.w = 0;
    try {
      o.material = probe; let px = L.draw(k, w, h, true); const over = hit(px, 2); if (over) out.over1++; if (hit(px, 1)) out.fresNaN++;
      o.material = M; const b = L.bad(L.draw(k, w, h, false), w); if (b.n) { out.bad++; const all = [], who = []; st.scene.traverseVisible((q) => { if (q.isMesh || q.isPoints || q.isSprite || q.isLine) all.push(q); }); const raw = L.draw(k, w, h, false), i0 = (b.at[0][1] * w + b.at[0][0]) * 4, val = [0, 1, 2].map((c) => String(L.F(raw[i0 + c]))); if ((out.who ??= []).length < 6) { for (const q of all) { q.visible = false; if (!L.bad(L.draw(k, w, h, false), w).n) { const m = Array.isArray(q.material) ? q.material[0] : q.material; who.push([q.type, q.count, q.geometry.type, m.type, m.color && m.color.getHexString(), !!m.flatShading, q === o ? 'THE WATER' : (m.fragmentShader || '').slice(0, 80)]); } q.visible = true; } out.who.push({ who, val, at: b.at, cam: k.position.toArray(), look: T.toArray(), t: u.uTime.value, s: u.uSplash.value.toArray() }); } if (out.badAt.length < 5) out.badAt.push([b.n, b.at[0], +u.uTime.value.toFixed(2)]); }
      if (over) { out.controlViews++; o.material = old; if (L.bad(L.draw(k, w, h, true), w).n) out.controlWater++; if (L.bad(L.draw(k, w, h, false), w).n) out.controlWhole++; }
    } finally { o.material = M; u.uTime.value = t; u.uSplash.value.copy(s); }
    out.views++; await new Promise((r) => setTimeout(r, 0));
  }
  probe.dispose(); old.dispose(); out.timeMoves = [t00, u.uTime.value]; return out;
}`;

/** The clock and the ring of the water that is drawn. */
export const CLOCK = `() => { const st = window.__taps.three(); let u = null; st && st.scene.traverse((o) => { if (o.material && o.material.uniforms && o.material.uniforms.uSplash) u = o.material.uniforms; }); return u && { t: u.uTime.value, age: u.uTime.value - u.uSplash.value.z, on: u.uSplash.value.w, x: u.uSplash.value.x, z: u.uSplash.value.y, cam: st.camera.position.toArray().map((v) => +v.toFixed(2)) }; }`;

/** Pictures of the level drawn in \`ms\`, and the time that one drawing takes with the graphics made to finish. */
export const RATE = `async (a) => {
  const st = window.__taps.three(), gl = st.gl, real = gl.render; let n = 0, frames = 0, go = true; const gaps = []; let last = 0;
  gl.render = function (s, c) { if (s === st.scene) { n++; const t = performance.now(); if (last) gaps.push(t - last); last = t; } return real.call(this, s, c); };
  const tick = () => { frames++; if (go) requestAnimationFrame(tick); }; requestAnimationFrame(tick);
  const t0 = performance.now(); await new Promise((r) => setTimeout(r, a.ms)); const s = (performance.now() - t0) / 1000; go = false; gl.render = real;
  gaps.sort((x, y) => x - y); return { seconds: +s.toFixed(1), drawingsPerSecond: +(n / s).toFixed(1), screenFramesPerSecond: +(frames / s).toFixed(1), middleGapMs: Math.round(gaps[gaps.length >> 1] || 0) };
}`;
export const COST = `async (a) => {
  const L = window.__lab, st = L.st, [w, h] = L.size(), T = L.newTarget(w, h), px = new Uint16Array(4), gl = st.gl, one = (n) => { const was = gl.getRenderTarget(); gl.setRenderTarget(T); const t = performance.now(); for (let i = 0; i < n; i++) gl.render(st.scene, st.camera); gl.readRenderTargetPixels(T, 0, 0, 1, 1, px); const d = performance.now() - t; gl.setRenderTarget(was); return d / n; };
  const v = []; one(3); for (let i = 0; i < a.n; i++) { v.push(one(5)); await new Promise((r) => setTimeout(r, 20)); } T.dispose(); v.sort((x, y) => x - y); return { middleMs: +v[v.length >> 1].toFixed(2), lowMs: +v[0].toFixed(2), highMs: +v[v.length - 1].toFixed(2), drawings: a.n * 5 };
}`;
/** Takes the 3D context away and gives it back, as iOS does to a page in the background. */
export const LOSE = `async () => { const g = window.__taps.three().gl.getContext(), x = g.getExtension('WEBGL_lose_context'); if (!x) return 'no extension'; x.loseContext(); await new Promise((r) => setTimeout(r, 1500)); x.restoreContext(); await new Promise((r) => setTimeout(r, 6000)); return 'lost ' + window.__taps.three().gl.getContext().isContextLost(); }`;
