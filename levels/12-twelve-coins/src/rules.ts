import { isPickOf, type RiddleRules } from '@riddle/engine';

/**
 * The Twelve Coins.
 *
 * One of 12 coins is fake: a little heavier or a little lighter. You may use the balance 3 times,
 * then you must name the fake coin and say whether it is heavier or lighter.
 *
 * The vault is cunning: the fake coin is not fixed in advance. After every weighing it picks the
 * result that keeps you guessing the longest (always staying consistent with every result shown so
 * far). So a lucky guess never wins; only a strategy that works in every case does.
 */

export const COINS = 12;
export const MAX_WEIGHINGS = 3;

/** What the results so far tell us about a coin. */
export type Know =
  /** could be heavy or light */
  | '?'
  /** if it is the fake, it is heavy */
  | 'H'
  /** if it is the fake, it is light */
  | 'L'
  /** proven genuine */
  | 'G';

/** Which pan went down. */
export type Tilt = 'left' | 'right' | 'even';

export interface Weighing {
  left: number[];
  right: number[];
  tilt: Tilt;
}

export interface State {
  /** Knowledge about each coin, index 0..11 (shown to the player as 1..12). */
  know: Know[];
  log: Weighing[];
  accused: { coin: number; heavy: boolean } | null;
}

export type Move =
  | { kind: 'weigh'; left: number[]; right: number[] }
  | { kind: 'accuse'; coin: number; heavy: boolean };

/** Every (coin, heavy?) pair still possible. */
export function candidates(know: Know[]): { coin: number; heavy: boolean }[] {
  const out: { coin: number; heavy: boolean }[] = [];
  know.forEach((k, coin) => {
    if (k === '?' || k === 'H') out.push({ coin, heavy: true });
    if (k === '?' || k === 'L') out.push({ coin, heavy: false });
  });
  return out;
}

/** What each coin's knowledge becomes after a weighing with this result. */
export function learn(know: Know[], left: number[], right: number[], tilt: Tilt): Know[] {
  const L = new Set(left);
  const R = new Set(right);
  return know.map((k, i) => {
    const on = L.has(i) ? 'L' : R.has(i) ? 'R' : null;
    if (tilt === 'even') return on ? 'G' : k;
    if (!on) return 'G';
    // The coin is on the pan that went down: it can only be the fake if it is heavy.
    const down = (tilt === 'left') === (on === 'L');
    if (down) return k === '?' || k === 'H' ? 'H' : 'G';
    return k === '?' || k === 'L' ? 'L' : 'G';
  });
}

// ---------- Solvability by class counts (coins of the same knowledge are interchangeable) ----------

interface Counts {
  u: number;
  h: number;
  l: number;
  g: number;
}
interface Split {
  L: Counts;
  R: Counts;
}

const countsOf = (know: Know[]): Counts => ({
  u: know.filter((k) => k === '?').length,
  h: know.filter((k) => k === 'H').length,
  l: know.filter((k) => k === 'L').length,
  g: know.filter((k) => k === 'G').length,
});
const cands = (c: Counts) => 2 * c.u + c.h + c.l;
const ckey = (c: Counts) => `${c.u},${c.h},${c.l},${c.g}`;

/** All useful ways to put coins of each class on the two pans (same number of coins per pan). */
function splits(c: Counts): Split[] {
  const out: Split[] = [];
  for (let uL = 0; uL <= c.u; uL++)
    for (let uR = 0; uL + uR <= c.u; uR++)
      for (let hL = 0; hL <= c.h; hL++)
        for (let hR = 0; hL + hR <= c.h; hR++)
          for (let lL = 0; lL <= c.l; lL++)
            for (let lR = 0; lL + lR <= c.l; lR++) {
              const diff = uL + hL + lL - (uR + hR + lR);
              // Genuine coins only ever pad the lighter-count side.
              const gL = Math.max(0, -diff);
              const gR = Math.max(0, diff);
              if (gL + gR > c.g) continue;
              if (uL + hL + lL + gL === 0) continue;
              out.push({ L: { u: uL, h: hL, l: lL, g: gL }, R: { u: uR, h: hR, l: lR, g: gR } });
            }
  return out;
}

