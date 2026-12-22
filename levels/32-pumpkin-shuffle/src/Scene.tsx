import type { SceneProps } from '@riddle/engine';
import { Burst, Clickable, ComicWord, sfx, tapPadRaycast, useHeldTap, usePhases } from '@riddle/fx';
import { HintRing, PlaceLabels, RefusalMark, toon, useRefusal } from '@riddle/props';
import { Glide, Hollow, Nutkin, type NutkinMood } from '@riddle/level-31-last-acorn/hollow';
import { useEffect, useRef, useState } from 'react';
import { BENCH_TOP, NUTKIN, NUTKIN_SCALE, PLACE_LABELS, PLACE_LABEL_TILT, SNACK_LOG_Z, SPACING, slotPos, slotX, snackPos } from './layout';
import { MAX_MOVES, SLOTS, THINGS, gapAt, kindOf, type Move, type State } from './rules';

/** Invisible tap padding (see tapPadRaycast in @riddle/fx): it lies behind every thing's own shape. */
const pad = tapPadRaycast();

const CARRY_MS = 620;
export const MOVE_MS = CARRY_MS + 130;
const FAIL: ['yawn' | 'asleep', number][] = [
  ['yawn', 800],
  ['asleep', 60000],
];
export const END_DELAY_MS = 800 + 1200;

function Pumpkin() {
  return (
    <group>
      <mesh position-y={0.3} scale={[0.42, 0.32, 0.42]} material={toon('#e9801f', { rough: 0.7 })} castShadow>
        <icosahedronGeometry args={[1, 1]} />
      </mesh>
      <mesh position-y={0.66} rotation-z={0.25} material={toon('#5f7a2c')}>
        <cylinderGeometry args={[0.04, 0.07, 0.2, 5]} />
      </mesh>
    </group>
  );
}

function Pear() {
  return (
    <group>
      <mesh position-y={0.27} scale={[0.29, 0.29, 0.29]} material={toon('#c5d24a', { rough: 0.6, flat: false })} castShadow>
        <sphereGeometry args={[1, 12, 10]} />
      </mesh>
      <mesh position-y={0.58} scale={[0.17, 0.26, 0.17]} material={toon('#c5d24a', { rough: 0.6, flat: false })} castShadow>
        <sphereGeometry args={[1, 10, 8]} />
      </mesh>
      <mesh position-y={0.9} rotation-z={-0.3} material={toon('#5a3d22')}>
        <cylinderGeometry args={[0.025, 0.035, 0.18, 5]} />
      </mesh>
    </group>
  );
}

/** The bench with a shallow dip for each of the ten places, and the stump with Nutkin's snacks. */
function Furniture({ snacks }: { snacks: number }) {
  return (
    <group>
      <mesh position-y={BENCH_TOP - 0.09} material={toon('#9a6a3e', { rough: 0.9 })} castShadow receiveShadow>
        <boxGeometry args={[SLOTS * SPACING + 0.5, 0.18, 1.25]} />
      </mesh>
      {[-1, 1].map((side) => (
        <mesh key={side} position={[side * (SLOTS * SPACING * 0.42), (BENCH_TOP - 0.18) / 2, 0]} material={toon('#7a5230', { rough: 0.9 })} castShadow>
          <boxGeometry args={[0.3, BENCH_TOP - 0.18, 1.05]} />
        </mesh>
      ))}
      {Array.from({ length: SLOTS }, (_, i) => (
        <mesh key={i} position={[slotX(i), BENCH_TOP + 0.004, 0]} rotation-x={-Math.PI / 2} material={toon('#7f5531', { rough: 0.95 })}>
          <circleGeometry args={[0.36, 14]} />
        </mesh>
      ))}
      <mesh position={[0, 0.16, SNACK_LOG_Z]} rotation-z={Math.PI / 2} material={toon('#8a5f3c', { rough: 0.95 })} castShadow>
        <cylinderGeometry args={[0.2, 0.2, 4.7, 8]} />
      </mesh>
      {Array.from({ length: MAX_MOVES }, (_, i) => (
        <mesh key={i} position={snackPos(i)} scale={i < snacks ? 1 : 0.001} material={toon('#d39a4e', { rough: 0.55, flat: false })} castShadow>
          <sphereGeometry args={[0.13, 8, 6]} />
        </mesh>
      ))}
    </group>
  );
}

