import * as THREE from 'three';

/**
 * The one canvas and the one 3D context that every level of a sitting is drawn in (docs/one-3d-context.md).
 *
 * WebKit keeps memory for every 3D context a page has opened, also after the page has given it up: about
 * 21 MB of its graphics process for each level in the iPhone app, until sixteen contexts exist. So the game
 * opens one, with the first level, and keeps it: each level draws into it and frees what it uploaded when it
 * closes (ReleaseOnLeave.tsx), and nothing is drawn between levels.
 *
 * A new one is made only when the kept one is really gone: its context was lost and has not come back by the
 * time a scene is to be built (again).
 *
 * One play screen at a time has the stage: the one that took it, until it hands it back (`stageClosing`). Two
 * scenes drawing with the one renderer would break both, so a second screen that asks while another has it
 * (two play screens up at once, as a cross-fade between levels would make) is refused: with an error in
 * development, and in a build for players by waiting its turn (`stageFree`).
 */
export interface Stage {
  readonly canvas: HTMLCanvasElement;
  readonly gl: THREE.WebGLRenderer;
}

/** What the stage is built from. A test hands in stand-ins. */
export interface StageParts {
  canvas(): HTMLCanvasElement;
  renderer(canvas: HTMLCanvasElement): THREE.WebGLRenderer;
}

const PARTS: StageParts = {
  canvas: () => document.createElement('canvas'),
  // The options every level's own canvas had before: the 3D layer's defaults, without antialiasing.
  renderer: (canvas) => new THREE.WebGLRenderer({ canvas, powerPreference: 'high-performance', antialias: false, alpha: true }),
};

let stage: Stage | null = null;
/** The canvas of the last stage to be made, while its context, lost as it was made, is not back (`waitForBirth`). */
let bornLost: HTMLCanvasElement | null = null;
/** The renderer's own way to give its context up, by renderer: the stage's copy of it does nothing (see `build`). */
const giveUp = new WeakMap<THREE.WebGLRenderer, () => void>();
/** How many contexts this page has made so far. One, in a sitting where nothing goes wrong. */
let made = 0;
/** Set while the level that last drew on the stage is still being taken down. */
let closing: Promise<void> | null = null;
/** The play screen that has the stage, from `takeStage` until `stageClosing`. Null between levels. */
let holder: object | null = null;
/** What a second screen waits on while `holder` has the stage: kept when it is handed back. */
let handedBack: { promise: Promise<void>; resolve(): void } | null = null;
/** Development refuses a second claimant loudly; a build for players lets it wait. */
const LOUD = import.meta.env.DEV;

/** Thrown in development when a second play screen asks for the stage while another has it. */
export class StageTaken extends Error {
  constructor() {
    super(
      'Two play screens asked for the one 3D canvas at once. Only one level may be on the screen while its scene is up: ' +
        'let the old play screen leave before the next one mounts (AnimatePresence mode="wait" in App.tsx). See docs/one-3d-context.md.',
    );
    this.name = 'StageTaken';
  }
}

export const stagesMade = () => made;

const lost = (s: Stage) => {
  try {
    return s.gl.getContext().isContextLost();
  } catch {
    return true;
  }
};

type MakePmrem = (this: THREE.PMREMGenerator, source: THREE.Texture, into?: THREE.WebGLRenderTarget | null) => THREE.WebGLRenderTarget;
/** By picture: its blurred copy, and what frees that copy. */
const copyOf = new WeakMap<THREE.Texture, { copy: { dispose(): void }; free(): void }>();
let pmremMended = false;

/**
 * Frees the blurred copy of a world's reflections with the picture it was made from.
 *
 * Every world lights its level with a small picture of lamps, drawn in the game (WorldStage.tsx). three.js
 * makes a blurred copy of it for shiny surfaces (a "PMREM": one texture of about 4 MB and 36 frame buffers at
 * SD), and means to free the copy when the picture is disposed. For a picture that was drawn, not loaded,
 * it never does: WebGLEnvironments.getPMREM (three 0.187) hangs no "dispose" listener on a render target's
 * texture. A context of its own per level hid that; in the kept context each level opened would leave its
 * copy behind. So the copy is noted here, where it is made, and freed when the picture is disposed (a level
 * closes) or the render target it is drawn in is (SD/HD: the world draws its lamps anew, smaller or larger).
 */
function freePmremWithItsSource() {
  if (pmremMended || !THREE.PMREMGenerator) return;
  pmremMended = true;
  const proto = THREE.PMREMGenerator.prototype as unknown as Record<'fromCubemap' | 'fromEquirectangular', MakePmrem>;
  for (const name of ['fromCubemap', 'fromEquirectangular'] as const) {
    const make = proto[name];
    proto[name] = function (source, into) {
      const out = make.call(this, source, into);
      if (source?.isRenderTargetTexture && out) freeWith(source, out);
      return out;
    };
  }
  // A cube render target's picture does not know its target (three.js sets `texture.renderTarget` for flat
  // targets alone), so the target tells of its own end.
  const cube = THREE.WebGLCubeRenderTarget.prototype;
  const dispose = cube.dispose;
  cube.dispose = function () {
    dispose.call(this);
    copyOf.get(this.texture)?.free();
  };
}

