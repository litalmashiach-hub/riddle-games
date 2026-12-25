import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

// Smart Invert (iOS and iPadOS accessibility) shows the page as a negative; WebKit puts pictures and video back by
// inverting them once more, but not a canvas. index.css does the same for the 3D scene's canvas (docs/ios-app.md).
// No browser that the tests can drive matches `inverted-colors`, so the rule itself is checked here.

const here = dirname(fileURLToPath(import.meta.url));
const css = readFileSync(join(here, 'index.css'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');

/** The bodies of every `@media (inverted-colors: inverted)` block, braces matched. */
function invertedBlocks(text: string): string[] {
  const blocks: string[] = [];
  const head = /@media\s*\(\s*inverted-colors\s*:\s*inverted\s*\)\s*\{/g;
  for (let m = head.exec(text); m; m = head.exec(text)) {
    let depth = 1;
    let i = head.lastIndex;
    for (; i < text.length && depth > 0; i++) {
      if (text[i] === '{') depth++;
      else if (text[i] === '}') depth--;
    }
    blocks.push(text.slice(head.lastIndex, i - 1));
  }
  return blocks;
}

/** The declarations of the rules whose selector list holds `canvas`, inside the given CSS. */
function canvasDeclarations(block: string): string[] {
  const out: string[] = [];
  const rule = /([^{}]+)\{([^{}]*)\}/g;
  for (let m = rule.exec(block); m; m = rule.exec(block)) {
    if (m[1].split(',').some((s) => s.trim() === 'canvas')) out.push(m[2]);
  }
  return out;
}

describe('Smart Invert', () => {
  it('inverts the 3D canvas once more, so that the scene keeps its true colours', () => {
    const decls = invertedBlocks(css).flatMap(canvasDeclarations);
    expect(decls).toHaveLength(1);
    const filter = decls[0].match(/(?:^|;)\s*filter\s*:\s*([^;]+)/)?.[1].trim();
    // A plain invert, as WebKit's own style sheet uses for pictures and video. A hue turn on top of it would undo
    // only part of iOS's negative and leave the scene in the wrong colours.
    expect(filter).toBe('invert(100%)');
  });

  it('touches nothing else while Smart Invert is on, so that menus and text follow the setting', () => {
    const blocks = invertedBlocks(css);
    expect(blocks).toHaveLength(1);
    const selectors = [...blocks[0].matchAll(/([^{}]+)\{/g)].map((m) => m[1].trim());
    expect(selectors).toEqual(['canvas']);
  });

  it('leaves the canvas alone when Smart Invert is off', () => {
    const outside = css.replace(/@media\s*\(\s*inverted-colors\s*:\s*inverted\s*\)\s*\{[\s\S]*?\}\s*\}/g, '');
    const plain = [...outside.matchAll(/(^|\})\s*([^{}@]+)\{([^{}]*)\}/g)]
      .filter((m) => m[2].split(',').some((s) => s.trim() === 'canvas'))
      .map((m) => m[3]);
    expect(plain.some((d) => /(^|;)\s*filter\s*:/.test(d))).toBe(false);
  });
});
