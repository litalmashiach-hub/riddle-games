/**
 * Keeps the game's sound right when the player leaves and comes back: another app, a call, the lock screen,
 * another browser tab.
 *
 * What goes wrong without it. A hidden page stops drawing and its timers stop or slow down, and the system
 * may stop the sound engine: iOS puts an AudioContext into a state called "interrupted" (it is in the Web
 * Audio standard, and Chromium has it too). On the way back, every timer whose time passed runs at once and
 * every animation jumps to where it should be by now, so all their sounds are asked for in the same instant.
 * A sound that was still to be played when the engine stopped is played when it starts again. And the game's
 * sound code wakes an engine only from "suspended", so one left "interrupted" stays silent.
 *
 * The game has one sound engine (`gameAudio` in packages/fx/src/sfx.ts): its effects, its music and every
 * level's own sounds play on it. Each level builds its sounds itself, though, in its own folder. So this works
 * on the browser's own functions, and holds for every sound, also a new level's (and for every engine, should
 * a second one ever be made):
 *
 * - Hidden: what is sounding or still to sound is cut off, the engines are suspended, and from then on
 *   a sound that is asked for is not heard.
 * - Shown again: the engines that ran, or that the system left "interrupted", are resumed. Sounds stay
 *   unheard until the game has caught up (two frames drawn and a short moment), or until the player touches
 *   the screen. A win or a loss that lands in that moment is not dropped with the rest: the game asks for it
 *   through playWhenHeard, which keeps it until the moment is over.
 * - Any touch or key: an engine that is not running is resumed. A touch counts as the player's own act,
 *   which iOS may ask for before it lets an engine start again.
 * - While an engine is "interrupted" with the page still shown (a call comes in), what it was playing is cut
 *   off and sounds asked of it are not heard: they would all wait for the engine's stopped clock and burst
 *   out together at the end of the call. Whoever plans sounds ahead (the music) is told of each cut at once,
 *   through onSoundCut.
 * - When that interruption ends with the page still shown, WebKit either runs the engine again by itself or
 *   leaves it "suspended" (AudioContext::mayResumePlayback, and "running AudioContexts will not resume after an
 *   interruption ends" in its tests). A suspended engine with the page shown is resumed at once: the game itself
 *   suspends one only while hidden. Without this the music stayed off after such a call until the next touch
 *   (e2e/tests/sound-after-interruption.spec.ts).
 *
 * Only real devices can show how iOS itself behaves here: see docs/play-through-tests.md and
 * e2e/tests/back-from-background.spec.ts, which plays this through with a stand-in for the system.
 *
 * It also silences a move that is taken back (Undo, or Restart), for the same reason: it works on every sound,
 * a level's own too. See takeBackSounds below.
 */

/** After the page is shown again, sounds stay unheard for at least this long (and two drawn frames). */
export const SOUND_SETTLE_MS = 300;
/** After a touch asked an interrupted engine to resume, sounds are let through to it for this long. */
const WAKE_MS = 1000;

const contexts = new Set<AudioContext>();
/** Sounds started and not yet over: what would go on, or still begin, after a return. */
const sounding = new Set<AudioScheduledSourceNode>();
const wakingUntil = new WeakMap<BaseAudioContext, number>();
/** The engines that this suspended when the page was hidden. */
const toResume = new Set<AudioContext>();
/** True while the page is hidden, and for a moment after it is shown again. */
let quiet = false;
/** The end-of-level sound asked for while sounds were unheard: played when they are heard again. */
let held: (() => void) | null = null;
/** Counts the returns, so that an older return's wait ends nothing after the page was hidden again. */
let visit = 0;
let started = false;

/** Sounds that a take-back leaves alone: the music's notes. */
const lasting = new WeakSet<AudioScheduledSourceNode>();
/** What each sound was connected to, as connect() was called: a sound that is cut fades out on its way there. */
const outputs = new WeakMap<AudioScheduledSourceNode, unknown[][]>();
/** The touch or key in whose handling each sound was asked for, if any. */
const askedIn = new WeakMap<AudioScheduledSourceNode, Event>();
/** Take-backs so far, and the last one that the scene has caught up with. */
let takenBack = 0;
let caughtUp = 0;
/** The touch or key that made the last take-back. */
let takeBackAct: Event | undefined;
let catchUpLimit: ReturnType<typeof setTimeout> | null = null;