/** Disposes `copy` when `source`, or the render target it is drawn in, is disposed. A later copy of the same source takes the earlier one's place. */
export function freeWith(source: THREE.Texture, copy: { dispose(): void }) {
  const known = copyOf.get(source);
  if (known) {
    known.copy = copy;
    return;
  }
  const target = (source as THREE.Texture & { renderTarget?: THREE.RenderTarget | null }).renderTarget;
  const entry = {
    copy,
    free: () => {
      source.removeEventListener('dispose', entry.free);
      target?.removeEventListener('dispose', entry.free);
      copyOf.delete(source);
      entry.copy.dispose();
    },
  };
  copyOf.set(source, entry);
  source.addEventListener('dispose', entry.free);
  target?.addEventListener('dispose', entry.free);
}

function build(parts: StageParts): Stage {
  freePmremWithItsSource();
  const canvas = parts.canvas();
  canvas.style.display = 'block';
  let gl: THREE.WebGLRenderer;
  try {
    gl = parts.renderer(canvas);
  } catch (e) {
    let context: WebGL2RenderingContext | null = null;
    try {
      context = canvas.getContext('webgl2') as WebGL2RenderingContext | null;
    } catch {
      /* it never came */
    }
    if (context?.isContextLost()) waitForBirth(canvas, context);
    // A context that came but was no use (the iPhone simulator has handed out dead ones) is given back at once.
    else giveBack(context);
    throw e;
  }
  bornLost = null;
  made++;
  // The 3D layer ends each level's root by telling the renderer to lose its context, also a renderer it was
  // handed. That is the very thing the stage exists to avoid, so on this renderer the call does nothing;
  // `dropStage` keeps the real one.
  giveUp.set(gl, gl.forceContextLoss.bind(gl));
  gl.forceContextLoss = () => {};
  holdWhileLost(gl);
  return { canvas, gl };
}

function giveBack(context: WebGL2RenderingContext | null) {
  try {
    context?.getExtension('WEBGL_lose_context')?.loseContext();
  } catch {
    /* already gone */
  }
}

/**
 * A stage whose context was lost while it was being made: three.js could not set itself up in it and threw
 * ("null is not an object (evaluating '...getShaderPrecisionFormat(...).precision')"). An iPhone's WebKit does
 * that when its graphics process goes away just then (the simulator's did, on a swamped test Mac, as the music
 * started). three.js lets go of the canvas when it throws, so the stage asks for the context back itself ("context
 * lost" comes a moment later, and only a page that asks for it is handed its context back), and WebKit hands it
 * back once a new graphics process is up. Until then `stageLost()` says so, and `whenStageBack` waits for it. That
 * context is then given up, and the scene is built again on a new canvas: the old context's memory went with the
 * old graphics process.
 */
function waitForBirth(canvas: HTMLCanvasElement, context: WebGL2RenderingContext) {
  bornLost = canvas;
  canvas.addEventListener('webglcontextlost', (event) => event.preventDefault(), { once: true });
  canvas.addEventListener(
    'webglcontextrestored',
    () => {
      if (bornLost === canvas) bornLost = null;
      giveBack(context);
    },
    { once: true },
  );
}

/**
 * Draws nothing while the renderer's context is lost, and lets no error out that only the loss caused.
 *
 * A context can be lost in the middle of a call. An iPhone's WebKit marks it lost when a call to its graphics
 * process gets no answer in time (15 seconds), and that call then hands back null where three.js expects a
 * shader or a frame buffer. three.js stops drawing only when the "context lost" event comes, a moment later, and
 * never stops a compile; until then its own code throws on the nulls ("shaderSource ... must be an instance of
 * WebGLShader", "WeakMap keys must be objects"). Nothing can be drawn into a lost context anyway, and when it is
 * handed back three.js builds everything anew, so these three calls skip their work while the context is lost,
 * and a throw that the loss explains is dropped. Any other throw goes on as before.
 */
export function holdWhileLost(gl: THREE.WebGLRenderer) {
  const lostNow = () => {
    try {
      return gl.getContext().isContextLost();
    } catch {
      return true;
    }
  };
  const hold = <K extends 'render' | 'setRenderTarget' | 'compile'>(name: K, whileLost: () => ReturnType<THREE.WebGLRenderer[K]>) => {
    const real = gl[name] as (...args: unknown[]) => ReturnType<THREE.WebGLRenderer[K]>;
    if (typeof real !== 'function') return;
    (gl as unknown as Record<K, unknown>)[name] = function (this: THREE.WebGLRenderer, ...args: unknown[]) {
      if (lostNow()) return whileLost();
      try {
        return real.apply(this, args);
      } catch (thrown) {
        if (lostNow()) return whileLost();
        throw thrown;
      }
    };
  };
  hold('render', () => undefined);
  hold('setRenderTarget', () => undefined);
  // Nothing compiled: whoever waits for the compile asks again when the context is back (FirstFrames).
  hold('compile', () => new Set<THREE.Material>());

  // A lost context names no attributes (null), and the effects' composer reads them as a level's scene is made
  // ("null is not an object (evaluating '...getContextAttributes().alpha')"). They are the ones it was made with.
  const context = gl.getContext() as WebGL2RenderingContext;
  if (typeof context?.getContextAttributes !== 'function') return;
  const asMade = context.getContextAttributes();
  const attributes = context.getContextAttributes.bind(context);
  context.getContextAttributes = () => attributes() ?? asMade;
}

