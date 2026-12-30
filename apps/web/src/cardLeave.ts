/**
 * A card that is leaving (the rules card after "Let's go!", the win card after "Play again", the loss card after
 * Undo or Restart) stays in the page until its leaving animation has ended, about a second, most of it unseen.
 * Its dim cover lay over the whole scene for that time, fully see-through, and took every touch: the first tap of
 * a level, or of a new try, was lost with nothing to say why.
 *
 * So a leaving card takes no touch: the cover and the card let it through to the scene and the buttons under them,
 * and the card's own buttons do nothing more. One place is kept: where the button that was just pressed stood.
 * The second touch of a double tap lands there, and it must not fall through onto something of the scene under
 * the button and make a move the player did not mean. A touch anywhere else counts at once.
 *
 * The place is kept from the press (`keepPressedPlace`), through the card's leaving and after it is gone. A page
 * that is busy as the card leaves (an older iPhone, a level drawn anew after "Play again") can end the leave and take
 * the card out in the same stall in which the finger came down a second time. The page gets that touch only after the
 * card is gone, and it fell on the scene and made a move (QA's look at #203). Nor is it enough to keep the place for a
 * few frames more: after a stall the browser may draw two or three frames before it hands over the touch that waited
 * (QA's look at #205).
 *
 * So each touch on the place is judged by when the finger came down, which the touch carries (`timeStamp`), against
 * when the screen first showed the scene without the card: the start of the second frame drawn after the card was
 * out of sight (the first frame is the one without it; the second begins once that one is done). A touch made before
 * then was aimed at the card, however late the page gets it, and the place keeps it: its press, its lift and its
 * click never reach the scene. A touch made after, or anywhere else, counts at once. Until that second frame has
 * begun, every touch on the place is kept, whatever it carries, so a browser whose touches carry the time they were
 * handed over, not the time they were made, still gets the frame rule. Once a touch made after that moment has come,
 * no older one can follow (a page gets its touches in the order they were made), and the place is let go.
 *
 * Those frames are counted from when the card went out of sight, not from when it left the page
 * (`KeptPlace.outOfSight`). The card has faded out within about 0.15 s, but stays in the page until its spring has
 * settled, about 0.7 s. Kept that long, the place took deliberate taps on what showed there by then: held upright on
 * a small phone, Hint lies partly under the place "Let's go!" had on 20 of the 35 levels, and a tap on it in that time
 * did nothing (19 December 2026). Now the frame rule runs from the first frame drawn with the card out of sight, or
 * from its leaving the page if that comes first. Where the press's or the touch's time can't be used, a double tap
 * can't be told by its time (below), and the frames count from the card's leaving the page, as before.
 *
 * And a double tap is kept by its time as well (`DOUBLE_TAP`): a touch on the place made within that time of the
 * card's press is the second touch of a double tap, whatever the screen showed, and is kept. A double tap can land
 * after the card has faded. A touch made later, once the screen has shown the scene, is the player's own and counts.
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

/**
 * How long after the card's press, in ms by the touches' own times, a touch on the place counts as the second touch of
 * a double tap. iOS waits 350 ms for a second tap before it calls a tap single (the "350 ms tap delay"), and Android
 * and Flutter wait 300 ms. 500 ms covers those with room for a slow finger. A double tap on the card's button that
 * comes after that time is not one the phone would call a double tap.
 */
export const DOUBLE_TAP = 500;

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
 * The place a card keeps, from when it starts to leave: which touches are still the card's. No timer: frames, the
 * order of events, and when each touch was made.
 */
export class AfterCard {
  /** When the screen is known to show the scene without the card, counted from its going out of sight; null until then. */
  private shownAt: number | null = null;
  /** The same, counted from its leaving the page: the rule for touches whose times can't be used. */
  private shownLeftAt: number | null = null;
  private sightFrames = 0;
  private pageFrames = 0;
  /** Whether the card is out of sight, and whether it has left the page: frames are counted from each. */
  private gone: boolean;
  private leftPage: boolean;
  /** Fingers kept, still down. */
  private readonly held = new Set<number>();
  /** Fingers kept and lifted, whose click is still to come. */
  private readonly owed = new Set<number>();
  /** A kept finger lifted, and a click that carries no pointer's number may still come for it. */
  private owedNoId = false;
  private over = false;

