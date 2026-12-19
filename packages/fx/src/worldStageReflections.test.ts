import type { WorldId } from '@riddle/engine';
import { createRoot, extend, type ReconcilerRoot } from '@react-three/fiber';
import { act, createElement as h, useState } from 'react';
import * as THREE from 'three';
import { afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from 'vitest';
import { useSettings } from './settings';

// The effects need a real 3D context, and play no part in the reflections.
vi.mock('./PostFX', () => ({ PostFX: () => null }));
const { WorldStage } = await import('./WorldStage');

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
// A root made with `createRoot` knows only what it is told of three.js (the game's <Canvas> tells it all).
extend(THREE as unknown as Parameters<typeof extend>[0]);

/**
 * The world's soft reflections are drawn once per level (WorldStage.tsx), not again at each move.
 *
 * Each drawing is one `CubeCamera.update`: the lamps drawn into the six faces of the reflections' picture, after
 * which three.js makes its blurred copy anew. The play screen renders `WorldStage` at the start and the end of
 * every move; before, each of those renders drew them again (about 0.9 s a time on a machine with no graphics
 * chip). They must still be drawn again when what they show changes: the picture's size (SD and HD), the world,
 * and a 3D context handed back, which had lost the picture.
 *
 * The scene is built here with React and three.js as in the game, with no 3D context: the drawing itself is
 * stubbed and counted, with what it drew.
 */

interface Drawing {
  /** The colours of the lamps it drew, as `#rrggbb` (a lamp's colour times its brightness). */
  lamps: string[];
  /** The size of the picture it drew into. */
  size: number;
}

/** Just enough of a renderer for the 3D layer to build a scene with, and for a cube camera to draw with. */
function stubRenderer() {
  let target: THREE.RenderTarget | null = null;
  return {
    domElement: Object.assign(new EventTarget(), { style: {} }),
    render: () => {},
    setSize: () => {},
    setPixelRatio: () => {},
    getPixelRatio: () => 1,
    getRenderTarget: () => target,
    setRenderTarget: (t: THREE.RenderTarget | null) => {
      target = t;
    },
    getActiveCubeFace: () => 0,
    getActiveMipmapLevel: () => 0,
    setAnimationLoop: () => {},
    dispose: () => {},
    xr: { enabled: false, isPresenting: false, addEventListener: () => {}, removeEventListener: () => {}, setAnimationLoop: () => {} },
    shadowMap: { enabled: false, type: THREE.PCFShadowMap },
    info: { reset: () => {} },
    outputColorSpace: THREE.SRGBColorSpace,
    toneMapping: THREE.NoToneMapping,
  };
}

let drawings: Drawing[];
let update: MockInstance;
let root: ReconcilerRoot<HTMLCanvasElement>;
let gl: ReturnType<typeof stubRenderer>;
/** Renders the stage again with the same props, as the play screen does at a move's start and end. */
let rerender: () => void;
/** Shows another world, in the same stage. */
let showWorld: (world: WorldId) => void;

function Play({ first }: { first: WorldId }) {
  const [moves, setMoves] = useState(0);
  const [world, setWorld] = useState(first);
  rerender = () => setMoves((n) => n + 1);
  showWorld = setWorld;
  return h(WorldStage, { world, children: h('group', { name: `level after ${moves} renders` }) });
}

/** Opens a level of `world`; `again` opens another in its place. */
async function open(world: WorldId, again = 0) {
  await act(async () => {
    root.render(h(Play, { first: world, key: again }));
  });
}

beforeEach(async () => {
  drawings = [];
  update = vi.spyOn(THREE.CubeCamera.prototype, 'update').mockImplementation(function (this: THREE.CubeCamera, _renderer, scene) {
    const lamps: string[] = [];
    scene.traverse((o) => {
      const material = (o as THREE.Mesh).material as THREE.MeshBasicMaterial | undefined;
      if ((o as THREE.Mesh).isMesh && material?.color) lamps.push(`#${material.color.getHexString()}`);
    });
    drawings.push({ lamps, size: this.renderTarget.width });
  });
  useSettings.setState({ quality: 'low' });
  gl = stubRenderer();
  const canvas = Object.assign(new EventTarget(), { style: {}, width: 300, height: 150 }) as unknown as HTMLCanvasElement;
  root = createRoot(canvas);
  await root.configure({
    gl: gl as unknown as THREE.WebGLRenderer,
    dpr: 1,
    size: { width: 300, height: 150, top: 0, left: 0 },
    frameloop: 'never',
  });
});

afterEach(async () => {
  await act(async () => root.unmount());
  update.mockRestore();
});

describe('the world\'s reflections', () => {
  it('are drawn once when a level opens, with its three lamps, at the size of SD', async () => {
    await open('meadow');
    expect(drawings).toHaveLength(1);
    expect(drawings[0].lamps).toHaveLength(3);
    expect(drawings[0].size).toBe(64);
  });

  it('are not drawn again when the stage renders again, as at the start and end of every move', async () => {
    await open('meadow');
    for (let i = 0; i < 12; i++) {
      await act(async () => rerender());
    }
    expect(drawings).toHaveLength(1);
  });

  it('are drawn again, once, at each switch between SD and HD, at the new size', async () => {
    await open('meadow');
    await act(async () => useSettings.setState({ quality: 'high' }));
    await act(async () => rerender());
    await act(async () => useSettings.setState({ quality: 'low' }));
    await act(async () => rerender());
    expect(drawings.map((d) => d.size)).toEqual([64, 256, 64]);
  });

  it('are drawn again, once, with the new world\'s lamps when the world changes', async () => {
    await open('meadow');
    await act(async () => showWorld('temple'));
    await act(async () => rerender());
    expect(drawings).toHaveLength(2);
    // The lamps of a level opened in that world.
    await open('temple', 1);
    expect(drawings).toHaveLength(3);
    expect(drawings[1].lamps).toEqual(drawings[2].lamps);
    expect(drawings[1].lamps).not.toEqual(drawings[0].lamps);
  });

  it('are drawn again, once, each time a lost 3D context is handed back', async () => {
    await open('meadow');
    for (const time of [1, 2]) {
      await act(async () => {
        gl.domElement.dispatchEvent(new Event('webglcontextrestored'));
      });
      await act(async () => rerender());
      expect(drawings, `return ${time}`).toHaveLength(1 + time);
    }
    expect(drawings.map((d) => d.lamps)).toEqual([drawings[0].lamps, drawings[0].lamps, drawings[0].lamps]);
  });
});
