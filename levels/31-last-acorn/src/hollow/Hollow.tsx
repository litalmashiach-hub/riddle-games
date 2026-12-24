import { seeded } from '@riddle/fx';
import { toon } from '@riddle/props';
import { useLayoutEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';

const CROWNS = ['#e8862e', '#d9482b', '#f2b33d', '#c9672a', '#e9a13b', '#b8432f'];
const LEAVES = ['#e8862e', '#d9482b', '#f2c14e', '#a8552a'];

/** Trees round the clearing: a trunk and a crown each, in two draw calls. None stands between the camera and the puzzle. */
function Trees({ clearing }: { clearing: number }) {
  const trunks = useRef<THREE.InstancedMesh>(null);
  const crowns = useRef<THREE.InstancedMesh>(null);
  const trees = useMemo(() => {
    const rnd = seeded(3131);
    const out: { x: number; z: number; s: number; color: THREE.Color }[] = [];
    for (let i = 0; i < 26; i++) {
      // A horseshoe behind and beside the clearing, open towards the camera.
      const a = Math.PI * (0.02 + (0.96 * i) / 25) + (rnd() - 0.5) * 0.08;
      const r = clearing + 2.4 + rnd() * 7;
      out.push({ x: Math.cos(a) * r * 1.25, z: -Math.sin(a) * r, s: 1.1 + rnd() * 0.9, color: new THREE.Color(CROWNS[i % CROWNS.length]) });
    }
    return out;
  }, [clearing]);
  useLayoutEffect(() => {
    const o = new THREE.Object3D();
    trees.forEach((t, i) => {
      o.position.set(t.x, t.s, t.z);
      o.scale.set(t.s, t.s, t.s);
      o.rotation.set(0, i, 0);
      o.updateMatrix();
      trunks.current!.setMatrixAt(i, o.matrix);
      o.position.y = t.s * 2.6;
      o.scale.set(t.s * 1.5, t.s * 1.25, t.s * 1.4);
      o.updateMatrix();
      crowns.current!.setMatrixAt(i, o.matrix);
      crowns.current!.setColorAt(i, t.color);
    });
    trunks.current!.instanceMatrix.needsUpdate = true;
    crowns.current!.instanceMatrix.needsUpdate = true;
    if (crowns.current!.instanceColor) crowns.current!.instanceColor.needsUpdate = true;
  }, [trees]);
  return (
    <group>
      <instancedMesh ref={trunks} args={[undefined, undefined, trees.length]} material={toon('#5d4030')} castShadow>
        <cylinderGeometry args={[0.16, 0.3, 2, 6]} />
      </instancedMesh>
      <instancedMesh ref={crowns} args={[undefined, undefined, trees.length]} castShadow>
        <icosahedronGeometry args={[1, 1]} />
        <meshStandardMaterial flatShading roughness={0.85} />
      </instancedMesh>
    </group>
  );
}

/** A round patch of ground that no fallen leaf may lie on, such as the spot where a place's number is painted. */
export interface ClearSpot {
  x: number;
  z: number;
  r: number;
}

const NO_SPOTS: readonly ClearSpot[] = [];

/** A fallen leaf: where it lies, its size (it reaches `s` * 1.6 from its middle at most), its turn and colour. */
export interface FallenLeaf {
  x: number;
  z: number;
  s: number;
  r: number;
  color: THREE.Color;
}

/** Where the fallen leaves and the pumpkins lie round a clearing `clearing` wide, always the same. No leaf lies on a spot of `keepClear`. */
export function litter(clearing: number, keepClear: readonly ClearSpot[] = NO_SPOTS) {
  const rnd = seeded(77);
  const spot = (min: number, max: number) => {
    const a = rnd() * Math.PI * 2;
    const r = min + rnd() * (max - min);
    return { x: Math.cos(a) * r * 1.2, z: Math.sin(a) * r * 0.8 - 1 };
  };
  const clear = (l: { x: number; z: number }) => keepClear.every((k) => Math.hypot(l.x - k.x, l.z - k.z) >= k.r);
  const leaves: FallenLeaf[] = Array.from({ length: 70 }, (_, i) => ({ ...spot(clearing * 0.75, clearing + 9), s: 0.12 + rnd() * 0.12, r: rnd() * 6, color: new THREE.Color(LEAVES[i % LEAVES.length]) }));
  const pumpkins = Array.from({ length: 9 }, () => ({ ...spot(clearing + 0.8, clearing + 7), s: 0.3 + rnd() * 0.3, r: rnd() * 6 })).filter((p) => p.z < 2.5);
  return { leaves: leaves.filter(clear), pumpkins };
}

/** Fallen leaves and a few pumpkins outside the clearing: two draw calls. No leaf lies on a spot of `keepClear`. */
function Litter({ clearing, keepClear = NO_SPOTS }: { clearing: number; keepClear?: readonly ClearSpot[] }) {
  const leaves = useRef<THREE.InstancedMesh>(null);
  const pumpkins = useRef<THREE.InstancedMesh>(null);
  const items = useMemo(() => litter(clearing, keepClear), [clearing, keepClear]);
  useLayoutEffect(() => {
    const o = new THREE.Object3D();
    items.leaves.forEach((l, i) => {
      o.position.set(l.x, 0.03, l.z);
      o.rotation.set(-Math.PI / 2, 0, l.r);
      o.scale.set(l.s, l.s * 1.6, 1);
      o.updateMatrix();
      leaves.current!.setMatrixAt(i, o.matrix);
      leaves.current!.setColorAt(i, l.color);
    });
    items.pumpkins.forEach((p, i) => {
      o.position.set(p.x, p.s * 0.7, p.z);
      o.rotation.set(0, p.r, 0);
      o.scale.set(p.s, p.s * 0.75, p.s);
      o.updateMatrix();
      pumpkins.current!.setMatrixAt(i, o.matrix);
    });
    leaves.current!.instanceMatrix.needsUpdate = true;
    pumpkins.current!.instanceMatrix.needsUpdate = true;
    if (leaves.current!.instanceColor) leaves.current!.instanceColor.needsUpdate = true;
  }, [items]);
  return (
    <group>
      <instancedMesh ref={leaves} args={[undefined, undefined, items.leaves.length]}>
        <circleGeometry args={[1, 5]} />
        <meshStandardMaterial flatShading roughness={0.9} />
      </instancedMesh>
      <instancedMesh ref={pumpkins} args={[undefined, undefined, items.pumpkins.length]} material={toon('#e07a22')} castShadow>
        <icosahedronGeometry args={[1, 1]} />
      </instancedMesh>
    </group>
  );
}

/**
 * The clearing in Harvest Hollow that every level of the world stands in: mown grass, a patch of trodden earth
 * `clearing` wide in the middle (the puzzle goes on it, at y = 0), autumn trees behind and beside it, leaves and
 * pumpkins about. Light, sky and haze come from the world's stage. Six draw calls.
 */
export function Hollow({ clearing = 6, earth = '#c9a86a', keepClear }: { clearing?: number; earth?: string; keepClear?: readonly ClearSpot[] }) {
  return (
    <group>
      <mesh rotation-x={-Math.PI / 2} position-y={-0.02} material={toon('#93a04a', { rough: 0.95 })} receiveShadow>
        <circleGeometry args={[70, 40]} />
      </mesh>
      <mesh rotation-x={-Math.PI / 2} position-y={0} scale={[1.25, 0.8, 1]} material={toon(earth, { rough: 0.95 })} receiveShadow>
        <circleGeometry args={[clearing, 28]} />
      </mesh>
      <Trees clearing={clearing} />
      <Litter clearing={clearing} keepClear={keepClear} />
    </group>
  );
}