  /**
   * `pressedAt`: when the card's button was pressed, by its click's own time, if known. `leaving`: whether the card is
   * still in the page (`outOfSight()` and `left()` then say when it goes out of sight and leaves the page); else it
   * has left the page already.
   */
  constructor(
    readonly box: Place,
    private readonly pressedAt: number | null = null,
    leaving = false,
  ) {
    this.gone = !leaving;
    this.leftPage = !leaving;
  }

  /** The card is out of sight: the frames that show the scene without it are counted from here. */
  outOfSight() {
    this.gone = true;
  }

  /** The card has left the page (and so is out of sight). */
  left() {
    this.gone = true;
    this.leftPage = true;
  }

  /** The page begins a frame at `now`. */
  frame(now: number) {
    if (this.gone && this.shownAt === null && ++this.sightFrames >= FRAMES_AFTER) this.shownAt = now;
    if (this.leftPage && this.shownLeftAt === null && ++this.pageFrames >= FRAMES_AFTER) this.shownLeftAt = now;
  }

  /** Whether the screen is known to show the scene, by both rules: no more frames need counting. */
  get shown() {
    return this.shownAt !== null && this.shownLeftAt !== null;
  }

  /** A finger came down. Says whether it is the card's, which the place keeps. */
  down(d: Down): boolean {
    // This pointer presses again (a mouse keeps its number): whatever click it was owed is not coming any more.
    this.owed.delete(d.pointerId);
    // A time from another clock than the page's (later than now) says nothing: only the frame rule is left.
    const known = d.made > 0 && d.made <= d.now + 1;
    const press = this.pressedAt;
    const timed = known && press !== null && press > 0 && press <= d.now + 1;
    // Made within a double tap's time of the press, by the same clock: the second touch of a double tap.
    const doubleTap = timed && d.made - press <= DOUBLE_TAP;
    // With both times usable, the frames count from the card's going out of sight; without them, a double tap can't be
    // told by its time, and the frames count from its leaving the page, as long as the card's whole leave.
    const shownAt = timed ? this.shownAt : this.shownLeftAt;
    const beforeShown = shownAt === null || (known && d.made < shownAt);
    if ((beforeShown || doubleTap) && within(this.box, d.x, d.y)) {
      this.held.add(d.pointerId);
      return true;
    }
    // A new press of somebody's own: a click owed with no number can't be told from its click any more.
    this.owedNoId = false;
    // Made after the screen showed the scene (or, with no time to go by, come after it), and past a double tap's time:
    // nothing older can follow.
    if (shownAt !== null && (!known || d.made >= shownAt) && !doubleTap) this.over = true;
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
 * A place kept for a leaving card. `outOfSight()`: the card can't be seen any more. `left()`: it has left the page.
 * `dispose()`: the card came back before it had gone (its key shown again), so nothing it kept is kept any more.
 */
export interface KeptPlace {
  outOfSight(): void;
  left(): void;
  dispose(): void;
}

/**
 * The card has just started to leave: keeps `box`, the pressed button's place with its margin, as the screen shows
 * it, for the touches that are the card's (see above). `pressedAt` is the press's own time (its click's `timeStamp`).
 * It listens on the whole page, first of all, and stops what it keeps before the scene or anything else sees it. The
 * leaving card itself takes no touch, so a touch the place lets through reaches what is under it.
 */
export function keepPressedPlace(box: Place, pressedAt: number | null, win: Window = window): KeptPlace {
  current?.();
  const kept = new AfterCard(box, pressedAt, true);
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
  return { outOfSight: () => kept.outOfSight(), left: () => kept.left(), dispose };
}
