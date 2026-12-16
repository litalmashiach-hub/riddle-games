import { describe, expect, it, vi } from 'vitest';
import { ClickGuard, LiftPress, liftTapped, onLiftTap, PRESS_SLOP } from './pressOnLift';

const at = (x: number, y: number, pointerId = 1) => ({ pointerId, clientX: x, clientY: y });

/** What a click carries besides its target: when it was made, by which pointer, and how many presses the browser counted for it. */
interface ClickInit {
  /** The event's own time stamp, in ms. iOS stamps a click it hands over late with the late time. */
  at?: number;
  /** The pointer that made it. Left out, the click carries none (an older browser's, or a script's). */
  pointerId?: number;
  /** 1 for a finger's or a mouse's click (the default here); 0 for one that no pointer made. */
  detail?: number;
}

/** A click aimed at `target`, as the page's capture listeners see it. Says whether it got through. */
function click(page: EventTarget, target: EventTarget, { at = 0, pointerId, detail = 1 }: ClickInit = {}) {
  const e = new Event('click', { cancelable: true });
  Object.defineProperty(e, 'timeStamp', { value: at });
  Object.defineProperty(e, 'target', { value: target });
  Object.defineProperty(e, 'detail', { value: detail });
  if (pointerId !== undefined) Object.defineProperty(e, 'pointerId', { value: pointerId });
  let reached = false;
  const seen = () => (reached = true);
  page.addEventListener('click', seen);
  page.dispatchEvent(e);
  page.removeEventListener('click', seen);
  return { reached, stopped: e.defaultPrevented };
}

/** A click that a key, a screen reader or a script makes: no pointer, and no press counted (Chromium gives it pointer -1). */
const KEY = { pointerId: -1, detail: 0 };

/** A stand-in for a page element: it knows what it holds, as a DOM node does, and events on it reach the page. */
class El extends EventTarget {
  private readonly inside = new Set<El>();
  constructor(
    private readonly page: EventTarget,
    parent?: El,
  ) {
    super();
    for (let p = parent; p; p = p.parent) p.inside.add(this);
    this.parent = parent;
  }
  private readonly parent?: El;
  /** As a DOM node's: it throws for what is no node (the page itself, the window). */
  contains(other: unknown) {
    if (!(other instanceof El)) throw new TypeError("parameter 1 is not of type 'Node'");
    return other === this || this.inside.has(other);
  }
  /** A click aimed at this element. Says whether it got through. */
  click(init?: ClickInit) {
    return click(this.page, this, init);
  }
}

/**
 * A pointer event with a set time stamp, sent to a page stand-in. `on` is what it is aimed at, as the browser aims
 * it at what lies under the pointer; left out, the page itself.
 */
function send(page: EventTarget, type: string, timeStamp: number, pointerId = 1, on?: EventTarget) {
  const e = new Event(type, { cancelable: true });
  Object.defineProperty(e, 'timeStamp', { value: timeStamp });
  Object.defineProperty(e, 'pointerId', { value: pointerId });
  if (on) Object.defineProperty(e, 'target', { value: on });
  let reached = false;
  // What lies under the page's own capture listeners: the scene, say.
  const seen = () => (reached = true);
  page.addEventListener(type, seen);
  page.dispatchEvent(e);
  page.removeEventListener(type, seen);
  return { reached, stopped: e.defaultPrevented };
}

/** A pointer event aimed at an element of the page: a press or a lift on a button, say. */
function sendOn(page: EventTarget, target: EventTarget, type: string, timeStamp: number, pointerId: number) {
  const e = new Event(type, { cancelable: true });
  Object.defineProperty(e, 'timeStamp', { value: timeStamp });
  Object.defineProperty(e, 'pointerId', { value: pointerId });
  Object.defineProperty(e, 'target', { value: target });
  page.dispatchEvent(e);
}

const GOT_THROUGH = { reached: true, stopped: false };
const HELD_OFF = { reached: false, stopped: true };

describe('LiftPress', () => {
  it('takes a press lifted where it went down as a tap', () => {
    const p = new LiftPress();
    p.press(at(100, 100));
    expect(p.lift(at(100, 100))).toBe('tap');
  });

  it('allows the finger to wander a little, and no more', () => {
    const p = new LiftPress();
    p.press(at(100, 100));
    expect(p.lift(at(100 + PRESS_SLOP, 100))).toBe('tap');
    p.press(at(100, 100));
    expect(p.lift(at(100 + PRESS_SLOP, 101))).toBe('drag');
  });

  it('counts a press once: a second lift with no new press is nothing', () => {
    const p = new LiftPress();
    p.press(at(10, 10));
    expect(p.lift(at(10, 10))).toBe('tap');
    expect(p.lift(at(10, 10))).toBe('none');
  });

  it('takes a lift only from the pointer that pressed', () => {
    const p = new LiftPress();
    p.press(at(10, 10, 1));
    expect(p.lift(at(10, 10, 2))).toBe('none');
    expect(p.lift(at(10, 10, 1))).toBe('tap');
  });

  it('gives nothing for a lift with no press on it', () => {
    expect(new LiftPress().lift(at(0, 0))).toBe('none');
  });

  it('forgets a press that was lifted somewhere else', () => {
    const p = new LiftPress();
    p.press(at(10, 10, 1));
    expect(p.end(2)).toBe(false); // another finger's lift: still pressed
    expect(p.end(1)).toBe(true);
    // The mouse comes back over the target and is let go there: no new press, so no tap.
    expect(p.lift(at(10, 10, 1))).toBe('none');
  });
});

