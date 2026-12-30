import { Sparkles as DreiSparkles } from '@react-three/drei';
import { useFrame } from '@react-three/fiber';
import { useLayoutEffect, useRef, type ComponentProps } from 'react';
import * as THREE from 'three';

/*
 * drei's Sparkles, made safe to hold still.
 *
 * drei's sparkle shader makes each dot brighter towards its middle with `0.05 / distanceToCenter`. A pixel
 * whose centre falls exactly on a dot's middle divides by zero: its alpha is infinite, and blending turns it
 * into NaN. The bloom of PostFX then smears that one pixel over the whole picture, and the frame comes out
 * empty: the player sees only the page's sky colour behind a see-through canvas.
 *
 * While the dots drift, such a frame is one flash. With Reduce Motion on, the scene's clock is held and the
 * dots stand still, so a dot that lands on a pixel centre blanks the scene for as long as nothing moves
 * (levels 1 to 3 and 22 were seen blank at rest in the play-through tests' software renderer). Every level
 * takes its sparkles from here, never from drei itself: Sparkles.test.ts checks that.
 *
 * The cure keeps the look: the distance is never below a thousandth of the dot, so the middle pixel is very
 * bright, as it was, but finite.
 */

const DIVIDE = '0.05 / distanceToCenter';

/** drei's sparkle fragment shader with its division by zero taken out. Unchanged if the line is not there. */
export function guardSparkleShader(fragmentShader: string): string {
  return fragmentShader.replace(DIVIDE, '0.05 / max(distanceToCenter, 0.001)');
}

/** Guards every sparkle material under `root` that is not guarded yet. Returns how many it guarded. */
export function guardSparklesWithin(root: THREE.Object3D | null): number {
  let fresh = 0;
  root?.traverse((object) => {
    const materials = (object as THREE.Points).material;
    for (const material of Array.isArray(materials) ? materials : materials ? [materials] : []) {
      const shader = material as THREE.ShaderMaterial;
      if (!shader.fragmentShader || shader.userData.guarded) continue;
      shader.fragmentShader = guardSparkleShader(shader.fragmentShader);
      shader.userData.guarded = true;
      shader.needsUpdate = true;
      fresh++;
    }
  });
  return fresh;
}

type Props = Omit<ComponentProps<typeof DreiSparkles>, 'ref'>;

export function Sparkles(props: Props) {
  /*
   * The guard looks for the sparkle material under a group of its own, never through drei's ref. drei
   * builds new points, with a new material, whenever the count or the scale changes (the HD/SD button
   * changes the count), but it hands out its points with useImperativeHandle and no dependencies, so its
   * ref keeps pointing at the first points. The group always holds the points of now.
   *
   * It looks twice: after every render of this component, when new points have just been made, and before
   * every frame is drawn, so that no material, however it came to be, reaches the graphics card unguarded.
   * A material is compiled at its first draw, which comes after the frame's useFrame callbacks.
   */
  const group = useRef<THREE.Group>(null);
  const held = useRef<SparkleLists>(new Map());
  const lists = steadyLists(held.current, props, props.count ?? 100);
  useLayoutEffect(() => {
    guardSparklesWithin(group.current);
    uploadChanged(held.current, group.current);
  });
  useFrame(() => {
    guardSparklesWithin(group.current);
  });
  return (
    <group ref={group}>
      <DreiSparkles {...props} {...lists} />
    </group>
  );
}

/*
 * The dots' numbers, kept in the same lists for as long as there are as many dots.
 *
 * drei keeps a list of numbers for each of a dot's size, opacity, speed, wobble ("noise") and colour, one entry
 * or three per dot, and makes a new list when the value it was given changes: a level that lets its sparkles
 * dance faster at the win, say. For a colour given by name it makes a new list each time it is drawn again.
 * The 3D layer then makes a new buffer on the graphics card for the new list. three.js frees a buffer with its
 * geometry, but only the buffers the geometry has at that moment, so every earlier one stayed for as long as
 * the 3D context lived. Every level's context is the same one now (docs/one-3d-context.md), so they would add
 * up over a sitting.
 *
 * So drei is handed lists that stay: one per kind for a given number of dots. When a value changes, the list's
 * numbers are changed in place and its buffer is sent again. A list the level hands in itself is passed on as
 * it is. With another number of dots drei builds new points, and the old ones go with their geometry.
 */

const KINDS = ['size', 'opacity', 'speed', 'noise', 'color'] as const;
type Kind = (typeof KINDS)[number];
/** One dot's numbers in a list; "random" where drei gives each dot a number of its own (a size, when none is asked for). */
type PerDot = number[] | 'random';
export type SparkleLists = Map<Kind, { list: Float32Array; of: string; changed: boolean }>;

const isList = (v: unknown): v is Float32Array => v instanceof Float32Array;

/** What drei would put in each list for one dot, from the props as drei reads them. A list handed in comes back as it is. */
export function sparkleDot({ size, opacity = 1, speed = 1, noise = 1, color }: Pick<Props, Kind>): Record<Kind, PerDot | Float32Array> {
  const c = isList(color) ? color : new THREE.Color(color ?? 0xffffff);
  return {
    size: isList(size) ? size : size === undefined ? 'random' : [size],
    opacity: isList(opacity) ? opacity : [opacity],
    speed: isList(speed) ? speed : [speed],
    noise: isList(noise) ? noise : typeof noise === 'number' ? [noise, noise, noise] : Array.isArray(noise) ? [...noise] : noise.toArray(),
    color: isList(c) ? c : [c.r, c.g, c.b],
  };
}

function fill(list: Float32Array, per: PerDot): Float32Array {
  for (let i = 0; i < list.length; i++) list[i] = per === 'random' ? Math.random() : per[i % per.length];
  return list;
}

/**
 * The five lists to hand to drei for `count` dots. `held` keeps them between drawings: a list is made new only
 * for another number of dots; for another value it is filled again in place and marked as changed.
 */
export function steadyLists(held: SparkleLists, props: Pick<Props, Kind>, count: number): Record<Kind, Float32Array> {
  const dot = sparkleDot(props);
  const out = {} as Record<Kind, Float32Array>;
  for (const kind of KINDS) {
    const per = dot[kind];
    if (isList(per)) {
      held.delete(kind);
      out[kind] = per;
      continue;
    }
    const length = count * (per === 'random' ? 1 : per.length);
    const of = per === 'random' ? per : per.join();
    let h = held.get(kind);
    if (!h || h.list.length !== length) {
      h = { list: fill(new Float32Array(length), per), of, changed: false };
      held.set(kind, h);
    } else if (h.of !== of) {
      fill(h.list, per);
      h.of = of;
      h.changed = true;
    }
    out[kind] = h.list;
  }
  return out;
}

/** Has every changed list sent to the graphics card again, in the buffer it already has. */
export function uploadChanged(held: SparkleLists, root: THREE.Object3D | null) {
  const changed = new Set<unknown>();
  for (const h of held.values()) {
    if (h.changed) changed.add(h.list);
    h.changed = false;
  }
  if (!changed.size) return;
  root?.traverse((object) => {
    const attributes = (object as THREE.Points).geometry?.attributes;
    for (const attribute of Object.values(attributes ?? {})) if (changed.has(attribute.array)) attribute.needsUpdate = true;
  });
}
