/**
 * A card that is leaving (the rules card after "Let's go!", the win card after "Play again", the loss card after
 * Undo or Restart) stays in the page until its leaving animation has ended, about a second, most of it unseen.
 * Its dim cover lay over the whole scene for that time, fully see-through, and took every touch: the first tap of
 * a level, or of a new try, was lost with nothing to say why.
 *
 * So a leaving card takes no touch: the cover and the card let it through to the scene and the buttons under them,
 * and the card's own buttons do nothing more. One place is kept: where the button that was just pressed stood.
 * The second touch of a double tap lands there, and it must not fall through onto something of the scene under
 * the button and make a move the player did not mean. That place takes touches, and does nothing with them, until
 * the card is gone. It is told by where the finger lands, not by a clock: however slow the second touch, it is
 * caught while the card is still leaving, and a touch anywhere else counts at once.
 *
 * And after the card is gone (`keepAfterCard`). A page that is busy as the card leaves (an older iPhone, a level
 * drawn anew after "Play again") can end the leave and take the card out in the same stall in which the finger
 * came down a second time. The page gets that touch only after the card and its kept place are gone, and it fell
 * on the scene and made a move (QA's look at #203). Nor is it enough to keep the place for a few frames more: after
 * a stall the browser may draw two or three frames before it hands over the touch that waited (QA's look at #205).
 *
 * So each touch on the place is judged by when the finger came down, which the touch carries (`timeStamp`), against
 * when the screen first showed the scene without the card: the start of the second frame drawn after the card was
 * taken out (the first frame is the one without it; the second begins once that one is done). A touch made before
 * then was aimed at the card, however late the page gets it, and the place keeps it: its press, its lift and its
 * click never reach the scene. A touch made after, or anywhere else, counts at once. Until that second frame has
 * begun, every touch on the place is kept, whatever it carries, so a browser whose touches carry the time they were
 * handed over, not the time they were made, still gets the frame rule. Once a touch made after that moment has come,
 * no older one can follow (a page gets its touches in the order they were made), and the place is let go.
 */
export interface Place {
  left: number;
  top: number;
  width: number;
  height: number;
}

/** How far around the pressed button a second touch still counts as one for that button, in CSS pixels. */
export const PRESS_MARGIN = 12;

/** The pressed button's place within the cover, with the margin around it. Both boxes are as the screen shows them. */
export function pressedPlace(button: Place, cover: Place, margin = PRESS_MARGIN): Place {
  return {
    left: button.left - cover.left - margin,
    top: button.top - cover.top - margin,
    width: button.width + 2 * margin,
    height: button.height + 2 * margin,
  };
}

/** How many frames the page has begun without the card when the screen is known to show the scene. */
export const FRAMES_AFTER = 2;

/** A finger put down: where, when it came down (the event's `timeStamp`), and when the page got it. Times on the page's own clock (`performance.now()`). */
export interface Down {
  pointerId: number;
  x: number;
  y: number;
  made: number;
  now: number;
}

/**
 * A click: where, its pointer's number where it carries one, and how many presses the browser counted (0 for a key
 * or a script). A click that no pointer made carries no number, or -1, the number kept for it. Any other number is a
 * pointer's, below zero too: iOS numbers touches by a count that can run below zero (an iPhone simulator's touches
 * came as -1904263070 and on), and a touch's click carries the touch's own number.
 */
export interface Click {
  pointerId?: number;
  x: number;
  y: number;
  detail: number;
}

const within = (box: Place, x: number, y: number) => x >= box.left && x <= box.left + box.width && y >= box.top && y <= box.top + box.height;
const pointerOf = (e: { pointerId?: unknown }) => (typeof e.pointerId === 'number' && Number.isInteger(e.pointerId) && e.pointerId !== -1 ? e.pointerId : undefined);

/**
 * The place a card kept, once the card is out of the page: which touches are still the card's. No timer: frames,
 * the order of events, and when each touch was made.
 */
export class AfterCard {
  private frames = 0;
  /** When the screen is known to show the scene without the card; null until then. */
  private shownAt: number | null = null;
  /** Fingers kept, still down. */
  private readonly held = new Set<number>();
  /** Fingers kept and lifted, whose click is still to come. */
  private readonly owed = new Set<number>();
  /** A kept finger lifted, and a click that carries no pointer's number may still come for it. */
  private owedNoId = false;
  private over = false;

