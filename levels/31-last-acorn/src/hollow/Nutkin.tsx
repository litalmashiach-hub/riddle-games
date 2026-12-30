import { useFrame } from '@react-three/fiber';
import { reducedMotion } from '@riddle/fx';
import { toon } from '@riddle/props';
import { useEffect, useRef } from 'react';
import * as THREE from 'three';

export type NutkinMood = 'idle' | 'happy' | 'cheeky' | 'asleep' | 'dizzy';

const FUR = '#c9703a';
const DARK = '#9a4f27';
const CREAM = '#f6e3c4';

/** His idle nod, about x (radians): he leans this far forward and back. */
export const NUTKIN_NOD = 0.02;
/** The shake of his head at a move he refuses (`nope`), about y: its first swing, which then dies away. */
export const NUTKIN_NOPE = 0.4;
/** His tail's tilt back, about x, and how far it sways either side of that. */
export const NUTKIN_TAIL = { tilt: -0.25, sway: 0.08 };

/**
 * The furthest each of his moving parts turns, about x and y, while he idles and shakes his head at a refused move:
 * his body (the nod and the shake) and his tail (its sway). Each part carries its own as `userData.reach`, so that a
 * check can turn him to its ends and find all he reaches (e2e/tests/hint-off-board.spec.ts, level 33's box round him).
 * The shake's swing dies away as it turns (`nope`, below): its widest turn is 0.352 of `NUTKIN_NOPE`'s 0.4, and the
 * body eases after it, so the shake never turns him further than that.
 */
const BODY_REACH = { x: [-NUTKIN_NOD, NUTKIN_NOD], y: [-0.352, 0.352] };
const TAIL_REACH = { x: [NUTKIN_TAIL.tilt - NUTKIN_TAIL.sway, NUTKIN_TAIL.tilt + NUTKIN_TAIL.sway] };

/**
 * Nutkin the squirrel, who watches every level of Harvest Hollow. He faces +z; stands about 1.3 tall.
 * `bounce` counts up to make him hop once (his turn, a move he likes); `nope` to make him shake his head.
 * Moods: `happy` dances, `cheeky` puffs his cheeks out and wiggles, `asleep` curls up with shut eyes, `dizzy` sways.
 * With Reduce Motion on he holds each pose still.
 */
