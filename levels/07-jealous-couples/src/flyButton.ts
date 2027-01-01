import { GO_BUTTON_SIDE, safeInsets } from '@riddle/props';

/**
 * The Fly button on the narrowest iPhone screen (an SE with Display Zoom, 568 by 320) at the larger accessibility text
 * sizes. There its words need a second line, and the button, which stands on a fixed bottom edge, grew up over the
 * birds: three or four of them could not be tapped until the player turned the view. There alone it stands low instead,
 * between the undo buttons and Hint, with the crew under "Fly over": below every bird, its words as large as before.
 */

/** How wide the button is on one line with its longest words ("⬅ Fly back Mrs Coral + Mrs Plum"), per unit of text growth. */
const FLY_LINE = 228;
/** On two lines and at the largest text it is up to 284 wide: a screen narrower than this has no room for it beside Hint. */
const LOW_FROM_WIDTH = 564;
/** On a screen this high or higher the button, where it always stood, leaves the birds free or nearly so. */
const LOW_UNDER_HEIGHT = 400;
/** Its bottom edge, above the screen's: level with Hint's and the undo buttons'. */
const LOW_BOTTOM = 8;

/** Whether the button stands low: its longest words don't fit on one line, and there is room for it down there. */
export const flyLow = (size: { width: number; height: number }, growth: number) =>
  growth * FLY_LINE > size.width - 2 * GO_BUTTON_SIDE && size.width >= LOW_FROM_WIDTH && size.height < LOW_UNDER_HEIGHT;

/** Where its bottom edge stands then, mid-screen (in place of `pinGoButtonBottom`). */
export const pinFlyLow = (_el: unknown, _cam: unknown, size: { width: number; height: number }) => [size.width / 2, size.height - safeInsets().bottom - LOW_BOTTOM];
