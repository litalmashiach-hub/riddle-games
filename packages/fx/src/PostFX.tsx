import { Bloom, EffectComposer, SMAA, ToneMapping, Vignette } from '@react-three/postprocessing';
import { ToneMappingMode, type BloomEffect } from 'postprocessing';
import { useSettings } from './settings';

const READ = 'vec4 texel=texture2D(inputBuffer,vUv);';

/**
 * Bloom's first step, made deaf to broken pixels. Bloom blurs the picture over its whole width, so one pixel that is
 * NaN or infinite makes every pixel NaN, and the scene goes black (Sparkles.tsx and level 15's water each did it once).
 * Such a pixel now gives no glow, and stays the one dot it is.
 *
 * It looks at the number's bits, because a graphics driver may assume that NaN never happens and drop isnan().
 * Every other pixel is read as before. Unchanged if the line is not there, or already guarded.
 */
export function guardGlowShader(fragmentShader: string): string {
  if (fragmentShader.includes('floatBitsToUint')) return fragmentShader;
  return fragmentShader.replace(
    READ,
    `${READ}if(any(equal(floatBitsToUint(texel)&uvec4(0x7f800000u),uvec4(0x7f800000u))))texel=vec4(0.0);`,
  );
}

/** Given to <Bloom> as its ref: it runs before the effect's first picture, which compiles the shader. */
function guardGlow(bloom: BloomEffect | null) {
  if (!bloom) return;
  const { luminanceMaterial } = bloom;
  luminanceMaterial.fragmentShader = guardGlowShader(luminanceMaterial.fragmentShader);
  luminanceMaterial.needsUpdate = true;
}

/**
 * Shared post-processing: bloom, vignette, filmic tone mapping, SMAA.
 * Note: N8AO (ambient occlusion) crashes with three 0.187, so it is left out for now.
 */
export function PostFX() {
  const high = useSettings((s) => s.quality) === 'high';
  return high ? (
    <EffectComposer multisampling={0} enableNormalPass={false}>
      <Bloom ref={guardGlow} mipmapBlur luminanceThreshold={0.85} luminanceSmoothing={0.2} intensity={0.9} />
      <ToneMapping mode={ToneMappingMode.ACES_FILMIC} />
      <Vignette offset={0.3} darkness={0.55} />
      <SMAA />
    </EffectComposer>
  ) : (
    <EffectComposer multisampling={0} enableNormalPass={false}>
      <Bloom ref={guardGlow} mipmapBlur luminanceThreshold={0.9} intensity={0.6} />
      <ToneMapping mode={ToneMappingMode.ACES_FILMIC} />
      <Vignette offset={0.3} darkness={0.5} />
    </EffectComposer>
  );
}