describe('ClickGuard', () => {
  /** A page with the scene's canvas in its play area, and a button beside it. */
  function scene() {
    const page = new EventTarget();
    const g = new ClickGuard(page);
    const play = new El(page);
    const canvas = new El(page, play);
    const undo = new El(page);
    /** One touch on the scene, taken on its lift: pointer down, then up `heldMs` later. */
    const touch = (pointerId: number, at: number, heldMs = 60) => {
      send(page, 'pointerdown', at, pointerId, canvas);
      // The lift's event as the scene gets it, time stamp and all, before the page's own listeners.
      const lift = { target: canvas, pointerId, timeStamp: at + heldMs };
      g.holdOffClick(lift);
      send(page, 'pointerup', lift.timeStamp, pointerId, canvas);
      return lift.timeStamp;
    };
    return { page, g, play, canvas, undo, touch };
  }

  it('stops the click that follows a tap counted on the lift, once', () => {
    const { canvas, touch } = scene();
    const lift = touch(7, 1000);
    expect(canvas.click({ at: lift + 10, pointerId: 7 })).toEqual(HELD_OFF);
    expect(canvas.click({ at: lift + 20, pointerId: 7 })).toEqual(GOT_THROUGH);
  });

  // The iPad play's touch log: pointer down and up 67 ms apart, and the click 2964 ms after the lift, by the
  // events' own time stamps. The click got through, and Pip, picked by the lift, was put back by it.
  for (const lateMs of [999, 1000, 1500, 2964, 10_000, 600_000]) {
    it(`stops it when the device hands it over ${lateMs} ms after the lift, stamped that late`, () => {
      const { canvas, touch } = scene();
      const lift = touch(167018658, 691033 - 67, 67);
      expect(canvas.click({ at: lift + lateMs, pointerId: 167018658 })).toEqual(HELD_OFF);
      expect(canvas.click({ at: lift + lateMs + 10, pointerId: 167018658 }), 'and only that one').toEqual(GOT_THROUGH);
    });
  }

  it('stops a late click that carries no pointer of its own (an older browser, or a test that makes the click itself), and any other before the next press', () => {
    const { page, canvas, touch } = scene();
    const lift = touch(41, 1000);
    expect(canvas.click({ at: lift + 3000 })).toEqual(HELD_OFF);
    // No finger has pressed since: a click on the scene now is nobody's new tap.
    expect(canvas.click({ at: lift + 3010 })).toEqual(HELD_OFF);
    // The next touch, on open sky: no target takes it, and its own click gets through.
    send(page, 'pointerdown', lift + 9000, 42, canvas);
    send(page, 'pointerup', lift + 9060, 42, canvas);
    expect(canvas.click({ at: lift + 9070 })).toEqual(GOT_THROUGH);
  });

  it('stops waiting at a new press: no click came for the last one (iOS after a long press)', () => {
    const { page, canvas, touch } = scene();
    touch(7, 1000, 900);
    // The next finger goes down and is not taken on a lift (a figure that listens for the click alone).
    send(page, 'pointerdown', 2500, 8);
    send(page, 'pointerup', 2560, 8);
    expect(canvas.click({ at: 2570, pointerId: 8 })).toEqual(GOT_THROUGH);
  });

  it('counts two quick taps on one figure as two: each lift, and neither click', () => {
    const { canvas, touch } = scene();
    const first = touch(7, 1000);
    expect(canvas.click({ at: first + 5, pointerId: 7 })).toEqual(HELD_OFF);
    const second = touch(8, 1150);
    expect(canvas.click({ at: second + 5, pointerId: 8 })).toEqual(HELD_OFF);
    expect(canvas.click({ at: second + 400, pointerId: 9 }), 'nothing is owed after them').toEqual(GOT_THROUGH);
  });

  it('counts two quick taps as two when the first click comes after the second press (a busy device)', () => {
    const { canvas, touch } = scene();
    touch(7, 1000);
    const second = touch(8, 1400);
    // Both clicks are handed over once the device has caught up, in the order of their touches.
    expect(canvas.click({ at: second + 2000, pointerId: 7 }), "the first touch's click").toEqual(HELD_OFF);
    expect(canvas.click({ at: second + 2001, pointerId: 8 }), "the second touch's click").toEqual(HELD_OFF);
    expect(canvas.click({ at: second + 2002, pointerId: 8 })).toEqual(GOT_THROUGH);
  });

  it('counts a mouse click once, and the next one too: a mouse keeps its pointer number', () => {
    const { canvas, touch } = scene();
    for (const at of [1000, 1300, 5000]) {
      const lift = touch(1, at);
      expect(canvas.click({ at: lift, pointerId: 1 }), `the click at ${at}`).toEqual(HELD_OFF);
    }
    expect(canvas.click({ at: 6000, pointerId: 1 })).toEqual(GOT_THROUGH);
  });

  it('owes a mouse nothing from a press whose click never came', () => {
    const { page, canvas, touch } = scene();
    touch(1, 1000);
    // No click. The mouse presses again, on a figure that listens for the click alone.
    send(page, 'pointerdown', 2000, 1);
    send(page, 'pointerup', 2050, 1);
    expect(canvas.click({ at: 2050, pointerId: 1 })).toEqual(GOT_THROUGH);
  });

  it('holds off nothing until asked', () => {
    const { canvas } = scene();
    expect(canvas.click({ at: 5, pointerId: 7 })).toEqual(GOT_THROUGH);
  });

  it('lets a key, a screen reader or a switch press the scene itself, at once and later: no pointer made that click', () => {
    const { canvas, play, touch } = scene();
    const lift = touch(7, 1000, 900); // held long: iOS sends no click
    expect(canvas.click({ at: lift + 100, ...KEY })).toEqual(GOT_THROUGH);
    expect(play.click({ at: lift + 5000, ...KEY })).toEqual(GOT_THROUGH);
    // WebKit gives such a click no pointer at all.
    expect(canvas.click({ at: lift + 6000, detail: 0 })).toEqual(GOT_THROUGH);
    // The touch's own click, if it still comes, is still stopped.
    expect(canvas.click({ at: lift + 7000, pointerId: 7 })).toEqual(HELD_OFF);
  });

  it('holds off only the click on what the finger lifted on: a key on a button gets through at once', () => {
    const { canvas, undo, touch } = scene();
    const lift = touch(7, 1000, 900);
    // Enter on the focused Undo button, 100 ms after a long press on the scene that brought no click.
    expect(undo.click({ at: lift + 100, ...KEY })).toEqual(GOT_THROUGH);
    // The scene's own click may still come, and is still stopped, once.
    expect(canvas.click({ at: lift + 150, pointerId: 7 })).toEqual(HELD_OFF);
    expect(canvas.click({ at: lift + 160, pointerId: 7 })).toEqual(GOT_THROUGH);
  });

  it('lets a tap on a button of the page through after a scene touch, with its own click', () => {
    const { page, undo, canvas, touch } = scene();
    touch(7, 1000, 900);
    send(page, 'pointerdown', 2100, 8);
    send(page, 'pointerup', 2160, 8);
    expect(undo.click({ at: 2170, pointerId: 8 })).toEqual(GOT_THROUGH);
    // And a click that a pointer made on the button without a press seen (it carries the button's own touch).
    expect(undo.click({ at: 2300, pointerId: 9 })).toEqual(GOT_THROUGH);
    expect(canvas.click({ at: 2400, pointerId: 9 }), 'nothing is owed on the scene').toEqual(GOT_THROUGH);
  });

  it('holds off the click of a mouse that went down beside the canvas: it lands on what holds both', () => {
    const { play, touch } = scene();
    const lift = touch(1, 1000);
    expect(play.click({ at: lift, pointerId: 1 })).toEqual(HELD_OFF);
  });

  it('holds off nothing that lies inside what the finger lifted on, or beside it, unless it is the same touch', () => {
    const page = new EventTarget();
    const g = new ClickGuard(page);
    const play = new El(page);
    const label = new El(page, play);
    const other = new El(page);
    const lift = { target: play, pointerId: 7, timeStamp: 1000 };
    g.holdOffClick(lift);
    // Another pointer's click is somebody's own press.
    expect(label.click({ at: 1010, pointerId: 8 })).toEqual(GOT_THROUGH);
    expect(other.click({ at: 1020, pointerId: 8 })).toEqual(GOT_THROUGH);
    // So is one with no number once a new press has come, on what it went down on: the owed click is then set aside.
    send(page, 'pointerdown', 1025, 9, label);
    send(page, 'pointerup', 1028, 9, label);
    expect(label.click({ at: 1030 })).toEqual(GOT_THROUGH);
    send(page, 'pointerdown', 1035, 10, other);
    send(page, 'pointerup', 1038, 10, other);
    expect(other.click({ at: 1040 })).toEqual(GOT_THROUGH);
  });

  // The iPhone 15 Pro Max on iOS 17.5 (the launch version's play on the oldest iOS versions): after Undo on the loss
  // card of level 5, Pip picked on the far side, then a touch on Grandpa Mo, down and up on the canvas, which the
  // lift took and which picked him. 48 ms later the touch's click came on Pip's name label 12 points away, with no
  // pointer number (iOS 16 and 17 give a click none) and `detail` 1, and the label unpicked Pip.
  it('stops a numberless click that an older iOS moved onto a button beside the scene, before the next press', () => {
    const { page, canvas, touch } = scene();
    const pipLabel = new El(page);
    const lift = touch(1220420873, 65323, 66);
    expect(pipLabel.click({ at: lift + 48 }), 'the moved click, with no number').toEqual(HELD_OFF);
    // Until the next press, a click on the scene is still taken for the touch's: it would be a second tap.
    expect(canvas.click({ at: lift + 60 })).toEqual(HELD_OFF);
    // A tap on the label itself, with its own press first, gets through with its numberless click.
    sendOn(page, pipLabel, 'pointerdown', lift + 900, 1220420874);
    sendOn(page, pipLabel, 'pointerup', lift + 960, 1220420874);
    expect(pipLabel.click({ at: lift + 980 }), 'a tap on the label, its own').toEqual(GOT_THROUGH);
    // A key or VoiceOver on the label right after a scene touch: no press counted, so not the touch's.
    touch(1220420875, lift + 2000);
    expect(pipLabel.click({ at: lift + 2050, detail: 0 })).toEqual(GOT_THROUGH);
    expect(canvas.click({ at: lift + 2100 }), 'and the scene touch still owes its own click').toEqual(HELD_OFF);
    // And once a new press has come, a numberless click off the scene is that press's own.
    send(page, 'pointerdown', lift + 3000, 1220420876, pipLabel);
    send(page, 'pointerup', lift + 3060, 1220420876, pipLabel);
    expect(pipLabel.click({ at: lift + 3080 }), 'after a new press').toEqual(GOT_THROUGH);
  });

  // The separate check of #344: on iOS 16 and 17, a long press on a name label, or a drag begun on one, brings no
  // click. The guard waited for that press's click, so a later scene tap's click that iOS moved onto the label was
  // taken for it and toggled the label: still after 12 later taps, until 8 more presses with no click.
  describe('where clicks carry no number, a press on a name label that brought no click', () => {
    function withLabel() {
      const s = scene();
      const label = new El(s.page);
      /** A press on `on` that lifts there, and whose click (if any) the test sends. */
      const press = (pointerId: number, at: number, on: El) => {
        send(s.page, 'pointerdown', at, pointerId, on);
        send(s.page, 'pointerup', at + 60, pointerId, on);
        return at + 60;
      };
      return { ...s, label, press };
    }

    it('is not waited for once a later tap on Undo has had its click', () => {
      const { page, canvas, undo, label, press, touch } = withLabel();
      // A long press on the label: down, up 900 ms later, no click.
      send(page, 'pointerdown', 1000, 1, label);
      send(page, 'pointerup', 1900, 1, label);
      // Six rounds of a tap on Undo and a tap on the scene, each with its own click.
      let t = 3000;
      for (let n = 0; n < 6; n++, t += 1000) {
        expect(undo.click({ at: press(10 + 2 * n, t, undo) + 10 }), 'Undo, its own').toEqual(GOT_THROUGH);
        expect(canvas.click({ at: touch(11 + 2 * n, t + 500) + 10 }), "the scene tap's own").toEqual(HELD_OFF);
      }
      // A scene tap whose click iOS moves onto the label.
      const lift = touch(50, t);
      expect(label.click({ at: lift + 48 }), 'the moved click').toEqual(HELD_OFF);
    });

    it("is not waited for once a later scene tap's click has come", () => {
      const { page, canvas, label, touch } = withLabel();
      // A drag begun on the label.
      send(page, 'pointerdown', 1000, 1, label);
      send(page, 'pointermove', 1100, 1, label);
      send(page, 'pointerup', 1200, 1, label);
      expect(canvas.click({ at: touch(2, 2000) + 10 })).toEqual(HELD_OFF);
      expect(label.click({ at: touch(3, 3000) + 48 }), 'the moved click').toEqual(HELD_OFF);
    });

    it("still lets a late click on Undo through, after a scene tap: it comes before the scene tap's", () => {
      const { page, canvas, undo, label, press, touch } = withLabel();
      send(page, 'pointerdown', 1000, 1, label);
      send(page, 'pointerup', 1900, 1, label);
      const undone = press(2, 2000, undo);
      const lift = touch(3, undone + 100);
      expect(undo.click({ at: lift + 300 }), "Undo's own, late").toEqual(GOT_THROUGH);
      expect(label.click({ at: lift + 310 }), "the scene tap's, moved").toEqual(HELD_OFF);
      expect(canvas.click({ at: lift + 320 })).toEqual(HELD_OFF);
    });

    it('waits for the click of a press that lifts after a later one went down: clicks come in the order of lifts', () => {
      const { page, undo, label, touch } = withLabel();
      // A finger held on Undo while another taps the label, then a scene tap, then both late clicks.
      send(page, 'pointerdown', 1000, 1, undo);
      send(page, 'pointerdown', 1100, 2, label);
      send(page, 'pointerup', 1200, 1, undo);
      send(page, 'pointerup', 1300, 2, label);
      const lift = touch(3, 1400);
      expect(undo.click({ at: lift + 300 }), "Undo's own").toEqual(GOT_THROUGH);
      expect(label.click({ at: lift + 310 }), "the label's own").toEqual(GOT_THROUGH);
    });

    // The separate check of #345: a finger held on Undo while another taps it, and a scene tap. The second finger's
    // click was taken for the held finger's, which had not lifted, and the held finger's own click was lost.
    it("takes no later finger's click for that of a finger still held: its own click comes only after it lifts", () => {
      const { page, canvas, undo, touch } = withLabel();
      send(page, 'pointerdown', 1000, 1, undo);
      send(page, 'pointerdown', 1100, 2, undo);
      send(page, 'pointerup', 1160, 2, undo);
      expect(undo.click({ at: 1170 }), "the second finger's own").toEqual(GOT_THROUGH);
      const lift = touch(3, 1300);
      expect(canvas.click({ at: lift + 10 }), "the scene tap's own").toEqual(HELD_OFF);
      send(page, 'pointerup', 1500, 1, undo);
      expect(undo.click({ at: 1510 }), "the held finger's own, once it lifts").toEqual(GOT_THROUGH);
    });

    it('waits for no click of a held finger whose touch is cancelled', () => {
      const { page, label, touch } = withLabel();
      send(page, 'pointerdown', 1000, 1, label);
      const lift = touch(2, 1100);
      send(page, 'pointercancel', lift + 50, 1, label);
      expect(label.click({ at: lift + 60 }), "the scene tap's, moved").toEqual(HELD_OFF);
    });

    // Clicks come in the order of lifts, not of presses: the held finger lifted last, so the first click on the label
    // is the second finger's.
    it('takes a click for the first press to lift that it can be, not the first to go down', () => {
      const { page, canvas, label, touch } = withLabel();
      send(page, 'pointerdown', 1000, 1, label);
      send(page, 'pointerdown', 1100, 2, label);
      send(page, 'pointerup', 1160, 2, label);
      const lift = touch(3, 1300);
      send(page, 'pointerup', lift + 100, 1, label);
      expect(label.click({ at: lift + 200 }), "the second finger's own").toEqual(GOT_THROUGH);
      expect(canvas.click({ at: lift + 210 }), "the scene tap's own").toEqual(HELD_OFF);
      expect(label.click({ at: lift + 220 }), "the held finger's own").toEqual(GOT_THROUGH);
    });

    // What the order of events cannot tell: a long press on the label, then at once a scene tap whose click iOS moves
    // onto the label, with no click between, looks just like a tap on the label whose click comes late.
    it('is still taken for the owner of a moved click that comes before any later click', () => {
      const { page, label, touch } = withLabel();
      send(page, 'pointerdown', 1000, 1, label);
      send(page, 'pointerup', 1900, 1, label);
      expect(label.click({ at: touch(2, 2000) + 48 }), 'a limit').toEqual(GOT_THROUGH);
    });
  });

  // A script can aim a press at the window, which is no node: the DOM's contains() throws for it. The guard once threw
  // in its click listener on every click with no number while such a press was remembered, and let the click
  // through, so a scene tap counted twice.
  it('takes no press aimed at what is no node of the page (a script may aim one at the window) for a button', () => {
    const { page, canvas, touch } = scene();
    const pipLabel = new El(page);
    const windowLike = new EventTarget();
    send(page, 'pointerdown', 1000, 7, windowLike);
    send(page, 'pointerup', 1060, 7, windowLike);
    const lift = touch(8, 2000);
    expect(pipLabel.click({ at: lift + 45 }), 'the moved click, with no number').toEqual(HELD_OFF);
    expect(canvas.click({ at: lift + 60 }), "the scene tap's own: no second tap").toEqual(HELD_OFF);
    // And a tap on the label after it is still the label's own.
    send(page, 'pointerdown', lift + 900, 9, pipLabel);
    send(page, 'pointerup', lift + 960, 9, pipLabel);
    expect(pipLabel.click({ at: lift + 980 }), 'a tap on the label').toEqual(GOT_THROUGH);
  });

  // The separate check of #344, its second limit: a tap that goes down on Undo's icon, whose click comes late, after
  // a scene tap has lifted, and which the browser aims at the Undo button around the icon.
  it("where clicks carry no number, lets a late click on Undo through whose press went down on Undo's icon", () => {
    const { page, play, canvas, undo, touch } = scene();
    const undoIcon = new El(page, undo);
    send(page, 'pointerdown', 1000, 1, undoIcon);
    send(page, 'pointerup', 1060, 1, undoIcon);
    const lift = touch(2, 1100);
    expect(undo.click({ at: lift + 300 }), "Undo's own, on the button").toEqual(GOT_THROUGH);
    expect(canvas.click({ at: lift + 310 }), "the scene tap's own").toEqual(HELD_OFF);
    // But a click on what holds the scene is never a button's: a sky tap, then a scene tap, then a click on the
    // play area around the canvas is the scene tap's, moved.
    send(page, 'pointerdown', 2000, 3, canvas);
    send(page, 'pointerup', 2060, 3, canvas);
    const again = touch(4, 2100);
    expect(play.click({ at: again + 50 }), 'the scene tap\'s, moved onto the play area').toEqual(HELD_OFF);
  });

  // A busy iPhone on iOS 16 or 17: a tap on Undo, whose click the device hands over only after the next tap on the
  // scene has lifted. Clicks come in turn, so it is Undo's own, not the scene tap's moved one; that one comes next.
  it('lets through the late click of a tap on a button, with no number, that comes after the next scene tap', () => {
    const { page, canvas, undo, touch } = scene();
    const undoIcon = new El(page, undo);
    for (const [down, on, start] of [
      [undo, undo, 1000],
      // The finger went down on the icon inside Undo, and the click lands on the button that holds it.
      [undoIcon, undo, 5000],
      // Or the other way round.
      [undo, undoIcon, 9000],
    ] as const) {
      sendOn(page, down, 'pointerdown', start + 100, start);
      sendOn(page, down, 'pointerup', start + 160, start);
      const lift = touch(start + 1, start + 300);
      expect(on.click({ at: lift + 500 }), `the late click of the press on Undo, at ${start}`).toEqual(GOT_THROUGH);
      expect(canvas.click({ at: lift + 510 }), "and the scene tap's own").toEqual(HELD_OFF);
    }
  });

  it("lets through a button's late click only once, and not before its press has lifted", () => {
    const { page, canvas, undo, touch } = scene();
    // Undo, then a scene tap; then the scene tap's click, moved onto Undo, comes before Undo's own.
    sendOn(page, undo, 'pointerdown', 1000, 8);
    sendOn(page, undo, 'pointerup', 1060, 8);
    const lift = touch(9, 1200);
    expect(undo.click({ at: lift + 100 }), "Undo's own, first in turn").toEqual(GOT_THROUGH);
    expect(undo.click({ at: lift + 110 }), "the scene tap's, moved onto Undo").toEqual(HELD_OFF);
    // A finger held on Undo while another taps the scene: the scene tap's click moved onto Undo is no Undo yet.
    sendOn(page, undo, 'pointerdown', 3000, 10);
    const second = touch(11, 3100);
    expect(undo.click({ at: second + 10 }), "the scene tap's, moved onto Undo").toEqual(HELD_OFF);
    sendOn(page, undo, 'pointerup', second + 300, 10);
    expect(undo.click({ at: second + 310 }), "Undo's own, once it lifts").toEqual(GOT_THROUGH);
    expect(canvas.click({ at: second + 320 }), 'nobody else is pressing: no new tap').toEqual(HELD_OFF);
  });

  // A long press on a name label brings no click on iOS. Until a click comes that only a later press can have made,
  // a click on the label may still be that press's own, and gets through, as it always did. After it, it is not.
  it('stops a moved click on a name label that a long press went down on, once a click has come that only a later press can have made', () => {
    const { page, canvas, undo, touch } = scene();
    const pipLabel = new El(page);
    sendOn(page, pipLabel, 'pointerdown', 1000, 8);
    sendOn(page, pipLabel, 'pointerup', 1900, 8); // a long press: no click
    sendOn(page, undo, 'pointerdown', 3000, 9);
    sendOn(page, undo, 'pointerup', 3060, 9);
    expect(undo.click({ at: 3070 }), "Undo's own click").toEqual(GOT_THROUGH);
    let lift = touch(10, 4000);
    expect(pipLabel.click({ at: lift + 45 }), 'the moved click').toEqual(HELD_OFF);
    // A cancelled press on the label brings no click either: nothing is waited for.
    sendOn(page, pipLabel, 'pointerdown', 6000, 11);
    sendOn(page, pipLabel, 'pointercancel', 6100, 11);
    lift = touch(12, 7000);
    expect(pipLabel.click({ at: lift + 45 }), 'the moved click, after a cancelled press').toEqual(HELD_OFF);
    // The known limit: right after a long press on the label, a moved click onto it is told from nothing.
    sendOn(page, pipLabel, 'pointerdown', 9000, 13);
    sendOn(page, pipLabel, 'pointerup', 9900, 13);
    lift = touch(14, 10_000);
    expect(pipLabel.click({ at: lift + 45 }), 'taken for the long press').toEqual(GOT_THROUGH);
    expect(canvas.click({ at: lift + 60 }), 'still owed').toEqual(HELD_OFF);
    // And so after a long press on the label and then a tap on it: its click may be either one's, so the later
    // press is still waited for.
    sendOn(page, pipLabel, 'pointerdown', 12_000, 15);
    sendOn(page, pipLabel, 'pointerup', 12_900, 15);
    sendOn(page, pipLabel, 'pointerdown', 13_000, 16);
    sendOn(page, pipLabel, 'pointerup', 13_060, 16);
    expect(pipLabel.click({ at: 13_070 }), 'the tap on the label').toEqual(GOT_THROUGH);
    lift = touch(17, 14_000);
    expect(pipLabel.click({ at: lift + 45 }), 'taken for the tap on the label: a known limit').toEqual(GOT_THROUGH);
  });

  it('holds off a moved click whichever comes first, the scene taking the lift or the page hearing it', () => {
    const { page, g, canvas } = scene();
    const pipLabel = new El(page);
    // On the page, the guard's own capture listener hears the lift before the scene takes it.
    send(page, 'pointerdown', 1000, 7);
    send(page, 'pointerup', 1060, 7);
    g.holdOffClick({ target: canvas, pointerId: 7 });
    expect(pipLabel.click({ at: 1100 }), 'the moved click').toEqual(HELD_OFF);
  });

  // A touch on open sky beside Pip's label, whose click iOS moves onto the label, and a tap on a figure; the busy
  // device hands the moved click over only after the figure's lift. The order cannot tell it from the figure's own
  // moved click (a camera turn on the sky brings no click), so it is held off. The figure's own click, coming
  // next on the scene, is then no second tap.
  it("holds off the scene's own click after a moved click was taken for it, until the next press", () => {
    const { page, canvas, touch } = scene();
    const pipLabel = new El(page);
    sendOn(page, canvas, 'pointerdown', 1000, 7);
    sendOn(page, canvas, 'pointerup', 1060, 7);
    const lift = touch(8, 1200);
    expect(pipLabel.click({ at: lift + 300 }), 'the moved click: a known limit').toEqual(HELD_OFF);
    expect(canvas.click({ at: lift + 310 }), "the figure's own click").toEqual(HELD_OFF);
    sendOn(page, canvas, 'pointerdown', lift + 1000, 9);
    sendOn(page, canvas, 'pointerup', lift + 1060, 9);
    expect(canvas.click({ at: lift + 1070 }), 'a new tap, on a figure that listens for the click alone').toEqual(GOT_THROUGH);
  });

  // Found merging the launch version's fix (#343) into the first update: with that hold, a figure tapped while a
  // finger went down on Undo was not known for taken (the later press on Undo was the latest), and its moved click
  // was then taken for a later lift's, which closed the wait for Undo's own late click: Undo lost.
  it("loses no Undo whose finger went down while a figure's tap was held, after that tap's moved click", () => {
    const { page, g, canvas, undo, touch } = scene();
    const pipLabel = new El(page);
    sendOn(page, canvas, 'pointerdown', 1000, 1);
    sendOn(page, undo, 'pointerdown', 1020, 2);
    g.holdOffClick({ target: canvas, pointerId: 1 });
    sendOn(page, canvas, 'pointerup', 1060, 1);
    sendOn(page, undo, 'pointerup', 1100, 2);
    const lift = touch(3, 1200);
    expect(pipLabel.click({ at: lift + 300 }), "the figure's click, moved onto the label").toEqual(HELD_OFF);
    expect(undo.click({ at: lift + 310 }), "Undo's own, late").toEqual(GOT_THROUGH);
  });

  // And a press that a click in turn has passed (a long press on the label, no click) is not taken up again by
  // where it went down once the next press begins: a later scene tap's click moved onto the label stays held off.
  it('waits no more, after the next press, for a press that a click in turn has passed', () => {
    const { page, g, canvas, touch } = scene();
    const pipLabel = new El(page);
    // A finger on the scene, then one on the label beside it, which lifts first and brings no click.
    sendOn(page, canvas, 'pointerdown', 1000, 1);
    sendOn(page, pipLabel, 'pointerdown', 1020, 2);
    sendOn(page, pipLabel, 'pointerup', 1900, 2);
    g.holdOffClick({ target: canvas, pointerId: 1 });
    sendOn(page, canvas, 'pointerup', 1950, 1);
    expect(canvas.click({ at: 1960 }), "the scene finger's own").toEqual(HELD_OFF);
    const lift = touch(3, 3000);
    expect(pipLabel.click({ at: lift + 45 }), "the scene tap's click, moved onto the label").toEqual(HELD_OFF);
  });

  it('keeps only the latest presses for clicks with no number', () => {
    const { page, undo, touch } = scene();
    // A press on Undo whose click is very late, then more presses than are kept, each with no click of its own.
    sendOn(page, undo, 'pointerdown', 1000, 8);
    sendOn(page, undo, 'pointerup', 1060, 8);
    for (let id = 100; id < 140; id++) {
      send(page, 'pointerdown', id * 100, id);
      send(page, 'pointerup', id * 100 + 900, id);
    }
    const lift = touch(200, 20_000);
    expect(undo.click({ at: lift + 10 }), 'long forgotten: taken for the scene tap').toEqual(HELD_OFF);
  });

  // The iPhone 17 Pro Max play of level 5 (the touch log of the launch version): Pip picked on the far side, then
  // a touch on Grandpa Mo, down and up on the canvas, which the lift took and which picked him. 45 ms later the
  // touch's click came, moved 12 points onto Pip's name label beside him, with the touch's own number and
  // `detail` 1, and the label unpicked Pip: 5 tries of 6.
  it("stops the click of a taken lift that the browser moved onto a button beside the scene: it carries the touch's number", () => {
    const { page, canvas, touch } = scene();
    const pipLabel = new El(page);
    const lift = touch(1000503622, 184595, 67);
    expect(pipLabel.click({ at: lift + 45, pointerId: 1000503622 }), 'the moved click').toEqual(HELD_OFF);
    // Once: the touch's click is spent, and a click of the label's own next touch gets through.
    expect(canvas.click({ at: lift + 50, pointerId: 1000503622 })).toEqual(GOT_THROUGH);
    send(page, 'pointerdown', lift + 900, 1000503623);
    send(page, 'pointerup', lift + 960, 1000503623);
    expect(pipLabel.click({ at: lift + 980, pointerId: 1000503623 }), 'a tap on the label, its own').toEqual(GOT_THROUGH);
    // And a key or VoiceOver on the label: no pointer made that click.
    touch(1000503624, lift + 2000);
    expect(pipLabel.click({ at: lift + 2100, ...KEY })).toEqual(GOT_THROUGH);
  });

  // The iPhone 17 Pro Max simulator's app, another run: its touches were numbered below zero (-999860632, -999860631
  // and on), and their clicks carried the same numbers. A number below zero but -1 is still a pointer's.
  it('knows a touch by its number when iOS numbers it below zero', () => {
    const { page, canvas, touch } = scene();
    const pipLabel = new El(page);
    const lift = touch(-999860628, 100785, 66);
    expect(pipLabel.click({ at: lift + 36, pointerId: -999860628 }), 'the moved click').toEqual(HELD_OFF);
    send(page, 'pointerdown', lift + 900, -999860627);
    send(page, 'pointerup', lift + 960, -999860627);
    expect(pipLabel.click({ at: lift + 980, pointerId: -999860627 }), 'a tap on the label, its own').toEqual(GOT_THROUGH);
    // Overtaken by a new press, and still known by its number.
    touch(-999860626, 200_000);
    send(page, 'pointerdown', 200_500, -999860625);
    send(page, 'pointerup', 200_560, -999860625);
    expect(pipLabel.click({ at: 203_000, pointerId: -999860626 })).toEqual(HELD_OFF);
    expect(pipLabel.click({ at: 203_001, pointerId: -999860625 })).toEqual(GOT_THROUGH);
    // -1 is no pointer's: a key or a screen reader.
    touch(-999860624, 210_000);
    expect(pipLabel.click({ at: 210_100, ...KEY })).toEqual(GOT_THROUGH);
    expect(canvas.click({ at: 210_200, pointerId: -999860624 })).toEqual(HELD_OFF);
  });

  // The same, on a stalled device: the first tap on Pip right after the level opened lifted, and its click came
  // 11 s later, moved onto Pip's label, and put him back.
  it('stops a moved click however late it comes, and one that a new press overtook', () => {
    const { page, canvas, touch } = scene();
    const pipLabel = new El(page);
    const lift = touch(1000503618, 141170, 67);
    expect(pipLabel.click({ at: lift + 11_379, pointerId: 1000503618 })).toEqual(HELD_OFF);
    // A player who tapped again before the first touch's click came: it is known by its number.
    touch(31, 200_000);
    send(page, 'pointerdown', 200_500, 32);
    send(page, 'pointerup', 200_560, 32);
    expect(pipLabel.click({ at: 203_000, pointerId: 31 }), "the first touch's moved click").toEqual(HELD_OFF);
    expect(pipLabel.click({ at: 203_001, pointerId: 32 }), "the second touch's own click").toEqual(GOT_THROUGH);
    expect(canvas.click({ at: 203_002, pointerId: 31 }), 'once').toEqual(GOT_THROUGH);
  });

  it('owes nothing after a touch that was cancelled, or that slid off and lifted elsewhere: no lift was taken', () => {
    const { page, g, canvas } = scene();
    const p = new LiftPress();
    // Cancelled (the system took the touch over).
    send(page, 'pointerdown', 1000, 7);
    p.press(at(100, 100, 7));
    g.watch(p);
    send(page, 'pointercancel', 1100, 7);
    expect(p.lift(at(100, 100, 7)), 'the press is over').toBe('none');
    // Slid off the figure and lifted on open ground.
    send(page, 'pointerdown', 2000, 8);
    p.press(at(100, 100, 8));
    g.watch(p);
    send(page, 'pointerup', 2300, 8);
    expect(p.lift(at(100, 100, 8)), 'the press is over').toBe('none');
    // A click that a pointer made on the scene, with no press seen since, and the next tap, on a figure that
    // listens for the click alone: neither is swallowed.
    expect(canvas.click({ at: 2400, pointerId: 8 })).toEqual(GOT_THROUGH);
    send(page, 'pointerdown', 9000, 9);
    send(page, 'pointerup', 9060, 9);
    expect(canvas.click({ at: 9070, pointerId: 9 })).toEqual(GOT_THROUGH);
  });

  it('owes nothing to a later touch after a drag that was lifted on the figure: its click never comes, and the next press ends the wait', () => {
    const { page, canvas, undo, touch } = scene();
    const lift = touch(7, 1000, 400); // a drag, taken on its lift so that its click (a mouse sends one) is no tap
    // A key on the scene, or on a button, long after.
    expect(canvas.click({ at: lift + 20_000, ...KEY })).toEqual(GOT_THROUGH);
    expect(undo.click({ at: lift + 20_100, ...KEY })).toEqual(GOT_THROUGH);
    // The next touch, 30 s later, on a figure that listens for the click alone.
    send(page, 'pointerdown', lift + 30_000, 8);
    send(page, 'pointerup', lift + 30_060, 8);
    expect(canvas.click({ at: lift + 30_070, pointerId: 8 })).toEqual(GOT_THROUGH);
  });

  it('stops a click on another figure only if it is the same touch: the next touch has its own', () => {
    const { page, canvas, touch } = scene();
    // A touch on one figure, whose click is still on its way; then a tap on another figure of the same canvas,
    // which listens for the click alone.
    touch(7, 1000);
    send(page, 'pointerdown', 1500, 8);
    send(page, 'pointerup', 1560, 8);
    expect(canvas.click({ at: 3000, pointerId: 7 }), "the first touch's late click").toEqual(HELD_OFF);
    expect(canvas.click({ at: 3001, pointerId: 8 }), "the other figure's own click").toEqual(GOT_THROUGH);
  });

  it('still owes the first click when a second lift is taken with no press between (a mouse held while a finger taps)', () => {
    const { page, g, canvas } = scene();
    send(page, 'pointerdown', 1000, 1); // the mouse goes down on a figure, and stays down
    send(page, 'pointerdown', 1200, 8); // a finger taps another figure
    const tap = { target: canvas, pointerId: 8, timeStamp: 1260 };
    g.holdOffClick(tap);
    send(page, 'pointerup', 1260, 8);
    const drag = { target: canvas, pointerId: 1, timeStamp: 1500 }; // the mouse lets go on its figure: a drag by now
    g.holdOffClick(drag);
    send(page, 'pointerup', 1500, 1);
    expect(canvas.click({ at: 1500, pointerId: 1 }), "the mouse's click").toEqual(HELD_OFF);
    expect(canvas.click({ at: 4200, pointerId: 8 }), "the finger's click, late").toEqual(HELD_OFF);
    expect(canvas.click({ at: 4300, pointerId: 8 })).toEqual(GOT_THROUGH);
  });

  it("stops a click that carries the lifted pointer's own number even if the browser counted no press for it", () => {
    const { canvas, touch } = scene();
    // Not seen in any browser: a touch's click with `detail` 0. Its number still says whose it is.
    const lift = touch(7, 1000);
    expect(canvas.click({ at: lift + 3000, pointerId: 7, detail: 0 }), 'the last lift').toEqual(HELD_OFF);
    touch(8, 10_000);
    touch(9, 10_400);
    expect(canvas.click({ at: 13_000, pointerId: 8, detail: 0 }), 'a lift that a press overtook').toEqual(HELD_OFF);
    expect(canvas.click({ at: 13_001, pointerId: 9, detail: 0 })).toEqual(HELD_OFF);
    // And one with another number, or none, is nobody's echo.
    touch(10, 20_000);
    expect(canvas.click({ at: 23_000, pointerId: 11, detail: 0 })).toEqual(GOT_THROUGH);
    expect(canvas.click({ at: 23_001, detail: 0 })).toEqual(GOT_THROUGH);
    expect(canvas.click({ at: 23_002, pointerId: 10 })).toEqual(HELD_OFF);
  });

  it('stops the first click when it comes while the second finger is still down', () => {
    const { page, g, canvas, touch } = scene();
    touch(7, 1000);
    send(page, 'pointerdown', 1400, 8);
    expect(canvas.click({ at: 1410, pointerId: 7 }), "the first touch's click").toEqual(HELD_OFF);
    const lift = { target: canvas, pointerId: 8, timeStamp: 1460 };
    g.holdOffClick(lift);
    send(page, 'pointerup', 1460, 8);
    expect(canvas.click({ at: 4000, pointerId: 8 }), "the second touch's click").toEqual(HELD_OFF);
    expect(canvas.click({ at: 4001, pointerId: 8 })).toEqual(GOT_THROUGH);
  });

  it('stops the second click of a double click too: the browser counts two presses for it', () => {
    const { canvas, touch } = scene();
    const first = touch(1, 1000);
    expect(canvas.click({ at: first, pointerId: 1, detail: 1 })).toEqual(HELD_OFF);
    const second = touch(1, 1200);
    expect(canvas.click({ at: second, pointerId: 1, detail: 2 })).toEqual(HELD_OFF);
  });

  it('stops an overtaken click by its number wherever it lands, once, and lets other clicks on the page through', () => {
    const { page, canvas, undo, touch } = scene();
    touch(7, 1000);
    send(page, 'pointerdown', 1400, 8);
    send(page, 'pointerup', 1460, 8);
    // The second touch's own click on a button of the page.
    expect(undo.click({ at: 2900, pointerId: 8 })).toEqual(GOT_THROUGH);
    // A click with the first touch's number, moved onto a button of the page: still the scene's echo.
    expect(undo.click({ at: 3000, pointerId: 7 })).toEqual(HELD_OFF);
    expect(canvas.click({ at: 3001, pointerId: 7 }), 'once').toEqual(GOT_THROUGH);
  });

  // With no number on the clicks (iOS and Safari before 18.2), a click that a new press overtook is told by order
  // alone. Before this change the first to come was taken for the last lift's, and the next got through as a
  // second tap: 12 of 46 late-click patterns on level 14 made a stray move so.
  it('where clicks carry no pointer number, stops both that come after both touches', () => {
    const { canvas, touch } = scene();
    touch(7, 1000);
    const second = touch(8, 1400);
    expect(canvas.click({ at: second + 2000 }), 'the first to come').toEqual(HELD_OFF);
    expect(canvas.click({ at: second + 2001 }), 'the second').toEqual(HELD_OFF);
  });

  it('remembers only the latest of many touches whose clicks never came', () => {
    const { page, canvas, touch } = scene();
    for (let id = 100; id < 120; id++) touch(id, id * 1000, 900);
    // One more press on the scene, not taken on its lift.
    send(page, 'pointerdown', 200_000, 200, canvas);
    send(page, 'pointerup', 200_060, 200, canvas);
    expect(canvas.click({ at: 200_100, pointerId: 100 }), 'long forgotten').toEqual(GOT_THROUGH);
    expect(canvas.click({ at: 200_101, pointerId: 119 }), 'overtaken, and still known').toEqual(HELD_OFF);
    expect(canvas.click({ at: 200_102, pointerId: 119 }), 'once').toEqual(GOT_THROUGH);
  });

  it('ends a watched press when its pointer lifts anywhere', () => {
    const page = new EventTarget();
    const g = new ClickGuard(page);
    const p = new LiftPress();
    p.press(at(10, 10, 7));
    g.watch(p);
    send(page, 'pointerup', 50, 3); // another finger
    send(page, 'pointerup', 60, 7);
    expect(p.lift(at(10, 10, 7))).toBe('none');
  });

  it('ends a watched press on a cancelled touch too', () => {
    const page = new EventTarget();
    const g = new ClickGuard(page);
    const p = new LiftPress();
    p.press(at(10, 10, 4));
    g.watch(p);
    send(page, 'pointercancel', 50, 4);
    expect(p.lift(at(10, 10, 4))).toBe('none');
  });
});

