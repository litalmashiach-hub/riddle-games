import type { SceneProps } from '@riddle/engine';
import { Burst, Clickable, ComicWord, sfx, tapPadRaycast, useHeldTap, usePhases } from '@riddle/fx';
import { HintRing, toon } from '@riddle/props';
import { useEffect, useRef, useState } from 'react';
import { Glide, Hollow, Nutkin, type NutkinMood } from './hollow';
import { ACORN_R, BASKET, NUTKIN, NUTKIN_MOUTH, NUTKIN_SCALE, SPACING, TABLE_TOP, acornId, acornPos, basketPos } from './layout';
import { START, type Move, type State } from './rules';

/** Invisible tap padding (see tapPadRaycast in @riddle/fx): it lies behind every acorn's own shape. */
const pad = tapPadRaycast();

/** Your acorns hop to the basket; then Nutkin answers. */
const TAKE_MS = 480;
const NUTKIN_AT_MS = 620;
export const MOVE_MS = NUTKIN_AT_MS + TAKE_MS + 150;
const FAIL: ['grab' | 'cheeky', number][] = [
  ['grab', 700],
  ['cheeky', 60000],
];
export const END_DELAY_MS = 700 + 1300;

function Acorn() {
  return (
    <group>
      <mesh scale={[1, 1.15, 1]} material={toon('#d39a4e', { rough: 0.55, flat: false })} castShadow>
        <sphereGeometry args={[ACORN_R, 12, 10]} />
      </mesh>
      <mesh position-y={ACORN_R * 0.62} material={toon('#6b4423', { rough: 0.9 })} castShadow>
        <sphereGeometry args={[ACORN_R * 0.95, 10, 5, 0, Math.PI * 2, 0, Math.PI / 2.6]} />
      </mesh>
      <mesh position-y={ACORN_R * 1.62} material={toon('#4a2f18')}>
        <cylinderGeometry args={[0.03, 0.04, 0.14, 5]} />
      </mesh>
    </group>
  );
}

/** The big stump the acorns lie on, and the basket your acorns go in. */
function Furniture() {
  return (
    <group>
      <mesh position-y={TABLE_TOP / 2} scale={[1, 1, 0.72]} material={toon('#8a5f3c', { rough: 0.95 })} castShadow receiveShadow>
        <cylinderGeometry args={[3.5, 3.75, TABLE_TOP, 18]} />
      </mesh>
      <mesh position-y={TABLE_TOP + 0.005} rotation-x={-Math.PI / 2} scale={[1, 0.72, 1]} material={toon('#d9b783', { rough: 0.9 })} receiveShadow>
        <circleGeometry args={[3.3, 24]} />
      </mesh>
      <mesh position-y={TABLE_TOP + 0.01} rotation-x={-Math.PI / 2} scale={[1, 0.72, 1]} material={toon('#c49e69', { rough: 0.9 })}>
        <ringGeometry args={[1.5, 1.62, 24]} />
      </mesh>
      <group position={BASKET}>
        <mesh position-y={0.16} material={toon('#b98545', { rough: 0.9 })} castShadow>
          <cylinderGeometry args={[0.95, 0.75, 0.32, 12, 1, true]} />
        </mesh>
        <mesh position-y={0.02} rotation-x={-Math.PI / 2} material={toon('#8f6332', { rough: 0.9 })}>
          <circleGeometry args={[0.78, 12]} />
        </mesh>
        <mesh position-y={0.32} rotation-x={Math.PI / 2} material={toon('#8f6332', { rough: 0.9 })}>
          <torusGeometry args={[0.95, 0.05, 5, 14]} />
        </mesh>
      </group>
    </group>
  );
}

