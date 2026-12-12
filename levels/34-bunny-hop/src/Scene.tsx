import { useFrame } from '@react-three/fiber';
import type { SceneProps } from '@riddle/engine';
import { Burst, Clickable, ComicWord, sfx, tapPadRaycast, usePhases } from '@riddle/fx';
import { HINT_GOLD, HintRing, PLAY_MARK, PlaceLabels, RefusalMark, noHit, toon, useRefusal } from '@riddle/props';
import { Glide, Hollow, Nutkin, type NutkinMood } from '@riddle/level-31-last-acorn/hollow';
import { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { BED_SCALE, BURROW_LABELS, BURROW_LABEL_SIZE, BURROW_LABEL_TILT, BURROW_R, LEAF_FREE, NUTKIN, SPACING, bedPos, burrowPos } from './layout';
import { BURROWS, has, leapsFrom, type Move, type State } from './rules';

/** Invisible tap padding (see tapPadRaycast in @riddle/fx): it lies behind every bunny's own shape. */
const pad = tapPadRaycast();

const LEAP_MS = 520;
/** The bunny that was leapt over sets off for bed as the leaper passes over it. */
const HOME_AT_MS = 260;
export const MOVE_MS = LEAP_MS + 180;
const FAIL: ['stuck', number][] = [['stuck', 60000]];
export const END_DELAY_MS = 1400;
const COATS = ['#f4efe6', '#e6d3b8', '#d8c0a0', '#fbf7f0', '#cfc3b4'];

/** A bunny, about 0.75 tall with its ears, facing +z. `perk` stands it up on its toes (picked); `droop` lets its ears hang. */
function Bunny({ coat, perk = false, droop = false, party = false, seed = 0 }: { coat: string; perk?: boolean; droop?: boolean; party?: boolean; seed?: number }) {
  const g = useRef<THREE.Group>(null);
  const ears = useRef<(THREE.Mesh | null)[]>([]);
  useFrame(({ clock }, dt) => {
    if (!g.current) return;
    const t = clock.elapsedTime;
    const k = 1 - Math.exp(-10 * dt);
    const y = perk ? 0.16 + Math.sin(t * 7) * 0.03 : party ? Math.abs(Math.sin(t * 6 + seed)) * 0.25 : 0;
    g.current.position.y += (y - g.current.position.y) * k;
    const lean = droop ? 1.25 : 0.14;
    ears.current.forEach((e, i) => e && (e.rotation.z += ((i ? -1 : 1) * lean - e.rotation.z) * k));
  });
  const fur = toon(coat);
  return (
    <group ref={g}>
      <mesh position-y={0.24} scale={[0.27, 0.25, 0.3]} material={fur} castShadow>
        <icosahedronGeometry args={[1, 1]} />
      </mesh>
      <mesh position={[0, 0.5, 0.1]} scale={[0.2, 0.19, 0.2]} material={fur} castShadow>
        <icosahedronGeometry args={[1, 1]} />
      </mesh>
      {[-1, 1].map((side, i) => (
        <mesh key={side} ref={(m) => void (ears.current[i] = m)} position={[side * 0.09, 0.64, 0.04]} rotation-z={side * -0.14} material={fur} castShadow>
          <capsuleGeometry args={[0.045, 0.24, 2, 5]} onUpdate={(geo) => geo.translate(0, 0.14, 0)} />
        </mesh>
      ))}
      {[-1, 1].map((side) => (
        <mesh key={side} position={[side * 0.09, 0.56, 0.26]} material={toon('#1b1410', { rough: 0.3, flat: false })}>
          <sphereGeometry args={[0.035, 6, 5]} />
        </mesh>
      ))}
      <mesh position={[0, 0.48, 0.3]} material={toon('#e58aa0', { flat: false })}>
        <sphereGeometry args={[0.03, 6, 5]} />
      </mesh>
      <mesh position={[0, 0.24, -0.3]} material={toon('#ffffff', { flat: false })}>
        <sphereGeometry args={[0.09, 7, 6]} />
      </mesh>
    </group>
  );
}

/** A soft ring on a burrow the picked bunny can leap into. It takes no tap: the burrow under it does. */
function LandingMark({ at }: { at: [number, number, number] }) {
  return (
    <mesh position={[at[0], 0.05, at[2]]} rotation-x={-Math.PI / 2} raycast={noHit} name={PLAY_MARK}>
      <ringGeometry args={[BURROW_R * 0.72, BURROW_R * 1.02, 24]} />
      <meshBasicMaterial color="#fff6c8" transparent opacity={0.9} toneMapped={false} depthWrite={false} fog={false} />
    </mesh>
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

  // The burrow of the bunny that is picked and waits to be told where to leap. Forgotten with every move, undo and restart.
  const [picked, setPicked] = useState<number | null>(null);
  useEffect(() => setPicked(null), [moveCount, resetCount]);
  const leaps = leapsFrom(state.bunnies);
  const targets = picked === null ? [] : leaps.filter((m) => m.from === picked);

  useEffect(() => {
    if (!forward) return;
    sfx.hop();
    const t = setTimeout(() => sfx.poof(), LEAP_MS);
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
    if (fail === 'stuck') sfx.sadTrombone();
  }, [fail]);

  const nope = useRefusal();
  const [shake, setShake] = useState(0);
  const locked = busy || over;
  const refuse = (burrow: number, say: string) => {
    const [x, , z] = burrowPos(burrow);
    sfx.denied();
    setShake((n) => n + 1);
    nope.refuse([x, has(state.bunnies, burrow) ? 0.95 : 0.3, z], say);
  };
  const tap = (burrow: number) => {
    if (locked) return;
    if (has(state.bunnies, burrow)) {
      if (picked === burrow) {
        sfx.deselect();
        return setPicked(null);
      }
      if (!leaps.some((m) => m.from === burrow)) return refuse(burrow, 'No leap from here');
      sfx.select();
      return setPicked(burrow);
    }
    const leap = targets.find((m) => m.to === burrow);
    if (leap) return play(leap);
    refuse(burrow, picked === null ? 'Tap a bunny first' : 'Not in reach');
  };

  const hinted = hint && !locked ? hint : null;
  const mood: NutkinMood = fail ? 'dizzy' : won ? 'happy' : 'idle';

  return (
    <group>
      <Hollow clearing={6.2} earth="#b7c46e" keepClear={LEAF_FREE} />
      {/* The burrows' numbers that the hint names them by. */}
      {/* Every number stands on a solid disc, at all times: on the light grass a soft one read at under 3 to 1. The
          three burrows the hint names ("Leap from burrow 4 over 2 into 1") get a band of Hint's gold round their
          disc: the two that Hint rings, over the rings, and the one it leaps over, which has no ring of its own. */}
      {/* The hint's words keep off every number, the ones they don't name too (`spare`): at the largest text size the
          note at the bottom lay over the two front rows' numbers. */}
      <PlaceLabels labels={BURROW_LABELS} size={BURROW_LABEL_SIZE} rotation={BURROW_LABEL_TILT} solid spare strong={(l) => !!hinted && [hinted.from, hinted.over, hinted.to].some((b) => l.text === String(b + 1))} />
      {/* the burrows: a ring of earth and a dark hole each */}
      {Array.from({ length: BURROWS }, (_, i) => (
        <group key={i} position={burrowPos(i)}>
          <Clickable onClick={() => tap(i)} disabled={locked} hoverScale={1}>
            <mesh position-y={0.02} rotation-x={-Math.PI / 2} material={toon('#a8854f', { rough: 0.95 })} receiveShadow>
              <circleGeometry args={[BURROW_R, 14]} />
            </mesh>
            <mesh position-y={0.03} rotation-x={-Math.PI / 2} material={toon('#4a3524', { rough: 1 })}>
              <circleGeometry args={[BURROW_R * 0.68, 14]} />
            </mesh>
            {/* With a bunny in it, the bunny's own shape takes the tap too. */}
            {has(state.bunnies, i) && (
              <mesh visible={false} position-y={0.4} scale={[0.3, 0.46, 0.32]}>
                <sphereGeometry args={[1, 10, 8]} />
              </mesh>
            )}
            <mesh visible={false} position-y={0.1} raycast={pad}>
              <cylinderGeometry args={[SPACING / 2 - 0.04, SPACING / 2 - 0.04, 0.2, 12]} />
            </mesh>
          </Clickable>
        </group>
      ))}

      {/* The fourteen bunnies, each followed by the burrow it started in: in a burrow, or gone home to its bed. */}
      {Array.from({ length: BURROWS - 1 }, (_, n) => {
        const bunny = n + 1;
        const at = state.who.indexOf(bunny);
        const home = at < 0;
        const to = home ? bedPos(bunny) : burrowPos(at);
        return (
          <Glide key={bunny} to={[to[0], home ? to[1] : 0.03, to[2]]} scale={home ? BED_SCALE : 1} ms={home ? 700 : LEAP_MS} hop={home ? 0.7 : 1.0} delay={home ? HOME_AT_MS : 0} quick={!forward}>
            <Bunny coat={COATS[bunny % COATS.length]} perk={!home && picked === at} droop={home || !!fail} party={won && !home} seed={bunny} />
          </Glide>
        );
      })}
      {/* the straw the beds lie in */}
      <mesh position={[4.17, 0.04, -0.34]} rotation-x={-Math.PI / 2} scale={[1, 2.0, 1]} material={toon('#e3c66b', { rough: 1 })} receiveShadow>
        <circleGeometry args={[1.15, 9]} />
      </mesh>

      {picked !== null && <HintRing position={[burrowPos(picked)[0], 0.06, burrowPos(picked)[2]]} radius={BURROW_R + 0.06} color="#7ee08a" />}
      {targets.map((m) => (
        <LandingMark key={m.to} at={burrowPos(m.to)} />
      ))}
      {hinted && <HintRing position={[burrowPos(hinted.from)[0], 0.07, burrowPos(hinted.from)[2]]} radius={BURROW_R + 0.1} color={HINT_GOLD} />}
      {hinted && <HintRing position={[burrowPos(hinted.to)[0], 0.07, burrowPos(hinted.to)[2]]} radius={BURROW_R * 0.6} color={HINT_GOLD} />}
      <RefusalMark refusal={nope.refusal} />

      <group position={NUTKIN} rotation-y={0.85} scale={1.5}>
        <Nutkin mood={mood} nope={shake} />
      </group>
      {fail === 'stuck' && <ComicWord position={[burrowPos(4)[0], 2.2, 0]} text="Stuck!" size={42} />}
      <Burst trigger={burst} position={[-0.6, 2.4, 0]} />
    </group>
  );
}
