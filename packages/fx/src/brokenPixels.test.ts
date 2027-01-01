import { readFileSync, readdirSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { LuminanceMaterial } from 'postprocessing';
import { describe, expect, it } from 'vitest';
import { guardGlowShader } from './PostFX';

const REPO = join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..');

/** Every source file of the game. */
function sources(repo: string): string[] {
  const files: string[] = [];
  const walk = (dir: string) => {
    for (const e of readdirSync(dir, { withFileTypes: true })) {
      if (e.name === 'node_modules' || e.name.startsWith('.') || e.name.startsWith('dist')) continue;
      const path = join(dir, e.name);
      if (e.isDirectory()) walk(path);
      else if (/\.tsx?$/.test(e.name) && !/\.test\.tsx?$/.test(e.name)) files.push(path);
    }
  };
  for (const top of ['apps', 'levels', 'packages']) walk(join(repo, top));
  return files;
}

/** The parts of `text` between the commas (or the given signs) that stand in no bracket. */
function parts(text: string, sign = /,/): string[] {
  const out = [''];
  let depth = 0;
  for (const c of text) {
    if (c === '(' || c === '[') depth++;
    if (c === ')' || c === ']') depth--;
    if (depth === 0 && sign.test(c)) out.push('');
    else out[out.length - 1] += c;
  }
  return out.map((p) => p.trim());
}

/** What each pow() of a source's shaders raises to a power, on one line. Comments and Math.pow() don't count. */
function raised(source: string): string[] {
  const code = source.replace(/\/\*[\s\S]*?\*\/|\/\/.*/g, '').replace(/\s+/g, ' ');
  return [...code.matchAll(/(?<![\w.])pow ?\(/g)].map((m) => {
    const from = m.index + m[0].length;
    let to = from;
    for (let depth = 1; depth > 0 && to < code.length; to++) depth += code[to] === '(' ? 1 : code[to] === ')' ? -1 : 0;
    return parts(code.slice(from, to - 1))[0];
  });
}

const isNumber = (x: string) => /^(\d+\.?\d*|\.\d+)$/.test(x);
const atMostOne = (x = '') => isNumber(x) && Number(x) <= 1;

/** Whether a piece of shader code can be seen, as it is written, to be never below zero. Says no where it can't tell. */
function neverBelowZero(x = ''): boolean {
  // A choice (a ? b : c) can begin with abs( and still be anything.
  if (/[?<>]/.test(x)) return false;
  if (isNumber(x)) return true;
  /** `x` as one call, name(given), and nothing beside it. */
  const callOf = (x: string) => {
    const call = parts(x, /[-+*/]/).length === 1 && /^(\w+) ?\((.*)\)$/.exec(x);
    return call ? { name: call[1], given: parts(call[2]) } : null;
  };
  const terms = parts(x, /[-+]/);
  if (terms.length > 1) {
    // Of sums, only 1.0 - clamp(..., 0.0, 1.0) and 1.0 - min(..., 1.0).
    const less = terms.length === 2 && x.startsWith(`${terms[0]} -`) && Number(terms[0]) === 1 ? callOf(terms[1]) : null;
    return less?.name === 'min' ? less.given.some((g) => atMostOne(g)) : less?.name === 'clamp' && atMostOne(less.given[2]);
  }
  const factors = parts(x, /\*/);
  if (factors.length > 1) return factors.every((f) => neverBelowZero(f));
  const call = callOf(x);
  if (call?.name === 'max') return call.given.some((g) => neverBelowZero(g));
  if (call?.name === 'min') return call.given.every((g) => neverBelowZero(g));
  if (call?.name === 'clamp') return neverBelowZero(call.given[1]);
  return call?.name === 'abs' || call?.name === 'length';
}

/**
 * Powers whose number is never below zero for a reason that its own words don't show. Before you add one, write a
 * square as x * x, or put max(..., 0.0) or clamp(..., 0.0, 1.0) around the number.
 */
const KNOWN: Record<string, string[]> = {
  'levels/06-explorers-guardians/src/BioWater.tsx': [
    // Half a sine and a half: 0 to 1.
    '0.5 + 0.5 * sin(t * (1.5 + r * 3.0) + r * 40.0)',
    'rings',
    // One part of a unit vector: at most 1, and only looking straight down.
    '1.0 - max(viewDir.y, 0.0)',
    'wave',
  ],
};

describe('the glow', () => {
  it('passes over pixels that are no number', () => {
    const installed = new LuminanceMaterial(true).fragmentShader;
    const guarded = guardGlowShader(installed);
    // If postprocessing changes its shader, this fails: look again at how one NaN pixel gets into the blur.
    expect(guarded).toContain('floatBitsToUint(texel)');
    expect(guarded.indexOf('floatBitsToUint')).toBeLessThan(guarded.indexOf('luminance(texel.rgb)'));
    expect(guardGlowShader(guarded)).toBe(guarded);
  });

  it('has that guard on every <Bloom> of the game', () => {
    const blooms = sources(REPO).flatMap((f) => (readFileSync(f, 'utf8').match(/<Bloom(?:\s[^>]*|\/)>/g) ?? []).map((tag) => ({ file: relative(REPO, f), tag })));
    expect(blooms.length).toBeGreaterThan(0);
    // Without its ref, one broken pixel would black out the whole scene again.
    expect(blooms.filter((b) => !b.tag.includes('ref={guardGlow}'))).toEqual([]);
  });
});

describe('the shaders of the game', () => {
  // GLSL leaves pow() of a number below zero undefined: it may be NaN, also where rounding alone takes it there.
  it('never raise a number to a power that could be below zero', () => {
    const open: Record<string, string[]> = {};
    let seen = 0;
    for (const f of sources(REPO)) {
      const all = raised(readFileSync(f, 'utf8'));
      seen += all.length;
      const bad = all.filter((x) => !neverBelowZero(x));
      if (bad.length) open[relative(REPO, f)] = bad;
    }
    expect(open).toEqual(KNOWN);
    expect(seen).toBeGreaterThan(15);
  });

  it('are read as they are meant here', () => {
    const verdict = (glsl: string) => raised(glsl).map((x) => neverBelowZero(x));
    // Level 14's ripples, and level 15's water, before they were mended.
    expect(verdict('exp(-pow((dist - front) * 7.0, 2.0)) - pow(min(d.y, 0.0) * 3.0, 2.0)')).toEqual([false, false]);
    expect(verdict('pow(1.0 - max(dot(V, nrm), 0.0), 2.5); pow(1. - abs(dot(V, nrm)), 2.); pow(c, 2.0)')).toEqual([false, false, false]);
    expect(verdict('pow(1.0 - clamp(dot(V, nrm), 0.0, 1.0), 2.5); pow(max(0.0, n - 0.72) * 3.6, 6.0)')).toEqual([true, true]);
    expect(verdict('pow(1.0 - clamp(c, 0.0, 1.0) * 2.0, 2.0); pow(1.0 - min(0.5, c) * f(2.0), 2.0); pow(-c, 2.0)')).toEqual([false, false, false]);
    expect(verdict('Math.pow(x, 2); // pow(x, 2.0)')).toEqual([]);
  });
});
