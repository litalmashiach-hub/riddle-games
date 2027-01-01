import { createRoot, extend, type ReconcilerRoot } from '@react-three/fiber';
import { act, createElement as h, createRef, type RefObject } from 'react';
import * as THREE from 'three';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { WaterHandle } from './Pond';

/** The player's Reduce Motion setting, as the water asks for it. */
let reduced = false;
vi.mock('@riddle/fx', async (load) => ({
  ...(await load<typeof import('@riddle/fx')>()),
  reducedMotion: () => reduced,
  ambientDt: (dt: number) => (reduced ? 0 : dt),
}));
const { LagoonWater } = await import('./Pond');

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
extend(THREE as unknown as Parameters<typeof extend>[0]);

/**
 * The water of levels 15 and 24 moves, and a fall makes a ring on it.
 *
 * Both hang on the clock of the material that is drawn. The water used to count time up in the object that it hands
 * to the 3D layer, which copies it: the picture's clock stayed at 0, the water stood still and no ring was ever drawn.
 * So everything here is read from the material in the scene, as the renderer reads it.
 *
 * The scene is built with React and three.js as in the game, with no 3D context: nothing is drawn.
 */
const renderer = {
  domElement: Object.assign(new EventTarget(), { style: {} }),
  render: () => {},
  setSize: () => {},
  setPixelRatio: () => {},
  getPixelRatio: () => 1,
  setAnimationLoop: () => {},
  dispose: () => {},
  xr: { enabled: false, isPresenting: false, addEventListener: () => {}, removeEventListener: () => {}, setAnimationLoop: () => {} },
  shadowMap: { enabled: false, type: THREE.PCFShadowMap },
};

let root: ReconcilerRoot<HTMLCanvasElement>;
let water: RefObject<WaterHandle | null>;
let store: ReturnType<ReconcilerRoot<HTMLCanvasElement>['render']>;
let now: number;

/** Lets `seconds` pass and draws one frame. */
const frame = (seconds: number) => store.getState().advance((now += seconds));

/** The clock and the ring of the material in the scene. */
const drawn = () => {
  let u: THREE.ShaderMaterial['uniforms'] | undefined;
  store.getState().scene.traverse((o) => {
    u ??= ((o as THREE.Mesh).material as THREE.ShaderMaterial | undefined)?.uniforms;
  });
  const [x, z, start, strength] = (u!.uSplash.value as THREE.Vector4).toArray();
  const time = u!.uTime.value as number;
  return { time, ring: { x, z, age: time - start, strength } };
};

beforeEach(async () => {
  reduced = false;
  now = 0;
  water = createRef<WaterHandle>();
  root = createRoot(Object.assign(new EventTarget(), { style: {}, width: 300, height: 150 }) as unknown as HTMLCanvasElement);
  await root.configure({ gl: renderer as unknown as THREE.WebGLRenderer, dpr: 1, size: { width: 300, height: 150, top: 0, left: 0 }, frameloop: 'never' });
  await act(async () => {
    store = root.render(h(LagoonWater, { ref: water }));
  });
  frame(0.01);
});

afterEach(async () => {
  await act(async () => root.unmount());
});

describe('the water of levels 15 and 24', () => {
  it('moves: the clock of the drawn material runs with the frames', () => {
    const before = drawn().time;
    for (let i = 0; i < 60; i++) frame(1 / 30);
    expect(drawn().time - before).toBeCloseTo(2, 3);
  });

  it('shows no ring until something falls in, then one at that place that grows older', () => {
    expect(drawn().ring.strength).toBe(0);
    for (let i = 0; i < 30; i++) frame(1 / 30);
    water.current!.splash(-2.1, 3.15);
    expect(drawn().ring).toEqual({ x: -2.1, z: 3.15, age: 0, strength: 1 });
    for (let i = 0; i < 30; i++) frame(1 / 30);
    expect(drawn().ring.age).toBeCloseTo(1, 3);
  });

  it('loses the ring at once when it is calmed (undo, restart), and takes a new one', () => {
    water.current!.splash(1, 2);
    frame(1 / 30);
    water.current!.calm();
    expect(drawn().ring.strength).toBe(0);
    water.current!.splash(1, 2);
    expect(drawn().ring).toMatchObject({ age: 0, strength: 1 });
  });

  it('goes on from where it stood after an hour in the background', () => {
    const before = drawn().time;
    frame(3600);
    expect(drawn().time - before).toBeGreaterThan(0);
    expect(drawn().time - before).toBeLessThan(0.11);
  });

  it('stands still with Reduce Motion on, and a fall makes no ring', () => {
    reduced = true;
    const before = drawn().time;
    water.current!.splash(1, 2);
    for (let i = 0; i < 30; i++) frame(1 / 30);
    expect(drawn().time).toBe(before);
    expect(drawn().ring.strength).toBe(0);
  });

  it('drops a ring that is spreading when Reduce Motion is switched on', () => {
    water.current!.splash(1, 2);
    frame(1 / 30);
    reduced = true;
    frame(1 / 30);
    expect(drawn().ring.strength).toBe(0);
  });
});
