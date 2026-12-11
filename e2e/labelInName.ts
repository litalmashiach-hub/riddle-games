import type { CDPSession, Page, TestInfo } from '@playwright/test';

/**
 * Label in Name (WCAG 2.5.3), the rule that Voice Control on an iPhone or iPad leans on: a player says "Tap" and
 * the words they see on a control, and iOS finds the control whose spoken name holds those words. So every
 * control that shows words must have a spoken name that contains them, in the same order. VoiceOver's extra
 * detail may follow them ("Cross, pick 1 or 2 travellers"), but a name that says something else ("Take back
 * last move" on a button that shows "Undo") leaves the control out of Voice Control's reach.
 *
 * What counts:
 * - A control is a button, link, switch, tab, checkbox or the like that is drawn on the screen now, is in the
 *   accessibility tree, and is not switched off with `disabled`. One that is only dimmed (`aria-disabled`) still
 *   counts: Voice Control can still tap it, and the game answers such a tap with a note.
 * - Its visible words are the text drawn inside it, wherever VoiceOver is told to skip it (`aria-hidden`) or not:
 *   what matters is what the eye sees. Text that is not drawn (hidden, `display: none`, the 1-pixel `sr-only`
 *   box) is left out, and so is text the control names as its description (`aria-describedby`, such as a level
 *   card's tagline or a switch's line of help): that is read after the name, not as it.
 * - Letter case, punctuation, emoji and arrows are ignored: "Row across ➜" is the words "row across".
 * - The name holds every visible word, in the same order; its own words may stand between them ("Cast off, First
 *   son and Guard" for "Cast off ➜ Son + Guard"). A unit's short form counts as its word ("1 min" as "1 minute").
 * - A control with no visible words (an icon alone: Sound, Rules, Redo) is exempt, and listed.
 *
 * The name is Chromium's accessible name, the one WebKit hands to VoiceOver and Voice Control too.
 */

export interface NameGap {
  screen: string;
  role: string;
  /** The spoken name. */
  name: string;
  /** The words drawn on the control. */
  words: string;
  tag: string;
}

export interface IconOnly {
  screen: string;
  role: string;
  name: string;
}

/** Everything one walk found: the gaps fail the test, the rest is listed in the report. */
export class LabelInName {
  readonly gaps: NameGap[] = [];
  readonly iconOnly = new Map<string, IconOnly>();
  /** Names that hold the visible words but don't start with them: allowed, and listed, as Apple and WCAG prefer the words first. */
  readonly notFirst = new Map<string, NameGap>();
  /** How many controls with words were checked, over all screens. */
  checked = 0;
  screens = 0;
  private cdp: CDPSession | null = null;

  constructor(readonly page: Page) {}

  private async session() {
    if (!this.cdp) {
      this.cdp = await this.page.context().newCDPSession(this.page);
      await this.cdp.send('DOM.enable');
      await this.cdp.send('Accessibility.enable');
    }
    return this.cdp;
  }

  /** Checks every control on the screen now. Gaps are kept, not thrown, so that one walk lists them all. */
  async check(screen: string): Promise<NameGap[]> {
    const page = this.page;
    const found = await page.evaluate(collectControls, CONTROLS);
    const cdp = await this.session();
    const { root } = await cdp.send('DOM.getDocument', { depth: 0 });
    const gaps: NameGap[] = [];
    this.screens++;
    for (const c of found) {
      const { nodeId } = await cdp.send('DOM.querySelector', { nodeId: root.nodeId, selector: `[data-lin-probe="${c.i}"]` });
      if (!nodeId) continue;
      const { nodes } = await cdp.send('Accessibility.getPartialAXTree', { nodeId, fetchRelatives: false });
      const ax = nodes[0] as any;
      if (!ax || ax.ignored) continue;
      const role = String(ax.role?.value ?? '');
      const name = String(ax.name?.value ?? '').replace(/\s+/g, ' ').trim();
      const words = c.words.replace(/\s+/g, ' ').trim();
      if (!tokens(words).length) {
        const key = `${role}: ${name}`;
        if (!this.iconOnly.has(key)) this.iconOnly.set(key, { screen, role, name });
        continue;
      }
      this.checked++;
      const at = indexOfWords(tokens(name), tokens(words));
      if (at < 0) gaps.push({ screen, role, name, words, tag: c.tag });
      else if (at > 0) {
        const key = `${role}: ${name} / ${words}`;
        if (!this.notFirst.has(key)) this.notFirst.set(key, { screen, role, name, words, tag: c.tag });
      }
    }
    await page.evaluate(() => document.querySelectorAll('[data-lin-probe]').forEach((e) => e.removeAttribute('data-lin-probe')));
    this.gaps.push(...gaps);
    return gaps;
  }

  /** The gaps, one line each, the same control on several screens once. */
  gapLines(): string[] {
    const seen = new Map<string, string[]>();
    for (const g of this.gaps) {
      const key = `${g.role} shows "${g.words}" but is named "${g.name}"`;
      seen.set(key, [...(seen.get(key) ?? []), g.screen]);
    }
    return [...seen].map(([k, screens]) => `${k} (${screens[0]}${screens.length > 1 ? `, and ${screens.length - 1} more screens` : ''})`);
  }