function outcome(c: Counts, s: Split, tilt: Tilt): Counts {
  if (tilt === 'even') {
    const u = c.u - s.L.u - s.R.u;
    const h = c.h - s.L.h - s.R.h;
    const l = c.l - s.L.l - s.R.l;
    return { u, h, l, g: COINS - u - h - l };
  }
  const down = tilt === 'left' ? s.L : s.R;
  const up = tilt === 'left' ? s.R : s.L;
  const h = down.u + down.h;
  const l = up.u + up.l;
  return { u: 0, h, l, g: COINS - h - l };
}

const memo = new Map<string, boolean>();
/** Can every case be pinned down to one (coin, heavy?) with `left` weighings? */
function solvable(c: Counts, left: number): boolean {
  const n = cands(c);
  if (n <= 1) return true;
  if (left === 0 || n > 3 ** left) return false;
  const k = `${ckey(c)}|${left}`;
  const hit = memo.get(k);
  if (hit !== undefined) return hit;
  let ok = false;
  for (const s of splits(c)) {
    if ((['left', 'right', 'even'] as Tilt[]).every((t) => solvable(outcome(c, s, t), left - 1))) {
      ok = true;
      break;
    }
  }
  memo.set(k, ok);
  return ok;
}

function hash(str: string) {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) h = Math.imul(h ^ str.charCodeAt(i), 16777619);
  return h >>> 0;
}

/**
 * The vault's answer to a weighing: the result that keeps the most doubt.
 * 1. a result you can no longer solve in time, if there is one;
 * 2. otherwise the result with the most possibilities left;
 * 3. ties broken by a fixed hash of the weighing, so it varies but replays the same.
 */
export function vaultTilt(s: State, left: number[], right: number[]): Tilt {
  const remaining = MAX_WEIGHINGS - s.log.length - 1;
  const seed = hash(`${s.log.length}|${left.join(',')}|${right.join(',')}`);
  const options = (['even', 'left', 'right'] as Tilt[])
    .map((tilt, i) => {
      const k = learn(s.know, left, right, tilt);
      const n = candidates(k).length;
      return { tilt, n, stuck: n > 0 && !solvable(countsOf(k), remaining), tie: (seed >> (i * 5)) & 31 };
    })
    .filter((o) => o.n > 0);
  options.sort((a, b) => Number(b.stuck) - Number(a.stuck) || b.n - a.n || b.tie - a.tie);
  return options[0].tilt;
}

/** For a lost game: the fake coin the vault reveals (any possibility other than the accusation). */
export function revealFake(s: State): { coin: number; heavy: boolean } | null {
  const acc = s.accused;
  const c = candidates(s.know);
  return c.find((x) => !acc || x.coin !== acc.coin || x.heavy !== acc.heavy) ?? null;
}

/**
 * What the revealed coin says as it pops up after a wrong naming, in step with the loss card (rules.status). Where the
 * weighings had proven the fake, it says what it was. Where they hadn't, the vault only shows one answer that still
 * fits, and the coin says so: "I was lighter!" just after the player said "heavier" read as the game contradicting
 * them, while the card under it said "it could just as well be coin 1, lighter".
 */
export function fakeLine(s: State): string | null {
  const real = revealFake(s);
  if (!real || !s.accused) return null;
  const how = real.heavy ? 'heavier' : 'lighter';
  if (candidates(s.know).length === 1) return `Hehe! I was ${how}!`;
  return real.coin === s.accused.coin ? `Hehe! I could just as well be ${how}!` : `Hehe! It could just as well be me, ${how}!`;
}

