/**
 * Taps on the 3D scene that count when the finger lifts, not on the browser's click.
 *
 * iOS sends no click for a press held a little long (and a busy device stretches every tap), and the 3D
 * layer passes a click only to what was under the finger when it went down. A press that goes down and
 * comes up on the same thing, without moving far, is a tap, whatever the browser does next. The click that
 * may still follow for the same touch is then held off, however late it comes, so that nothing in the scene
 * acts on it a second time (see ClickGuard). Level 15's arrows have done the same since #74.
 */

/**
 * How far (CSS pixels) a finger may wander between press and lift and still count as a tap. Further than
 * this, it was turning the camera. iOS's own tap allows about as much; level 15's arrows use the same.
 */
export const PRESS_SLOP = 12;

/**
 * How many lifts that a later press overtook are still remembered by their pointer's number, for a click
 * that comes after that press. No length of time: a row of fingers that outran their clicks is never longer.
 * (Most of what is remembered is touches whose click never comes, a drag or a long press.)
 */
const OVERTAKEN_KEPT = 8;

/** The fields of a pointer event that a press needs. */
export interface PointerAt {
  pointerId: number;
  clientX: number;
  clientY: number;
  /** False for a finger put down while another is on the screen. Left out, the pointer counts as the only one. */
  isPrimary?: boolean;
}

/** What a lift on the target was: a tap, a drag (it moved too far), or no press of this pointer began here. */
export type Lift = 'tap' | 'drag' | 'none';

/** One target's press: put down on it, and counted when the same pointer lifts on it. */
export class LiftPress {
  private down: { id: number; x: number; y: number; far: boolean } | null = null;

  /**
   * A pointer went down on the target. A finger that joins another one already on the screen is half of a
   * two-finger camera gesture, so its press is no tap, however still it stays.
   */
  press(e: PointerAt) {
    this.down = { id: e.pointerId, x: e.clientX, y: e.clientY, far: e.isPrimary === false };
  }

  /**
   * Another pointer went down while this press was held: two fingers are a camera gesture, so the press is
   * no tap any more, whichever finger lifts first. The pressing pointer's own events change nothing.
   */
  joined(pointerId: number) {
    const d = this.down;
    if (d && d.id !== pointerId) d.far = true;
  }

  /** The pointer moved, anywhere: once it has gone further than a tap may, the press is a drag even if it comes back. */
  move(e: PointerAt) {
    const d = this.down;
    if (d && d.id === e.pointerId && Math.hypot(e.clientX - d.x, e.clientY - d.y) > PRESS_SLOP) d.far = true;
  }

  /** The pointer lifted on the target. */
  lift(e: PointerAt): Lift {
    const d = this.down;
    if (!d || d.id !== e.pointerId) return 'none';
    this.down = null;
    return d.far || Math.hypot(e.clientX - d.x, e.clientY - d.y) > PRESS_SLOP ? 'drag' : 'tap';
  }

  /**
   * The pointer lifted somewhere (seen after the target had its turn): a press not lifted on the target is
   * over, so a later lift on it, with no new press, counts for nothing. Says whether no press is left.
   */
  end(pointerId: number): boolean {
    if (this.down?.id === pointerId) this.down = null;
    return !this.down;
  }
}

type Listen = Pick<EventTarget, 'addEventListener'>;

/**
 * Whether `node` is `other` or holds it. Told by the DOM where there is one; else only the same thing counts. What
 * is no node of the page (the window, which an event sent by a script can be aimed at) holds nothing and lies in
 * nothing: the DOM would throw.
 */
function isOrHolds(node: EventTarget | null, other: EventTarget | null): boolean {
  if (!node || !other) return false;
  if (node === other) return true;
  const holds = (node as Partial<Node>).contains;
  if (typeof holds !== 'function') return false;
  try {
    return holds.call(node, other as Node);
  } catch {
    return false;
  }
}

