import type { RiddleLevel, WorldId } from '@riddle/engine';
import { WORLDS } from '@riddle/fx';
import { useEffect, useRef, useState, type ComponentProps } from 'react';
import { Button } from '../components/Button';
import { HomeIcon, RestartIcon } from '../components/Icons';
import { ENDLESS_TITLE } from '../endless/card';
import { reloadAsLastResort, reloadIfPublishedAgain, reloadToTryAgain } from '../freshPage';
import { endlessLoaded, loadEndless, loadPlayScreen, playScreenLoaded } from '../levelPreload';
import type { LevelEntry } from '../levels';
import { watchForSilence } from '../silentLine';
// The type alone: the play screen's code is fetched below, when a level is opened.
import type { PlayScreen } from './PlayScreen';

type PlayProps = Omit<ComponentProps<typeof PlayScreen>, 'level'>;

/**
 * How long a level may take to arrive before the screen says that it is loading. A level that is here within
 * this time (one fetched ahead, or any level on a quick device) shows no loading sign at all, and a screen
 * reader hears none.
 */
export const LOADING_SIGN_AFTER_MS = 300;

interface Ready {
  Play: typeof PlayScreen;
  level: RiddleLevel;
}

/** What the gate needs to show the level, if all of it is already here. */
function here(entry: LevelEntry): Ready | null {
  const Play = playScreenLoaded();
  const level = entry.level?.loaded();
  return Play && level ? { Play, level } : null;
}

/**
 * Stands before the play screen: a level's code, and the play screen's own, come when the level is opened
 * (docs/level-loading.md). Until both are here it shows the world's colours and, after a moment, a calm
 * loading sign; then the play screen, which the level's saved moves come back into as before. If the code
 * can't be fetched, a card says so, with a way to try again and a way back to the map: never a blank screen.
 * On the website, a page left behind by a newer version of the game reloads itself instead, once (freshPage.ts).
 * A new try, from the card or from the map, asks for the level's file under a new address, so that Safari's
 * engine fetches it again (freshImports.ts); in the app, a pressed new try that fails all the same reloads the
 * page, as the last resort.
 *
 * Give it a `key` per level, so that each level opened is a new gate.
 */
export function LevelGate({ entry, onOpened, ...play }: { entry: LevelEntry; onOpened?(): void } & PlayProps) {
  return (
    <Gate
      onReady={onOpened}
      world={entry.world}
      mark={entry.number}
      opening={`Opening level ${entry.number}`}
      failed="This level didn't open"
      onExit={play.onExit}
      here={() => here(entry)}
      load={() => Promise.all([loadPlayScreen(), entry.level!.load()]).then(([Play, level]) => ({ Play, level }))}
    >
      {({ Play, level }) => <Play level={level} {...play} />}
    </Gate>
  );
}

/**
 * The same gate before Endless Jugs (apps/web/src/endless): its riddles are played in level 3's scene, so its
 * code needs the play screen and level 3, and comes with them when its card is opened.
 */
export function EndlessGate({ onExit }: { onExit(): void }) {
  return (
    <Gate world="meadow" mark="∞" opening={`Opening ${ENDLESS_TITLE}`} failed={`${ENDLESS_TITLE} didn't open`} onExit={onExit} here={endlessLoaded} load={loadEndless}>
      {(Endless) => <Endless onExit={onExit} />}
    </Gate>
  );
}

interface GateProps<T> {
  /** The world whose colours the wait wears. */
  world: WorldId;
  /** The big faint sign in the corner: a level's number. */
  mark: number | string;
  /** The loading sign's words. */
  opening: string;
  /** The title of the card for a load that failed. */
  failed: string;
  onExit(): void;
  /**
   * Called once, when what was wanted is here and shown. Until then nothing of it was played: leaving the gate
   * before that keeps a level's saved moves (App.tsx).
   */
  onReady?(): void;
  /** What is wanted, if it is already here. */
  here(): T | null | undefined;
  /** Fetches it. Called anew for each try. */
  load(): Promise<T>;
  children(got: T): React.ReactNode;
}