/** Coins of each class in index order, for building concrete weighings from class counts. */
function concrete(know: Know[], s: Split): { left: number[]; right: number[] } {
  const pool: Record<Know, number[]> = { '?': [], H: [], L: [], G: [] };
  know.forEach((k, i) => pool[k].push(i));
  const take = (k: Know, n: number) => pool[k].splice(0, n);
  const side = (c: Counts) => [...take('?', c.u), ...take('H', c.h), ...take('L', c.l), ...take('G', c.g)];
  const left = side(s.L);
  const right = side(s.R);
  return { left: left.sort((a, b) => a - b), right: right.sort((a, b) => a - b) };
}

export const coinName = (i: number) => `${i + 1}`;
const list = (xs: number[]) => xs.map(coinName).join(', ');
/** "coin 9", "coins 1, 2, 3, 4". */
const coinsNamed = (xs: number[]) => `${xs.length === 1 ? 'coin' : 'coins'} ${list(xs)}`;

export const rules: RiddleRules<State, Move> = {
  initialState: { know: Array<Know>(COINS).fill('?'), log: [], accused: null },

  legalMoves(s) {
    if (s.accused) return [];
    const moves: Move[] = [];
    // One representative weighing per pattern; coins of the same knowledge are interchangeable.
    if (s.log.length < MAX_WEIGHINGS) for (const sp of splits(countsOf(s.know))) moves.push({ kind: 'weigh', ...concrete(s.know, sp) });
    for (let coin = 0; coin < COINS; coin++) for (const heavy of [true, false]) moves.push({ kind: 'accuse', coin, heavy });
    return moves;
  },

  // Any weighing with as many coins on each pan, put there in any order. Every naming of a coin is listed above.
  isLegal(s, m) {
    if (m.kind !== 'weigh' || s.accused || s.log.length >= MAX_WEIGHINGS || m.left.length !== m.right.length) return false;
    return isPickOf([...m.left, ...m.right], s.know.map((_, coin) => coin), COINS);
  },

  apply(s, m) {
    if (m.kind === 'accuse') return { ...s, accused: { coin: m.coin, heavy: m.heavy } };
    const tilt = vaultTilt(s, m.left, m.right);
    return {
      know: learn(s.know, m.left, m.right, tilt),
      log: [...s.log, { left: [...m.left], right: [...m.right], tilt }],
      accused: null,
    };
  },

  status(s) {
    if (!s.accused) return { kind: 'playing' };
    const c = candidates(s.know);
    const { coin, heavy } = s.accused;
    if (c.length === 1 && c[0].coin === coin && c[0].heavy === heavy) return { kind: 'won' };
    const real = revealFake(s)!;
    const how = real.heavy ? 'heavier' : 'lighter';
    // Nothing is proven yet: more than one answer still fits the weighings, and the vault shows one of the others.
    // The line says so, and names that other answer as one that could be, never as what "was": named in its turn,
    // it would be dodged as well. ("Right coin, wrong weight! Coin 1 was lighter", then on the next try "Coin 1 was
    // heavier", read as the game cheating.)
    if (c.length > 1) {
      const guessed = c.some((x) => x.coin === coin && x.heavy === heavy);
      const other = `coin ${coinName(real.coin)}, ${how}`;
      return {
        kind: 'lost',
        reason: guessed
          ? `A guess is not a proof! Your weighings still fit ${c.length} answers. It could just as well be ${other}.`
          : `Your weighings already rule that out! They still fit ${c.length} answers, such as ${other}.`,
      };
    }
    // The weighings prove the fake, and another was named.
    if (real.coin === coin) return { kind: 'lost', reason: `Right coin, wrong weight! Coin ${coinName(coin)} was ${how}.` };
    return { kind: 'lost', reason: `Wrong coin! The fake was coin ${coinName(real.coin)}, and it was ${how}.` };
  },

  key(s) {
    const c = countsOf(s.know);
    // An accusation keeps its coin and weight: the moves list (apps/web/src/movesList.ts) makes one button per
    // position, and with "won" or "lost" alone the 23 wrong names were one button, and the right one stood apart.
    const acc = s.accused ? `${rules.status(s).kind === 'won' ? 'W' : 'X'}${s.accused.coin}${s.accused.heavy ? 'H' : 'L'}` : '-';
    return `${ckey(c)}|${s.log.length}|${acc}`;
  },

  // The hint's words. A weighing says which coins go on which pan, by the numbers the coins wear, with "coin" or "coins"
  // before each group, so a reader (and the toast, which keeps clear of every coin its words name) finds both groups.
  describeMove(m) {
    if (m.kind === 'accuse') return `Coin ${coinName(m.coin)} is the fake, and it is ${m.heavy ? 'heavier' : 'lighter'}`;
    return `Put ${coinsNamed(m.left)} on the left pan, ${coinsNamed(m.right)} on the right, and Weigh`;
  },

  // The moves list's words (apps/web/src/movesList.ts), for a player who uses VoiceOver. See docs/voiceover.md.
  // A button names the coins on each pan, or the coin named and its weight: "Coins 1 to 4 against 5 to 8", "Coin 1
  // against 2", "Coin 7 is the fake, lighter". Not the scene's own names ("Weigh", "Name the fake", "Clear", "Clues"). The rules
  // offer one weighing per pattern (coins that the weighings so far have told the same of are alike), and the list
  // makes one button per `key`: two patterns that leave the same counts share a button, the first one.
  moveLabel(m) {
    if (m.kind === 'accuse') return `Coin ${coinName(m.coin)} is the fake, ${m.heavy ? 'heavier' : 'lighter'}`;
    return `${cap(coinWord(m.left))} against ${spans(m.right)}`;
  },

  // Spoken after every weighing: how it fell, what that proves of each coin (what "Clues on" shows a player who
  // sees), and how many weighings are left. The ledger's every row is in the map.
  describeState(s) {
    const parts: string[] = [];
    const last = s.log[s.log.length - 1];
    if (last) parts.push(`${cap(weighed(last))}.`);
    for (const [k, words] of KNOW_WORDS) {
      const coins = s.know.flatMap((x, i) => (x === k ? [i] : []));
      if (coins.length) parts.push(`${words}: ${coinWord(coins)}.`);
    }
    const left = MAX_WEIGHINGS - s.log.length;
    parts.push(left === 0 ? 'No weighings left.' : `${left} ${left === 1 ? 'weighing' : 'weighings'} left.`);
    return parts.join(' ');
  },

  // The ledger, one row per weighing: a player who sees reads it at any time.
  describeMap(s) {
    if (!s.log.length) return [`No weighings yet. The balance may be used ${MAX_WEIGHINGS} times.`];
    return s.log.map((w, i) => `Weighing ${i + 1}, ${weighed(w)}.`);
  },
};

