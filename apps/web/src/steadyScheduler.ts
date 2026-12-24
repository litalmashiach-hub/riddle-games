/**
 * Keeps React drawing after WebKit has closed the page's message channels.
 *
 * React asks for each piece of work that isn't a direct answer to a tap (a level's code has arrived, a screen has
 * faded out, the next level's scene) by a message through one MessageChannel, made as it loads, and asks again only
 * once that message has arrived. When WebKit's networking process ends while the page stays open, WebKit can close
 * every open channel for good. The message then never comes, and the next level stayed a blank screen until the game
 * was opened again.
 *
 * Where there is a `setImmediate`, React uses that instead. This one sends the same message, with a timer beside it,
 * and whichever comes first does the work. While messages arrive the timer never gets to run. Once one hasn't come in
 * time, the timer waits no longer, until a message arrives again.
 *
 * main.tsx imports this before anything that loads React, which looks for `setImmediate` once, as it loads.
 */
const WAIT_MS = 100;

export function steadyImmediate(): (run: () => void) => void {
  const { port1, port2 } = new MessageChannel();
  const waiting: (() => void)[] = [];
  let timer: ReturnType<typeof setTimeout> | undefined;
  let arrives = true;
  const ask = () => {
    timer = setTimeout(go, arrives ? WAIT_MS : 0, false);
    port2.postMessage(null);
  };
  // One piece of work each time, so an error in one can't lose the next. A late message with none waiting does nothing.
  const go = (byMessage: boolean) => {
    arrives = byMessage;
    clearTimeout(timer);
    const run = waiting.shift();
    if (waiting.length) ask();
    run?.();
  };
  port1.onmessage = () => go(true);
  return (run) => {
    if (waiting.push(run) === 1) ask();
  };
}

const page = globalThis as { setImmediate?: unknown };
if (typeof MessageChannel === 'function' && !page.setImmediate) page.setImmediate = steadyImmediate();
