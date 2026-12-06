/**
 * TEST ONLY (branch test/ios-touch-clock-1pfFc, never for merging). A page that asks two things of the browser it
 * runs in (Mobile Safari, or the app's web view, on the iOS simulator):
 *
 * 1. On what clock a touch's `timeStamp` is: the page's own (`performance.now()`), and the moment the finger came
 *    down, or the moment the page got it, or another clock altogether.
 * 2. Which part of pull request 205's rule (apps/web/src/cardLeave.ts, bundled here unchanged) decides a press on
 *    the kept place after a card is taken out during a stall: the frame part (the second frame had not begun) or the
 *    time-stamp part, and whether that time stamp was usable at all.
 *
 * It changes nothing of the game. `AfterCard.prototype.down` and `.frame` are wrapped only to write down what they
 * were given and what they answered; the real methods decide.
 */
import { AfterCard, keepAfterCard, pressedPlace } from '../../apps/web/src/cardLeave';

type Row = Record<string, unknown>;
const now = () => performance.now();
const r1 = (n: number) => Math.round(n * 10) / 10;

const P = {
  events: [] as Row[],
  decisions: [] as Row[],
  frames: [] as Row[],
  scene: [] as Row[],
  stalls: [] as Row[],
  card: null as null | Row,
  armed: null as null | { kind: 'clock' | 'card'; stall: number },
  info: {} as Row,
};
(window as any).__probe = P;

P.info = {
  ua: navigator.userAgent,
  timeOrigin: performance.timeOrigin,
  dateNowAtLoad: Date.now(),
  perfNowAtLoad: now(),
  href: location.href,
  w: innerWidth,
  h: innerHeight,
  dpr: devicePixelRatio,
  pointerEvents: typeof PointerEvent,
  touchEvents: typeof TouchEvent,
};

// Every input event, first of all listeners (registered at load, before any the fix adds later), so it is seen even
// when the fix stops it.
for (const type of ['touchstart', 'touchend', 'touchcancel', 'pointerdown', 'pointerup', 'pointercancel', 'click'] as const) {
  window.addEventListener(
    type,
    (e: Event) => {
      const at = now();
      const pe = e as PointerEvent;
      const t = e as TouchEvent;
      const pt = 'clientX' in e ? { x: r1(pe.clientX), y: r1(pe.clientY) } : t.changedTouches?.[0] ? { x: r1(t.changedTouches[0].clientX), y: r1(t.changedTouches[0].clientY) } : {};
      P.events.push({
        type,
        ts: e.timeStamp,
        now: at,
        date: Date.now(),
        gap: r1(at - e.timeStamp),
        id: (pe as any).pointerId,
        ptype: (pe as any).pointerType,
        detail: (pe as any).detail,
        target: (e.target as Element)?.id || (e.target as Element)?.tagName,
        card: !!document.getElementById('card'),
        ...pt,
      });
      // The clock probe: a stall begins at the first press after it is armed.
      if (type === 'pointerdown' && P.armed?.kind === 'clock') {
        const len = P.armed.stall;
        P.armed = null;
        const t0 = now();
        while (now() - t0 < len) {
          /* busy */
        }
        P.stalls.push({ kind: 'clock', from: t0, to: now() });
      }
    },
    { capture: true, passive: false },
  );
}

// What the fix's rule was given and what it answered. Same arithmetic as AfterCard.down, read before the call.
const within = (b: { left: number; top: number; width: number; height: number }, x: number, y: number) => x >= b.left && x <= b.left + b.width && y >= b.top && y <= b.top + b.height;
const proto = AfterCard.prototype as any;
const realDown = proto.down;
proto.down = function (d: { pointerId: number; x: number; y: number; made: number; now: number }) {
  const shownAt: number | null = this.shownAt;
  const frames: number = this.frames;
  const known = d.made > 0 && d.made <= d.now + 1;
  const onPlace = within(this.box, d.x, d.y);
  const kept = realDown.call(this, d);
  const rule = !onPlace ? 'not on the place' : shownAt === null ? 'FRAME rule (second frame not begun)' : known ? 'TIME-STAMP rule' : 'FALLBACK (time stamp not usable, frames done: let through)';
  P.decisions.push({ ...d, shownAt, framesBefore: frames, known, onPlace, madeBeforeShown: shownAt !== null && known ? d.made < shownAt : null, kept, rule });
  return kept;
};
const realFrame = proto.frame;
proto.frame = function (t: number) {
  realFrame.call(this, t);
  P.frames.push({ t, frames: this.frames, shownAt: this.shownAt });
};

const scene = document.getElementById('scene')!;
for (const type of ['pointerdown', 'click'] as const)
  scene.addEventListener(type, (e) => {
    P.scene.push({ type, ts: e.timeStamp, now: now(), card: !!document.getElementById('card') });
  });

/** Arms the clock probe: the next press starts a stall of `stall` ms. */
(window as any).__armClock = (stall: number) => {
  P.armed = { kind: 'clock', stall };
};

/**
 * Shows a card with one button. Its click takes the card out of the page and hands the button's place to the fix
 * (keepAfterCard, as PlayScreen does when its card is removed), then the page stalls for `stall` ms.
 */
(window as any).__showCard = (stall: number, delay = 0) => {
  document.getElementById('card')?.remove();
  const card = document.createElement('div');
  card.id = 'card';
  card.setAttribute('role', 'dialog');
  card.style.cssText = 'position:fixed;inset:0;background:rgba(0,0,0,.35);display:flex;align-items:center;justify-content:center;z-index:5';
  const btn = document.createElement('button');
  btn.id = 'btn';
  btn.textContent = 'Play again';
  btn.style.cssText = 'width:200px;height:64px;font-size:22px;border-radius:12px;border:0;background:#ffd166;touch-action:manipulation';
  card.appendChild(btn);
  document.body.appendChild(card);
  const r = btn.getBoundingClientRect();
  P.card = { shownAt: now(), btn: { x: r.left + r.width / 2, y: r.top + r.height / 2, left: r.left, top: r.top, width: r.width, height: r.height }, stall, delay };
  let pressed = false;
  btn.addEventListener('click', (e) => {
    // A leaving card's button does nothing more (as in the game).
    if (pressed) return;
    pressed = true;
    const clickTs = e.timeStamp;
    const clickAt = now();
    const go = () => {
      const b = btn.getBoundingClientRect();
      const box = pressedPlace({ left: b.left, top: b.top, width: b.width, height: b.height }, { left: 0, top: 0, width: innerWidth, height: innerHeight });
      const removedAt = now();
      card.remove();
      keepAfterCard(box);
      const t0 = now();
      while (now() - t0 < stall) {
        /* busy: the page is stuck right as the card goes */
      }
      P.stalls.push({ kind: 'card', clickTs, clickAt, removedAt, from: t0, to: now(), box });
    };
    // As in the game, the card can go a while after its button's click (`delay`); or at once.
    if (delay > 0) setTimeout(go, delay);
    else go();
  });
  return P.card;
};

(window as any).__reset = () => {
  P.events.length = 0;
  P.decisions.length = 0;
  P.frames.length = 0;
  P.scene.length = 0;
  P.stalls.length = 0;
  P.armed = null;
  return true;
};
(window as any).__ready = true;
