import { APP_SHELL } from './appShell';
import { visibleTimeout } from './visibleTimeout';

/*
 * A connection that dies without the browser noticing (docs/level-loading.md, "The connection dies unnoticed").
 *
 * A phone that changes its network can leave the page with a connection that never answers again and never breaks
 * either. All the files of a level wait on that one connection, and a browser looks whether it still lives only
 * when something new is asked for. The game asks for nothing new while a level is on its way, so "Opening level"
 * stood for good, though the line was long back.
 */

/** Nothing heard for this long: something new is asked for. */
const KNOCK_AFTER_MS = 15_000;
/** Nothing heard for this long, no answer to that either: the player gets the card. */
const GIVE_UP_AFTER_MS = 45_000;
/** The answers in a row that count while no file comes: three minutes' worth. The whole game takes half of that at 160 kbit/s. */
const ANSWERS_THAT_COUNT = 10;

/**
 * While a level is on its way: calls `onSilence` once nothing was heard from the network for GIVE_UP_AFTER_MS,
 * counted while the page is shown. What is heard is a file that has arrived, or the answer to a small question
 * that is asked in every longer pause: on a slow line a file can take longer than that. Where the question makes
 * the browser find its connection dead, it gives the waiting files up, which brings the card by the usual way
 * (LevelGate.tsx), or it fetches them again by itself.
 *
 * Not in the app: its files are in its bundle. Returns the cancel.
 */
export function watchForSilence(onSilence: () => void): () => void {
  if (APP_SHELL) return () => {};
  let watching = true;
  let answers = 0;
  let timers: (() => void)[] = [];
  const cancelTimers = () => timers.forEach((cancel) => cancel());
  const heard = () => {
    cancelTimers();
    timers = [visibleTimeout(knock, KNOCK_AFTER_MS), visibleTimeout(giveUp, GIVE_UP_AFTER_MS)];
  };
  const knock = () => {
    ask('HEAD').then(
      () => {
        if (watching && ++answers <= ANSWERS_THAT_COUNT) heard();
      },
      () => {},
    );
  };
  const files = new PerformanceObserver((list) => {
    // The game fetches its files by `import`: a `fetch` is a question of ours.
    if ((list.getEntries() as PerformanceResourceTiming[]).every((e) => e.initiatorType === 'fetch')) return;
    answers = 0;
    heard();
  });
  const stop = () => {
    watching = false;
    files.disconnect();
    cancelTimers();
  };
  const giveUp = () => {
    stop();
    // Safari's engine on Linux puts all else that is asked for on the dead connection too, a new page included. Only
    // a POST gets a new one, which "Try again" then uses. A static host refuses it, which is answer enough.
    ask('POST').catch(() => {});
    onSilence();
  };
  files.observe({ type: 'resource' });
  heard();
  return stop;
}

/** Asks the game's own address, sending nothing with it. Not by GET: the offline worker answers that from its copy, without the network. */
const ask = (method: 'HEAD' | 'POST') => fetch('./', { method, cache: 'no-store' });
