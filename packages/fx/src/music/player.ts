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
 *
 * Two things reach the player from outside its timer, since the notes are planned twelve seconds ahead and half
 * a second is long: `soundCut` when soundLife.ts has cut its planned notes (an interruption, however short),
 * and `look` when the AudioContext stops or runs again. So the music is back as soon as the engine runs, and
 * never believes in notes that are gone.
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
  /** Hears of each note the music makes, before it starts: an Undo leaves them alone (soundLife.ts). */
  ownNote?(node: AudioScheduledSourceNode): void;
}

/**
 * How often the player looks ahead, and how far.
 *
 * The notes are planned twelve seconds ahead on the sound clock. The timer that plans them runs on the page's
 * main thread, and that thread is busy for seconds at a time while a level's scene is built: in a test browser
 * slowed eight times the timer got no turn for up to 7.8 seconds. Notes that are already planned sound on time
 * all the same, so the music goes on through a busy spell of up to about eleven seconds. They are cut at once,
 * planned or sounding, when the music stops (MusicEngine.stop, and soundLife.ts for a hidden page or a call).
 */
export const TICK_MS = 500;
export const AHEAD_S = 12;
/** The fade of a run whose notes are cut anyway: the engine is interrupted, the page hidden, or the moment after a return. */
const CUT_FADE_S = 0.05;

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
      try {
        this.engine = new MusicEngine(ctx, {
          onNode: (n) => {
            this.mine.add(n);
            this.deps.ownNote?.(n);
          },
          later: (fn, ms) => this.deps.setTimer(fn, ms),
        });
      } catch {
        // The sound engine refused the music's mixer: no music for now, and the next switch, return or touch tries again.
        return;
      }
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
      // Planned now, not at the timer's next turn: a level is opening, and that turn may be seconds away.
      engine.schedule(engine.ctx.currentTime + AHEAD_S);
    } else {
      this.scene = scene;
    }
  }

  /**
   * The notes that were sounding or planned have been cut off under the music (soundLife.ts: the engine was
   * interrupted, or the page hidden): this run is over, now. Left to the timer, an interruption that began
   * and ended between two of its turns would go unseen, and nothing would play until the twelve seconds that
   * the player believed planned had run out. `ctx` is the engine that was cut; none means every engine.
   */
  soundCut(ctx?: BaseAudioContext) {
    const engine = this.engine;
    if (!engine?.playing || (ctx && ctx !== engine.ctx)) return;
    this.remember(engine);
    engine.stop(CUT_FADE_S);
  }

  /**
   * The AudioContext stopped or runs again (a call came in, or is over): the timer's turn is taken now, and
   * not up to half a second on. Nothing while no timer runs: the music is off, or the page hidden.
   */
  look() {
    if (this.timer === null) return;
    this.deps.clearTimer(this.timer);
    this.tick();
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
    // The bar after the one that sounds: the bars planned beyond it were never heard.
    if (at && piece) this.lastBar.set(piece.id, at.heard + 1);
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
    try {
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
        engine.stop(CUT_FADE_S);
      }
    } catch {
      // The sound engine refused a note: this run of the music ends here, so that no bar is planned twice, and the
      // next turn starts it again.
      try {
        if (engine.playing) engine.stop();
      } catch {
        // Nothing more to stop.
      }
    }
    this.timer = this.deps.setTimer(this.tick, TICK_MS);
  };
}
