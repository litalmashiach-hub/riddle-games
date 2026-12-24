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

/**
 * How many presses are followed for clicks that carry no number of their touch, until a click has come for them or
 * for a press that lifted later. Far more than a row of fingers that outran their clicks, as with OVERTAKEN_KEPT.
 */
const IN_TURN_KEPT = 32;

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

/** The click that a taken lift is still owed: where it will land, and whose it is. */
interface Owed {
  /** What the click is aimed at: where the lift landed. */
  on: EventTarget | null;
  /** The lifted pointer's number, where the lift's event gave one. */
  id: number | undefined;
}

/** A press, as far as a click with no number of its touch needs it: one whose own click may still come. */
interface Pressed {
  /** Its pointer's number. */
  id: number | undefined;
  /** What it went down on. */
  on: EventTarget | null;
  /** A target took its lift, as a tap or as the end of a drag: its click is held off, wherever iOS moves it. */
  taken: boolean;
  /** Its place in the order of lifts, once it has lifted. Clicks come in that order. */
  lifted?: number;
}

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
 * Which click is that one? It is told by the order of things, never by the clock: a device that is busy
 * after the lift hands the click over seconds later (iOS stamps it with that late time too), and a click
 * let through then is a second tap on the same figure, which undoes the first. So:
 *
 * - After a lift was taken, the next click on the scene that a pointer made is that lift's own, however
 *   late it comes. A finger or a mouse cannot click without a press first, so what comes before the next
 *   press is not somebody else's.
 * - A new press ends that wait at once (and so does the next lift taken): the last touch's click is not
 *   coming any more (iOS sends none after a long press), or it is still on its way behind this press. For
 *   that case the lift is remembered by its pointer's number, and a click that carries that number is still
 *   stopped. On iOS and in Chromium a touch's click carries the touch's own number, new for each touch. A
 *   press with a number seen before (a mouse has one for good) drops what was remembered for it, so two
 *   clicks of a mouse stay two. Where a click carries no number of its touch (an older browser), only the
 *   order is left to go by: there, a click that a new press overtook is still let through, as it always was.
 * - A click that carries the lifted pointer's own number is that lift's, wherever it lands. The browser aims a
 *   touch's click at the element the touch began and ended on, and a mouse's at the nearest element that holds
 *   both ends, so the click of a scene press mostly lands on the scene's canvas or on something around it. But
 *   iOS moves a touch's click onto a button near the finger ("touch adjustment"): on the iPhone Pro Max, the
 *   click of a tap that picked Grandpa Mo in level 5 landed on Pip's name label 12 points away, with the touch's
 *   own number, and unpicked Pip. No press of that pointer came between, so it is no press of anybody's own.
 * - A click with no number of its pointer (an older browser: iOS 16 and 17 give a touch's click none) that a
 *   finger or a mouse made (`detail` 1 or more) is that lift's too, wherever it lands, if it comes before the
 *   next press: nobody's own click can, since every press is seen here first. iOS 16.4 and 17.5 move a touch's
 *   click onto a nearby button just as later iOS does: on the iPhone 15 Pro Max on iOS 17.5, the click of a
 *   tap that picked Grandpa Mo in level 5 landed on Pip's name label 12 points away, with no number, and
 *   unpicked Pip. Unless it can be the late click of an earlier press that no target took: one that went down
 *   where the click lands (or on something inside it, as the icon of a button, or on something that holds it),
 *   lifted, and had no click yet. That one is its own, and gets through, as before: a tap on Undo whose click a
 *   busy device hands over only after the next scene tap. Clicks come in turn, in the order of their lifts, so
 *   once a click has come that can only be the click of a press that lifted later, an earlier press has no click
 *   to come: a long press on a name label, which brings no click, is not waited for any more, and a click that
 *   iOS moves onto that label is held off. Once a new press has come, nothing is owed any more, and a numberless
 *   click gets through (see the limit above).
 * - A click that the browser counted no press for (`detail` 0: Enter or Space, a screen reader's or a
 *   switch's activation, a script's `click()`; a finger's or a mouse's click has 1 or more) is never an
 *   echo, on the scene either, and leaves the wait as it is. Unless it carries the very number of a pointer
 *   whose click is owed: then it is that pointer's, whatever it counts.
 *
 * What this still stops by mistake: a click on the scene with a press counted (`detail` 1 or more) but no
 * press before it, or a click anywhere that carries the owed pointer's number with no press of it before,
 * or a click anywhere with no number and a press counted but no press before it, which only a script makes,
 * once, while a click is owed. And where clicks carry no number, what it still lets through: a click that iOS
 * moved onto a button beside the scene, if it lands where an earlier press went down that brought no click (a
 * long press on a name label), with no click since that only a later press can have made; the order cannot tell
 * it from that press's own late click.
 */
export class ClickGuard {
  /** The click owed to the last lift taken, until it comes, a new press begins or another lift is taken. */
  private last: Owed | null = null;
  /**
   * Lifts that a new press, or the next lift, overtook before their click came: pointer number, and where the
   * click will land. Most are of touches whose click never comes (a drag, a long press); they cost nothing.
   */
  private readonly overtaken = new Map<number, EventTarget | null>();
  /**
   * The latest presses, oldest first, whose own click may still come as far as clicks with no number tell: taken
   * or not. Followed for every pointer, but read only for a click with no number of its touch.
   */
  private readonly pressed: Pressed[] = [];
  /** How many lifts so far: each lift's place in the order. */
  private lifts = 0;
  private readonly open = new Set<LiftPress>();

  constructor(win: Listen) {
    // On the way down, before the scene or anything else on the page.
    win.addEventListener(
      'click',
      (e) => {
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
        // A click with no number of its touch (iOS 16 and 17) that a finger or a mouse made: whose it can be.
        const anEarlierPress = id === undefined && this.inTurn(e.target);
        if (byNumber) {
          // The click of a touch that the next press overtook.
          this.overtaken.delete(id!);
        } else {
          // Not the scene's: a click of its own, on a button of the page. The scene's may still come. A click
          // with no number (an older browser) that a finger or a mouse made, before any new press, is the lift's
          // wherever it lands: iOS 16 and 17 move it onto a button near the finger and give it no number. Unless
          // it is the late click of an earlier press that went down where it lands.
          const moved = id === undefined && !anEarlierPress;
          if (!owed || !(itsOwn || moved || isOrHolds(e.target, owed.on))) return;
          // Taken for the lift's, moved, it is held off, and the lift's click is still waited for until the next
          // press: if it was in fact an earlier press's (a touch on open sky beside a label, whose click iOS moved
          // onto it and handed over late), the lift's own click comes yet, on the scene, and is no second tap.
          if (itsOwn || !moved || isOrHolds(e.target, owed.on)) this.last = null;
        }
        e.stopImmediatePropagation();
        e.preventDefault();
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
        // This pointer presses again: whatever click it was owed is not coming any more.
        if (id !== undefined) {
          this.overtaken.delete(id);
          this.forget((q) => q.id === id);
        }
        // For clicks with no number: where it went down, until its own click comes or a later one does.
        this.pressed.push({ id, on: e.target, taken: false });
        if (this.pressed.length > IN_TURN_KEPT) this.pressed.shift();
        // And a second finger beside one that is held: neither is tapping.
        const pressing = (e as PointerEvent).pointerId;
        for (const p of this.open) p.joined(pressing);
      },
      true,
    );
    // On the way down too: the press has lifted, and its own click may come, in the order of the lifts. A press that
    // was cancelled brings none. (An earlier press may lift after a later one: a finger held on Undo while another
    // taps the scene. Its click then comes second.)
    const lifted = (e: Event) => {
      const id = pointerOf(e);
      if (e.type === 'pointercancel') this.forget((q) => q.id === id && q.lifted === undefined);
      else for (const q of this.pressed) if (q.id === id && q.lifted === undefined) q.lifted = ++this.lifts;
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
    if (id !== undefined) this.overtaken.delete(id);
    this.last = { on: lift.target, id };
    for (const q of this.pressed) if (q.id === id) q.taken = true;
  }

  /**
   * For a click with no number of its touch that a finger or a mouse made: whether it is the late click of an
   * earlier press that no target took, lifted and with no click yet, told by where it lands: on what that press
   * went down on, on something inside that (the button around the icon that the finger went down on), or on
   * something that holds it. The first of those to lift; its click is then spent.
   *
   * And clicks come in turn, in the order of their lifts. This click is the own click of one of the presses that it
   * can be: those, or a press whose lift a target took (its click held off, wherever iOS moves it). So no press that
   * lifted before the first of them has a click to come any more, and those are forgotten: a long press on a name
   * label, which brings no click, is not waited for once a click has come that only a later press can have made.
   */
  private inTurn(target: EventTarget | null): boolean {
    let first: number | undefined;
    let own: Pressed | undefined;
    for (const q of this.pressed) {
      if (q.lifted === undefined) continue;
      const there = isOrHolds(q.on, target) || isOrHolds(target, q.on);
      if (!there && !q.taken) continue;
      if (first === undefined || q.lifted < first) first = q.lifted;
      if (there && !q.taken && (!own || q.lifted < own.lifted!)) own = q;
    }
    if (first !== undefined) this.forget((q) => q === own || (q.lifted !== undefined && q.lifted <= first!));
    return own !== undefined;
  }

  /** Stops following the presses that `gone` names. */
  private forget(gone: (q: Pressed) => boolean) {
    for (let i = this.pressed.length - 1; i >= 0; i--) if (gone(this.pressed[i])) this.pressed.splice(i, 1);
  }

  /** The wait for the last lift's click is over: from now on that click is known by its pointer's number alone. */
  private setAside() {
    const owed = this.last;
    this.last = null;
    if (!owed || owed.id === undefined) return;
    this.overtaken.set(owed.id, owed.on);
    if (this.overtaken.size > OVERTAKEN_KEPT) this.overtaken.delete(this.overtaken.keys().next().value!);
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

/** The page's one guard, made on first use. */
export function clickGuard(): ClickGuard {
  return (guard ??= new ClickGuard(window));
}

// Made as the page loads, not at the first press on the scene: a click with no number is told by the presses that
// came before it, and the guard knows only those that it heard (a tap on a button just before the first one on the
// scene, whose click comes late).
if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') clickGuard();