/**
 * Whether a click on `target` can be the own click of a press that went down on `on`. The browser aims a touch's
 * click at what the touch went down on, or at what holds it (a click on a button whose icon the finger went down
 * on: iOS gives the click to the button that it adjusts the touch to). Never one that holds the scene, though: a
 * click on the play area is no button's.
 */
function landsFor(on: EventTarget | null, target: EventTarget | null, scene: EventTarget | null): boolean {
  return isOrHolds(on, target) || (isOrHolds(target, on) && !isOrHolds(target, scene));
}

/** The click that a taken lift is still owed: where it will land, and whose it is. */
interface Owed {
  /** What the click is aimed at: where the lift landed. */
  on: EventTarget | null;
  /** The lifted pointer's number, where the lift's event gave one. */
  id: number | undefined;
}

/** The page's latest press, as far as a click that carries no number of its touch needs it. */
interface Press {
  /** Its place in the order of lifts, once it has lifted: clicks come in that order. */
  liftedAs?: number;
  /** Its pointer's number. */
  id: number | undefined;
  /** What it went down on. */
  on: EventTarget | null;
  /** It has lifted (or was cancelled). Until then, no click of its own can come. */
  up: boolean;
  /** A target took its lift as a tap or as the end of a drag: it has had its answer. */
  taken: boolean;
  /** Its own click came, known by its number: whatever comes after it is not that click. */
  clicked: boolean;
  /** A click with no number came that was taken for its own, by where it landed: it has had its click. */
  heard: boolean;
  /** It was cancelled, not lifted: no click of its own comes. */
  cancelled: boolean;
  /**
   * A click with no number came in turn for it, or for a press that lifted after it: no click of its own comes any
   * more, and it is not waited for once a later press begins.
   */
  passed?: boolean;
}

/**
 * How many presses that lifted with no target taking them are remembered by their pointer's number, so that
 * their own click, if it comes late, is known for theirs and not taken for another touch's. No length of time.
 */
const UNTAKEN_KEPT = 8;

/** How many presses that no target took, and that had no click yet, are remembered for clicks with no number. */
const UNHEARD_KEPT = 8;

/**
 * How many presses, taken or not, are followed in turn for clicks with no number, until a click has come for them or
 * for a later press. Far more than a row of fingers that outran their clicks, as with OVERTAKEN_KEPT.
 */
const IN_TURN_KEPT = 32;

/**
 * The number of the finger, pen or mouse behind an event, where it has one. A click that no pointer made has none,
 * or -1, the number kept for it. Any other number is a pointer's, below zero too: iOS numbers touches by a count
 * that can run below zero (the iPhone simulator's app gave its touches -999860632, -999860631 and on, one run, and
 * 1000503615 and on, another), and a touch's click carries the same number.
 */
function pointerOf(e: object): number | undefined {
  const id = (e as { pointerId?: unknown }).pointerId;
  return typeof id === 'number' && Number.isInteger(id) && id !== -1 ? id : undefined;
}

