import { useFrame } from '@react-three/fiber';
import type { SceneProps } from '@riddle/engine';
import { Burst, Clickable, sfx, tapPadRaycast } from '@riddle/fx';
import { HintNamed, HintRing, HintSpare, PlaceLabels, RefusalMark, toon, useRefusal } from '@riddle/props';
import { Glide, Hollow, Nutkin } from '@riddle/level-31-last-acorn/hollow';
import { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { BRANCH, FIELD_LABELS, FREE_TOP, NUTKIN, NUTKIN_NAMED, PERCH_X, PERCH_Y, SPACING, STUMP_R, STUMP_SPARES, WATCHED_TOP, perchPos, stumpPos, waitingBox } from './layout';
import { FIXED, SIZE, cellName, hasOwl, watcher, type Move, type State } from './rules';

/** Invisible tap padding (see tapPadRaycast in @riddle/fx): it lies behind every stump's and owl's own shape. */
const pad = tapPadRaycast();

const FLY_MS = 520;
export const MOVE_MS = FLY_MS + 130;
const COATS = ['#b9804a', '#d9a35b', '#a26a3f', '#c98f4a'];

/** An owl, about 0.75 tall, facing +z. `hoot` counts up to make it bob once; `asleep` shuts its eyes. */
function Owl({ coat, belly = '#f3dfb8', asleep = false, hoot = 0, party = false }: { coat: string; belly?: string; asleep?: boolean; hoot?: number; party?: boolean }) {
  const g = useRef<THREE.Group>(null);
  const hootAt = useRef(-1e9);
  useEffect(() => {
    if (hoot) hootAt.current = performance.now();
  }, [hoot]);
  useFrame(({ clock }) => {
    if (!g.current) return;
    const h = (performance.now() - hootAt.current) / 1000;
    const bob = h < 0.5 ? Math.sin((h / 0.5) * Math.PI) * 0.16 : 0;
    g.current.position.y = bob + (party ? Math.abs(Math.sin(clock.elapsedTime * 6)) * 0.14 : 0);
    g.current.rotation.z = h < 0.5 ? Math.sin(h * 30) * 0.12 * (1 - h / 0.5) : 0;
  });
  const fur = toon(coat);
  return (
    <group ref={g} name="owl" scale={1.2}>
      <mesh position-y={0.34} scale={[0.3, 0.36, 0.27]} material={fur} castShadow>
        <icosahedronGeometry args={[1, 1]} />
      </mesh>
      <mesh position={[0, 0.27, 0.17]} scale={[0.2, 0.24, 0.14]} material={toon(belly, { flat: false })}>
        <sphereGeometry args={[1, 10, 8]} />
      </mesh>
      {[-1, 1].map((side) => (
        <group key={side}>
          <mesh position={[side * 0.17, 0.7, 0]} rotation-z={-side * 0.35} material={fur} castShadow>
            <coneGeometry args={[0.07, 0.18, 4]} />
          </mesh>
          <mesh position={[side * 0.12, 0.5, 0.22]} scale={[1, asleep ? 0.18 : 1, 0.5]} material={toon('#fff7dc', { flat: false })}>
            <sphereGeometry args={[0.1, 10, 8]} />
          </mesh>
          {!asleep && (
            <mesh position={[side * 0.12, 0.5, 0.27]} material={toon('#1b1410', { rough: 0.2, flat: false })}>
              <sphereGeometry args={[0.045, 7, 6]} />
            </mesh>
          )}
          <mesh position={[side * 0.3, 0.32, 0]} scale={[0.35, 1, 0.8]} material={toon('#8a5a34')} castShadow>
            <sphereGeometry args={[0.2, 7, 6]} />
          </mesh>
        </group>
      ))}
      <mesh position={[0, 0.42, 0.28]} rotation-x={Math.PI / 2} material={toon('#f2a33a')}>
        <coneGeometry args={[0.045, 0.1, 4]} />
      </mesh>
    </group>
  );
}

/** A stump that eases between standing tall (nobody watches it) and sunk low (an owl does). */
function Stump({ watched }: { watched: boolean }) {
  const g = useRef<THREE.Group>(null);
  const top = watched ? WATCHED_TOP : FREE_TOP;
  useFrame((_, dt) => {
    if (g.current) g.current.scale.y += (top / FREE_TOP - g.current.scale.y) * (1 - Math.exp(-9 * dt));
  });
  return (
    <group ref={g} scale={[1, top / FREE_TOP, 1]}>
      <mesh position-y={FREE_TOP / 2} material={toon('#8a5f3c', { rough: 0.95 })} castShadow receiveShadow>
        <cylinderGeometry args={[STUMP_R, STUMP_R * 1.12, FREE_TOP, 9]} />
      </mesh>
      <mesh position-y={FREE_TOP + 0.004} rotation-x={-Math.PI / 2} material={toon(watched ? '#a98a63' : '#e6c998', { rough: 0.9 })} receiveShadow>
        <circleGeometry args={[STUMP_R * 0.86, 9]} />
      </mesh>
    </group>
  );
}

export function Scene({ state, status, play, busy, hint, resetCount, moveCount }: SceneProps<State, Move>) {
  const dir = useRef({ count: moveCount, reset: resetCount, forward: false });
  if (dir.current.count !== moveCount || dir.current.reset !== resetCount) {
    dir.current = { count: moveCount, reset: resetCount, forward: resetCount === dir.current.reset && moveCount > dir.current.count };
  }
  const forward = dir.current.forward;

  // Which of the four waiting owls sits on which stump. An owl keeps its stump while it sits; a newly seated
  // one is the first owl still waiting on the branch.
  const seats = useRef<(number | null)[]>([null, null, null, null]);
  seats.current = seats.current.map((cell) => (cell !== null && hasOwl(state, cell) ? cell : null));
  for (const cell of state.owls) {
    if (cell === FIXED || seats.current.includes(cell)) continue;
    seats.current[seats.current.indexOf(null)] = cell;
  }

  const won = status.kind === 'won' && !busy;
  useEffect(() => {
    if (!forward) return;
    sfx.hop();
    const t = setTimeout(() => sfx.poof(), FLY_MS);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [moveCount, resetCount]);
  const [burst, setBurst] = useState(0);
  useEffect(() => {
    if (!won) return;
    setBurst((b) => b + 1);
    sfx.boing();
  }, [won]);

  const nope = useRefusal();
  const [hoot, setHoot] = useState<{ cell: number; n: number }>({ cell: -1, n: 0 });
  const [shake, setShake] = useState(0);
  const locked = busy || status.kind !== 'playing';
  const tap = (cell: number) => {
    if (locked) return;
    const [x, , z] = stumpPos(cell);
    if (cell === FIXED) {
      sfx.denied();
      setShake((n) => n + 1);
      return void nope.refuse([x, 1.25, z], 'Grandpa Hoot stays put');
    }
    const by = hasOwl(state, cell) ? undefined : watcher(state, cell);
    if (by !== undefined) {
      sfx.denied();
      setHoot((h) => ({ cell: by, n: h.n + 1 }));
      return void nope.refuse([x, 0.75, z], `Watched from ${cellName(by)}`);
    }
    play({ cell });
  };

  const hinted = hint && !locked ? hint : null;
  const topOf = (cell: number) => (hasOwl(state, cell) || watcher(state, cell) === undefined ? FREE_TOP : WATCHED_TOP);

  return (
    <group>
      <Hollow clearing={5.6} earth="#b9a565" />
      {/* The field's letters and numbers that the hint names stumps by: the hint's words keep off them all (`spare`). */}
      <PlaceLabels labels={FIELD_LABELS} size={0.56} spare />
      {/* Each stump, for the words to keep off too, the owls they don't name with them (HintSpare). */}
      {STUMP_SPARES.map(({ key, position, size }) => (
        <HintSpare key={key} position={position} size={size} />
      ))}
      {Array.from({ length: SIZE * SIZE }, (_, cell) => {
        const owl = hasOwl(state, cell);
        return (
          <group key={cell} position={stumpPos(cell)}>
            <Clickable onClick={() => tap(cell)} disabled={locked} hoverScale={1}>
              <Stump watched={!owl && watcher(state, cell) !== undefined} />
              {/* With an owl on it, the owl's own shape takes the tap too. */}
              {owl && (
                <mesh visible={false} position-y={FREE_TOP + 0.36} scale={[0.32, 0.42, 0.3]}>
                  <sphereGeometry args={[1, 10, 8]} />
                </mesh>
              )}
              <mesh visible={false} position-y={0.2} raycast={pad}>
                <cylinderGeometry args={[SPACING / 2, SPACING / 2, 0.4, 12]} />
              </mesh>
            </Clickable>
          </group>
        );
      })}

      {/* Grandpa Hoot, grey and fast asleep in his nightcap. */}
      <group position={[stumpPos(FIXED)[0], FREE_TOP, stumpPos(FIXED)[2]]}>
        <Owl coat="#9a9aa8" belly="#e4e4ee" asleep hoot={hoot.cell === FIXED ? hoot.n : 0} />
        <mesh position={[0.05, 0.82, 0]} rotation-z={-0.5} material={toon('#5b78c7')}>
          <coneGeometry args={[0.16, 0.34, 6]} />
        </mesh>
      </group>
      {/* The four owls to seat: each on its stump, or waiting on the branch. */}
      {seats.current.map((cell, owl) => {
        const to = cell === null ? perchPos(owl) : ([stumpPos(cell)[0], FREE_TOP, stumpPos(cell)[2]] as [number, number, number]);
        return (
          <Glide key={owl} to={to} ms={FLY_MS} hop={1.1} quick={!forward}>
            <group rotation-y={cell === null ? 0.9 : 0}>
              <Owl coat={COATS[owl]} hoot={cell !== null && hoot.cell === cell ? hoot.n : 0} party={won} />
            </group>
          </Glide>
        );
      })}
      {/* the branch they wait on, on two posts */}
      <mesh position={[PERCH_X, PERCH_Y - 0.07, (BRANCH.back + BRANCH.front) / 2]} rotation-x={Math.PI / 2} material={toon('#6b4a30', { rough: 0.95 })} castShadow>
        <cylinderGeometry args={[0.08, 0.1, BRANCH.front - BRANCH.back + 0.3, 6]} />
      </mesh>
      {[BRANCH.back, BRANCH.front].map((z) => (
        <mesh key={z} position={[PERCH_X, (PERCH_Y - 0.1) / 2, z]} material={toon('#6b4a30', { rough: 0.95 })} castShadow>
          <cylinderGeometry args={[0.09, 0.12, PERCH_Y - 0.1, 6]} />
        </mesh>
      ))}

      {/* The owls still waiting on the branch: the hint's "an owl", for its words to keep off (HintNamed). */}
      {hinted && seats.current.map((cell, owl) => cell === null && <HintNamed key={owl} {...waitingBox(owl)} />)}
      {hinted && <HintRing position={[stumpPos(hinted.cell)[0], topOf(hinted.cell) + 0.03, stumpPos(hinted.cell)[2]]} radius={STUMP_R + 0.08} />}
      <RefusalMark refusal={nope.refusal} />

      {/* Nutkin, named for the play-through test that keeps the hint's words off him (e2e/tests/hint-off-board.spec.ts). */}
      <group name="nutkin" position={NUTKIN.position} rotation-y={NUTKIN.turn} scale={NUTKIN.scale}>
        <Nutkin mood={won ? 'happy' : 'idle'} nope={shake} />
      </group>
      {/* He takes no tap, so the words keep off him only where the level says he is (HintNamed). */}
      {hinted && <HintNamed {...NUTKIN_NAMED} />}
      <Burst trigger={burst} position={[0, 2.4, 0]} />
    </group>
  );
}
