/**
 * TEST ONLY, never for merging (throwaway branches test/ios-a11y-audit-92JeU-*).
 * Puts each screen of Apple's accessibility audit on show in the real app build, one after another: the level map,
 * the About and settings screen, level 2's rules card, levels 1, 2, 5, 17, 31, 34 and 35 with the rules card closed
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
  { name: 'map', hash: '#/' },
  { name: 'about', hash: '#/about' },
  { name: 'rules-02', hash: at(2), rules: 'open' },
  { name: 'level-02', hash: at(2), rules: 'closed' },
  { name: 'win-02', hash: at(2), rules: 'closed', win: true },
  { name: 'level-01', hash: at(1), rules: 'closed' },
  { name: 'level-05', hash: at(5), rules: 'closed' },
  { name: 'level-17', hash: at(17), rules: 'closed' },
  { name: 'level-31', hash: at(31), rules: 'closed' },
  { name: 'level-34', hash: at(34), rules: 'closed' },
  { name: 'level-35', hash: at(35), rules: 'closed' },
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

function env() {
  const probe = document.querySelector('[data-text-size-probe]') as HTMLElement | null;
  const body = probe ? getComputedStyle(probe).fontSize : 'none';
  const grow = document.documentElement.dataset.textGrow ?? '1';
  const rm = matchMedia('(prefers-reduced-motion: reduce)').matches ? 1 : 0;
  return `grow=${grow} body=${body} rm=${rm} view=${innerWidth}x${innerHeight}`;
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
