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
      "Tap the gold Hint button: it shows the best next move from where you are, as often as you like. If there's no way to win from there, it tells you to undo or restart. To win all three stars, start the level again and solve it in the fewest moves without a hint.",
  },
  {
    question: 'My moves are gone.',
    answer:
      'Going back to the level map starts a level over, so finish the level first if you can. If you close the whole app or web page in the middle of a level instead, your moves are usually there when you open it again. Endless Jugs starts afresh each time.',
  },
  {
    question: 'My stars are gone.',
    answer:
      "Your stars are kept only on your device, in the app or browser you won them in. There's no account to bring them back, so deleting the app or clearing the browser's data removes them, and another device starts without them. If none of that happened, close the game fully and open it again before you play on, and if the stars are still missing, please write to us.",
  },
  {
    question: "There's no sound.",
    answer:
      'Turn the volume up while the game is open, and check that the speaker button at the top of the screen is on. Silent Mode on an iPhone or iPad can mute the game too. Music has its own switch and plays only while Sound is on: between levels, tap the cog on the level map, then Settings.',
  },
  {
    question: 'I tap and nothing happens.',
    answer:
      'Let the last move finish, then tap once more, near the middle of the piece or button. If the wrong piece moved, Undo takes the move back. If one spot keeps failing, please write to us and say which level it is.',
  },
  {
    question: 'The game closed by itself, or it feels slow.',
    answer:
      'Close the game fully and open it again: an unfinished level usually comes back with its moves. If it feels slow, check that the HD switch at the top of the level is off. If it happens again, please write to us and say what was on the screen.',
  },
];
