/**
 * TEST ONLY, never for merging (throwaway branch claude/probe-bold-contrast-AG1EP; kit of tasks 92JeU and RLjv9).
 * Task AG1EP adds to the label: prefers-contrast, sample font widths and weights, and a fingerprint of every text's box,
 * colour and whether it is cut off, so runs with Bold Text, Increase Contrast or Button Shapes on can be compared with off.
 * Puts each screen of Apple's accessibility audit on show in the real app build, one after another: the level map,
 * the About and settings screen, level 2's rules card, then every level with the rules card closed
 * (Escape, the game's own key), and level 2's win card. For the win card it plays level 2's shortest solution
 * through the game's own moves list (the buttons a VoiceOver player presses), found by the game's own solver; it
 * paints nothing. It tells the UI test which screen is up through one accessibility label on an unpainted 44-point
 * element (left quarter, mid height), which the UI test touches when its audit of that screen is done; with no
 * touch, the director goes on by itself after two minutes. The label also carries what the web view reports: the
 * text growth the game applied, the system body text size, and whether Reduce Motion reaches the page.
 */
import { solve } from '@riddle/engine';
import { LEVELS } from '../levels';
import { moveChoices } from '../movesList';

type Screen = { name: string; hash: string; rules?: 'open' | 'closed'; win?: boolean };
const lv = (n: number) => LEVELS.find((l) => l.number === n)!;
const at = (n: number) => '#/level/' + lv(n).id;
const SCREENS: Screen[] = [
  // Task AG1EP: Bold Text, Increase Contrast and Button Shapes. The map, About, two rules cards, dense levels, a win card.
  { name: 'map', hash: '#/' },
  { name: 'about', hash: '#/about' },
  { name: 'rules-12', hash: at(12), rules: 'open' },
  { name: 'level-12', hash: at(12), rules: 'closed' },
  { name: 'rules-17', hash: at(17), rules: 'open' },
  { name: 'level-17', hash: at(17), rules: 'closed' },
  ...[26, 5, 33].map((n): Screen => ({ name: 'level-' + String(n).padStart(2, '0'), hash: at(n), rules: 'closed' })),
  { name: 'rules-02', hash: at(2), rules: 'open' },
  { name: 'win-02', hash: at(2), rules: 'closed', win: true },
];

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
async function until(test: () => boolean, ms: number, step = 250) {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    if (test()) return true;
    await sleep(step);
  }
  return false;
}

let marker: HTMLDivElement | null = null;
let acked = false;
const ack = () => (acked = true);
function signal(text: string) {
  if (!marker) {
    marker = document.createElement('div');
    marker.setAttribute('role', 'img');
    marker.style.cssText = 'position:fixed;left:25%;top:50%;width:44px;height:44px;margin:-22px 0 0 -22px;z-index:99999;';
    document.body.appendChild(marker);
    for (const type of ['click', 'pointerdown', 'touchstart']) document.addEventListener(type, ack, true);
  }
  marker.setAttribute('aria-label', text);
  console.log('AUDIT ' + text);
}

/** Widths of one sample in each font the game uses, and in the system's: Bold Text widens a font it boldens. */
function fonts() {
  const T = 'Hamburgefonstiv 0123';
  const SYM = '\u2190\u2192\u2715\u2605\u2713';
  const cases: [string, string, string][] = [
    ['nun', "700 17px Nunito, system-ui, sans-serif", T],
    ['fre', "600 17px Fredoka, system-ui, sans-serif", T],
    ['sys', '400 17px system-ui', T],
    ['body', '-apple-system-body', T],
    ['sym', "700 17px Nunito, system-ui, sans-serif", SYM],
  ];
  const out: string[] = [];
  for (const [k, font, text] of cases) {
    const s = document.createElement('span');
    s.style.cssText = 'position:absolute;left:-9999px;top:0;visibility:hidden;white-space:nowrap;font-size:17px;';
    s.style.font = font;
    s.textContent = text;
    document.body.appendChild(s);
    const w = s.getBoundingClientRect().width;
    const cs = getComputedStyle(s);
    out.push(`${k}=${w.toFixed(2)}/${cs.fontWeight}/${cs.fontSize}`);
    s.remove();
  }
  return out.join(' ');
}

