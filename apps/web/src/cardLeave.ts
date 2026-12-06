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
 * And a little after the card is gone (`keepAfterCard`). A page that is busy as the card leaves (an older
 * iPhone, a level drawn anew after "Play again") can end the leave and take the card out in the same stall in
 * which the finger came down a second time: the page gets that touch only after the card, and its kept place,
 * are gone, and the touch fell on the scene and made a move (QA's look at #203). The screen had not yet shown a
 * frame without the card, so the player was still touching the card. So the place outlives the card until the
 * page has drawn two frames without it: the first is drawn after the card is taken out, the second begins only
 * once that one is done. A touch that the page gets before then was made while the card was still on the
 * screen. Counted in frames, not in time: a stall holds the frames back too, however long it lasts. A finger
 * that came down on the place keeps it until that finger has lifted, and two frames more for its click, so the
 * scene never gets a lift or a click of that touch.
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

/** How many frames the page draws without the card before the place it kept is let go. */
export const FRAMES_AFTER = 2;

/**
 * When the place kept after the card is let go: counted in drawn frames, and held while a finger that came down
 * on it is still down. No clock.
 */
export class KeptAfter {
  private quiet = 0;
  private readonly down = new Set<number>();

  /** A finger came down on the place. */
  pressed(pointerId: number) {
    this.down.add(pointerId);
    this.quiet = 0;
  }

  /** A finger lifted, or was taken over by the browser, anywhere. Only one that came down on the place counts. */
  ended(pointerId: number) {
    if (this.down.delete(pointerId)) this.quiet = 0;
  }

  /** The page is about to draw a frame. Says whether the place may go now. */
  frame(): boolean {
    if (this.down.size) {
      this.quiet = 0;
      return false;
    }
    return ++this.quiet >= FRAMES_AFTER;
  }
}

/**
 * The card has just been taken out of the page: keeps `box`, the pressed button's place with its margin, as the
 * screen shows it, for a few frames more (see above). The place takes touches and does nothing with them.
 */
export function keepAfterCard(box: Place, win: Window = window) {
  const doc = win.document;
  const place = doc.createElement('div');
  place.setAttribute('aria-hidden', 'true');
  place.dataset.testid = 'card-pressed-place';
  Object.assign(place.style, {
    position: 'fixed',
    left: `${box.left}px`,
    top: `${box.top}px`,
    width: `${box.width}px`,
    height: `${box.height}px`,
    zIndex: '2147483647',
    pointerEvents: 'auto',
  });
  const kept = new KeptAfter();
  const down = (e: PointerEvent) => kept.pressed(e.pointerId);
  const ended = (e: PointerEvent) => kept.ended(e.pointerId);
  place.addEventListener('pointerdown', down);
  win.addEventListener('pointerup', ended, true);
  win.addEventListener('pointercancel', ended, true);
  const tick = () => {
    if (!kept.frame()) {
      win.requestAnimationFrame(tick);
      return;
    }
    place.remove();
    win.removeEventListener('pointerup', ended, true);
    win.removeEventListener('pointercancel', ended, true);
  };
  doc.body.appendChild(place);
  win.requestAnimationFrame(tick);
}
