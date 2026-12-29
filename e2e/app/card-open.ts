/**
 * TEST ONLY (task 8mggj). Every touch on a card of the level map, written down: did the page get the finger, did the
 * system cancel it, did a click follow, and did the level open? A card that stays shut after a touch is then either
 * the simulator's (the page never got a whole tap) or the game's (the click came and nothing opened): those are told
 * apart here, before the card is touched again. Reads the page only. One line for each touch in card-taps.jsonl.
 */
import { appendFileSync } from 'node:fs';
import { join } from 'node:path';
import type { FakePage, Point } from './fake-page';

const J = JSON.stringify;
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
export const cardTaps = {
  out: '', log: (s: string) => console.log(s), shot: async (_name: string) => '' as string,
  all: [] as { n: number; card: string; first: boolean; verdict: string; opened: boolean; gameFault: boolean }[],
  summary() {
    const first = this.all.filter((t) => t.first);
    const by = (v: typeof first) => J(v.reduce((o: Record<string, number>, t) => ({ ...o, [t.verdict]: (o[t.verdict] ?? 0) + 1 }), {}));
    return `card taps: ${first.length} cards touched, ${first.filter((t) => !t.opened).length} did not open at the first touch; verdicts of first touches ${by(first)}; of repeated touches ${by(this.all.filter((t) => !t.first))}; game faults ${this.all.filter((t) => t.gameFault).length}`;
  },
};

const LOOK = `(p) => {
  const el = document.elementFromPoint(p.x, p.y);
  const card = el && el.closest('button');
  return { now: Date.now(), page: Math.round(performance.timeOrigin), sincePageStart: Math.round(performance.now()), hash: location.hash,
    level: (window.__riddle && window.__riddle.getState().level.id) || null,
    mark: !!document.querySelector('[role=status][aria-label="Loading level"]'),
    map: !!document.querySelector('[aria-label="About and settings"]'),
    under: card ? (card.getAttribute('aria-label') || card.textContent || '').slice(0, 60) : el ? el.tagName : 'nothing',
    faults: window.__appFaults ? { page: window.__appFaults.pageErrors.slice(-3), console: window.__appFaults.consoleErrors.slice(-3) } : null,
    events: (window.__appEvents || []).filter((e) => e.t >= p.since).map((e) => ({ type: e.type, t: e.t, on: e.on, x: e.x, y: e.y, id: e.id })) };
}`;

/** One touch on a card, and up to two more while it stays shut. `quietMs`: how long the map may stand unchanged. */
export async function tapCard(page: FakePage, p: Point, card: string, quietMs = 30_000): Promise<void> {
  for (let k = 1; k <= 3; k++) {
    const look = (since: number) => page.backend.exec<any>(LOOK, { ...p, since });
    const before = await look(Number.MAX_SAFE_INTEGER);
    const sent = Date.now();
    await page.backend.tap(p.x, p.y);
    const tapMs = Date.now() - sent;
    let now: any;
    const opened = (s: any) => s.page === before.page && (s.hash !== before.hash || s.mark || !s.map);
    const clicked = (s: any) => s.events.some((e: any) => e.type === 'click' && Math.hypot(e.x - p.x, e.y - p.y) < 15);
    // A click that opened nothing would be the game's fault, so it is given twice the time before it is called one.
    for (;;) {
      now = await look(before.now);
      if (opened(now) || now.page !== before.page) break;
      if (Date.now() - sent > quietMs * (clicked(now) ? 2 : 1)) break;
      await wait(250);
    }
    const types = now.events.map((e: any) => e.type);
    const has = (t: string) => types.includes(t);
    const verdict = opened(now) ? 'opened'
      : now.page !== before.page ? 'the page was replaced'
      : clicked(now) ? 'CLICK CAME, NOTHING OPENED'
      : !has('pointerdown') && !has('touchstart') ? 'the page never got the touch'
      : has('pointercancel') || has('touchcancel') ? 'the system cancelled the touch'
      : 'press without a click';
    const events = now.events.map((e: any) => `${e.type}@${e.t - before.now}:${e.on}(${e.x},${e.y})#${e.id}`).join(' ');
    const rec = { n: cardTaps.all.length + 1, card, first: k === 1, touch: k, at: p, verdict, opened: verdict === 'opened', gameFault: verdict.startsWith('CLICK'), tapCallMs: tapMs, answerMs: Date.now() - sent, sincePageStart: before.sincePageStart, underBefore: before.under, underAfter: now.under, hash: now.hash, faults: now.faults, events };
    cardTaps.all.push(rec);
    if (cardTaps.out) appendFileSync(join(cardTaps.out, 'card-taps.jsonl'), J(rec) + '\n');
    cardTaps.log(`card tap ${rec.n}: ${card}, touch ${k}: ${verdict} (${rec.answerMs} ms; page ${Math.round(before.sincePageStart / 1000)} s old; under the finger "${before.under}"); page events: ${events || 'none'}`.slice(0, 1800));
    if (rec.opened || now.page !== before.page) return;
    await cardTaps.shot(`card-tap-${rec.n}-shut`).catch(() => '');
  }
}
