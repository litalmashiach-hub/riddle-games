/**
 * TEST ONLY (task PbhDK). After a touch that did nothing: was it the simulator or the game? Writes down whether the page
 * got the touch at all, whether the system cancelled it, whether a click followed and the game took it, and what lay
 * under the finger at that moment (page-hooks.ts, __appUnder). Then the same touch is made once more, to see whether
 * anything changes. It only reports: the play that stopped stays a fault.
 */
import type { Taps } from '../taps/harness';
import { sleep, type Backend, type FakePage } from './fake-page';

const J = JSON.stringify;
export async function whyNothing(c: { page: FakePage; backend: Backend; log(s: string): void; shot(n: string): Promise<string> }, taps: Taps, tag: string): Promise<any> {
  const { page, backend, log } = c;
  const t = taps.log[taps.log.length - 1];
  if (!t) return null;
  const look = () =>
    page.evaluate((p) => {
      const w = window as any;
      const s = w.__riddle?.getState();
      const near = (e: any) => Math.hypot(e.x - p.x, e.y - p.y) < 15;
      return {
        moves: s?.moves.length, busy: !!s?.busy, words: (document.body.innerText ?? '').replace(/\s+/g, ' ').trim().slice(0, 500),
        targets: J2(w.__taps?.targets().map((x: any) => x.world.map((n: number) => Math.round(n * 20) / 20))),
        under: (w.__appUnder ?? []).slice(-8), events: (w.__appEvents ?? []).filter(near).slice(-14).map((e: any) => `${e.type}@${e.t}:${e.on}(${e.x},${e.y})#${e.id}`),
        clicks: (w.__lookClicks?.clicks ?? []).slice(-3), hitNow: w.__taps?.firstHit(p.x, p.y) ?? null, now: Date.now(),
      };
      function J2(v: unknown) { return JSON.stringify(v); }
    }, t.at) as Promise<any>;
  try {
    const before = await look();
    log(`${tag}: WHY last touch sent: ${J(t)}`);
    log(`${tag}: WHY page events at that point: ${before.events.join(' ') || 'none: the page never got the touch'}`);
    log(`${tag}: WHY under the finger as the page got its last touches: ${J(before.under)}`);
    log(`${tag}: WHY last clicks on the scene: ${J(before.clicks)}; a ray there now meets ${J(before.hitNow)}`);
    if (t.kind === 'drag') return { touch: t, before };
    await backend.tap(t.at.x, t.at.y);
    await sleep(5000);
    const after = await look();
    const did = after.moves !== before.moves || after.words !== before.words || after.targets !== before.targets;
    log(`${tag}: WHY the same touch once more: ${did ? 'it did something now' : 'nothing again'}; moves ${before.moves} to ${after.moves}; words "${before.words.slice(0, 160)}" to "${after.words.slice(0, 160)}"; under it ${J(after.under.slice(-2))}`);
    await c.shot(`${tag.replace(/[^A-Za-z0-9]+/g, '-')}-same-touch-again`);
    return { touch: t, before, after, did };
  } catch (e) {
    log(`${tag}: WHY could not be answered: ${String(e).slice(0, 300)}`);
    return { error: String(e).slice(0, 300) };
  }
}
