import { describe, expect, it } from 'vitest';
import { distanceToBox, isDrawn, NEAR, PressOrigins, STALE_MS } from './pressOrigin';

/**
 * A page control is pressed only by a touch that began on it or beside it (pressOrigin.ts). Held here: the level 20
 * case (a finger held on the board while the window shrank, lifted over the short layout's Hint), and everything that
 * must still press a button: a tap on it, a tap beside it that the browser moved onto it, Enter, Space, VoiceOver,
 * a switch, a script, a click that came late, and a press whose own control left the page.
 */

const hint = { name: 'Hint' };
const undo = { name: 'Undo' };
type C = { name: string };
const none = new Set<C>();
const on = (...c: C[]) => new Set<C>(c);
const tap = (pointerId: number | undefined) => ({ pointerId, detail: 1, trusted: true });

describe('a press that began away from the button', () => {
  it('level 20: held on the board, lifted over Hint after the window shrank, does not press Hint', () => {
    const p = new PressOrigins<C>();
    p.press(7, none);
    p.lift(7, 1000);
    expect(p.click(tap(7), hint, 1001)).toBe(false);
  });

  it('is stopped where clicks carry no pointer number (older iOS): told by the latest press', () => {
    const p = new PressOrigins<C>();
    p.press(undefined, none);
    p.lift(undefined, 1000);
    expect(p.click(tap(undefined), hint, 1010)).toBe(false);
  });

  it('a card opened under a held finger: its button was not drawn when the press began', () => {
    const p = new PressOrigins<C>();
    const next = { name: 'Next level' };
    p.press(3, on(undo));
    p.lift(3, 50);
    expect(p.click(tap(3), next, 60)).toBe(false);
  });

  it('pressed on one button and lifted over another does not press the other', () => {
    const p = new PressOrigins<C>();
    p.press(2, on(undo));
    p.lift(2, 10);
    expect(p.click(tap(2), hint, 12)).toBe(false);
  });

  it('a click that lands on no page control (the scene) is let be', () => {
    const p = new PressOrigins<C>();
    p.press(1, none);
    p.lift(1, 10);
    expect(p.click(tap(1), null, 11)).toBe(true);
  });
});

describe('what still presses a button', () => {
  it('a tap on it', () => {
    const p = new PressOrigins<C>();
    p.press(1, on(hint));
    p.lift(1, 10);
    expect(p.click(tap(1), hint, 11)).toBe(true);
  });

  it('a tap beside it, that the browser moved onto it (touch adjustment)', () => {
    const p = new PressOrigins<C>();
    // The press went down on the scene, with Hint drawn within reach.
    p.press(4, on(hint));
    p.lift(4, 10);
    expect(p.click(tap(4), hint, 11)).toBe(true);
  });

  it('a long press on it: no clock runs while the finger is held', () => {
    const p = new PressOrigins<C>();
    p.press(1, on(hint));
    p.lift(1, 60_000);
    expect(p.click(tap(1), hint, 60_001)).toBe(true);
  });

  it('Enter, Space, VoiceOver, a switch: a click with no press counted (detail 0), even right after a stray touch', () => {
    const p = new PressOrigins<C>();
    p.press(1, none);
    p.lift(1, 10);
    expect(p.click({ pointerId: undefined, detail: 0, trusted: true }, hint, 11)).toBe(true);
    expect(p.click({ pointerId: 1, detail: 0, trusted: true }, hint, 12)).toBe(true);
  });

  it('a script’s click, and a click with no press seen at all', () => {
    const p = new PressOrigins<C>();
    expect(p.click(tap(1), hint, 1)).toBe(true);
    p.press(1, none);
    p.lift(1, 10);
    expect(p.click({ pointerId: 1, detail: 1, trusted: false }, hint, 11)).toBe(true);
  });

  it('a click that carries another pointer’s number than any press seen', () => {
    const p = new PressOrigins<C>();
    p.press(1, none);
    p.lift(1, 10);
    expect(p.click(tap(9), hint, 11)).toBe(true);
  });

  it('a click that comes long after its press lifted: let be, as somebody’s own press with no pointer events', () => {
    const p = new PressOrigins<C>();
    p.press(undefined, none);
    p.lift(undefined, 10);
    expect(p.click(tap(undefined), hint, 10 + STALE_MS + 1)).toBe(true);
  });

  it('a press whose own target has left the page: what was pressed can’t be told', () => {
    const p = new PressOrigins<C>();
    p.press(1, none, () => false);
    p.lift(1, 10);
    expect(p.click(tap(1), hint, 11)).toBe(true);
  });

  it('a press still held, with no lift: its click can’t have come yet', () => {
    const p = new PressOrigins<C>();
    p.press(1, none);
    expect(p.click(tap(1), hint, 11)).toBe(true);
  });

  it('a touch the browser took over (pointercancel) is forgotten', () => {
    const p = new PressOrigins<C>();
    p.press(1, none);
    p.cancel(1);
    p.lift(1, 10);
    expect(p.click(tap(1), hint, 11)).toBe(true);
    expect(p.size).toBe(0);
  });
});