/**
 * Watches the whole page for what no single target sees: the finger's way between press and lift; a second
 * finger put down meanwhile; a lift anywhere, which ends every press of that pointer; and the click that
 * follows a tap already counted, which it stops before the scene gets it.
 *
 * Which click is that one? It is told by the order of things and by the touch's own number, never by the clock:
 * a device that is busy after the lift hands the click over seconds later (iOS stamps it with that late time
 * too), and a click let through then is a second tap on the same figure, which undoes the first. So:
 *
 * - A click that carries the number of a lift already taken is that touch's own, however late and wherever it
 *   lands. On iOS 18.2 and later and in Chromium a touch's click carries the touch's own number, new for each
 *   touch. The browser aims a touch's click at the element the touch began and ended on, and a mouse's at the
 *   nearest element that holds both ends, so the click of a scene press mostly lands on the scene's canvas or on
 *   something around it. But iOS moves a touch's click onto a button near the finger ("touch adjustment"): on the
 *   iPhone Pro Max, the click of a tap that picked Grandpa Mo in level 5 landed on Pip's name label 12 points
 *   away, with the touch's own number, and unpicked Pip. No press of that pointer came between, so it is no press
 *   of anybody's own. A lift that a new press overtook before its click came is remembered by its number; a
 *   press with a number seen before (a mouse has one for good) drops what was remembered for it, so two clicks of
 *   a mouse stay two.
 * - A click that carries the number of a press that no target took (a touch on open sky, or on a button of the
 *   page) is that press's own, and is let through, however late: it is no echo, and it says nothing about the
 *   clicks still owed. (Taken for the last lift's, the sky's click let the pad's own late click through after it.)
 * - A click with no number of its touch (iOS and Safari before 18.2: a plain mouse event), or with a number that
 *   names no touch whose click is owed or still to come (a number that is not the touch's), is told by order alone.
 *   Clicks come after their own lift, and in turn. So a click on the scene, where lifts are taken, belongs to the
 *   page's latest press only if that press went down on the scene, has lifted, and no target took its lift: then it
 *   is let through, as that press's own (open sky, or a target that saw no lift). Any other such click on the scene
 *   is the late click of an earlier touch, and is held off: while the latest press is still down, after a press
 *   that went down elsewhere (a button of the page), and after a lift that a target took, every one of them until
 *   the next press. A finger or a mouse cannot click without a press first, so none of these is anybody's new tap;
 *   and the scene's event system would hand an earlier touch's click to whatever lay under the latest press.
 * - A click with no number anywhere else on the page (a button, a name label) that a finger or a mouse made
 *   (`detail` 1 or more) is the last lift's too, if it comes while that lift's click is owed, before the next
 *   press: nobody's own click can, since every press is seen here first. iOS 16.4 and 17.5 move a touch's click
 *   onto a nearby button just as later iOS does: on the iPhone 15 Pro Max on iOS 17.5, the click of a tap that
 *   picked Grandpa Mo in level 5 landed on Pip's name label 12 points away, with no number, and unpicked Pip.
 *   But a click that lands on what an earlier press went down on (or on what holds it: the button around the icon
 *   that the finger went down on), if no target took that press and it had no click yet, is that press's own (a tap
 *   on Undo whose click comes late, after a scene tap): it gets through. But clicks come in turn, in the order of
 *   their lifts, so once a click with no number has come for a press, no press that lifted before it has a click to
 *   come: a long press or a drag on a name label, which brings no click, is no longer waited for, and a click that
 *   iOS moves onto that label is held off. A click taken for the last lift's so, moved, leaves that lift's click
 *   still owed until the next press: it may have been an earlier touch's, moved too, and the lift's own click comes
 *   yet. Once a new press has come, or the owed click has come, such a click off the scene is never held off: it is
 *   somebody's own press.
 * - A click that the browser counted no press for (`detail` 0: Enter or Space, a screen reader's or a
 *   switch's activation, a script's `click()`; a finger's or a mouse's click has 1 or more) is never an
 *   echo, on the scene either, and leaves the wait as it is. Unless it carries the very number of a pointer
 *   whose click is owed: then it is that pointer's, whatever it counts.
 *
 * What this still stops by mistake: a click on the scene with a press counted (`detail` 1 or more) but no
 * press before it, or a click anywhere that carries the owed pointer's number with no press of it before,
 * or a click anywhere with no number and a press counted but no press before it, while a click is owed,
 * which only a script makes; and, where clicks carry no number, the late click of a touch on a figure that
 * saw no lift of its own, once a new press has begun. Where clicks carry no number, it still lets through the
 * late click of an earlier touch that comes after a new press slid off the same figure, lifting on open sky; and
 * one that comes out of turn, after the latest press's own click with its number (no browser sends some clicks
 * with a number and some without). And where clicks carry no number, a click that iOS moved onto a button beside
 * the scene still gets through if it comes after a new press has begun, or if it lands on a button that an
 * earlier press went down on, or went down on something inside, and had no click for (a long press on a name label,
 * or on Undo's icon), with no click since of a press that lifted later: the order cannot tell it from that press's
 * own. So too with three fingers down at once (a camera gesture on the scene, and taps on Undo and a name label
 * beside it), if the scene finger's click comes and lands on one of those buttons: it is taken for that button's
 * own, and the button's own click, coming later, for the scene finger's.
 */