describe('a press that wandered off and came back', () => {
  it('is a drag, not a tap: the camera turned meanwhile', () => {
    const page = new EventTarget();
    const g = new ClickGuard(page);
    const p = new LiftPress();
    p.press(at(100, 100));
    g.watch(p);
    const move = (x: number) => {
      const e = new Event('pointermove');
      Object.assign(e, { pointerId: 1, clientX: x, clientY: 100 });
      page.dispatchEvent(e);
    };
    move(105);
    move(160);
    move(100);
    expect(p.lift(at(100, 100))).toBe('drag');
  });

  it('stays a tap while it keeps within reach', () => {
    const p = new LiftPress();
    p.press(at(100, 100));
    p.move(at(108, 104));
    p.move(at(103, 99));
    expect(p.lift(at(102, 100))).toBe('tap');
  });
});

describe('two fingers', () => {
  const down = (page: EventTarget, pointerId: number) => {
    const e = new Event('pointerdown');
    Object.assign(e, { pointerId });
    page.dispatchEvent(e);
  };

  it('are no tap when the second comes down while the first is held, whichever lifts first', () => {
    for (const firstUp of [1, 2]) {
      const page = new EventTarget();
      const g = new ClickGuard(page);
      const p = new LiftPress();
      down(page, 1);
      p.press({ ...at(100, 100, 1), isPrimary: true });
      g.watch(p);
      down(page, 2); // somewhere else on the screen, and still
      if (firstUp === 2) send(page, 'pointerup', 50, 2);
      expect(p.lift(at(100, 100, 1)), `finger ${firstUp} lifts first`).toBe('drag');
    }
  });

  it('are no tap when the target takes the second finger: another one is already on the screen', () => {
    const p = new LiftPress();
    p.press({ ...at(100, 100, 2), isPrimary: false });
    expect(p.lift(at(100, 100, 2))).toBe('drag');
  });

  it('are no tap when both press the same target', () => {
    const page = new EventTarget();
    const g = new ClickGuard(page);
    const p = new LiftPress();
    down(page, 1);
    p.press({ ...at(100, 100, 1), isPrimary: true });
    g.watch(p);
    down(page, 2);
    p.press({ ...at(103, 103, 2), isPrimary: false });
    g.watch(p);
    expect(p.lift(at(100, 100, 1))).toBe('none');
    expect(p.lift(at(103, 103, 2))).toBe('drag');
  });

  it('leave the next single finger a tap', () => {
    const page = new EventTarget();
    const g = new ClickGuard(page);
    const p = new LiftPress();
    down(page, 1);
    p.press({ ...at(100, 100, 1), isPrimary: true });
    g.watch(p);
    down(page, 2);
    send(page, 'pointerup', 50, 1);
    send(page, 'pointerup', 60, 2);
    down(page, 3);
    p.press({ ...at(100, 100, 3), isPrimary: true });
    g.watch(p);
    expect(p.lift(at(100, 100, 3))).toBe('tap');
  });

  it("change nothing for one finger: its own press is not a second one", () => {
    const page = new EventTarget();
    const g = new ClickGuard(page);
    const p = new LiftPress();
    p.press(at(100, 100, 1));
    g.watch(p);
    down(page, 1);
    expect(p.lift(at(100, 100, 1))).toBe('tap');
  });
});