/** True when the kept stage's context is lost now, or, with none kept, the last one was lost as it was made. */
export const stageLost = () => (stage ? lost(stage) : !!bornLost);

/**
 * Calls `back` once the context `stageLost` speaks of has been handed back (at once if none is lost). Returns
 * what stops the wait. The canvas is told even while it is out of the page, as after a scene that failed.
 */
export function whenStageBack(back: () => void): () => void {
  const canvas = stage ? (lost(stage) ? stage.canvas : null) : bornLost;
  if (!canvas) {
    const soon = setTimeout(back, 0);
    return () => clearTimeout(soon);
  }
  const restored = () => back();
  canvas.addEventListener('webglcontextrestored', restored, { once: true });
  return () => canvas.removeEventListener('webglcontextrestored', restored);
}

/**
 * The stage to draw a level on, for the play screen `by`, which has it until it hands it back with
 * `stageClosing`. The same one every time, made on the first call; a new one only if none could be made before,
 * or the kept one's context is lost. Throws if the device gives no 3D context: nothing is kept then, so the next
 * call tries afresh. Throws `StageTaken` if another screen has the stage: ask `stageFree` first.
 */
export function takeStage(by: object, parts: StageParts = PARTS): Stage {
  if (holder && holder !== by) throw new StageTaken();
  if (stage && lost(stage)) dropStage();
  if (!stage) stage = build(parts);
  holder = by;
  return stage;
}

/**
 * Takes the stage for the play screen `by`, as `takeStage` does, and sets the level up on it with `setUp`. If
 * `setUp` throws, the stage is handed straight back before the error goes on: else `by` would keep it, with no
 * scene to take down, and every later level would wait for it in vain.
 */
export function takeStageFor<T>(by: object, setUp: (stage: Stage) => T, parts: StageParts = PARTS): T {
  const s = takeStage(by, parts);
  try {
    return setUp(s);
  } catch (thrown) {
    stageClosing(s, Promise.resolve(), by);
    throw thrown;
  }
}

/** Lets the kept stage go for good: its renderer's caches, its context and its canvas. */
export function dropStage() {
  const s = stage;
  if (!s) return;
  stage = null;
  try {
    s.gl.dispose();
    giveUp.get(s.gl)?.();
  } catch {
    /* already gone */
  }
  s.canvas.remove();
}

/**
 * A level that leaves hands the stage back, with the promise of its scene being taken down; the next one waits
 * for that (`stageFree`), so that two scenes never draw with the one renderer at once. Afterwards the stage is
 * left as a new level expects it, and out of the page if no level has taken it up.
 */
export function stageClosing(s: Stage, done: Promise<void>, by: object) {
  if (holder === by) {
    holder = null;
    handedBack?.resolve();
    handedBack = null;
  }
  const mine: Promise<void> = done.then(() => {
    if (closing === mine) closing = null;
    if (s !== stage) return;
    try {
      // As a new renderer would be: drawing to the screen, clearing before each frame (a level's effects turn
      // that off for themselves), and nothing of the last scene bound.
      s.gl.setRenderTarget(null);
      s.gl.autoClear = true;
      s.gl.setScissorTest(false);
      s.gl.resetState();
    } catch {
      /* a lost context: the next level replaces the stage */
    }
    if (!s.canvas.isConnected) s.canvas.remove();
  });
  closing = mine;
}

/**
 * Null when the play screen `by` may take the stage now; else what it waits for: the level before to be gone.
 *
 * Another screen that still has the stage is a fault of the app's: two play screens up at once. In development
 * that throws `StageTaken`, so it is seen at once; a build for players warns and waits until that screen hands
 * the stage back, so the player sees the new level a moment later rather than two broken ones.
 */
export function stageFree(by: object, loud = LOUD): Promise<void> | null {
  if (holder && holder !== by) {
    const refused = new StageTaken();
    if (loud) throw refused;
    if (!handedBack) {
      console.warn(refused.message);
      let resolve!: () => void;
      const promise = new Promise<void>((r) => (resolve = r));
      handedBack = { promise, resolve };
    }
    return handedBack.promise;
  }
  return closing;
}

/** For tests alone: forgets the stage without touching it. */
export function forgetStage() {
  stage = null;
  bornLost = null;
  closing = null;
  holder = null;
  handedBack = null;
  made = 0;
}