describe('one click a press', () => {
  it('a press is spent by its click: the next click, with no new press, is let be', () => {
    const p = new PressOrigins<C>();
    p.press(1, none);
    p.lift(1, 10);
    expect(p.click(tap(1), hint, 11)).toBe(false);
    expect(p.click(tap(1), hint, 12)).toBe(true);
    expect(p.size).toBe(0);
  });

  it('a mouse presses with the same number each time: each press is judged on its own', () => {
    const p = new PressOrigins<C>();
    p.press(1, none);
    p.lift(1, 10);
    expect(p.click(tap(1), null, 11)).toBe(true);
    p.press(1, on(hint));
    p.lift(1, 20);
    expect(p.click(tap(1), hint, 21)).toBe(true);
    p.press(1, none);
    p.lift(1, 30);
    expect(p.click(tap(1), hint, 31)).toBe(false);
  });

  it('a lift seen twice does not move its time', () => {
    const p = new PressOrigins<C>();
    p.press(1, none);
    p.lift(1, 10);
    p.lift(1, 10 + STALE_MS * 2);
    expect(p.click(tap(1), hint, 10 + STALE_MS + 5)).toBe(true);
  });

  it('two fingers: each click is judged by its own press', () => {
    const p = new PressOrigins<C>();
    p.press(1, on(hint));
    p.press(2, none);
    p.lift(1, 10);
    p.lift(2, 11);
    expect(p.click(tap(2), hint, 12)).toBe(false);
    expect(p.click(tap(1), hint, 13)).toBe(true);
  });

  it('remembers only a few presses by number', () => {
    const p = new PressOrigins<C>();
    for (let i = 0; i < 40; i++) p.press(i, none);
    expect(p.size).toBeLessThanOrEqual(9);
  });
});

