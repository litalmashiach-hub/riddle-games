/**
 * TEST ONLY, branch test/ios-accessibility-audit, never for merging.
 * Puts each screen of the accessibility audit on show in the real app build, one after another: the level map,
 * the About and settings screen, level 1's rules card, then levels 1, 7, 13, 17, 23, 26 and 30 with the rules card
 * closed (Escape, the game's own key). It plays no move and paints nothing. It tells the UI test which screen is up
 * through one accessibility label on an unpainted 44-point element (left quarter, mid height), which the UI test
 * taps when its audit of that screen is done; with no tap, the director goes on by itself after two minutes. The label also carries what the web view reports: the text growth the game applied
 * (from the system text size), the system body text size, and whether Reduce Motion reaches the page.
 */
import { LEVELS } from '../levels';

const TEN: { name: string; hash: string; rules?: 'open' | 'closed' }[] = [
  { name: 'map', hash: '#/' },
  { name: 'about', hash: '#/about' },
  { name: 'rules-01', hash: '#/level/wolf-two-sheep', rules: 'open' },
  { name: 'level-01', hash: '#/level/wolf-two-sheep', rules: 'closed' },
  { name: 'level-07', hash: '#/level/jealous-couples', rules: 'closed' },
  { name: 'level-13', hash: '#/level/leapfrog-lagoon', rules: 'closed' },
  { name: 'level-17', hash: '#/level/moonbeam-mirrors', rules: 'closed' },
  { name: 'level-23', hash: '#/level/frog-parade', rules: 'closed' },
  { name: 'level-26', hash: '#/level/moonbeam-maze', rules: 'closed' },
  { name: 'level-30', hash: '#/level/moonlit-tower', rules: 'closed' },
];
// Which screens this build shows is fixed at build time: VITE_AUDIT_SET unset gives the ten screens above;
// "levels:1-15" gives every built level numbered 1 to 15, rules card closed.
const SET = (import.meta.env.VITE_AUDIT_SET as string | undefined) ?? '';
const range = /^levels:(\d+)-(\d+)$/.exec(SET);
export const SCREENS: typeof TEN = range
  ? LEVELS.filter((l) => l.level && l.number >= Number(range[1]) && l.number <= Number(range[2])).map((l) => ({
      name: 'level-' + String(l.number).padStart(2, '0'),
      hash: '#/level/' + l.id,
      rules: 'closed' as const,
    }))
  : TEN;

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
    // 44 points square, a quarter of the way in from the left and half-way down: clear of the rounded corners and
    // the Dynamic Island, where the first harness's taps on a large iPhone mostly did not land. It paints nothing.
    marker.style.cssText =
      'position:fixed;left:25%;top:50%;width:44px;height:44px;margin:-22px 0 0 -22px;z-index:99999;';
    document.body.appendChild(marker);
    // Any touch anywhere counts: the UI test only touches the screen to say "go on".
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

async function setUp(s: (typeof SCREENS)[number]) {
  if (location.hash !== s.hash) location.hash = s.hash;
  if (!s.rules) {
    await sleep(3000);
    return 'ok';
  }
  const shown = await until(() => !document.querySelector('[aria-label="Loading level"]'), 240_000);
  await sleep(1500);
  if (s.rules === 'closed') {
    for (let i = 0; i < 20 && document.body.innerText.includes("Let's go!"); i++) {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
      await sleep(1500);
    }
    // The camera's fly-in and the HUD's fade-in.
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
    const state = await setUp(s);
    unfocus();
    acked = false;
    signal(`audit-${s.name} ${state} ${env()}`);
    // Goes on at the UI test's touch, or by itself after two minutes if no touch arrives.
    const touched = await until(() => acked, 120_000, 300);
    signal(`audit-moving ${s.name} ${touched ? 'touched' : 'timed-out'}`);
  }
  location.hash = '#/';
  await sleep(1500);
  signal('audit-done ' + env());
}