  constructor(readonly box: Place) {}

  /** The page begins a frame at `now`. */
  frame(now: number) {
    if (this.shownAt === null && ++this.frames >= FRAMES_AFTER) this.shownAt = now;
  }

  /** Whether the screen is known to show the scene: no more frames need counting. */
  get shown() {
    return this.shownAt !== null;
  }

  /** A finger came down. Says whether it is the card's, which the place keeps. */
  down(d: Down): boolean {
    // This pointer presses again (a mouse keeps its number): whatever click it was owed is not coming any more.
    this.owed.delete(d.pointerId);
    // A time from another clock than the page's (later than now) says nothing: only the frame rule is left.
    const known = d.made > 0 && d.made <= d.now + 1;
    const beforeShown = this.shownAt === null || (known && d.made < this.shownAt);
    if (beforeShown && within(this.box, d.x, d.y)) {
      this.held.add(d.pointerId);
      return true;
    }
    // A new press of somebody's own: a click owed with no number can't be told from its click any more.
    this.owedNoId = false;
    // Made after the screen showed the scene (or, with no time to go by, come after it): nothing older can follow.
    if (this.shownAt !== null && (!known || d.made >= this.shownAt)) this.over = true;
    return false;
  }

  /** A move of a pointer: whether it is a kept finger's. */
  keeps(pointerId: number): boolean {
    return this.held.has(pointerId);
  }

  /** A pointer lifted or was cancelled: whether it was a kept finger. A lifted one is still owed its click. */
  lifted(pointerId: number, cancelled: boolean): boolean {
    if (!this.held.delete(pointerId)) return false;
    if (!cancelled) {
      this.owed.add(pointerId);
      this.owedNoId = true;
    }
    return true;
  }

  /** A click: whether it is the click of a kept finger. */
  click(c: Click): boolean {
    const id = pointerOf(c);
    if (id !== undefined) {
      if (!this.owed.delete(id)) return false;
      this.owedNoId = false;
      return true;
    }
    if (!this.owedNoId || c.detail === 0 || !within(this.box, c.x, c.y)) return false;
    this.owedNoId = false;
    this.owed.clear();
    return true;
  }

  /** Nothing is kept any more, and nothing still to come can be the card's. */
  get done() {
    return this.over && !this.held.size && !this.owed.size && !this.owedNoId;
  }
}

let current: (() => void) | null = null;

/**
 * The card has just been taken out of the page: keeps `box`, the pressed button's place with its margin, as the
 * screen shows it, for the touches that were the card's (see above). It listens on the whole page, first of all,
 * and stops what it keeps before the scene or anything else sees it.
 */
export function keepAfterCard(box: Place, win: Window = window) {
  current?.();
  const kept = new AfterCard(box);
  const stop = (e: Event) => {
    e.stopImmediatePropagation();
    if (e.cancelable) e.preventDefault();
  };
  const onDown = (e: PointerEvent) => {
    if (kept.down({ pointerId: e.pointerId, x: e.clientX, y: e.clientY, made: e.timeStamp, now: win.performance.now() })) stop(e);
    end();
  };
  const onMove = (e: PointerEvent) => {
    if (kept.keeps(e.pointerId)) stop(e);
  };
  const onUp = (e: PointerEvent) => {
    if (kept.lifted(e.pointerId, e.type === 'pointercancel')) stop(e);
    end();
  };
  const onClick = (e: MouseEvent) => {
    if (kept.click({ pointerId: (e as PointerEvent).pointerId, x: e.clientX, y: e.clientY, detail: e.detail })) stop(e);
    end();
  };
  const listen = [
    ['pointerdown', onDown],
    ['pointermove', onMove],
    ['pointerup', onUp],
    ['pointercancel', onUp],
    ['click', onClick],
  ] as const;
  let frame = 0;
  const dispose = () => {
    for (const [type, fn] of listen) win.removeEventListener(type, fn as EventListener, true);
    win.cancelAnimationFrame(frame);
    if (current === dispose) current = null;
  };
  function end() {
    if (kept.done) dispose();
  }
  const tick = () => {
    kept.frame(win.performance.now());
    if (!kept.shown) frame = win.requestAnimationFrame(tick);
    end();
  };
  for (const [type, fn] of listen) win.addEventListener(type, fn as EventListener, true);
  frame = win.requestAnimationFrame(tick);
  current = dispose;
}