describe('clicks with no pointer number (iOS 16.4 to 18.1): a late click is matched to its own press', () => {
  // On these iOS versions the pointer events carry a number, the click does not. A busy iPhone can send a tap's click
  // after the next touch has begun (pressOnLift.ts), so the latest press is not always the click's own.
  it('a tap on Hint whose click comes late, after a quick tap on the scene, still presses Hint', () => {
    const p = new PressOrigins<C>();
    p.press(5, on(hint));
    p.lift(5, 100);
    p.press(6, none);
    p.lift(6, 160);
    expect(p.click(tap(undefined), hint, 170)).toBe(true);
    // Then the scene tap's own click, on no control, spends its press.
    expect(p.click(tap(undefined), null, 175)).toBe(true);
    expect(p.size).toBe(0);
  });

  it('the same, with the scene tap’s click first: Hint’s late click still presses Hint', () => {
    const p = new PressOrigins<C>();
    p.press(5, on(hint));
    p.lift(5, 100);
    p.press(6, none);
    p.lift(6, 160);
    expect(p.click(tap(undefined), null, 165)).toBe(true);
    expect(p.click(tap(undefined), hint, 170)).toBe(true);
  });

  it('a late click arriving while the scene touch is still held presses Hint', () => {
    const p = new PressOrigins<C>();
    p.press(5, on(hint));
    p.lift(5, 100);
    p.press(6, none);
    expect(p.click(tap(undefined), hint, 140)).toBe(true);
  });

  it('a finger on Hint and a thumb dragging the scene, the thumb lifting first: the finger’s click presses Hint', () => {
    const p = new PressOrigins<C>();
    p.press(5, on(hint));
    p.press(6, none);
    p.lift(6, 300);
    p.lift(5, 320);
    expect(p.click(tap(undefined), hint, 330)).toBe(true);
  });

  it('a tap beside Hint, moved onto it by touch adjustment, then overtaken by a scene tap: still presses Hint', () => {
    const p = new PressOrigins<C>();
    p.press(5, on(hint, undo));
    p.lift(5, 100);
    p.press(6, none);
    p.lift(6, 150);
    expect(p.click(tap(undefined), hint, 160)).toBe(true);
  });

  it('two fingers near one button: each late click goes to the press that lifted first, so neither tap is lost', () => {
    // Press 1 beside Redo and Home, press 2 beside Home only; press 2 lifts first. Clicks follow lift order: Home's
    // click is press 2's, Redo's is press 1's. Taking the press that went down first would spend press 1 on Home,
    // and then Redo's click, with no unspent press beside it, would be judged by press 2 and stopped.
    const redo = { name: 'Redo' };
    const home = { name: 'Home' };
    const p = new PressOrigins<C>();
    p.press(1, on(redo, home));
    p.press(2, on(home));
    p.lift(2, 354);
    p.lift(1, 366);
    expect(p.click(tap(undefined), home, 370)).toBe(true);
    expect(p.click(tap(undefined), redo, 375)).toBe(true);
    expect(p.size).toBe(0);
  });

  it('two earlier presses on Hint, the later one lifting first: its click spends that press, not the other', () => {
    const p = new PressOrigins<C>();
    p.press(5, on(hint));
    p.press(6, on(hint, undo));
    p.lift(6, 100);
    p.lift(5, 120);
    p.press(7, none);
    p.lift(7, 125);
    expect(p.click(tap(undefined), hint, 130)).toBe(true);
    // Press 5 is still unspent and beside Hint; press 6, beside Undo, was spent, so an Undo click is judged by press 7.
    expect(p.click(tap(undefined), undo, 135)).toBe(false);
    expect(p.click(tap(undefined), hint, 140)).toBe(true);
  });

  it('level 20 stays stopped: held on the board, lifted over Hint, after an earlier tap on Undo was spent', () => {
    const p = new PressOrigins<C>();
    p.press(4, on(undo));
    p.lift(4, 100);
    expect(p.click(tap(undefined), undo, 110)).toBe(true);
    p.press(7, none);
    p.lift(7, 2000);
    expect(p.click(tap(undefined), hint, 2001)).toBe(false);
  });

  it('level 20 stays stopped: an earlier unspent press beside another button lends Hint nothing', () => {
    const p = new PressOrigins<C>();
    p.press(4, on(undo));
    p.lift(4, 100);
    p.press(7, none);
    p.lift(7, 900);
    expect(p.click(tap(undefined), hint, 901)).toBe(false);
  });

  it('an earlier press on Hint that lifted long ago lends a new click nothing', () => {
    const p = new PressOrigins<C>();
    p.press(5, on(hint));
    p.lift(5, 100);
    p.press(7, none);
    p.lift(7, 100 + STALE_MS + 500);
    expect(p.click(tap(undefined), hint, 100 + STALE_MS + 501)).toBe(false);
  });

  it('an earlier press on Hint lends only one click: the next unnumbered click is judged by the latest press', () => {
    const p = new PressOrigins<C>();
    p.press(5, on(hint));
    p.lift(5, 100);
    p.press(6, none);
    p.lift(6, 150);
    expect(p.click(tap(undefined), hint, 160)).toBe(true);
    expect(p.click(tap(undefined), hint, 161)).toBe(false);
  });

  it('an earlier press on Hint that is still held lends nothing until it lifts', () => {
    const p = new PressOrigins<C>();
    p.press(5, on(hint));
    p.press(7, none);
    p.lift(7, 200);
    expect(p.click(tap(undefined), hint, 201)).toBe(false);
  });

  it('a numbered click is still judged by its own press alone (Chromium, iOS 18.2 and later)', () => {
    const p = new PressOrigins<C>();
    p.press(5, on(hint));
    p.lift(5, 100);
    p.press(7, none);
    p.lift(7, 150);
    expect(p.click(tap(7), hint, 160)).toBe(false);
  });

  it('Enter, Space and VoiceOver (detail 0) still press it after such touches', () => {
    const p = new PressOrigins<C>();
    p.press(7, none);
    p.lift(7, 150);
    expect(p.click({ pointerId: undefined, detail: 0, trusted: true }, hint, 160)).toBe(true);
  });
});

describe('beside', () => {
  const box = { left: 100, top: 100, right: 140, bottom: 130 };
  it('measures from the edge of the drawn box, 0 inside it', () => {
    expect(distanceToBox(120, 110, box)).toBe(0);
    expect(distanceToBox(100 - NEAR, 110, box)).toBe(NEAR);
    expect(distanceToBox(143, 134, box)).toBe(5);
  });
  it('a hidden control (no size, as display: none draws it) is drawn nowhere', () => {
    expect(isDrawn({ left: 0, top: 0, right: 0, bottom: 0 })).toBe(false);
    expect(isDrawn(box)).toBe(true);
  });
});