  /** Puts the lists in the test's report, so that the exempt and the allowed are seen as well as the faults. */
  async report(testInfo: TestInfo) {
    const lines = [
      `${this.screens} screens, ${this.checked} checks of controls with words.`,
      '',
      `Gaps (${this.gapLines().length}):`,
      ...this.gapLines().map((l) => `  ${l}`),
      '',
      `Icon only, no visible words, exempt (${this.iconOnly.size}):`,
      ...[...this.iconOnly.values()].map((c) => `  ${c.role} "${c.name}" (first seen: ${c.screen})`),
      '',
      `Named with the words, not first (${this.notFirst.size}):`,
      ...[...this.notFirst.values()].map((c) => `  ${c.role} shows "${c.words}", named "${c.name}"`),
    ];
    await testInfo.attach('label-in-name', { body: lines.join('\n'), contentType: 'text/plain' });
    for (const c of this.iconOnly.values()) testInfo.annotations.push({ type: 'icon only (exempt)', description: `${c.role} "${c.name}"` });
  }
}

/** What a player can tap. Dialogs, pictures and the 3D scene have names too, but are not tapped by name. */
const CONTROLS = 'button, a[href], input:not([type="hidden"]), select, textarea, summary, [role="button"], [role="link"], [role="tab"], [role="switch"], [role="checkbox"], [role="radio"], [role="menuitem"], [role="option"], [role="slider"]';

/** Words, the way Voice Control hears them: letters and digits, any case, any accent; the rest is a space. */
export function tokens(s: string): string[] {
  return s
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim()
    .split(' ')
    .filter(Boolean);
}

/**
 * Short forms drawn on the screen, and the words a name may say in their place. VoiceOver can read "min" as
 * "minimum", so the names say "minutes" in full (levels 5 and 9); a player who says the short form is heard by the
 * words around it. Keep this list to units of measure.
 */
const SHORT_FORMS: Record<string, string[]> = {
  min: ['minute', 'minutes'],
  l: ['litre', 'litres'],
};

/**
 * Where the words `want` begin among `name`'s words, all of them there and in the same order; -1 if not. Words of
 * the name's own may stand between them ("Cast off, First son and Guard" holds "Cast off Son + Guard"): VoiceOver's
 * detail, the "and" for a "+". A word left out, or one said otherwise ("Undo" as "Take back"), is a gap.
 */
export function indexOfWords(name: string[], want: string[]): number {
  const same = (n: string, w: string) => n === w || !!SHORT_FORMS[w]?.includes(n);
  let first = -1;
  let at = 0;
  for (const w of want) {
    while (at < name.length && !same(name[at], w)) at++;
    if (at === name.length) return -1;
    if (first < 0) first = at;
    at++;
  }
  return first;
}

/**
 * Runs in the page: marks each control drawn on the screen with `data-lin-probe`, and reads the words drawn
 * inside it. Kept free of outside names, as Playwright sends its source to the page.
 */
function collectControls(selector: string): { i: number; words: string; tag: string }[] {
  const out: { i: number; words: string; tag: string }[] = [];
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  /** True if this element, or one around it, keeps it from being seen. */
  const unseen = (from: Element | null) => {
    for (let e = from; e; e = e.parentElement) {
      const cs = getComputedStyle(e);
      if (cs.display === 'none' || cs.visibility === 'hidden' || cs.visibility === 'collapse' || Number(cs.opacity) < 0.05) return true;
      const r = e.getBoundingClientRect();
      const clips = cs.overflow !== 'visible' || cs.clip !== 'auto' || cs.clipPath !== 'none';
      if (clips && (r.width <= 1 || r.height <= 1)) return true;
    }
    return false;
  };
  let i = 0;
  for (const el of document.querySelectorAll(selector)) {
    if (el.closest('[aria-hidden="true"], [inert]')) continue;
    if ((el as HTMLButtonElement).disabled) continue;
    const r = el.getBoundingClientRect();
    if (r.width < 2 || r.height < 2 || r.right <= 0 || r.bottom <= 0 || r.left >= vw || r.top >= vh) continue;
    if (unseen(el)) continue;
    // Text that the control reads as its description, not its name.
    const described = (el.getAttribute('aria-describedby') ?? '')
      .split(/\s+/)
      .filter(Boolean)
      .map((id) => document.getElementById(id))
      .filter((e): e is HTMLElement => !!e);
    const parts: string[] = [];
    const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    for (let n = walker.nextNode(); n; n = walker.nextNode()) {
      if (!n.textContent?.trim()) continue;
      const parent = n.parentElement!;
      if (described.some((d) => d.contains(parent))) continue;
      if (unseen(parent)) continue;
      const range = document.createRange();
      range.selectNodeContents(n);
      const drawn = [...range.getClientRects()].some((b) => b.width > 1 && b.height > 1);
      if (drawn) parts.push(n.textContent);
    }
    if (el instanceof HTMLInputElement && ['button', 'submit', 'reset'].includes(el.type)) parts.push(el.value);
    el.setAttribute('data-lin-probe', String(i));
    out.push({ i, words: parts.join(' '), tag: el.outerHTML.replace(/\sdata-lin-probe="\d+"/, '').slice(0, 160) });
    i++;
  }
  return out;
}
