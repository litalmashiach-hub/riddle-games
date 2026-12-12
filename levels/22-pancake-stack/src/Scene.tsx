import type { SceneProps } from '@riddle/engine';
import { Burst, Clickable, DizzyStars, Shake, sfx, tapPadRaycast, usePhases } from '@riddle/fx';
import { HintNamed, HintRing, HintSpare } from '@riddle/props';
import { useEffect, useRef, useState } from 'react';
import { Backdrop } from './Backdrop';
import { Chef, type ChefMood } from './Chef';
import { Kitchen } from './Kitchen';
import { BATTER_BOTTOM, BATTER_TOP, CHEF, CHEF_HAT, CRUST_LIFT, CRUST_THICK, PLATE_TOP, SLOT, THICK, radiusOf, slotY } from './layout';
import { FLIP_MS, Stack, type StackGag } from './Stack';
import { PANCAKES, type Move, type State } from './rules';

/** Invisible tap padding (see tapPadRaycast in @riddle/fx): it lies behind every pancake's own shape. */
const slicePad = tapPadRaycast();

export const MOVE_MS = FLIP_MS + 120;
/** The radius of the round the hint's words keep off: the widest pancake's, and a little for its wiggle. */
const SPARE_RADIUS = radiusOf(PANCAKES) + 0.05;
/**
 * The drum round Chef Pom that the hint's words keep off too, in the scene's units: his body and feet reach 0.52 out
 * from his middle, his hat's top 1.58 up, and he hops 0.18 on each flip, all at his scale of 1.3; a little more for
 * his turn and breath. His spatula arm, held out toward the stack, is left out: it reaches over the gap to the stack.
 */
const CHEF_SPARE = { radius: 0.58 * 1.3, high: (1.58 + 0.18 + 0.04) * 1.3 };
/** Beats of the toppling gag. */
const FAIL: ['wobble' | 'topple' | 'flopped', number][] = [
  ['wobble', 1100],
  ['topple', 800],
  ['flopped', 60000],
];
export const END_DELAY_MS = 1100 + 800 + 1000;