export function Scene({ state, previous, lastMove, status, play, busy, hint, resetCount, moveCount }: SceneProps<State, Move>) {
  // Was the latest change a new turn (acorns hop away) or an undo / restart (they hop back quickly)?
  const dir = useRef({ count: moveCount, reset: resetCount, forward: false });
  if (dir.current.count !== moveCount || dir.current.reset !== resetCount) {
    dir.current = { count: moveCount, reset: resetCount, forward: resetCount === dir.current.reset && moveCount > dir.current.count };
  }
  const forward = dir.current.forward && !!lastMove && !!previous && !!state.last;

  // Who took each acorn that is gone: yours lie in the basket, Nutkin's went into his cheeks. Kept as the turns
  // are played; an acorn that is back on the stump (an undo) is nobody's.
  const takenBy = useRef<('you' | 'nutkin')[]>([]);
  START.forEach((n, row) => {
    for (let i = 0; i < n; i++) if (i < state.rows[row]) delete takenBy.current[acornId(row, i)];
  });
  if (forward) {
    const { you, nutkin } = state.last!;
    const mine = previous!.rows[you.row];
    for (let i = mine - you.take; i < mine; i++) takenBy.current[acornId(you.row, i)] = 'you';
    if (nutkin) {
      const his = state.rows[nutkin.row] + nutkin.take;
      for (let i = his - nutkin.take; i < his; i++) takenBy.current[acornId(nutkin.row, i)] = 'nutkin';
    }
  }

  const over = status.kind !== 'playing';
  const won = status.kind === 'won' && !busy;
  const lost = status.kind === 'lost' && !busy;
  const fail = usePhases(lost, FAIL);

  // Your acorns hop off with a pop; a moment later Nutkin hops and takes his.
  const [bounce, setBounce] = useState(0);
  useEffect(() => {
    if (!forward) return;
    sfx.hop();
    if (!state.last?.nutkin) return;
    const t = setTimeout(() => {
      setBounce((b) => b + 1);
      sfx.squeak();
    }, NUTKIN_AT_MS);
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
    if (fail === 'grab') sfx.chomp();
    if (fail === 'cheeky') sfx.sadTrombone();
  }, [fail]);

  const locked = busy || over;
  // Takes the acorn and every one to its right. Through useHeldTap, so that a tap held during a move is read against
  // the rows as they are when the tap is taken: an earlier turn may have taken the acorn, and its tap target, gone
  // too, only knows the old rows.
  const take = useHeldTap((row: number, i: number) => {
    if (i < state.rows[row]) play({ row, take: state.rows[row] - i });
  }, locked);
  const hinted = hint && !locked ? hint : null;
  const mood: NutkinMood = fail ? 'cheeky' : won ? 'happy' : 'idle';

  return (
    <group>
      <Hollow clearing={6.2} />
      <Furniture />
      {START.map((n, row) =>
        Array.from({ length: n }, (_, i) => {
          const id = acornId(row, i);
          const here = i < state.rows[row];
          const his = takenBy.current[id] === 'nutkin';
          const to = here ? acornPos(row, i) : his ? NUTKIN_MOUTH : basketPos(id);
          const wiggle = !!hinted && hinted.row === row && here && i >= state.rows[row] - hinted.take;
          return (
            <Glide key={id} to={to} scale={here ? 1 : his ? 0.01 : 0.55} ms={TAKE_MS} hop={0.9} delay={his ? NUTKIN_AT_MS : 0} quick={!forward}>
              <group rotation-z={wiggle ? 0.18 : 0}>
                <Acorn />
              </group>
            </Glide>
          );
        }),
      )}

      {/* One tap target per acorn still on the stump: the acorn's own shape, and a wider pad round it. A tap takes it with every acorn to its right. */}
      {state.rows.map((n, row) =>
        Array.from({ length: n }, (_, i) => (
          <group key={`${row}-${i}`} position={acornPos(row, i)}>
            <Clickable onClick={() => take(row, i)} disabled={locked} hoverScale={1}>
              <mesh visible={false} scale={[1, 1.15, 1]}>
                <sphereGeometry args={[ACORN_R * 1.1, 10, 8]} />
              </mesh>
              <mesh visible={false} raycast={pad}>
                <cylinderGeometry args={[SPACING / 2, SPACING / 2, ACORN_R * 2.4, 12]} />
              </mesh>
            </Clickable>
          </group>
        )),
      )}
      {hinted &&
        (() => {
          const [x, , z] = acornPos(hinted.row, state.rows[hinted.row] - hinted.take);
          return <HintRing position={[x, TABLE_TOP + 0.03, z]} radius={0.46} />;
        })()}

      <group position={NUTKIN} rotation-y={-0.95} scale={NUTKIN_SCALE}>
        <Nutkin mood={mood} bounce={bounce} />
      </group>
      {fail === 'cheeky' && <ComicWord position={[NUTKIN[0] - 0.9, 2.9, NUTKIN[2]]} text="Yoink!" size={40} />}

      <Burst trigger={burst} position={[0, 2.4, 0]} />
    </group>
  );
}
