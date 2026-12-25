export interface QuickAnswer {
  question: string;
  answer: string;
}

/**
 * THE SUPPORT PAGE'S QUICK ANSWERS: what players are most likely to ask, answered below the contact on the
 * website's public support page (publicPages.ts, at support/). Only that page shows them: the app's own Contact
 * page doesn't, and neither build of the game holds them (e2e/tests/public-pages.spec.ts).
 *
 * The page is read by players of the app and of the website, and it stays up while the app gets new versions. So
 * each sentence must be true of both, and of every version that players may still have. Name no version, fault or
 * fix, and promise nothing. When a button named here changes its name or place, or the way moves and stars are
 * saved changes, change the answer with it.
 */
export const QUICK_ANSWERS: readonly QuickAnswer[] = [
  {
    question: "I'm stuck on a level.",
    answer:
      "Tap the gold Hint button with the light bulb: it shows the best next move, as often as you like. If there's no way to win from where you are, it tells you to undo or restart. A hint costs the third star on that try, so for all three stars, start the level again and solve it in the fewest moves without a hint.",
  },
  {
    question: 'My moves are gone.',
    answer:
      'Going back to the level map starts the level over, so try to finish it first. If you close the app or web page in the middle of a level, your moves are usually there when you open it again. Endless Jugs is different: it starts fresh each time and keeps no stars.',
  },
  {
    question: 'My stars are gone.',
    answer:
      "Stars are saved only on your device, in the app or browser where you won them, so another device may start without them. They go if the app is deleted, the browser's data is cleared, a private window is closed or Reset progress is used, and a browser can also clear them by itself. If yours are missing, please don't delete the app: close the game fully, open it again before you play on, and write to us if they are still missing.",
  },
  {
    question: "There's no sound.",
    answer:
      "Turn the volume up while the game is open, and if the speaker button at the top of the screen has a cross on it, tap it. Silent Mode on an iPhone or iPad can mute the game too. Music has its own switch: when you've finished your level, tap the cog at the top of the level map, then Settings.",
  },
  {
    question: 'I tap and nothing happens.',
    answer:
      "Wait for the last move to finish, then tap once more, in the middle of the piece or button. The i button at the top shows the rules again, and after a wrong move the Undo arrow takes you one move back. If it still doesn't work, please write to us and say which level it is.",
  },
  {
    question: 'The game closed by itself, or it feels slow.',
    answer:
      'If it closed or got stuck, close it fully and open it again: an unfinished level usually comes back with its moves. If it feels slow, check that the HD switch at the top of the level is off. If it keeps happening, please write to us and say what was on the screen.',
  },
];
