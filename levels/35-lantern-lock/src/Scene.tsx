import { useFrame } from '@react-three/fiber';
import type { SceneProps } from '@riddle/engine';
import { Burst, Clickable, reducedMotion, sfx, tapPadRaycast } from '@riddle/fx';
import { HintRing, RefusalMark, toon, useRefusal } from '@riddle/props';
import { Hollow, Nutkin } from '@riddle/level-31-last-acorn/hollow';
import { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { BEAM_Y, LANTERN_Y, NUTKIN, PULL_FREE, PULL_HELD, SPACING, lanternPos } from './layout';
import { LANTERNS, canSwitch, whyNot, type Move, type State } from './rules';

/** Invisible tap padding (see tapPadRaycast in @riddle/fx): it lies behind every lantern's own shape. */
const pad = tapPadRaycast();

export const MOVE_MS = 380;
const GLASS_DARK = new THREE.Color('#7f909e');
const GLASS_LIT = new THREE.Color('#ffd76a');

/**
 * One lantern on its chain. Its glass eases between dark and glowing; its pull hangs low while the wiring lets
 * it be switched and is drawn up short while it doesn't; `rattle` counts up to swing it once (a refused tap).
 */
function Lantern({ lit, free, rattle, party }: { lit: boolean; free: boolean; rattle: number; party: boolean }) {
  const swing = useRef<THREE.Group>(null);
  const pull = useRef<THREE.Group>(null);
  const bead = useRef<THREE.Mesh>(null);
  const glass = useRef<THREE.MeshStandardMaterial>(null);
  const glow = useRef(lit ? 1 : 0);
  const rattleAt = useRef(-1e9);
  useEffect(() => {
    if (rattle) rattleAt.current = performance.now();
  }, [rattle]);
  useFrame(({ clock }, dt) => {
    const k = 1 - Math.exp(-12 * dt);
    glow.current += ((lit ? 1 : 0) - glow.current) * k;
    const m = glass.current;
    if (m) {
      m.color.copy(GLASS_DARK).lerp(GLASS_LIT, glow.current);
      m.emissive.copy(GLASS_LIT);
      m.emissiveIntensity = glow.current * (0.85 + (party ? Math.sin(clock.elapsedTime * 8) * 0.25 : 0));
    }
    if (pull.current) {
      pull.current.scale.y += ((free ? PULL_FREE : PULL_HELD) / PULL_FREE - pull.current.scale.y) * k;
      // The bead hangs at the end of the cord, however long it is at this moment.
      if (bead.current) bead.current.position.y = -0.44 - pull.current.scale.y * PULL_FREE - 0.1;
    }
    if (swing.current) {
      const r = (performance.now() - rattleAt.current) / 1000;
      swing.current.rotation.z = r < 0.6 && !reducedMotion() ? Math.sin(r * 26) * 0.16 * (1 - r / 0.6) : 0;
    }
  });
  const iron = toon('#3a3340', { rough: 0.6, metal: 0.4 });
  return (
    // Hung from the beam: it swings about the point where its chain is fixed.
    <group position-y={BEAM_Y - LANTERN_Y}>
      <group ref={swing}>
        <group position-y={-(BEAM_Y - LANTERN_Y)}>
          <mesh position-y={(BEAM_Y - LANTERN_Y) / 2 + 0.2} material={iron}>
            <cylinderGeometry args={[0.025, 0.025, BEAM_Y - LANTERN_Y - 0.4, 5]} />
          </mesh>
          <mesh position-y={0.5} material={iron} castShadow>
            <coneGeometry args={[0.52, 0.3, 6]} />
          </mesh>
          <mesh castShadow>
            <cylinderGeometry args={[0.38, 0.33, 0.72, 6]} />
            <meshStandardMaterial ref={glass} flatShading roughness={0.4} color={lit ? GLASS_LIT : GLASS_DARK} emissive={GLASS_LIT} emissiveIntensity={lit ? 0.85 : 0} toneMapped={false} />
          </mesh>
          <mesh position-y={-0.4} material={iron} castShadow>
            <cylinderGeometry args={[0.41, 0.41, 0.09, 6]} />
          </mesh>
          {/* the pull: a cord and a wooden bead */}
          <group ref={pull} position-y={-0.44} scale={[1, (free ? PULL_FREE : PULL_HELD) / PULL_FREE, 1]}>
            <mesh position-y={-PULL_FREE / 2} material={toon('#f3e7cc')}>
              <cylinderGeometry args={[0.035, 0.035, PULL_FREE, 5]} />
            </mesh>
          </group>
          <mesh ref={bead} position-y={-0.44 - (free ? PULL_FREE : PULL_HELD) - 0.1} material={toon(free ? '#f6c544' : '#6f6257', free ? { emissive: '#f6c544', emissiveIntensity: 0.35 } : {})} castShadow>
            <sphereGeometry args={[0.15, 8, 6]} />
          </mesh>
        </group>
      </group>
    </group>
  );
}

/** The hollow's gate: two posts and a beam, with a low fence running off either side. */
function Gate() {
  const wood = toon('#7a5230', { rough: 0.95 });
  const half = ((LANTERNS - 1) / 2) * SPACING + 1.05;
  return (
    <group>
      {[-1, 1].map((side) => (
        <group key={side}>
          <mesh position={[side * half, BEAM_Y / 2, 0]} material={wood} castShadow>
            <boxGeometry args={[0.32, BEAM_Y, 0.32]} />
          </mesh>
          <mesh position={[side * (half + 2.2), 0.55, 0]} material={wood} castShadow>
            <boxGeometry args={[4.1, 0.12, 0.1]} />
          </mesh>
          <mesh position={[side * (half + 2.2), 0.25, 0]} material={wood} castShadow>
            <boxGeometry args={[4.1, 0.12, 0.1]} />
          </mesh>
        </group>
      ))}
      <mesh position-y={BEAM_Y + 0.12} material={wood} castShadow>
        <boxGeometry args={[half * 2 + 0.9, 0.3, 0.38]} />
      </mesh>
      <mesh position-y={BEAM_Y + 0.4} material={toon('#9a6a3e', { rough: 0.95 })} castShadow>
        <boxGeometry args={[half * 2 + 1.5, 0.14, 0.7]} />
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
  const won = status.kind === 'won' && !busy;

  useEffect(() => {
    if (forward) sfx.click();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [moveCount, resetCount]);
  const [burst, setBurst] = useState(0);
  useEffect(() => {
    if (!won) return;
    setBurst((b) => b + 1);
    sfx.boing();
  }, [won]);

  const nope = useRefusal();
  const [rattle, setRattle] = useState<{ i: number; n: number }>({ i: -1, n: 0 });
  const locked = busy || status.kind !== 'playing';
  const tap = (i: number) => {
    if (locked) return;
    if (canSwitch(state.lit, i)) return play({ i });
    sfx.denied();
    setRattle((r) => ({ i, n: r.n + 1 }));
    const [x, y, z] = lanternPos(i);
    nope.refuse([x, y + 0.75, z], whyNot(state.lit, i));
  };
  const hinted = hint && !locked ? hint : null;

  return (
    <group>
      <Hollow clearing={6.2} />
      <Gate />
      {state.lit.map((lit, i) => (
        <group key={i} position={lanternPos(i)}>
          <Clickable onClick={() => tap(i)} disabled={locked} hoverScale={1}>
            <Lantern lit={lit} free={canSwitch(state.lit, i)} rattle={rattle.i === i ? rattle.n : 0} party={won} />
            <mesh visible={false} position-y={-0.3} raycast={pad}>
              <boxGeometry args={[SPACING - 0.1, 2.1, 0.9]} />
            </mesh>
          </Clickable>
        </group>
      ))}
      {/* Hint: a ring round the lantern to switch, upright, facing the player (the ground under it is far from it on the screen). */}
      {hinted && (
        <group position={[lanternPos(hinted.i)[0], LANTERN_Y, 0.45]} rotation-x={Math.PI / 2}>
          <HintRing position={[0, 0, 0]} radius={0.52} />
        </group>
      )}
      <RefusalMark refusal={nope.refusal} />

      <group position={NUTKIN} rotation-y={-0.75} scale={1.5}>
        <Nutkin mood={won ? 'happy' : 'idle'} nope={rattle.n} />
      </group>
      <Burst trigger={burst} position={[0, 3, 0.5]} />
    </group>
  );
}
