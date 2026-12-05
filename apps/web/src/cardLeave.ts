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
