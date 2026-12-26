/**
 * TEST ONLY, branch test/store-light-set-3df35a8-Lcqia, never for merging.
 * Apple's simulator seems to answer every hardware shadow comparison (`sampler2DShadow`) with "in shadow", so the
 * game loses its sunlight there. In mode "lit" the same comparison is worked out in the shader instead: the four
 * depths around the point are read one by one, each is compared as the hardware would (reference <= stored depth),
 * and the four answers are blended by the point's place between them, which is what LINEAR filtering of a compare
 * sampler does. Nothing else of the game's drawing is touched: no light, colour, exposure or size.
 * (The idea and the first shader are from branch test/shadow-probe-3df35a8-XdnYH, e2e/shadow/shim.js.)
 *
 * Modes: plain = the game untouched; lit = the comparison in the shader; never = every comparison answers 0
 * (what the simulator is thought to do; only for trying that in other browsers).
 */
export type Light = 'plain' | 'lit' | 'never';

/**
 * What to shoot, in passes: "plain:08-hollow;lit:01-river,08-hollow". Each pass is a fresh load of the page, since
 * the shaders are made once. The pass is remembered over the reload.
 */
const PASS = 'shoot:pass';
const params = new URLSearchParams(location.search);
export const PLAN: { light: Light; scenes: string[] }[] = (params.get('plan') ?? import.meta.env.VITE_SHOOT_PLAN ?? '')
  .split(';')
  .filter(Boolean)
  .map((part: string) => {
    const [light, scenes] = part.split(':');
    return { light: light as Light, scenes: scenes.split(',') };
  });
const pass = Number(sessionStorage.getItem(PASS) ?? 0);
export const NOW = PLAN[pass];
/** Goes on to the next pass by loading the page again. False when this was the last one. */
export function nextPass() {
  if (pass + 1 >= PLAN.length) return false;
  sessionStorage.setItem(PASS, String(pass + 1));
  location.reload();
  return true;
}

const NEVER = 'float shootCompare( sampler2DShadow m, vec3 p ) { return 0.0; }\n';
const LIT = `float shootCompare( sampler2D m, vec3 p ) {
  ivec2 n = textureSize( m, 0 ); vec2 u = p.xy * vec2( n ) - 0.5; vec2 f = fract( u ); ivec2 i = ivec2( floor( u ) ); ivec2 z = ivec2( 0 ); ivec2 x = n - 1;
  float a = step( p.z, texelFetch( m, clamp( i, z, x ), 0 ).r ), b = step( p.z, texelFetch( m, clamp( i + ivec2( 1, 0 ), z, x ), 0 ).r );
  float c = step( p.z, texelFetch( m, clamp( i + ivec2( 0, 1 ), z, x ), 0 ).r ), d = step( p.z, texelFetch( m, clamp( i + ivec2( 1, 1 ), z, x ), 0 ).r );
  return mix( mix( a, b, f.x ), mix( c, d, f.x ), f.y );
}\n`;

export function installLight() {
  const mode: Light = NOW?.light ?? 'plain';
  const stats = { mode, shaders: 0, samplers: 0 };
  (window as any).__shootLight = stats;
  if (mode === 'plain') return;
  const P = WebGL2RenderingContext.prototype;
  const shaderSource = P.shaderSource;
  P.shaderSource = function (s, text) {
    if (text.includes('texture( shadowMap, vec3(')) {
      stats.shaders++;
      text = text.replaceAll('texture( shadowMap, vec3(', 'shootCompare( shadowMap, vec3(').replace('float interleavedGradientNoise(', (mode === 'lit' ? LIT : NEVER) + 'float interleavedGradientNoise(');
    }
    if (mode === 'lit') text = text.replaceAll('sampler2DShadow', 'sampler2D');
    return shaderSource.call(this, s, text);
  };
  if (mode !== 'lit') return;
  const texParameteri = P.texParameteri;
  P.texParameteri = function (t, n, v) {
    if (n === this.TEXTURE_COMPARE_MODE && v === this.COMPARE_REF_TO_TEXTURE) {
      stats.samplers++;
      texParameteri.call(this, t, this.TEXTURE_MAG_FILTER, this.NEAREST);
      texParameteri.call(this, t, this.TEXTURE_MIN_FILTER, this.NEAREST);
      return texParameteri.call(this, t, n, this.NONE);
    }
    return texParameteri.call(this, t, n, v);
  };
}
