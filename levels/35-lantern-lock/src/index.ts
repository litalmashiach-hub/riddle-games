import type { RiddleLevel } from '@riddle/engine';
import { rules, type Move, type State } from './rules';
import { MOVE_MS, Scene } from './Scene';

const level: RiddleLevel<State, Move> = {
  id: 'lantern-lock',
  number: 35,
  title: 'Lantern Lock',
  world: 'hollow',
  tagline: 'Five lanterns, and each one waits for the one before it.',
  instructions: [
    'Light all five lanterns on the gate.',
    'The first lantern, on the left, can always be switched: lit if it is dark, put out if it is lit.',
    'To switch any other lantern, the one just left of it must be lit, and every lantern further left must be dark. So the third needs the second lit and the first dark.',
    'A lantern that can be switched lets its golden pull hang low. One that can\'t only rattles.',
  ],
  controls: ['Tap a lantern to light it or put it out.'],
  rules,
  bestMoves: 21,
  moveNoun: 'switches',
  moveDurationMs: MOVE_MS,
  // Nearly from the side: the lanterns hang in a row across the screen.
  camera: { position: [0, 2.9, 10.2], target: [0, 1.75, 0], fov: 34, fitAspect: 1.75, maxPolar: 1.5 },
  Scene,
};

export default level;