/** Every element with its own visible words: how many, the sum of their boxes, a hash of their colours, and those cut off. */
function layout() {
  let n = 0, area = 0, cut = 0, hash = 0;
  const cuts: string[] = [];
  const mix = (str: string) => { for (let i = 0; i < str.length; i++) hash = (hash * 31 + str.charCodeAt(i)) | 0; };
  for (const el of Array.from(document.body.querySelectorAll<HTMLElement>('*'))) {
    if (el.closest('[data-text-size-probe]') || el.getAttribute('role') === 'img' && el.style.zIndex === '99999') continue;
    const own = Array.from(el.childNodes).some((c) => c.nodeType === 3 && (c.textContent ?? '').trim());
    if (!own) continue;
    const r = el.getBoundingClientRect();
    if (r.width < 1 || r.height < 1) continue;
    const cs = getComputedStyle(el);
    if (cs.visibility === 'hidden' || cs.display === 'none' || Number(cs.opacity) === 0) continue;
    n++;
    area += Math.round(r.width) + Math.round(r.height);
    mix(cs.color + cs.backgroundColor + cs.fontWeight + cs.textShadow + cs.borderColor);
    // Cut off: wider or taller than its own box where that box hides overflow, or reaching past an ancestor that clips.
    let isCut = (el.scrollWidth > el.clientWidth + 1 && cs.overflowX !== 'visible') || (el.scrollHeight > el.clientHeight + 1 && cs.overflowY === 'hidden');
    for (let a = el.parentElement; !isCut && a && a !== document.body; a = a.parentElement) {
      const acs = getComputedStyle(a);
      if (acs.overflowX === 'visible' && acs.overflowY === 'visible') continue;
      if (acs.overflowY === 'auto' || acs.overflowY === 'scroll') break; // a list that scrolls shows the rest when scrolled
      const ar = a.getBoundingClientRect();
      if (r.left < ar.left - 1 || r.right > ar.right + 1 || r.top < ar.top - 1 || r.bottom > ar.bottom + 1) isCut = true;
      break;
    }
    if (isCut) { cut++; if (cuts.length < 4) cuts.push((el.textContent ?? '').trim().slice(0, 18).replace(/\s+/g, '_')); }
  }
  return `txt=${n} box=${area} col=${(hash >>> 0).toString(16)} cut=${cut}${cuts.length ? ':' + cuts.join('|') : ''}`;
}

function env() {
  const probe = document.querySelector('[data-text-size-probe]') as HTMLElement | null;
  const body = probe ? getComputedStyle(probe).fontSize : 'none';
  const grow = document.documentElement.dataset.textGrow ?? '1';
  const mm = (q: string) => (matchMedia(q).matches ? 1 : 0);
  const rm = mm('(prefers-reduced-motion: reduce)');
  const pc = ['more', 'less', 'custom', 'no-preference'].find((v) => mm(`(prefers-contrast: ${v})`)) ?? 'unknown';
  const bt = document.documentElement.hasAttribute('data-bold-text') ? 1 : 0;
  const w = (sel: string) => { const el = document.querySelector(sel); return el ? getComputedStyle(el).fontWeight : '-'; };
  return `bt=${bt} wb=${w('body')}/${w('.font-semibold')}/${w('.font-bold')} grow=${grow} body=${body} rm=${rm} pc=${pc} inv=${mm('(inverted-colors: inverted)')} fc=${mm('(forced-colors: active)')} view=${innerWidth}x${innerHeight} ${fonts()} ${layout()}`;
}

const unfocus = () => (document.activeElement as HTMLElement | null)?.blur?.();
const winCard = () => !!document.querySelector('[role="dialog"][aria-label="Solved!"]');

/** Plays the level's shortest solution by pressing the moves list's buttons, as a VoiceOver player would. */
async function win(n: number): Promise<string> {
  const level = await lv(n).level!.load();
  const rules = level.rules as any;
  const sol = solve(rules);
  if (!sol) return 'no-solution';
  let state = rules.initialState;
  for (const move of sol.moves) {
    const to = rules.key(rules.apply(state, move));
    const choice = moveChoices(rules, state).find((c: any) => rules.key(rules.apply(state, c.move)) === to);
    if (!choice) return 'no-choice';
    let btn: HTMLButtonElement | undefined;
    const found = await until(() => {
      const list = document.querySelector('[aria-label="Moves you can make"]');
      btn = [...(list?.querySelectorAll('button') ?? [])].find(
        (b) => b.textContent === choice.label && b.getAttribute('aria-disabled') !== 'true',
      ) as HTMLButtonElement | undefined;
      return !!btn;
    }, 20_000);
    if (!found || !btn) return 'no-button:' + choice.label;
    btn.click();
    state = rules.apply(state, move);
    await sleep(600);
  }
  const up = await until(winCard, 30_000);
  await sleep(3500);
  return up ? 'ok' : 'no-win-card';
}

async function setUp(s: Screen) {
  if (location.hash !== s.hash) location.hash = s.hash;
  if (!s.rules) {
    await sleep(3000);
    return 'ok';
  }
  // The win card is played on the level the screen before left open, if it is the same level.
  if (s.win) {
    await sleep(500);
    for (let i = 0; i < 20 && document.body.innerText.includes("Let's go!"); i++) {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
      await sleep(1500);
    }
    return win(Number(s.name.slice(-2)));
  }
  const shown = await until(() => !document.querySelector('[aria-label="Loading level"]'), 240_000);
  await sleep(1500);
  if (s.rules === 'closed') {
    for (let i = 0; i < 20 && document.body.innerText.includes("Let's go!"); i++) {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
      await sleep(1500);
    }
    await sleep(4000);
  } else {
    await until(() => document.body.innerText.includes("Let's go!"), 30_000);
    await sleep(1000);
  }
  return shown ? 'ok' : 'still-loading';
}

export async function runAudit() {
  signal('audit-start ' + env());
  for (const s of SCREENS) {
    let state: string;
    try {
      state = await setUp(s);
    } catch (e) {
      state = 'error:' + String(e).slice(0, 60).replace(/\s+/g, '_');
    }
    unfocus();
    acked = false;
    signal(`audit-${s.name} ${state} ${env()}`);
    const touched = await until(() => acked, 120_000, 300);
    signal(`audit-moving ${s.name} ${touched ? 'touched' : 'timed-out'}`);
  }
  location.hash = '#/';
  await sleep(1500);
  signal('audit-done ' + env());
}