const stateOf = (c: BaseAudioContext) => c.state as string;

function wake(c: AudioContext) {
  const state = stateOf(c);
  if (state === 'running' || state === 'closed') return;
  wakingUntil.set(c, performance.now() + WAKE_MS);
  try {
    void c.resume().catch(() => {});
  } catch {
    // An engine that can't even be asked stays silent; the return, the touch and the game go on.
  }
}

function unheard(c: BaseAudioContext) {
  if (quiet) return true;
  return stateOf(c) === 'interrupted' && !((wakingUntil.get(c) ?? 0) > performance.now());
}

const cutListeners = new Set<(only?: BaseAudioContext) => void>();

/** Cuts off what is sounding or still to sound: on every engine, or on one. Whoever asked to hear of it is told. */
function cutOff(only?: BaseAudioContext) {
  for (const node of sounding) {
    if (only && node.context !== only) continue;
    sounding.delete(node);
    try {
      node.disconnect();
    } catch {
      // Already disconnected.
    }
  }
  for (const listener of cutListeners) {
    try {
      listener(only);
    } catch {
      // A listener's trouble must not keep the engines from being suspended.
    }
  }
}

function onHidden() {
  quiet = true;
  visit++;
  cutOff();
  for (const c of contexts) {
    if (stateOf(c) !== 'running') continue;
    toResume.add(c);
    void c.suspend().catch(() => {});
  }
}

/** The quiet spell is over: from here on every sound is wanted, and a held one is played now. */
function endQuiet() {
  quiet = false;
  const play = held;
  held = null;
  play?.();
}

