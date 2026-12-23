/**
 * Keeps React drawing when Safari's engine drops the page's message channel.
 *
 * React asks for each piece of work that isn't a direct answer to a tap (a level's code has arrived, a screen has
 * faded out, the next level's scene) by one message through one MessageChannel, made as it loads, and asks again
 * only once that message has arrived. When iOS ends WebKit's networking process while the page stays open, iOS 26.6
 * and later close every open channel for good (WebKit bug 327470): the message never comes, and the next level
 * stayed a blank screen until the app was closed.
 *
 * React uses `setImmediate` instead where there is one. This one sends the same message, with a timer beside it, and
 * whichever comes first does the work. While messages arrive, the timer is only a backstop; once one has failed to
 * come in time, the timer runs at once, until a message arrives again.
 *
 * Imported before anything that loads React (main.tsx): it looks for `setImmediate` once, as it loads.
 */
const WAIT_MS = 100;

export function steadyImmediate(Channel: typeof MessageChannel, wait = WAIT_MS): (run: () => void) => void {
  const { port1, port2 } = new Channel();
  let arrives = true;
  let due: (() => void) | null = null;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const go = (byMessage: boolean) => {
    arrives = byMessage;
    clearTimeout(timer);
    const run = due;
    due = null;
    run?.();
  };
  port1.onmessage = () => go(true);
  return (run) => {
    due = run;
    timer = setTimeout(() => go(false), arrives ? wait : 0);
    port2.postMessage(null);
  };
}

const page = globalThis as { setImmediate?: unknown };
if (typeof MessageChannel === 'function' && !page.setImmediate) page.setImmediate = steadyImmediate(MessageChannel);