export class ClickGuard {
  /** The click owed to the last lift taken, until it comes, a new press begins or another lift is taken. */
  private last: Owed | null = null;
  /**
   * Lifts that a new press, or the next lift, overtook before their click came: pointer number, and where the
   * click will land. Most are of touches whose click never comes (a drag, a long press); they cost nothing.
   */
  private readonly overtaken = new Map<number, EventTarget | null>();
  /** Presses that lifted with no target taking them, by pointer number, whose own click may still come. */
  private readonly untaken = new Set<number>();
  /** The page's latest press, for clicks that carry no number of their touch. */
  private latest: Press | null = null;
  /**
   * Earlier presses, oldest first, that no target took and that had no click yet, for clicks that carry no number:
   * where each went down, so that its own late click, landing there, is not taken for the last lift's.
   */
  private readonly unheard: Press[] = [];
  /**
   * The latest presses, oldest first, whose own click may still come as far as the order of clicks with no number
   * tells: taken or not. A click with no number is the own click of one of these that lifted, or a moved one.
   */
  private readonly inTurn: Press[] = [];
  /** The number of lifts so far: each lift's place in the order. */
  private lifts = 0;
  /** Where the last lift was taken: the scene, whose late clicks are held off. */
  private scene: EventTarget | null = null;
  private readonly open = new Set<LiftPress>();

  constructor(win: Listen) {
    // On the way down, before the scene or anything else on the page.
    win.addEventListener(
      'click',
      (e) => {
        this.decide(e);
        // Clicks come in turn: a click with no number that a finger or a mouse made, known for a press's own by where
        // it lands, says that no press before that one has a click to come.
        if (pointerOf(e) === undefined && (e as UIEvent).detail !== 0) this.clickedInTurn(e.target);
      },
      true,
    );
    win.addEventListener(
      'pointerdown',
      (e) => {
        const id = pointerOf(e);
        // A new press ends the wait for the last lift's click. If that click is still on its way (a busy
        // device, and a player who tapped again meanwhile), it is known by its pointer's number.
        this.setAside();
        // The press before it, if no target took it: its own click, if it still comes, is known by its number.
        const before = this.latest;
        if (before && !before.taken && !before.clicked && before.id !== undefined && before.id !== id) this.keepUntaken(before.id);
        // And by where it went down, for a click with no number.
        if (before && this.mayStillClick(before)) {
          this.unheard.push(before);
          if (this.unheard.length > UNHEARD_KEPT) this.unheard.shift();
        }
        // This pointer presses again: whatever click it was owed is not coming any more.
        if (id !== undefined) {
          this.overtaken.delete(id);
          this.untaken.delete(id);
          for (let i = this.unheard.length - 1; i >= 0; i--) if (this.unheard[i].id === id) this.unheard.splice(i, 1);
          for (let i = this.inTurn.length - 1; i >= 0; i--) if (this.inTurn[i].id === id) this.inTurn.splice(i, 1);
        }
        this.latest = { id, on: e.target, up: false, taken: false, clicked: false, heard: false, cancelled: false };
        this.inTurn.push(this.latest);
        if (this.inTurn.length > IN_TURN_KEPT) this.inTurn.shift();
        // And a second finger beside one that is held: neither is tapping.
        const pressing = (e as PointerEvent).pointerId;
        for (const p of this.open) p.joined(pressing);
      },
      true,
    );
    // On the way down too, before anything can stop it: the latest press has lifted, so its own click may come.
    const lifted = (e: Event) => {
      // Its place in the order of lifts, for clicks with no number: an earlier press may lift after a later one
      // went down (a finger held on Undo while another taps a label), and its click then comes first.
      const id = pointerOf(e);
      for (const q of new Set([...this.inTurn, ...this.unheard])) {
        if (q.id !== id || q.liftedAs !== undefined) continue;
        q.liftedAs = ++this.lifts;
        // An earlier press, held while later ones came (a finger on Undo while another taps a label), lifts only
        // now: from now on its own click may come, and not before. Cancelled, it brings none.
        q.up = true;
        if (e.type === 'pointercancel') q.cancelled = true;
      }
      const p = this.latest;
      if (p && p.id === pointerOf(e)) {
        p.up = true;
        if (e.type === 'pointercancel') {
          // No click of its own comes: nothing is to be told by it.
          p.cancelled = true;
          const at = this.inTurn.indexOf(p);
          if (at >= 0) this.inTurn.splice(at, 1);
        }
      }
    };
    win.addEventListener('pointerup', lifted, true);
    win.addEventListener('pointercancel', lifted, true);
    // On the way up, after the scene has had the lift.
    const ended = (e: Event) => {
      const id = (e as PointerEvent).pointerId;
      for (const p of this.open) if (p.end(id)) this.open.delete(p);
    };
    win.addEventListener('pointerup', ended);
    win.addEventListener('pointercancel', ended);
    win.addEventListener(
      'pointermove',
      (e) => {
        for (const p of this.open) p.move(e as PointerEvent);
      },
      { passive: true },
    );
  }

