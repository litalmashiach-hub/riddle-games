import { Component, useCallback, useEffect, useLayoutEffect, useRef, useState, type ErrorInfo, type ReactNode } from 'react';
import { hasTestFlag } from '../appShell';
import { returnFocus } from '../focusReturn';
import { shownFor } from '../shownFor';
import { Button } from './Button';
import { HomeIcon, RestartIcon } from './Icons';
import { stageLost, whenStageBack } from './sceneStage';

/**
 * How long a lost 3D context may stay lost before the player is told. The browser often hands it
 * back within a moment (iOS does so when the app returns from the background), and then nothing shows.
 */
export const CONTEXT_LOST_GRACE_MS = 2500;

/**
 * How long a scene may take for its first drawing before the player is told. A slow device may need
 * well over ten seconds, and until then the loading sign beats the card. The play-through tests
 * (`?debug`, never in the app build) may set another wait, so that they do not hang on the test machine's speed.
 */
export const SCENE_WAIT_MS = 30000;
export const sceneWaitMs = (): number => (hasTestFlag('debug') && (window as any).__sceneWaitMs) || SCENE_WAIT_MS;

/**
 * How long the card must have been on the screen before it takes a touch. It can come up under a finger that was on
 * its way to something else, "Let's go!" say, or while the page stood still and a touch waited. Then that touch was
 * the card's: "Let's go!" did nothing, and on a phone held sideways, where "All levels" lies over a part of it, the
 * level was left and its moves were gone. Until then a touch goes to what lies under the card, as the player meant it.
 */
export const CARD_SETTLES_MS = 500;

interface Props {
  children: ReactNode;
  /** Back to the level map. */
  onExit(): void;
  /** Called when the scene is about to be built again, so the shell can show its loading curtain. */
  onRetry?(): void;
  /** The scene has not been drawn within its wait (see SCENE_WAIT_MS) and still is not. */
  stuck?: boolean;
}

/**
 * Stands around the 3D canvas, so that the player never looks at a blank level.
 *
 * Three things can go wrong with a scene. The device may give no 3D context, or the scene may throw
 * while it is made: both end up as a render error here. Or the context is lost while playing and
 * does not come back. Or the scene is simply never drawn: the shell says so with `stuck`. Either way
 * a card says so in plain words, with two ways out: build the scene again, or go back to the map.
 * The play session lives outside, so trying again keeps the moves.
 *
 * A scene that throws because its context was taken while it, or the context itself, was made (an iPhone does so
 * when its graphics process answers too late or goes away, or the app is sent away as a level opens) is not a
 * broken scene: it is made again by itself when the context is back, as any lost context is waited for, and the
 * card comes only if it stays away.
 */
export function SceneGuard({ children, onExit, onRetry, stuck = false }: Props) {
  // A new attempt gets a new key: the boundary and the level's scene are thrown away and made afresh. The canvas
  // and its 3D context are the sitting's own (sceneStage.ts): the new scene is drawn in them again, unless the
  // context is lost, in which case one new canvas with a new context takes their place.
  const [attempt, setAttempt] = useState(0);
  const [failed, setFailed] = useState(false);
  const [lost, setLost] = useState(false);
  // The scene threw while its context was lost: it is made again when the context is back.
  const [failedWhileLost, setFailedWhileLost] = useState(false);
  const box = useRef<HTMLDivElement>(null);

  // These two events do not bubble, but they can be caught on the way down to the canvas.
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const onLost = () => {
      clearTimeout(timer);
      timer = setTimeout(() => setLost(true), CONTEXT_LOST_GRACE_MS);
    };
    const onRestored = () => {
      clearTimeout(timer);
      setLost(false);
    };
    el.addEventListener('webglcontextlost', onLost, true);
    el.addEventListener('webglcontextrestored', onRestored, true);
    return () => {
      clearTimeout(timer);
      el.removeEventListener('webglcontextlost', onLost, true);
      el.removeEventListener('webglcontextrestored', onRestored, true);
    };
  }, [attempt]);

  const onError = useCallback(() => (stageLost() ? setFailedWhileLost(true) : setFailed(true)), []);
  const retry = () => {
    onRetry?.();
    setFailed(false);
    setLost(false);
    setFailedWhileLost(false);
    setAttempt((n) => n + 1);
  };
  const retryNow = useRef(retry);
  retryNow.current = retry;

  // The canvas has left with the failed scene, so its events no longer pass through the box: the stage tells.
  // The card comes after the same grace as for any lost context, and goes by itself if the context comes back later.
  useEffect(() => {
    if (!failedWhileLost) return;
    const timer = setTimeout(() => setLost(true), CONTEXT_LOST_GRACE_MS);
    const stop = whenStageBack(() => retryNow.current());
    return () => {
      clearTimeout(timer);
      stop();
    };
  }, [failedWhileLost]);

  return (
    <>
      <div ref={box} className="absolute inset-0">
        <SceneBoundary key={attempt} onError={onError}>
          {children}
        </SceneBoundary>
      </div>
      {(failed || lost || stuck) && <SceneMessage onRetry={retry} onExit={onExit} />}
    </>
  );
}