function Gate<T>({ world, mark, opening, failed: failedTitle, onExit, onReady, here, load, children }: GateProps<T>) {
  const [ready, setReady] = useState<{ got: T } | null>(() => {
    const got = here();
    return got ? { got } : null;
  });
  const [failed, setFailed] = useState(false);
  const [tries, setTries] = useState(0);
  /** The number of the last try that "Try again" asked for in place. */
  const pressedTry = useRef(-1);
  const waiting = !ready;
  /** False once the gate has left the screen. */
  const shown = useRef(true);
  useEffect(() => {
    shown.current = true;
    return () => {
      shown.current = false;
    };
  }, []);
  useEffect(() => {
    if (!waiting) return;
    let live = true;
    const asked = pressedTry.current === tries;
    // No answer at all, not even a failure: the card too. The level still opens by itself if its files come after all.
    const stopWatching = watchForSilence(() => setFailed(true));
    load().then(
      (got) => {
        if (live) setReady({ got });
      },
      (e) => {
        stopWatching();
        // Kept in the console for whoever looks into it; the player gets the card.
        console.warn(`${opening}: the code could not be loaded.`, e);
        // A new try that the player asked for failed too: in the app, a fresh page (freshPage.ts).
        if (asked && reloadAsLastResort(() => live)) return;
        // If the game was published again under this open page, its files are gone for good: the new page is
        // fetched, and opens this level. Otherwise the card (freshPage.ts).
        void reloadIfPublishedAgain(() => live).then((reloading) => {
          if (!reloading && live) setFailed(true);
        });
      },
    );
    return () => {
      live = false;
      stopWatching();
    };
    // `load` and `opening` are the same for the life of a gate (it has a key per level).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tries, waiting]);

  const isReady = !!ready;
  const readyCalled = useRef(false);
  useEffect(() => {
    if (!isReady || readyCalled.current) return;
    readyCalled.current = true;
    onReady?.();
    // `onReady` is the same for the life of a gate (it has a key per level).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isReady]);

  if (ready) return <>{children(ready.got)}</>;
  return (
    <LevelCurtain world={world} mark={mark}>
      {failed ? (
        <LoadFailed
          title={failedTitle}
          onExit={onExit}
          onRetry={() => {
            // The loading sign again; then a fresh page where one can be had, else a new try in place. No fresh page
            // if the level came after all while the page was asked for: the player may be in it already.
            setFailed(false);
            void reloadToTryAgain(() => shown.current && !readyCalled.current).then((reloading) => {
              if (reloading) return;
              setTries((n) => (pressedTry.current = n + 1));
            });
          }}
        />
      ) : (
        <LoadingSign key={tries} words={opening} onExit={onExit} />
      )}
    </LevelCurtain>
  );
}

/** The world's colours and the level's number, as the play screen's own curtain shows them: one takes over from the other unseen. */
function LevelCurtain({ world, mark, children }: { world: WorldId; mark: number | string; children: React.ReactNode }) {
  return (
    <div data-testid="level-gate" className="relative h-full w-full select-none overflow-hidden" style={{ background: WORLDS[world].uiGradient }}>
      <div className="absolute inset-0 bg-[radial-gradient(120%_80%_at_100%_0%,rgb(255_255_255/0.3),transparent_60%)]" />
      <div aria-hidden className="absolute -bottom-[0.18em] right-[4%] font-display text-[min(70vh,24rem)] font-bold leading-none text-white/15">{mark}</div>
      {children}
    </div>
  );
}

/**
 * The loading sign. Its place in the page is a polite live region from the start, and empty: a screen reader
 * says the words when they are put in, after it has finished what it was saying, and the focus is left where
 * it is. With Reduce Motion the dots stand still and the words are simply there (index.css).
 */
function LoadingSign({ words, onExit }: { words: string; onExit(): void }) {
  const [late, setLate] = useState(false);
  useEffect(() => {
    const t = setTimeout(() => setLate(true), LOADING_SIGN_AFTER_MS);
    return () => clearTimeout(t);
  }, []);
  return (
    <>
      {/* The way back, where the play screen has it. */}
      {late && (
        <div className="safe-top fade-in absolute left-0 top-0 z-10 p-3 sm:p-4 short:pt-2">
          <Button onClick={onExit} tone="readout" aria-label="Back to levels" className="!px-3">
            <HomeIcon />
          </Button>
        </div>
      )}
      <div role="status" data-testid="level-loading" className="pointer-events-none absolute inset-0 grid place-items-center px-4">
        {late && (
          <div className="fade-in flex items-center gap-3 rounded-full bg-[rgb(15_34_54/0.8)] px-5 py-2 text-center font-display text-lg font-semibold text-white ring-1 ring-white/15 contrast-more:bg-[rgb(15_34_54/0.95)] contrast-more:ring-white/50">
            <span className="loading-dots shrink-0" aria-hidden>
              <i /><i /><i />
            </span>
            {words}
          </div>
        )}
      </div>
    </>
  );
}

/** The card for a level whose code could not be fetched. It takes the focus, so a screen reader starts at it. */
function LoadFailed({ title, onRetry, onExit }: { title: string; onRetry(): void; onExit(): void }) {
  const card = useRef<HTMLDivElement>(null);
  useEffect(() => card.current?.focus({ preventScroll: true }), []);
  return (
    <div
      ref={card}
      role="alertdialog"
      aria-modal="true"
      tabIndex={-1}
      aria-labelledby="level-load-title"
      aria-describedby="level-load-text"
      className="absolute inset-0 z-30 flex items-center justify-center bg-slate-950/90 pb-[max(0.75rem,env(safe-area-inset-bottom))] pl-[max(0.75rem,env(safe-area-inset-left))] pr-[max(0.75rem,env(safe-area-inset-right))] pt-[max(0.75rem,env(safe-area-inset-top))] windowed:pt-[max(0.75rem,env(safe-area-inset-top),var(--window-controls-top,0px))] outline-none"
    >
      <div className="panel flex max-h-full w-full max-w-md flex-col overflow-y-auto overscroll-contain rounded-[2rem] p-5 text-center sm:p-6 short:p-4">
        <h2 id="level-load-title" className="font-display text-3xl font-bold short:text-2xl">
          <span className="block text-5xl short:mr-2 short:inline short:text-2xl" aria-hidden>🧩</span>
          {title}
        </h2>
        <p id="level-load-text" className="mt-3 text-white/85 contrast-more:text-white short:mt-2">
          Its files couldn't be read this time. Try again, or go back and pick a level.
        </p>
        <div className="mt-5 grid grid-cols-2 gap-2 short:mt-3">
          <Button tone="gold" className="!py-3" onClick={onRetry}><RestartIcon />Try again</Button>
          <Button className="!py-3" onClick={onExit}><HomeIcon />All levels</Button>
        </div>
      </div>
    </div>
  );
}