  /** Whether a click is the echo of a touch already counted, told as the class's own words say: if so, it is stopped. */
  private decide(e: Event) {
    const id = pointerOf(e);
    const owed = this.last;
    // A click that carries the number of a lift already taken is that touch's own, wherever it lands: no
    // press of that pointer came since, and a pointer cannot click without one. iOS moves a touch's click
    // onto a button near the finger ("touch adjustment"), a name label beside the figure that the lift
    // already picked, and the click keeps the touch's number.
    const byNumber = id !== undefined && this.overtaken.has(id);
    const itsOwn = byNumber || (id !== undefined && owed?.id === id);
    // Nobody's finger: a key, a screen reader or a script pressed. The scene's own click may still come.
    if ((e as UIEvent).detail === 0 && !itsOwn) return;
    // A click with no number (iOS and Safari before 18.2) that a finger or a mouse made off the scene, while the
    // last lift's click is owed (no press since), is that lift's: iOS 16 and 17 move it onto a button near the
    // finger, a name label beside the figure, and give it no number. (On the scene, the order decides, below.)
    // Unless it lands where an earlier press that no target took went down (or on what holds it), and that press had
    // no click yet: clicks come in turn, so it is that press's own (a tap on Undo whose click came late), and gets
    // through.
    const heard = id === undefined && this.heardUntaken(e.target);
    const numberless = id === undefined && owed !== null && !heard && !isOrHolds(e.target, owed.on);
    if (itsOwn || numberless) {
      // The click of a touch that the next press overtook, or the last lift's own.
      if (byNumber) this.overtaken.delete(id!);
      // Taken for the lift's own by where it lands, moved, it is held off, and the lift's click is still waited for
      // until the next press: if it was in fact an earlier touch's (open sky beside a name label, whose click iOS
      // moved onto the label and handed over late), the lift's own click comes yet, and is no second tap.
      else if (itsOwn) this.last = null;
      if (id !== undefined && this.latest?.id === id) this.latest.clicked = true;
    } else if (id !== undefined && this.isUntaken(id)) {
      // The own click of a press that no target took: open sky, or a button of the page. No echo.
      return;
    } else if (!this.isEcho(e.target)) {
      // Somebody's own press, on a button of the page; or the latest press's own, on the scene.
      return;
    }
    e.stopImmediatePropagation();
    e.preventDefault();
  }

  /** A press began on a target: follow its pointer, and end the press when it lifts anywhere. */
  watch(press: LiftPress) {
    this.open.add(press);
  }

