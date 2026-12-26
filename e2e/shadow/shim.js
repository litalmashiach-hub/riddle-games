// TEST ONLY (XdnYH). First script of the page. mode=plain: the game as it is (basic: built with shadows 'basic'). mode=never: every shadow comparison answers 0, as WebKit's
// ANGLE says it does on a GPU below Apple family 3. mode=manual: the same comparison worked out in the shader, without a compare sampler.
(() => {
  const q = new URLSearchParams(location.search), mode = q.get('mode') || 'plain';
  const P = WebGL2RenderingContext.prototype, C = HTMLCanvasElement.prototype;
  const get = C.getContext;
  C.getContext = function (t, a) { return get.call(this, t, /^webgl/.test(t) ? { ...a, preserveDrawingBuffer: true } : a); };
  let replaced = 0, draws = 0;
  if (mode === 'never' || mode === 'manual') {
    const src = P.shaderSource;
    P.shaderSource = function (s, text) {
      if (text.includes('texture( shadowMap, vec3(')) {
        replaced++;
        const fn = mode === 'never' ? 'float cmp_( sampler2DShadow m, vec3 p ) { return 0.0; }\n'
          : `float cmp_( sampler2D m, vec3 p ) {
  ivec2 n = textureSize( m, 0 ); vec2 u = p.xy * vec2( n ) - 0.5; vec2 f = fract( u ); ivec2 i = ivec2( floor( u ) ); ivec2 z = ivec2( 0 ); ivec2 x = n - 1;
  float a = step( p.z, texelFetch( m, clamp( i, z, x ), 0 ).r ), b = step( p.z, texelFetch( m, clamp( i + ivec2( 1, 0 ), z, x ), 0 ).r );
  float c = step( p.z, texelFetch( m, clamp( i + ivec2( 0, 1 ), z, x ), 0 ).r ), d = step( p.z, texelFetch( m, clamp( i + ivec2( 1, 1 ), z, x ), 0 ).r );
  return mix( mix( a, b, f.x ), mix( c, d, f.x ), f.y );
}\n`;
        text = text.replaceAll('texture( shadowMap, vec3(', 'cmp_( shadowMap, vec3(').replace('float interleavedGradientNoise(', fn + 'float interleavedGradientNoise(');
      }
      if (mode === 'manual') text = text.replaceAll('sampler2DShadow', 'sampler2D');
      return src.call(this, s, text);
    };
    if (mode === 'manual') {
      const par = P.texParameteri;
      P.texParameteri = function (t, n, v) {
        if (n === this.TEXTURE_COMPARE_MODE && v === this.COMPARE_REF_TO_TEXTURE) {
          par.call(this, t, this.TEXTURE_MAG_FILTER, this.NEAREST); par.call(this, t, this.TEXTURE_MIN_FILTER, this.NEAREST);
          return par.call(this, t, n, this.NONE);
        }
        return par.call(this, t, n, v);
      };
    }
  }
  for (const k of ['drawElements', 'drawArrays', 'drawElementsInstanced', 'drawArraysInstanced']) { const f = P[k]; P[k] = function (...a) { draws++; return f.apply(this, a); }; }
  const errors = []; addEventListener('error', (e) => errors.push(String(e.message) + ' ' + String(e.error && e.error.stack).slice(0, 500)));
  const err = console.error; console.error = (...a) => { errors.push(a.map((x) => String(x && x.stack ? x + ' ' + x.stack : x)).join(' ').slice(0, 700)); err(...a); };
  if (!q.has('i')) return;
  const wait = (ms) => new Promise((r) => setTimeout(r, ms)), frame = () => new Promise((r) => requestAnimationFrame(r));
  const pic = () => [...document.querySelectorAll('canvas')].sort((a, b) => b.width * b.height - a.width * a.height)[0];
  const shot = async (name) => {
    await frame(); const c = pic(), gl = c.getContext('webgl2'), w = c.width, h = c.height, px = new Uint8Array(w * h * 4), was = gl.getParameter(gl.FRAMEBUFFER_BINDING), pack = gl.getParameter(gl.PIXEL_PACK_BUFFER_BINDING);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null); gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, px); gl.bindFramebuffer(gl.FRAMEBUFFER, was); gl.bindBuffer(gl.PIXEL_PACK_BUFFER, pack);
    await fetch(`/shot?tag=${q.get('tag')}&mode=${mode}&i=${q.get('i')}&name=${name}-${w}x${h}`, { method: 'POST', body: px.buffer });
  };
  (async () => {
    const t0 = Date.now(); let go, r = {};
    try {
      while (!(go = [...document.querySelectorAll('button')].find((b) => /let.s go/i.test(b.textContent)))) { if (Date.now() - t0 > 120000) throw new Error('no rules card'); await wait(200); }
      while (!pic() || draws < 20) { if (Date.now() - t0 > 140000) throw new Error('nothing drawn'); await wait(100); }
      r.firstMs = Date.now() - t0; await shot('first'); go.click();
      await wait(1000); const d = draws, t = Date.now();
      while (Date.now() - t < 5000 || (draws - d < 600 && Date.now() - t < 20000)) await wait(200);
      await shot('settled');
      const gl = window.__stage && window.__stage.gl;
      r.stage = gl ? { shadows: gl.shadowMap.enabled, type: gl.shadowMap.type, canvas: [pic().width, pic().height] } : null;
    } catch (e) { r.fail = String(e); }
    parent.postMessage({ ...r, i: +q.get('i'), mode, replaced, draws, ms: Date.now() - t0, errors: errors.slice(0, 5) }, '*');
  })();
})();
