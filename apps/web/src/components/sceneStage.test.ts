import { readFileSync, readdirSync, statSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import * as THREE from 'three';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { dropStage, forgetStage, freeWith, StageTaken, stageClosing, stageFree, stagesMade, takeStage, type StageParts } from './sceneStage';

/** Stand-ins for the canvas and the renderer: what the stage asks of them, and a note of what it did. */
function parts(fail?: () => boolean) {
  const log = { renderers: 0, disposed: 0, reallyLost: 0, removed: 0, targetsReset: 0, statesReset: 0 };
  const lostNow = new WeakSet<object>();
  const made: { gl: THREE.WebGLRenderer; lose(): void }[] = [];
  const p: StageParts = {
    canvas: () => ({ style: {}, isConnected: false, remove: () => void log.removed++, getContext: () => null }) as unknown as HTMLCanvasElement,
    renderer: () => {
      if (fail?.()) throw new Error('Error creating WebGL context.');
      log.renderers++;
      const gl = {
        getContext: () => ({ isContextLost: () => lostNow.has(gl) }),
        forceContextLoss: () => {
          log.reallyLost++;
          lostNow.add(gl);
        },
        dispose: () => void log.disposed++,
        setRenderTarget: () => void log.targetsReset++,
        autoClear: false,
        setScissorTest: () => {},
        resetState: () => void log.statesReset++,
      };
      // As the device takes a context away: nobody asked for it.
      made.push({ gl: gl as unknown as THREE.WebGLRenderer, lose: () => void lostNow.add(gl) });
      return gl as unknown as THREE.WebGLRenderer;
    },
  };
  return { p, log, made };
}

/** The play screen that asks for the stage. */
const screen = { name: "level 1's play screen" };

beforeEach(() => forgetStage());

describe('the stage: one canvas and one 3D context for a sitting', () => {
  it('is the same for every level, and made once', () => {
    const { p, log } = parts();
    const first = takeStage(screen, p);
    for (let level = 2; level <= 35; level++) expect(takeStage(screen, p)).toBe(first);
    expect(log.renderers).toBe(1);
    expect(stagesMade()).toBe(1);
  });

  it("keeps its context when the 3D layer ends a level's root, which tells the renderer to lose it", () => {
    const { p, log } = parts();
    const stage = takeStage(screen, p);
    // What @react-three/fiber does to a renderer it was handed, when a root is unmounted.
    stage.gl.forceContextLoss();
    expect(log.reallyLost).toBe(0);
    expect(takeStage(screen, p)).toBe(stage);
    expect(log.renderers).toBe(1);
  });

  it('is made anew, once, when its context was lost and has not come back', () => {
    const { p, log, made } = parts();
    const first = takeStage(screen, p);
    made[0].lose();
    const second = takeStage(screen, p);
    expect(second).not.toBe(first);
    expect(stagesMade()).toBe(2);
    // The lost one is let go for good: its caches, its context, its canvas.
    expect(log.disposed).toBe(1);
    expect(log.reallyLost).toBe(1);
    expect(log.removed).toBe(1);
    // And the new one is kept like the first.
    expect(takeStage(screen, p)).toBe(second);
    expect(log.renderers).toBe(2);
  });

  it('keeps nothing when the device gives no 3D context, so the next try starts afresh', () => {
    let broken = true;
    const { p, log } = parts(() => broken);
    expect(() => takeStage(screen, p)).toThrow('Error creating WebGL context.');
    expect(() => takeStage(screen, p)).toThrow('Error creating WebGL context.');
    expect(stagesMade()).toBe(0);
    broken = false;
    const stage = takeStage(screen, p);
    expect(takeStage(screen, p)).toBe(stage);
    expect(log.renderers).toBe(1);
    expect(stagesMade()).toBe(1);
  });

  it('can be let go by hand', () => {
    const { p, log } = parts();
    const first = takeStage(screen, p);
    dropStage();
    expect(log.reallyLost).toBe(1);
    expect(takeStage(screen, p)).not.toBe(first);
  });

  it('is busy while the level before is taken down, then free, tidy and out of the page', async () => {
    const { p, log } = parts();
    const stage = takeStage(screen, p);
    expect(stageFree(screen)).toBeNull();
    let done!: () => void;
    stageClosing(stage, new Promise<void>((r) => (done = r)), screen);
    const wait = stageFree(screen);
    expect(wait).not.toBeNull();
    done();
    await wait;
    expect(stageFree(screen)).toBeNull();
    expect(log.targetsReset).toBe(1);
    expect(log.statesReset).toBe(1);
    expect(stage.gl.autoClear).toBe(true);
    expect(log.removed).toBe(1);
    // The same stage serves the next level.
    expect(takeStage(screen, p)).toBe(stage);
  });
});

describe('the stage has one play screen at a time', () => {
  /** A second play screen, up while the first still has the stage: as a cross-fade between levels would make. */
  const other = { name: "level 2's play screen" };

  it('is the same screen\'s again when it asks again (a re-render, or a development double effect)', () => {
    const { p } = parts();
    const stage = takeStage(screen, p);
    expect(stageFree(screen)).toBeNull();
    expect(takeStage(screen, p)).toBe(stage);
  });

  it('refuses a second screen loudly in development', () => {
    const { p, log } = parts();
    takeStage(screen, p);
    expect(() => stageFree(other, true)).toThrow(StageTaken);
    expect(() => takeStage(other, p)).toThrow(StageTaken);
    expect(log.renderers).toBe(1);
  });

  it('makes a second screen wait in a build for players, until the first hands the stage back and its scene is gone', async () => {
    const { p } = parts();
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    try {
      const stage = takeStage(screen, p);
      const handedBack = stageFree(other, false);
      expect(handedBack).not.toBeNull();
      expect(stageFree(other, false), 'asked again while it waits: the same wait').toBe(handedBack);
      expect(warn).toHaveBeenCalledTimes(1);
      const order: string[] = [];
      void handedBack!.then(() => order.push('handed back'));
      await Promise.resolve();
      expect(order, 'nothing yet while the first screen is up').toEqual([]);

      let done!: () => void;
      stageClosing(stage, new Promise<void>((r) => (done = r)), screen);
      await handedBack;
      // Handed back: now the second screen waits for the first one's scene to be taken down, as any next level does.
      const closing = stageFree(other, false);
      expect(closing).not.toBeNull();
      expect(closing).not.toBe(handedBack);
      done();
      await closing;
      expect(stageFree(other, false)).toBeNull();
      expect(takeStage(other, p)).toBe(stage);
      // And now the first one is refused, if it asked again.
      expect(() => stageFree(screen, true)).toThrow(StageTaken);
    } finally {
      warn.mockRestore();
    }
  });

  it('is not handed back by a screen that does not have it', () => {
    const { p } = parts();
    const stage = takeStage(screen, p);
    stageClosing(stage, Promise.resolve(), other);
    expect(() => stageFree(other, true)).toThrow(StageTaken);
  });
});

describe('freeWith: the blurred copy of a drawn reflection picture goes with the picture', () => {
  const copy = () => {
    const c = { disposed: 0, dispose: () => void c.disposed++ };
    return c;
  };

  it('frees the copy when the picture is disposed, once', () => {
    const picture = new THREE.WebGLCubeRenderTarget(4).texture;
    const c = copy();
    freeWith(picture, c);
    picture.dispose();
    picture.dispose();
    expect(c.disposed).toBe(1);
  });

  it('frees the copy when the flat render target the picture is drawn in is disposed', () => {
    const target = new THREE.WebGLRenderTarget(4, 4);
    const c = copy();
    freeWith(target.texture, c);
    target.dispose();
    expect(c.disposed).toBe(1);
    target.texture.dispose();
    expect(c.disposed).toBe(1);
  });

  it('frees the copy when the cube render target the picture is drawn in is disposed (SD/HD draws a new one)', () => {
    // The stage hangs this on three.js when it is first built.
    takeStage(screen, parts().p);
    const target = new THREE.WebGLCubeRenderTarget(4);
    const c = copy();
    freeWith(target.texture, c);
    target.dispose();
    expect(c.disposed).toBe(1);
    target.dispose();
    target.texture.dispose();
    expect(c.disposed).toBe(1);
  });

  it('frees the latest copy when the picture was copied again', () => {
    const picture = new THREE.WebGLCubeRenderTarget(4).texture;
    const [a, b] = [copy(), copy()];
    freeWith(picture, a);
    freeWith(picture, b);
    picture.dispose();
    expect([a.disposed, b.disposed]).toEqual([0, 1]);
  });

  it('is hung on three.js, where the copy of a drawn picture is made', () => {
    takeStage(screen, parts().p);
    const source = readFileSync(fileURLToPath(new URL('./sceneStage.ts', import.meta.url)), 'utf8');
    for (const name of ['fromCubemap', 'fromEquirectangular'] as const) {
      expect(source).toContain(`'${name}'`);
      // If three.js renames these, the copies stay behind again: look at WebGLEnvironments.getPMREM.
      expect(typeof THREE.PMREMGenerator.prototype[name]).toBe('function');
    }
  });
});

/** Every source file of the game, bar tests. */
function sources(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    if (name === 'node_modules' || name === 'dist' || name === 'dist-app') continue;
    const path = join(dir, name);
    if (statSync(path).isDirectory()) sources(path, out);
    else if (/\.tsx?$/.test(name) && !/\.test\.tsx?$/.test(name)) out.push(path);
  }
  return out;
}