  /**
   * A lift was taken as a tap (or as the end of a drag): the click that the browser may send for the same
   * touch is not a second one, whenever it comes. `lift` is that lift's event; the click is known by where
   * it lands and, once a new press has begun, by its pointer's number.
   */
  holdOffClick(lift: { target: EventTarget | null; pointerId?: number }) {
    const id = pointerOf(lift);
    // Another pointer's lift was taken just before, with no press between (a mouse held while a finger taps):
    // its click is still owed, by its number.
    if (this.last && this.last.id !== id) this.setAside();
    if (id !== undefined) {
      this.overtaken.delete(id);
      this.untaken.delete(id);
    }
    this.last = { on: lift.target, id };
    this.scene = lift.target;
    if (this.latest && this.latest.id === id) this.latest.taken = true;
    // And an earlier press of the same pointer, still followed: a finger that lifts on a figure after a later press
    // began elsewhere (held on Undo meanwhile). Its click, wherever iOS moves it, is held off, and is not a button's.
    if (id !== undefined) {
      for (const q of this.inTurn) if (q.id === id) q.taken = true;
      for (let i = this.unheard.length - 1; i >= 0; i--) if (this.unheard[i].id === id) this.unheard.splice(i, 1);
    }
  }

  /** The wait for the last lift's click is over: from now on that click is known by its pointer's number alone. */
  private setAside() {
    const owed = this.last;
    this.last = null;
    if (!owed || owed.id === undefined) return;
    this.overtaken.set(owed.id, owed.on);
    if (this.overtaken.size > OVERTAKEN_KEPT) this.overtaken.delete(this.overtaken.keys().next().value!);
  }

  /** Remembers a press that no target took, by its number, until its own click comes. */
  private keepUntaken(id: number) {
    this.untaken.delete(id);
    this.untaken.add(id);
    if (this.untaken.size > UNTAKEN_KEPT) this.untaken.delete(this.untaken.values().next().value!);
  }

  /**
   * Whether a click is the own click of a press that no target took: one remembered so, or the latest press,
   * lifted and untaken. Spent once it comes.
   */
  private isUntaken(id: number): boolean {
    if (this.untaken.delete(id)) return true;
    const p = this.latest;
    if (!p || p.id !== id || !p.up || p.taken || p.clicked) return false;
    p.clicked = true;
    return true;
  }

  /** A press that no target took and that had no click yet: its own click may still come. */
  private mayStillClick(p: Press): boolean {
    return !p.taken && !p.clicked && !p.heard && !p.cancelled && !p.passed;
  }

  /**
   * For a click with no number that a finger or a mouse made: whether it is the own click of a press that no target
   * took and that had no click yet, told by where it lands, on what that press went down on or on what holds it:
   * the first such to lift. That press's click is then spent. Those before it are kept: the click may still be an
   * earlier touch's, moved.
   *
   * Only a press that has lifted, and the first to lift, not the first to go down: no click of its own comes while
   * its finger is still down, and clicks come in the order of their lifts. (A finger held on a name label while
   * another tapped it: the second finger's click was once spent on the held one, which was then dropped as clicked
   * in turn, and the held finger's own click, when it lifted, found no owner and was held off.)
   */
  private heardUntaken(target: EventTarget | null): boolean {
    const waiting = this.unheard.filter((q) => q.up && !q.cancelled);
    const p = this.latest;
    if (p && p.up && this.mayStillClick(p)) waiting.push(p);
    waiting.sort((a, b) => (a.liftedAs ?? Infinity) - (b.liftedAs ?? Infinity));
    const at = waiting.findIndex((q) => landsFor(q.on, target, this.scene));
    if (at < 0) return false;
    const own = waiting[at];
    own.heard = true;
    const i = this.unheard.indexOf(own);
    if (i >= 0) this.unheard.splice(i, 1);
    return true;
  }

