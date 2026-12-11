import { countTo, type RiddleLevel } from '@riddle/engine';
import { FAIL_MS, MOVE_MS, Scene, type Move, type State } from '@riddle/level-13-leapfrog-lagoon';

import { START, rules } from './rules';

export { START, rules };

const level: RiddleLevel<State, Move> = {
  id: 'frog-parade',
  number: 23,
  title: 'Frog Parade',
  world: 'lagoon',
  tagline: 'Four green frogs, four orange frogs, and still only one empty pad.',
  instructions: [
    'Four green frogs with flowers and four orange frogs with crowns want to swap sides of the lagoon.',
    'Frogs only go forward, the way they are looking. They never turn back.',
    'A frog can hop onto the empty lily pad right in front of it.',
    'Or it can leap over one frog that is looking at it, if the pad just behind that frog is empty. Frogs never leap over their own team.',
    'A wrong hop can leave the frogs no way to swap sides. Then they bump noses at once. Bonk!',
  ],
  controls: ['Tap a frog to make it hop or leap.', 'Bonk? Undo takes back the hop that did it, or Restart starts over.'],
  rules,
  bestMoves: 24,
  moveNoun: 'hops',
  moveDurationMs: MOVE_MS,
  endDelayMs: FAIL_MS,
  camera: { position: [0, 4.6, 8.8], target: [0, 0.35, -0.2], fov: 44, fitAspect: 1.95 },
  // Level 13's pad numbers on the water, one for each of these nine pads.
  drawnLabels: { pad: countTo(START.length) },
  Scene,
};

export default level;