describe('one 3D context: nothing in the game opens another', () => {
  const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..', '..');
  const files = ['apps/web/src', 'packages', 'levels'].flatMap((d) => sources(join(root, d)));
  const text = (path: string) => readFileSync(path, 'utf8').replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, '');
  const using = (pattern: RegExp) => files.filter((f) => pattern.test(text(f))).map((f) => relative(root, f));

  it('the stage alone makes a renderer', () => {
    expect(files.length).toBeGreaterThan(100);
    expect(using(/\bnew\s+(THREE\.)?WebGL\d?Renderer\b/)).toEqual(['apps/web/src/components/sceneStage.ts']);
  });

  it("no screen and no level uses the 3D layer's own <Canvas>, which opens a context of its own", () => {
    expect(using(/<Canvas[\s>]/)).toEqual([]);
    expect(using(/import\s*\{[^}]*\bCanvas\b[^}]*\}\s*from\s*'@react-three\/fiber'/)).toEqual([]);
  });

  it('nothing asks a canvas for a 3D context by hand, bar the stage giving back a dead one', () => {
    expect(using(/getContext\(\s*['"](webgl|experimental-webgl)/)).toEqual(['apps/web/src/components/sceneStage.ts']);
  });

  it('the play screen draws on the stage', () => {
    const play = text(join(root, 'apps/web/src/screens/PlayScreen.tsx'));
    expect(play).toContain('<SceneCanvas');
    const canvas = text(join(root, 'apps/web/src/components/SceneCanvas.tsx'));
    expect(canvas).toContain('takeStage(me)');
    expect(canvas).toContain('stageFree(me)');
  });

  it('the app lets a play screen leave before the next one comes (with the guard as a backstop)', () => {
    // Two play screens up at once would need two scenes on the one stage. App.tsx's AnimatePresence waits for the
    // old screen's exit before the new one mounts; a cross-fade (mode "sync" or "popLayout") would break that.
    const app = text(join(root, 'apps/web/src/App.tsx'));
    const presences = [...app.matchAll(/<AnimatePresence\b[^>]*>/g)].map((m) => m[0]);
    expect(presences.length).toBeGreaterThan(0);
    for (const tag of presences) expect(tag, 'every AnimatePresence of App.tsx waits').toContain('mode="wait"');
  });
});