  /**
   * A click with no number that a finger or a mouse made came on `target`. It is the own click of a press, lifted,
   * whose click may still come and would land there, or one that iOS moved there off a figure whose lift was taken.
   * The first of those to lift lifted no later than the click's own, and clicks come in turn, in the order of their
   * lifts: no press that lifted before it has a click to come any more. So a long press or a drag on a name label, which brings no click, is not waited for from now
   * on, and a later touch's click that iOS moves onto that label is not taken for its own. (Taken for the owner, a
   * press that brought no click only leaves the presses after it waited for until the next click.)
   */
  private clickedInTurn(target: EventTarget | null) {
    // Off the scene, a taken lift's click may be one that iOS moved there: its press may be the owner too.
    const offScene = !isOrHolds(target, this.scene);
    let first: number | undefined;
    for (const q of this.inTurn) {
      if (q.liftedAs === undefined || (first !== undefined && q.liftedAs > first)) continue;
      if (landsFor(q.on, target, this.scene) || (q.taken && offScene)) first = q.liftedAs;
    }
    if (first === undefined) return;
    // That press and every one that lifted before it. A press not lifted yet has its click still to come.
    const over = (q: Press) => q.liftedAs !== undefined && q.liftedAs <= first!;
    for (let i = this.inTurn.length - 1; i >= 0; i--) {
      if (!over(this.inTurn[i])) continue;
      // And not waited for by where it went down, now or once the next press begins (when the latest press joins
      // the earlier ones): a label's long press, out of turn here, would else be taken up again then.
      this.inTurn[i].passed = true;
      this.inTurn.splice(i, 1);
    }
    for (let i = this.unheard.length - 1; i >= 0; i--) if ((this.unheard[i].liftedAs ?? Infinity) < first) this.unheard.splice(i, 1);
  }

  /**
   * For a click that carries no number of its touch (or one that names no touch whose click is owed or still to
   * come): whether it is the late click of a touch on the scene, by the order of things alone. See the class's
   * own words.
   */
  private isEcho(target: EventTarget | null): boolean {
    const scene = this.scene;
    // Not on the scene where lifts are taken: a click of somebody's own press, on a button of the page.
    if (!scene || !isOrHolds(target, scene)) return false;
    const p = this.latest;
    // A lift was taken and no press is known: nothing can be anybody's new tap.
    if (!p) return true;
    // The latest press's own click came, known by its number: this browser numbers its clicks by their touch,
    // and every echo is known by its number. One with no number, or a number no press carried, is nobody's.
    if (p.clicked) return false;
    // Still down: its own click comes only after it lifts.
    if (!p.up) return true;
    // It went down elsewhere (a button of the page): its own click lands there.
    if (!isOrHolds(scene, p.on)) return true;
    // A target took its lift: every click until the next press is an echo, this touch's or an earlier one's.
    return p.taken;
  }
}

const liftTaps = new Set<() => void>();

/**
 * Calls `fn` each time a Clickable takes a lift as a tap, just before it acts (so `fn` sees the scene as it was
 * when the finger lifted). The click of that tap is held off, so whatever answered a tap on the scene's click
 * (the app's light tick) listens here as well. Returns the cleanup.
 */
export function onLiftTap(fn: () => void): () => void {
  liftTaps.add(fn);
  return () => liftTaps.delete(fn);
}

/** A Clickable took a lift as a tap. */
export function liftTapped() {
  for (const fn of liftTaps) fn();
}

let guard: ClickGuard | null = null;

/** The page's one guard, made as the page loads (or on first use, where there was no window then). */
export function clickGuard(): ClickGuard {
  return (guard ??= new ClickGuard(window));
}

// Made as the page loads, not at the first press on the scene: a click with no number is told by the presses that
// came before it, and the guard knows only those that it heard. Made at that first scene press, it never heard that
// press, nor a tap on Undo or a name label just before it; a late click of that first press was then taken for a
// later touch's, and the click of the Undo or label tap in between was held off.
if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') clickGuard();