describe("the page's guard", () => {
  /**
   * The app as it runs: the fx module loads with a window, and the scene asks for the guard at its first press on a
   * pad, from inside that press (Clickable's onPointerDown), after the page's own listeners have had it.
   */
  async function app() {
    const page = new EventTarget();
    vi.stubGlobal('window', page);
    vi.resetModules();
    const fresh = await import('./pressOnLift');
    const canvas = new El(page);
    const undo = new El(page);
    const label = new El(page);
    const pad = new fresh.LiftPress();
    /** A tap on a pad: down, taken on the lift, up. */
    const sceneTap = (pointerId: number, at: number) => {
      send(page, 'pointerdown', at, pointerId, canvas);
      pad.press({ pointerId, clientX: 0, clientY: 0 });
      fresh.clickGuard().watch(pad);
      const lift = { target: canvas, pointerId, clientX: 0, clientY: 0 };
      expect(pad.lift(lift)).toBe('tap');
      fresh.clickGuard().holdOffClick(lift);
      send(page, 'pointerup', at + 60, pointerId, canvas);
      return at + 60;
    };
    const buttonTap = (pointerId: number, at: number, on: El) => {
      send(page, 'pointerdown', at, pointerId, on);
      send(page, 'pointerup', at + 60, pointerId, on);
      return at + 60;
    };
    return { page, canvas, undo, label, sceneTap, buttonTap };
  }
  const done = () => {
    vi.unstubAllGlobals();
    vi.resetModules();
  };

  // The separate check of #345: made at the first scene press, the guard never heard that press. When its click came
  // late, after a tap on Undo and another scene tap, it was taken for the later scene tap's, the presses before that
  // one were taken as clicked, and Undo's own late click was then held off as the scene tap's, moved: Undo lost.
  it('is made as the page loads, and hears the first press on the scene: a late click of it loses no Undo after it', async () => {
    try {
      const { canvas, undo, sceneTap, buttonTap } = await app();
      sceneTap(1, 1000);
      buttonTap(2, 1200, undo);
      const lift = sceneTap(3, 1400);
      expect(canvas.click({ at: lift + 300 }), "the first scene tap's own, late").toEqual(HELD_OFF);
      expect(undo.click({ at: lift + 310 }), "Undo's own, late").toEqual(GOT_THROUGH);
      expect(canvas.click({ at: lift + 320 }), "the second scene tap's own").toEqual(HELD_OFF);
    } finally {
      done();
    }
  });

  it('loses no tap on a name label between the first two scene taps either', async () => {
    try {
      const { canvas, label, sceneTap, buttonTap } = await app();
      sceneTap(1, 1000);
      buttonTap(2, 1200, label);
      const lift = sceneTap(3, 1400);
      expect(canvas.click({ at: lift + 300 }), "the first scene tap's own, late").toEqual(HELD_OFF);
      expect(label.click({ at: lift + 310 }), "the label's own, late").toEqual(GOT_THROUGH);
    } finally {
      done();
    }
  });

  // A tap on a button just before the first tap on the scene, whose click the busy device hands over after it.
  it('hears a press on a button before the first tap on the scene', async () => {
    try {
      const { canvas, undo, sceneTap, buttonTap } = await app();
      buttonTap(1, 1000, undo);
      const lift = sceneTap(2, 1200);
      expect(undo.click({ at: lift + 300 }), "Undo's late click, with no number").toEqual(GOT_THROUGH);
      expect(canvas.click({ at: lift + 310 }), "the scene tap's own").toEqual(HELD_OFF);
    } finally {
      done();
    }
  });
});

describe('onLiftTap', () => {
  it('hears each tap taken on a lift, until it stops listening', () => {
    let heard = 0;
    const stop = onLiftTap(() => heard++);
    liftTapped();
    liftTapped();
    stop();
    liftTapped();
    expect(heard).toBe(2);
  });
});