export function Scene({ state, status, play, busy, hint, resetCount, moveCount }: SceneProps<State, Move>) {
  const dir = useRef({ count: moveCount, reset: resetCount, forward: false });
  if (dir.current.count !== moveCount || dir.current.reset !== resetCount) {
    dir.current = { count: moveCount, reset: resetCount, forward: resetCount === dir.current.reset && moveCount > dir.current.count };
  }
  const forward = dir.current.forward;

  const over = status.kind !== 'playing';
  const won = status.kind === 'won' && !busy;
  const lost = status.kind === 'lost' && !busy;
  const fail = usePhases(lost, FAIL);

  // The pair lifts with a hop and lands with a soft thud; Nutkin nibbles a snack.
  const [bounce, setBounce] = useState(0);
  useEffect(() => {
    if (!forward) return;
    sfx.hop();
    setBounce((b) => b + 1);
    const t = setTimeout(() => sfx.poof(), CARRY_MS);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [moveCount, resetCount]);

  const [burst, setBurst] = useState(0);
  useEffect(() => {
    if (!won) return;
    setBurst((b) => b + 1);
    sfx.boing();
  }, [won]);
  useEffect(() => {
    if (fail === 'yawn') sfx.squeak();
    if (fail === 'asleep') sfx.sadTrombone();
  }, [fail]);

  const nope = useRefusal();
  const [shake, setShake] = useState(0);
  const locked = busy || over;
  // A tap picks the thing and its right-hand neighbour; with nobody on its right, its left-hand neighbour.
  // Through useHeldTap, so that a tap held during a move is read against the row as it is when the tap is taken:
  // an earlier held tap may have carried the thing away, and its tap target, gone too, only knows the old row.
  const tap = useHeldTap((slot: number) => {
    if (state.row[slot] === null) return;
    const right = slot + 1 < SLOTS && state.row[slot + 1] !== null;
    const left = slot > 0 && state.row[slot - 1] !== null;
    if (right) play({ at: slot });
    else if (left) play({ at: slot - 1 });
    else {
      sfx.denied();
      setShake((n) => n + 1);
      nope.refuse([slotX(slot), BENCH_TOP + 1.0, 0], 'No neighbour to go with');
    }
  }, locked);

  const hinted = hint && !locked ? hint : null;
  const gap = gapAt(state.row);
  const mood: NutkinMood = fail === 'asleep' ? 'asleep' : won ? 'happy' : 'idle';

  return (
    <group>
      <Hollow clearing={6.4} />
      <Furniture snacks={MAX_MOVES - state.moves} />
      {/* The places' numbers that the hint counts by. The two that Hint rings stand on solid discs, over the rings. */}
      <PlaceLabels labels={PLACE_LABELS} size={0.36} rotation={PLACE_LABEL_TILT} strong={(l) => !!hinted && (l.text === String(hinted.at + 1) || l.text === String(hinted.at + 2))} />
      {Array.from({ length: THINGS }, (_, id) => {
        const slot = state.row.indexOf(id);
        return (
          <Glide key={id} to={slotPos(slot)} ms={CARRY_MS} hop={1.25} quick={!forward}>
            {kindOf(id) === 'pumpkin' ? <Pumpkin /> : <Pear />}
          </Glide>
        );
      })}

      {/* One tap target per thing: its own shape, and a pad as wide as its place. */}
      {state.row.map((id, slot) =>
        id === null ? null : (
          <group key={slot} position={slotPos(slot)}>
            <Clickable onClick={() => tap(slot)} disabled={locked} hoverScale={1}>
              <mesh visible={false} position-y={kindOf(id) === 'pumpkin' ? 0.32 : 0.45} scale={kindOf(id) === 'pumpkin' ? [0.42, 0.34, 0.42] : [0.29, 0.47, 0.29]}>
                <sphereGeometry args={[1, 10, 8]} />
              </mesh>
              <mesh visible={false} position-y={0.5} raycast={pad}>
                <boxGeometry args={[SPACING, 1.05, 1.2]} />
              </mesh>
            </Clickable>
          </group>
        ),
      )}
      {/* Hint: a ring under each of the two to move, and one under the gap they go to. */}
      {hinted &&
        [hinted.at, hinted.at + 1].map((slot) => <HintRing key={slot} position={[slotX(slot), BENCH_TOP + 0.02, 0]} radius={0.4} />)}
      {hinted && <HintRing position={[slotX(gap) + SPACING / 2, BENCH_TOP + 0.02, 0]} radius={0.22} />}
      <RefusalMark refusal={nope.refusal} />

      <group position={NUTKIN} scale={NUTKIN_SCALE}>
        <Nutkin mood={mood} bounce={bounce} nope={shake} />
      </group>
      {fail === 'asleep' && <ComicWord position={[NUTKIN[0] + 1.3, 2.3, NUTKIN[2]]} text="Zzz!" size={40} color="#cfe4ff" ink="#22324d" />}

      <Burst trigger={burst} position={[0, 2.4, 0]} />
    </group>
  );
}