function onShown() {
  for (const c of toResume) wake(c);
  toResume.clear();
  // The usual order on an iPhone: the system interrupts the sound as the app goes, before the page hears
  // that it is hidden. Such an engine was not running when this suspended the rest, and stays "interrupted"
  // until the page asks it to resume.
  for (const c of contexts) if (stateOf(c) === 'interrupted') wake(c);
  if (!quiet) return;
  const mine = ++visit;
  const since = performance.now();
  let frames = 0;
  const step = () => {
    if (mine !== visit) return;
    if (++frames > 2 && performance.now() - since >= SOUND_SETTLE_MS) endQuiet();
    else requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
}

function onTouch() {
  if (document.visibilityState === 'hidden') return;
  for (const c of contexts) wake(c);
  if (quiet) {
    // The player is back and playing: from here on every sound is wanted.
    visit++;
    endQuiet();
  }
}

/**
 * Plays a sound that must not be lost: the end of a level, whose card stays on the screen. While sounds are
 * unheard after a return (the burst of late sounds is dropped), it is kept and played when that moment ends;
 * if several are asked for, the last one. At any other time it is played at once.
 */
export function playWhenHeard(play: () => void) {
  if (quiet) held = play;
  else play();
}

/**
 * True while sounds reach the speakers: the page is shown and the moment after a return is over. The music
 * (music.ts) makes no notes while this is false, and starts again once it is true.
 */
export function soundsHeard() {
  return !quiet && (typeof document === 'undefined' || document.visibilityState !== 'hidden');
}

const startListeners = new Set<(node: AudioScheduledSourceNode) => void>();

/**
 * Hears every sound of the game's that is started and reaches the speakers, of every engine: the music dips
 * under them. Returns a function that stops listening. Works once startSoundLife has run.
 */
export function onSoundStart(listener: (node: AudioScheduledSourceNode) => void) {
  startListeners.add(listener);
  return () => void startListeners.delete(listener);
}

/**
 * Hears, at once, each time the sounds that were sounding or still to sound are cut off: with the engine that
 * was cut (it was interrupted), or with none when every engine was (the page was hidden). The music plans its
 * notes many seconds ahead, and must know when they are gone. Returns a function that stops listening.
 */
export function onSoundCut(listener: (only?: BaseAudioContext) => void) {
  cutListeners.add(listener);
  return () => void cutListeners.delete(listener);
}

// ---- A move taken back ----

/** Seconds that a sound cut by a take-back takes to fade out: at once to the ear, and with no click. */
export const TAKE_BACK_FADE_S = 0.03;
/** The longest that sounds stay unheard after a take-back, should the scene never say that it has caught up. */
export const CATCH_UP_LIMIT_MS = 2000;

/** The touch or key being handled right now, if any: the browser's `window.event`. */
const currentAct = (): Event | undefined =>
  typeof window === 'undefined' ? undefined : ((window as unknown as { event?: Event }).event ?? undefined);

/** True while a take-back waits for the scene, and the sound is not the player's own new act. */
function waitingForScene(node: AudioScheduledSourceNode) {
  if (caughtUp >= takenBack || lasting.has(node)) return false;
  const act = currentAct();
  return !act || act === takeBackAct;
}

/** Cuts a sound off with a short fade, on its way to wherever it was connected. */
function fadeOut(node: AudioScheduledSourceNode) {
  const c = node.context;
  const to = outputs.get(node) ?? [];
  outputs.delete(node);
  try {
    node.disconnect();
  } catch {
    // Already disconnected.
  }
  try {
    const now = c.currentTime;
    if (to.length && stateOf(c) === 'running') {
      const fade = c.createGain();
      fade.gain.setValueAtTime(1, now);
      fade.gain.linearRampToValueAtTime(0, now + TAKE_BACK_FADE_S);
      for (const args of to) (AudioNode.prototype.connect as (...a: unknown[]) => unknown).apply(fade, args);
      (AudioNode.prototype.connect as (...a: unknown[]) => unknown).call(node, fade);
    }
    node.stop(now + TAKE_BACK_FADE_S);
  } catch {
    // A sound that cannot be faded is cut off as it is: it was disconnected above.
  }
}

/**
 * Silences the move that is being taken back: Undo, or Restart. The play screen calls it in the very instant the
 * move is taken back (PlayScreen.tsx), whichever way the player did it.
 *
 * - Every sound that is sounding, or was handed to the sound engine to begin later, fades out at once (in
 *   TAKE_BACK_FADE_S): the sad trombone of a loss, the "Oh no!" card's, a splash still to come. Not the music, and
 *   not a sound asked for by the very touch that takes the move back (the Undo button's click).
 * - From now until the scene has caught up (sceneCaughtUp), a sound that is asked for is not heard, unless the
 *   player's own new touch or key asks for it. The scene draws a move a moment after the play screen takes it
 *   back, and up to a second later on a slow device: in between, its timers and frames still play the move that
 *   is gone. A sound that the scene plays once it knows (pieces going back to their places) is heard as always.
 * - The end-of-level sound kept back after a return to the game (playWhenHeard) is dropped.
 *
 * Returns the number of this take-back, for sceneCaughtUp.
 */
export function takeBackSounds(): number {
  const act = currentAct();
  takeBackAct = act;
  held = null;
  for (const node of sounding) {
    if (lasting.has(node) || (act && askedIn.get(node) === act)) continue;
    sounding.delete(node);
    fadeOut(node);
  }
  const mine = ++takenBack;
  if (catchUpLimit) clearTimeout(catchUpLimit);
  catchUpLimit = setTimeout(() => sceneCaughtUp(mine), CATCH_UP_LIMIT_MS);
  return mine;
}

/**
 * The scene has drawn the game as it is after take-back number `taken` (takeBackSounds), and has cancelled what it
 * had planned for the move: sounds are heard again. With no number: every take-back so far (the level is left).
 */
export function sceneCaughtUp(taken = takenBack) {
  if (taken > caughtUp) caughtUp = Math.min(taken, takenBack);
  if (caughtUp >= takenBack && catchUpLimit) {
    clearTimeout(catchUpLimit);
    catchUpLimit = null;
  }
}

/** A sound that a take-back leaves alone: the music marks each of its notes so, before it starts. */
export function keepThroughTakeBack(node: AudioScheduledSourceNode) {
  lasting.add(node);
}

/** Call once, before the first sound. Safe to call again, and where there is no sound engine at all. */
export function startSoundLife() {
  if (started || typeof window === 'undefined' || typeof document === 'undefined') return;
  started = true;
  const w = window as unknown as Record<string, unknown>;

  // Every engine the game makes from here on is known.
  for (const name of ['AudioContext', 'webkitAudioContext']) {
    const Real = w[name] as typeof AudioContext | undefined;
    if (typeof Real !== 'function') continue;
    w[name] = class extends Real {
      constructor(options?: AudioContextOptions) {
        super(options);
        contexts.add(this);
        this.addEventListener('statechange', () => {
          const state = stateOf(this);
          // A call comes in while the game is shown: what this engine was playing must not go on after the call.
          if (state === 'interrupted') cutOff(this);
          // The call is over, the game is still shown, and the system left the engine "suspended" rather than
          // running it again. The game suspends an engine only while hidden (onHidden), so this one is wanted:
          // it is asked to resume now, or the music stays off until the player happens to touch the screen.
          else if (state === 'suspended' && document.visibilityState !== 'hidden') wake(this);
        });
      }
    };
  }

  // Every sound of the game is an oscillator or a buffer, and begins with start().
  for (const name of ['AudioScheduledSourceNode', 'AudioBufferSourceNode', 'OscillatorNode', 'ConstantSourceNode']) {
    const proto = (w[name] as { prototype?: AudioScheduledSourceNode } | undefined)?.prototype;
    if (!proto || !Object.prototype.hasOwnProperty.call(proto, 'start')) continue;
    const realStart = proto.start as (this: AudioScheduledSourceNode, ...args: number[]) => void;
    proto.start = function (this: AudioScheduledSourceNode, ...args: number[]) {
      const act = currentAct();
      if (act) askedIn.set(this, act);
      if (unheard(this.context) || waitingForScene(this)) {
        // Started all the same, so that the game's later stop() is in order; it only reaches no speaker.
        this.disconnect();
      } else {
        sounding.add(this);
        this.addEventListener('ended', () => sounding.delete(this), { once: true });
        for (const listener of startListeners) listener(this);
      }
      return realStart.apply(this, args);
    };
  }

  // Where each sound goes, so that a take-back can fade it out on the way (fadeOut).
  for (const name of ['OscillatorNode', 'AudioBufferSourceNode', 'ConstantSourceNode']) {
    const proto = (w[name] as { prototype?: AudioScheduledSourceNode } | undefined)?.prototype;
    if (!proto || Object.prototype.hasOwnProperty.call(proto, 'connect')) continue;
    Object.defineProperty(proto, 'connect', {
      configurable: true,
      writable: true,
      value: function (this: AudioScheduledSourceNode, ...args: unknown[]) {
        const to = outputs.get(this);
        if (to) to.push(args);
        else outputs.set(this, [args]);
        return (AudioNode.prototype.connect as (...a: unknown[]) => unknown).apply(this, args);
      },
    });
    Object.defineProperty(proto, 'disconnect', {
      configurable: true,
      writable: true,
      value: function (this: AudioScheduledSourceNode, ...args: unknown[]) {
        if (args.length === 0) outputs.delete(this);
        else outputs.set(this, (outputs.get(this) ?? []).filter((was) => was[0] !== args[0]));
        return (AudioNode.prototype.disconnect as (...a: unknown[]) => unknown).apply(this, args);
      },
    });
  }

  document.addEventListener('visibilitychange', () => (document.visibilityState === 'hidden' ? onHidden() : onShown()));
  for (const type of ['pointerdown', 'pointerup', 'touchend', 'click', 'keydown']) {
    window.addEventListener(type, onTouch, { capture: true, passive: true });
  }
}