export function Nutkin({ mood = 'idle', bounce = 0, nope = 0 }: { mood?: NutkinMood; bounce?: number; nope?: number }) {
  const body = useRef<THREE.Group>(null);
  const tail = useRef<THREE.Group>(null);
  const cheeks = useRef<(THREE.Mesh | null)[]>([]);
  const lids = useRef<(THREE.Mesh | null)[]>([]);
  const bounceAt = useRef(-1e9);
  const nopeAt = useRef(-1e9);
  useEffect(() => {
    if (bounce) bounceAt.current = performance.now();
  }, [bounce]);
  useEffect(() => {
    if (nope) nopeAt.current = performance.now();
  }, [nope]);

  useFrame(({ clock }, dt) => {
    const b = body.current;
    if (!b) return;
    const t = clock.elapsedTime;
    const now = performance.now();
    const still = reducedMotion();
    let y = 0;
    let ry = 0;
    let rz = 0;
    let rx = 0;
    if (mood === 'happy') {
      y = still ? 0 : Math.abs(Math.sin(t * 6)) * 0.3;
      ry = Math.sin(t * 6) * 0.4;
    } else if (mood === 'cheeky') {
      rz = Math.sin(t * 9) * 0.08;
    } else if (mood === 'asleep') {
      rz = 1.25;
      y = 0.12;
    } else if (mood === 'dizzy') {
      rz = Math.sin(t * 4) * 0.14;
      ry = Math.sin(t * 2.3) * 0.25;
    }
    const s = (now - bounceAt.current) / 1000;
    if (s < 0.5 && !still) y += Math.sin((s / 0.5) * Math.PI) * 0.3;
    const n = (now - nopeAt.current) / 1000;
    if (n < 0.45 && !still) ry += Math.sin(n * 28) * NUTKIN_NOPE * (1 - n / 0.45);
    if (mood === 'idle') rx = Math.sin(t * 2) * NUTKIN_NOD;
    const k = 1 - Math.exp(-10 * dt);
    b.position.y += (y - b.position.y) * k;
    b.rotation.x += (rx - b.rotation.x) * k;
    b.rotation.y += (ry - b.rotation.y) * k;
    b.rotation.z += (rz - b.rotation.z) * k;
    if (tail.current) tail.current.rotation.x = NUTKIN_TAIL.tilt + Math.sin(t * 2.4) * NUTKIN_TAIL.sway;
    const puff = mood === 'cheeky' ? 1.9 : 1;
    cheeks.current.forEach((c) => c && c.scale.setScalar(c.scale.x + (puff - c.scale.x) * k));
    const shut = mood === 'asleep' ? 1 : 0.05;
    lids.current.forEach((l) => l && (l.scale.y += (shut - l.scale.y) * k));
  });

  const fur = toon(FUR);
  const dark = toon(DARK);
  const cream = toon(CREAM, { flat: false });
  const black = toon('#1b1410', { rough: 0.2, flat: false });
  return (
    <group ref={body} userData={{ reach: BODY_REACH }}>
      {/* body and belly */}
      <mesh position-y={0.42} scale={[0.34, 0.44, 0.32]} material={fur} castShadow>
        <icosahedronGeometry args={[1, 1]} />
      </mesh>
      <mesh position={[0, 0.38, 0.2]} scale={[0.22, 0.3, 0.16]} material={cream}>
        <sphereGeometry args={[1, 10, 8]} />
      </mesh>
      {/* head */}
      <mesh position={[0, 0.98, 0.05]} scale={[0.3, 0.27, 0.28]} material={fur} castShadow>
        <icosahedronGeometry args={[1, 1]} />
      </mesh>
      <mesh position={[0, 0.9, 0.28]} material={toon('#3a2418', { flat: false })}>
        <sphereGeometry args={[0.045, 6, 5]} />
      </mesh>
      {[-1, 1].map((side, i) => (
        <group key={side}>
          <mesh position={[side * 0.17, 1.26, 0]} rotation-z={-side * 0.25} material={fur} castShadow>
            <coneGeometry args={[0.07, 0.2, 5]} />
          </mesh>
          <mesh position={[side * 0.13, 1.03, 0.27]} material={black}>
            <sphereGeometry args={[0.05, 7, 6]} />
          </mesh>
          {/* an eyelid: all but flat while he is awake, closed over the eye when he sleeps */}
          <mesh ref={(m) => void (lids.current[i] = m)} position={[side * 0.13, 1.05, 0.285]} scale={[1, 0.05, 1]} material={dark}>
            <sphereGeometry args={[0.058, 7, 6]} />
          </mesh>
          <mesh ref={(m) => void (cheeks.current[i] = m)} position={[side * 0.2, 0.9, 0.17]} material={cream}>
            <sphereGeometry args={[0.1, 8, 6]} />
          </mesh>
          {/* arm and foot */}
          <mesh position={[side * 0.26, 0.52, 0.2]} rotation-x={-0.9} material={dark}>
            <capsuleGeometry args={[0.055, 0.2, 2, 6]} />
          </mesh>
          <mesh position={[side * 0.2, 0.06, 0.2]} scale={[1, 0.5, 1.5]} material={dark} castShadow>
            <sphereGeometry args={[0.11, 7, 5]} />
          </mesh>
        </group>
      ))}
      {/* the tail: a tall curl behind him */}
      <group ref={tail} position={[0, 0.2, -0.3]} userData={{ reach: TAIL_REACH }}>
        <mesh position={[0, 0.45, -0.12]} scale={[0.2, 0.5, 0.22]} material={dark} castShadow>
          <icosahedronGeometry args={[1, 1]} />
        </mesh>
        <mesh position={[0, 1.0, -0.02]} scale={[0.24, 0.26, 0.26]} material={fur} castShadow>
          <icosahedronGeometry args={[1, 1]} />
        </mesh>
      </group>
    </group>
  );
}
