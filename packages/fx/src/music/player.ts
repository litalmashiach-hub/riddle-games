import { MusicEngine } from './engine';
import { PIECES, type MusicScene } from './pieces';

/**
 * Decides when the music plays, and keeps it going. Everything it needs from the page comes in through
 * `PlayerDeps`, so that tests can play it with a stand-in clock and context (music.ts wires the real ones).
 *
 * The music plays only while all of these hold:
 * - the player has touched the screen or pressed a key once (iOS lets sound start only from a touch; the
 *   game's effects are unlocked by the same touch, on the same AudioContext);
 * - the Sound switch is on, and the Music switch is on;
 * - the page is shown, and soundLife.ts says sounds are heard (not in the moment after a return);
 * - the AudioContext is running (not suspended, or interrupted by a call).
 * While any one of them fails, no timer runs and no note is made, except that a context that is not yet
 * running, with everything else in order, is looked at twice a second until it is.
 */
export interface PlayerDeps {
  /** The game's AudioContext, made on first use. Null where there is none. */
  audio(): BaseAudioContext | null;
  sound(): boolean;
  music(): boolean;
  visible(): boolean;
  /** Sounds reach the speakers now (soundLife.ts). */
  heard(): boolean;
  setTimer(fn: () => void, ms: number): unknown;
  clearTimer(handle: unknown): void;
}

/** How often the player looks ahead, and how far. */
export const TICK_MS = 500;
export const AHEAD_S = 1.5;

export class MusicPlayer {
  private readonly deps: PlayerDeps;
  private engine: MusicEngine | null = null;
  private timer: unknown = null;
  private unlocked = false;
  private scene: MusicScene = 'map';
  /** Where each piece was when it last stopped: it goes on from the next block, not from its first bar. */
  private readonly lastBar = new Map<MusicScene, number>();
  /** Source nodes the music made: its own notes don't make it dip. */
  private readonly mine = new WeakSet<AudioScheduledSourceNode>();
  /** Timer turns taken: for tests. */
  ticks = 0;

  constructor(deps: PlayerDeps) {
    this.deps = deps;
  }

  /** The player has touched the screen or pressed a key: the music may start. */
  unlock() {
    if (this.unlocked) return;
    this.unlocked = true;
    this.update();
  }

  get wanted() {
    const d = this.deps;
    return this.unlocked && d.sound() && d.music() && d.visible();
  }

  get playing() {
    return !!this.engine?.playing;
  }

  get ticking() {
    return this.timer !== null;
  }

  get currentScene() {
    return this.scene;
  }

  get musicEngine() {
    return this.engine;
  }

  /** Call when a switch changes or the page is hidden or shown. */
  update() {
    if (!this.wanted) {
      this.halt();
      return;
    }
    const ctx = this.deps.audio();
    if (!ctx) return;
    if (!this.engine || this.engine.ctx !== ctx) {
      this.engine = new MusicEngine(ctx, { onNode: (n) => this.mine.add(n), later: (fn, ms) => this.deps.setTimer(fn, ms) });
    }
    if (this.timer === null) this.tick();
  }

  /** The screen changed: the map, or a level of a world. A different piece fades in. */
  setScene(scene: MusicScene) {
    if (scene === this.scene) return;
    const engine = this.engine;
    if (engine?.playing) {
      this.remember(engine);
      this.scene = scene;
      engine.change(PIECES[scene]);
    } else {
      this.scene = scene;
    }
  }

  /** A sound of the game's started: the music dips under it. */
  heardSound(node: AudioScheduledSourceNode) {
    if (this.mine.has(node) || !this.engine?.playing) return;
    this.engine.duck('effect');
  }

  /** A win or loss card: the music dips further, under its fanfare or trombone. */
  levelEnded() {
    if (this.engine?.playing) this.engine.duck('end');
  }

  private remember(engine: MusicEngine) {
    const at = engine.position;
    const piece = engine.piece;
    if (at && piece) this.lastBar.set(piece.id, at.bar);
  }

  private halt() {
    if (this.timer !== null) this.deps.clearTimer(this.timer);
    this.timer = null;
    if (this.engine?.playing) {
      this.remember(this.engine);
      this.engine.stop();
    }
  }

  private tick = () => {
    this.timer = null;
    this.ticks++;
    const engine = this.engine;
    if (!this.wanted || !engine) return;
    const running = (engine.ctx.state as string) === 'running';
    if (running && this.deps.heard()) {
      if (!engine.playing) {
        const last = this.lastBar.get(this.scene);
        // Go on from the start of the next eight-bar block: a phrase is not picked up in its middle.
        engine.start(PIECES[this.scene], engine.ctx.currentTime + 0.05, last === undefined ? 0 : Math.ceil(last / 8) * 8);
      }
      engine.schedule(engine.ctx.currentTime + AHEAD_S);
    } else if (engine.playing) {
      // A call came in, or the moment after a return: what was to come is cut, and the music fades in again after.
      this.remember(engine);
      engine.stop(0.05);
    }
    this.timer = this.deps.setTimer(this.tick, TICK_MS);
  };
}