export function Scene({ state, previous, lastMove, status, play, busy, hint, resetCount, moveCount }: SceneProps<State, Move>) {
  // Was the latest change a new move (flip with the spatula) or an undo / restart (slide back quickly)?
  const dir = useRef({ count: moveCount, reset: resetCount, forward: false });
  if (dir.current.count !== moveCount || dir.current.reset !== resetCount) {
    dir.current = { count: moveCount, reset: resetCount, forward: resetCount === dir.current.reset && moveCount > dir.current.count };
  }
  const forward = dir.current.forward && !!lastMove && !!previous;

  const over = status.kind !== 'playing';
  const won = status.kind === 'won' && !busy;
  const lost = status.kind === 'lost' && !busy;
  const fail = usePhases(lost, FAIL);
  const gag: StackGag = fail;

  // The chef swings his spatula; the stack lands with a soft thud.
  const [swing, setSwing] = useState(0);
  useEffect(() => {
    if (!forward) return;
    setSwing((s) => s + 1);
    sfx.hop();
    const t = setTimeout(() => sfx.poof(), FLIP_MS);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [moveCount, resetCount]);

  const [burst, setBurst] = useState(0);
  useEffect(() => {
    if (!won) return;
    setBurst((b) => b + 1);
    sfx.boing();
  }, [won]);

  const [shake, setShake] = useState(0);
  useEffect(() => {
    if (fail === 'wobble') sfx.squeak();
    if (fail === 'topple') {
      sfx.boing();
      setShake((s) => s + 1);
    }
    if (fail === 'flopped') {
      sfx.poof();
      sfx.sadTrombone();
    }
  }, [fail]);

  const [nope, setNope] = useState(0);
  const locked = busy || over;
  const tap = (pos: number) => {
    if (locked) return;
    // The spatula goes under the tapped pancake: it flips with everything above it.
    if (pos === 0) {
      sfx.denied();
      setNope((n) => n + 1);
    } else play({ count: pos + 1 });
  };

  const hintCount = hint && !locked ? hint.count : 0;
  const mood: ChefMood = won ? 'happy' : fail === 'wobble' ? 'worried' : fail ? 'dizzy' : 'idle';

  return (
    <Shake trigger={shake} intensity={0.1}>
      <Backdrop />
      <Kitchen flips={state.flips} party={won} />
      <Stack stack={state.stack} before={forward ? previous!.stack : null} flip={forward ? { id: `${moveCount}|${resetCount}`, count: lastMove!.count } : null} hintCount={hintCount} gag={gag} party={won} />

      {/*
        One tap target per pancake: its own shape, so a tap picks exactly the pancake you see, and a slightly wider slice of padding.
        A small pancake squeezed between two bigger ones would be a thin sliver to hit, so its slice fills the whole gap.
      */}
      {state.stack.map((size, pos) => {
        const above = pos > 0 ? radiusOf(state.stack[pos - 1]) : 0;
        const below = pos < PANCAKES - 1 ? radiusOf(state.stack[pos + 1]) : Infinity;
        const own = radiusOf(size);
        const r = Math.max(own, Math.min(above, below)) + 0.06;
        return (
          <group key={pos} position={[0, slotY(pos), 0]}>
            <Clickable onClick={() => tap(pos)} disabled={locked} hoverScale={1}>
              {/* The pancake's own shape, unseen (the drawn one lives in Stack and turns over there): under the finger, the pancake you see is the one that is picked. */}
              <mesh visible={false} rotation-y={(size - 1) * 0.5}>
                <cylinderGeometry args={[own * BATTER_TOP, own * BATTER_BOTTOM, THICK, 18]} />
              </mesh>
              <mesh visible={false} position-y={CRUST_LIFT} rotation-y={(size - 1) * 0.5}>
                <cylinderGeometry args={[own, own, CRUST_THICK, 18]} />
              </mesh>
              {/* The wider slice is padding: it decides only where no pancake is under the finger. */}
              <mesh visible={false} raycast={slicePad}>
                <cylinderGeometry args={[r, r, SLOT, 14]} />
              </mesh>
            </Clickable>
          </group>
        );
      })}
      {hintCount > 0 && <HintRing position={[0, slotY(hintCount - 1) - SLOT / 2 + 0.02, 0]} radius={radiusOf(state.stack[hintCount - 1]) + 0.32} />}
      {/*
        The pancakes the hint's words name, all of them: a tall stack reaches above what the ring at its foot stands
        for (HintNamed). A little wider than the widest, as Hint makes them wiggle from side to side (Stack).
      */}
      {hintCount > 0 && (
        <HintNamed
          position={[0, (slotY(0) + slotY(hintCount - 1)) / 2, 0]}
          size={[2 * Math.max(...state.stack.slice(0, hintCount).map(radiusOf)) + 0.1, hintCount * SLOT, 2 * Math.max(...state.stack.slice(0, hintCount).map(radiusOf)) + 0.1]}
        />
      )}
      {/*
        The whole stack, for the hint's words to keep off where a place allows it, the pancakes they don't name too
        (HintSpare): the stack fills the middle down to the bottom edge, and the words lay over its bottom pancake. As
        wide as the widest pancake and a little more, for the wiggle, and as narrow at its foot as a pancake is
        underneath, so the words may sit under the stack where there is room; it holds still while the pancakes flip.
      */}
      <HintSpare position={[0, PLATE_TOP + (PANCAKES * SLOT) / 2, 0]} size={[2 * SPARE_RADIUS, PANCAKES * SLOT]} foot={2 * SPARE_RADIUS * BATTER_BOTTOM} />
      {/*
        Chef Pom, for the words to keep off as well: with the stack alone, the place beside it that the words found on
        the left lay over his face. The stack and he are one block to the words, so they stand beside the two of them.
      */}
      <HintSpare position={[CHEF[0], CHEF[1] + CHEF_SPARE.high / 2, CHEF[2]]} size={[2 * CHEF_SPARE.radius, CHEF_SPARE.high]} />

      <group position={CHEF} scale={1.3}>
        <Chef mood={mood} swing={swing} nope={nope} />
      </group>
      {fail === 'flopped' && <DizzyStars position={[CHEF_HAT[0], CHEF_HAT[1] + 0.55, CHEF_HAT[2]]} radius={0.42} />}

      <Burst trigger={burst} position={[0, 3, 0]} />
    </Shake>
  );
}