/** Catches an error thrown while the canvas or the scene in it is made or drawn, and shows nothing in its place. */
class SceneBoundary extends Component<{ children: ReactNode; onError(error: unknown): void }, { failed: boolean }> {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  componentDidCatch(error: unknown, info: ErrorInfo) {
    // Kept in the console for whoever looks into it; the player gets the card.
    console.warn('The 3D scene could not be drawn.', error, info.componentStack);
    this.props.onError(error);
  }

  render() {
    return this.state.failed ? null : this.props.children;
  }
}

/**
 * The card itself. It lies over everything else on the play screen, the rules card too. So while it is up,
 * everything under it is out of reach for VoiceOver and the keyboard as well as for a finger: the card takes
 * the focus, and what lies beside it in the page is made inert. Otherwise the focus stays in the covered rules
 * card, which says of itself that it is the only thing on the screen, and VoiceOver never gets to "Try again".
 * When the card goes, the focus goes back to where it was, or to the rules card or a button of the play screen.
 * All of that begins once the card has been seen for a moment (CARD_SETTLES_MS).
 */
function SceneMessage({ onRetry, onExit }: { onRetry(): void; onExit(): void }) {
  const card = useRef<HTMLDivElement>(null);
  const opener = useRef<Element | null>(null);
  const [settled, setSettled] = useState(false);
  useEffect(() => shownFor(CARD_SETTLES_MS, () => setSettled(true)), []);
  // A layout effect, so that what lies under the card takes touches again in the same step that takes the card away.
  // An ordinary effect is cleared up later, once the page has a free moment, and it has none while the scene is built
  // again in a context just handed back. Till then "Let's go!" was in plain sight, and a touch on it did nothing.
  useLayoutEffect(() => {
    if (!settled) return;
    const el = card.current;
    // The loading sign and the hint's line are words alone, with nothing to press: they stay as they are.
    const under = [...(el?.parentElement?.children ?? [])].filter((c) => c !== el && !c.hasAttribute('inert') && c.getAttribute('role') !== 'status');
    opener.current = document.activeElement;
    for (const c of under) c.setAttribute('inert', '');
    return () => {
      for (const c of under) c.removeAttribute('inert');
    };
  }, [settled]);
  useEffect(() => {
    if (!settled) return;
    const el = card.current;
    const root = el?.parentElement;
    if (!el || !root) return;
    el.focus({ preventScroll: true });
    return () => {
      returnFocus({ from: null, opener: opener.current, root, fallbacks: ['[role="dialog"]', 'button[aria-label="Rules"]', 'button[aria-label="Back to levels"]'] });
    };
  }, [settled]);
  return (
    <div
      ref={card}
      style={{ pointerEvents: settled ? undefined : 'none' }}
      role="alertdialog"
      aria-modal="true"
      tabIndex={-1}
      aria-labelledby="scene-message-title"
      aria-describedby="scene-message-text"
      className="absolute inset-0 z-30 flex items-center justify-center outline-none bg-slate-950/90 backdrop-blur-md pb-[max(0.75rem,env(safe-area-inset-bottom))] pl-[max(0.75rem,env(safe-area-inset-left))] pr-[max(0.75rem,env(safe-area-inset-right))] pt-[max(0.75rem,env(safe-area-inset-top))]"
    >
      <div className="panel flex max-h-full w-full max-w-md flex-col overflow-y-auto overscroll-contain rounded-[2rem] p-5 text-center sm:p-6 short:p-4">
        <h2 id="scene-message-title" className="font-display text-3xl font-bold short:text-2xl">
          <span className="block text-5xl short:mr-2 short:inline short:text-2xl" aria-hidden>🙈</span>
          This level can't be shown
        </h2>
        <p id="scene-message-text" className="mt-3 text-white/85 short:mt-2">
          Your device didn't draw the 3D scene this time. Your moves are kept. Try again, or go back and pick a level.
        </p>
        <div className="mt-5 grid grid-cols-2 gap-2 short:mt-3">
          <Button tone="gold" className="!py-3" onClick={onRetry}><RestartIcon />Try again</Button>
          <Button className="!py-3" onClick={onExit}><HomeIcon />All levels</Button>
        </div>
      </div>
    </div>
  );
}