/** "1 to 4", "1, 2 and 5", "3": runs of three or more coins as a span. */
function spans(coins: number[]): string {
  const xs = [...coins].sort((a, b) => a - b);
  const out: string[] = [];
  for (let i = 0; i < xs.length; ) {
    let j = i;
    while (j + 1 < xs.length && xs[j + 1] === xs[j] + 1) j++;
    if (j - i >= 2) out.push(`${coinName(xs[i])} to ${coinName(xs[j])}`);
    else for (let k = i; k <= j; k++) out.push(coinName(xs[k]));
    i = j + 1;
  }
  return out.length === 1 ? out[0] : `${out.slice(0, -1).join(', ')} and ${out[out.length - 1]}`;
}

/** "coin 6", "coins 1 to 4". */
const coinWord = (coins: number[]) => `${coins.length === 1 ? 'coin' : 'coins'} ${spans(coins)}`;
const cap = (t: string) => t[0].toUpperCase() + t.slice(1);
/** The scene's own words for each result ("Left side is heavier!", "Perfect balance!"). */
const weighed = (w: Weighing) =>
  `${coinWord(w.left)} against ${spans(w.right)}: ${w.tilt === 'even' ? 'perfect balance' : `the ${w.tilt} side is heavier`}`;
const KNOW_WORDS: [Know, string][] = [
  ['?', 'Could be heavier or lighter'],
  ['H', 'Could only be heavier'],
  ['L', 'Could only be lighter'],
  ['G', 'Genuine'],
];
