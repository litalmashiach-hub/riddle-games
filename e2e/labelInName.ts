import type { CDPSession, Page, TestInfo } from '@playwright/test';

/**
 * Label in Name (WCAG 2.5.3), the rule that Voice Control on an iPhone or iPad leans on: a player says "Tap" and
 * the words they see on a control, and iOS finds the control whose spoken name starts with those words. So every
 * control that shows words has a spoken name that starts with exactly those words, as one unbroken run. VoiceOver's
 * extra detail may follow them ("Pour into 3 L, the 3 litre jug"), never stand between them or before them: a name
 * that says something else ("Take back last move" on a button that shows "Undo"), puts a word between the shown
 * ones ("Pour into the 3 litre jug" for "Pour into 3 L"), or puts them later ("Cross, pick 1 or 2 explorers" for
 * "Pick 1 or 2 explorers") leaves the control out of Voice Control's reach.
 *
 * Why so strict: W3C's test for the rule (ACT rule 2ee8b8) fails a name whose shown words are not one unbroken run
 * (its Failed Example 9: "Download specification" named "Download the specification"; also failure F96), and
 * people who tested iOS Voice Control (Deque, TPGi) found that it answers only when the name starts with the
 * shown words. WCAG's own note calls the words at the start the best practice. Apple does not document its match.
 *
 * What counts:
 * - A control is a button, link, switch, tab, checkbox or the like that is drawn on the screen now, is in the
 *   accessibility tree, and is not switched off with `disabled`. One that is only dimmed (`aria-disabled`) still
 *   counts: Voice Control can still tap it, and the game answers such a tap with a note.
 * - Its visible words are the text drawn inside it, wherever VoiceOver is told to skip it (`aria-hidden`) or not:
 *   what matters is what the eye sees. Text that is not drawn (hidden, `display: none`, the 1-pixel `sr-only`
 *   box) is left out, and so is text the control names as its description (`aria-describedby`, such as a level
 *   card's tagline or a switch's line of help): that is read after the name, not as it.
 * - Letter case, punctuation, emoji, arrows and signs such as "+" are ignored: "Row across ➜" is the words "row
 *   across", and "Son + Guard" is "son guard" (the names keep the "+", which VoiceOver reads as "plus").
 * - The name starts with the visible words, all of them, in the same order, with no word of its own before or
 *   between them. Whatever follows them is free.
 * - Two exceptions, listed here and in each report, each with its reason (`SHORT_FORMS`, `LEADS`): a unit's short
 *   form may be said as its word ("Zip, 1 minute" for "Zip · 1 min"), and a level card on the map may say "Level"
 *   before the number it shows. Nothing else.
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
  /** Why it fails: a shown word missing or said otherwise, the shown words in another order, words of the name's own between the shown ones, or the shown words not first. */
  why: string;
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
  /** Names that pass only by one of the listed exceptions (`SHORT_FORMS`, `LEADS`): listed in the report, with the exception. */
  readonly excepted = new Map<string, { role: string; name: string; words: string; by: string }>();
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
    const found = await page.evaluate(collectControls, { selector: CONTROLS, leads: LEADS.map((l) => l.selector) });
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
      const lead = c.lead >= 0 ? LEADS[c.lead] : undefined;
      const verdict = matchLabel(tokens(name), tokens(words), lead?.words);
      if (!verdict.ok) gaps.push({ screen, role, name, words, tag: c.tag, why: verdict.why });
      else if (verdict.by.length) {
        const key = `${role}: ${name} / ${words}`;
        if (!this.excepted.has(key)) this.excepted.set(key, { role, name, words, by: verdict.by.join('; ') });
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
      const key = `${g.role} shows "${g.words}" but is named "${g.name}": ${g.why}`;
      seen.set(key, [...(seen.get(key) ?? []), g.screen]);
    }
    return [...seen].map(([k, screens]) => `${k} (${screens[0]}${screens.length > 1 ? `, and ${screens.length - 1} more screens` : ''})`);
  }

  /** Puts the lists in the test's report, so that the exempt and the allowed are seen as well as the faults. */
  async report(testInfo: TestInfo) {
    const lines = [
      `${this.screens} screens, ${this.checked} checks of controls with words.`,
      'Rule: the name starts with the shown words, as one unbroken run. Listed exceptions:',
      `  units said in full: ${Object.entries(SHORT_FORMS).map(([k, v]) => `"${k}" as ${v.map((w) => `"${w}"`).join(' or ')}`).join(', ')}`,
      ...LEADS.map((l) => `  ${l.selector}: ${l.why}`),
      '',
      `Gaps (${this.gapLines().length}):`,
      ...this.gapLines().map((l) => `  ${l}`),
      '',
      `Icon only, no visible words, exempt (${this.iconOnly.size}):`,
      ...[...this.iconOnly.values()].map((c) => `  ${c.role} "${c.name}" (first seen: ${c.screen})`),
      '',
      `Pass by a listed exception (${this.excepted.size}):`,
      ...[...this.excepted.values()].map((c) => `  ${c.role} shows "${c.words}", named "${c.name}" (${c.by})`),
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
 * Exception 1, units of measure: short forms drawn on the screen, and the words a name may say in their place.
 * VoiceOver can read "min" as "minimum", so the names say "minutes" in full (levels 5 and 9: "Cross, 10 minutes"
 * for "Cross ➜ 10 min"). W3C's test leaves abbreviations out of its scope. A player who says "Tap Cross" is heard
 * either way. Keep this list to units of measure.
 */
export const SHORT_FORMS: Record<string, string[]> = {
  min: ['minute', 'minutes'],
  l: ['litre', 'litres'],
};

/**
 * Exception 2, words a name may say before the shown ones, on the controls that the selector picks out, each with
 * its reason. Only the words listed, only there, and the shown words must still follow as one unbroken run.
 */
export const LEADS: { selector: string; words: string[]; why: string }[] = [
  {
    // "Level 7: Three Jealous Couples, 2 of 3 stars" on a card that shows "7" in a medallion over "Three Jealous
    // Couples". Without "Level", VoiceOver would say a bare number. The wide card shows "LEVEL 7" and passes anyway.
    selector: '[data-map-card]',
    words: ['level'],
    why: 'a map card may say "Level" before the number it shows, so that VoiceOver does not read a bare number',
  },
];

/** True if the name's word `n` stands for the shown word `w`: the same word, or a listed unit's short form. */
const same = (n: string, w: string) => n === w || !!SHORT_FORMS[w]?.includes(n);

/**
 * The rule: `name` starts with every word of `want`, in order, with nothing between (after `lead`'s words, if the
 * control has a listed lead). `by` lists the exceptions it needed. `why` says, for a fault, which way it fails.
 */
export function matchLabel(name: string[], want: string[], lead?: string[]): { ok: true; by: string[] } | { ok: false; why: string } {
  const run = (from: number) => want.every((w, i) => from + i < name.length && same(name[from + i], w));
  const shortForms = (from: number) => want.some((w, i) => name[from + i] !== w);
  if (run(0)) return { ok: true, by: shortForms(0) ? ['a unit said in full'] : [] };
  if (lead && lead.every((w, i) => name[i] === w) && run(lead.length)) {
    const by = [LEADS.find((l) => l.words === lead)?.why ?? `"${lead.join(' ')}" before the shown words`];
    if (shortForms(lead.length)) by.push('a unit said in full');
    return { ok: true, by };
  }
  // Where the run should start: after the listed lead, if the name has it.
  const start = lead && lead.every((w, i) => name[i] === w) ? lead.length : 0;
  if (sameWords(name.slice(start, start + want.length), want)) return { ok: false, why: REORDERED };
  for (let at = 1; at < name.length; at++) if (run(at)) return { ok: false, why: 'the shown words are not first' };
  for (let at = 1; at + want.length <= name.length; at++) {
    if (sameWords(name.slice(at, at + want.length), want)) return { ok: false, why: `${REORDERED}, and not first` };
  }
  if (spread(name, want)) return { ok: false, why: 'words of the name\'s own stand between the shown words' };
  if (sameWords(name, want, true)) return { ok: false, why: `${REORDERED}, with words of the name's own among them` };
  return { ok: false, why: 'a shown word is missing, or said otherwise' };
}

/** Why a name fails whose words are all the shown ones, but in another order ("Over fly" for "Fly over"). */
const REORDERED = 'the shown words are said in another order';

/**
 * True if `name` holds every word of `want`, each its own word of the name (a unit's short form counts, as in
 * `same`), whatever the order. With `more`, the name may hold other words too; without, it holds those words alone.
 * Only a reason for a name that already fails: it never lets one pass.
 */
function sameWords(name: string[], want: string[], more = false) {
  if (!more && name.length !== want.length) return false;
  const used = new Set<number>();
  // Each shown word takes the same word first, and a short form's full word only where the same word is not there.
  const take = (w: string, exact: boolean) => {
    const at = name.findIndex((n, i) => !used.has(i) && (exact ? n === w : same(n, w)));
    if (at < 0) return false;
    used.add(at);
    return true;
  };
  const rest = want.filter((w) => !take(w, true));
  return rest.every((w) => take(w, false));
}

/** True if every word of `want` is in `name`, in order, with other words between: the fault the old rule let through. */
function spread(name: string[], want: string[]) {
  let at = 0;
  for (const w of want) {
    while (at < name.length && !same(name[at], w)) at++;
    if (at === name.length) return false;
    at++;
  }
  return true;
}

/**
 * Runs in the page: marks each control drawn on the screen with `data-lin-probe`, and reads the words drawn
 * inside it. Kept free of outside names, as Playwright sends its source to the page.
 */
function collectControls({ selector, leads }: { selector: string; leads: string[] }): { i: number; words: string; tag: string; lead: number }[] {
  const out: { i: number; words: string; tag: string; lead: number }[] = [];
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
    out.push({ i, words: parts.join(' '), tag: el.outerHTML.replace(/\sdata-lin-probe="\d+"/, '').slice(0, 160), lead: leads.findIndex((l) => el.matches(l)) });
    i++;
  }
  return out;
}
