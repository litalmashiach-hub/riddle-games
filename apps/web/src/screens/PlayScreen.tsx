import { createSession, guideLearned, starsFor, type RiddleLevel } from '@riddle/engine';
import { HeldTaps, WORLDS, WorldStage, musicLevelEnded, playWhenHeard, reducedMotion, restartView, restingPose, sceneCaughtUp, sfx, steadyClock, takeBackSounds, useSettings, viewTurned } from '@riddle/fx';
import { HeldTapNote } from '@riddle/props';
import { OrbitControls } from '@react-three/drei';
import { useFrame, useThree } from '@react-three/fiber';
import { AnimatePresence, motion, useIsPresent, type Variants } from 'motion/react';
import { Suspense, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useStore } from 'zustand';
import * as THREE from 'three';
import { watchMoves } from '../haptics';
import { sceneTaps } from '../sceneTaps';
import { APP_SHELL, hasTestFlag } from '../appShell';
import { Button } from '../components/Button';
import { GuideOverlay, GuideTracker } from '../components/FirstPlayGuide';
import { GraphicsSwitch } from '../components/GraphicsSwitch';
import { ReleaseOnLeave } from '../components/ReleaseOnLeave';
import { SceneCanvas } from '../components/SceneCanvas';
import { SceneGuard, sceneWaitMs } from '../components/SceneGuard';
import { visibleTimeout } from '../visibleTimeout';
import { BulbIcon, HomeIcon, InfoIcon, RedoIcon, RestartIcon, SoundIcon, TurnPhoneIcon, UndoIcon } from '../components/Icons';
import { Stars } from '../components/Stars';
import { hintLine, hintOutlived, restartLeads, winLine } from '../hint';
import { hyphenParts } from '../hyphenParts';
import { firstFocusable, placeFocus, returnFocus } from '../focusReturn';
import { useKeyboardLikely } from '../keyboard';
import { fitFor } from '../cameraFit';
import { keepPressedPlace, pressedPlace, PRESS_MARGIN, type KeptPlace, type Place } from '../cardLeave';
import { forgetLostPointers } from '../lostPointers';
import { currentTextGrowth, useTextGrown } from '../textSize';
import { useWholeLines } from '../wholeLines';
import { useHowToPlace } from '../rulesPlace';
import { HINT_FADE, HINT_SLIDE, HINT_SPRING, seen, useLiftClear, type NamedBox } from '../hintPlace';
import { TIP_SLIDE, useTipClear } from '../tipPlace';
import { boardBoxes, namedBoxes, type StageView } from '../hintNamed';
import { hintPlaceNames } from '../placeNames';
import { DrawOnChange } from '../components/DrawOnChange';
import { MovesList } from '../components/MovesList';
import { hasMovesList } from '../movesList';
import { restartDoes } from '../restart';
import { moveCounterName } from '../spoken';
import { keepLevelSaved, resumeLevel } from '@riddle/engine';

/** Tablets have very sharp screens; 1.5x looks the same to the eye and runs much smoother. */
const TOUCH = typeof window !== 'undefined' && navigator.maxTouchPoints > 0;

/**
 * The turn-your-phone tip slides down and fades in, and leaves the same way, up. When a hint ends it (`cut`, given
 * through AnimatePresence's `custom`, since the leaving tip keeps its last props) or the phone is turned, it is gone in
 * the same frame.
 *
 * It slides on the hint's own spring (`HINT_SPRING`), which never goes past either end, so it stays inside the
 * `TIP_SLIDE` that tipPlace.ts keeps clear. The motion library's own spring dropped it about 2 pixels below its place
 * before it settled, and on leaving carried it as far above its slide. The fade is the library's own, as it was.
 */
const TIP_MOVE = { y: HINT_SPRING, opacity: HINT_FADE };
const TIP_MOTION: Variants = {
  away: { y: -TIP_SLIDE, opacity: 0 },
  up: { y: 0, opacity: 1, transition: TIP_MOVE },
  gone: (cut: boolean) => (cut ? { opacity: 0, transition: { duration: 0 } } : { y: -TIP_SLIDE, opacity: 0, transition: TIP_MOVE }),
};

/** Where the turn-your-phone tip has something to say: a phone held upright, or a window as narrow. */
const UPRIGHT_PHONE = '(orientation: portrait) and (max-width: 600px)';

interface Props {
  level: RiddleLevel;
  onExit(): void;
  onNext?: () => void;
  /** Called when the win card comes up, with the run's stars. */
  onSolved(stars: number): void;
  /**
   * Called at the winning move itself, before the celebration and the win card, with the run's stars: the place
   * to keep the win, so that a game closed in the celebration (iOS may close an app in the background) keeps it.
   * Not for a riddle that keeps nothing. Called again only for another winning move after an Undo of the win.
   */
  onWon?(stars: number): void;
  /** For the last level when every other one is solved: the line on its win card that says the game is finished. */
  finale?: string;
  /** True when this win's card is to say that the browser can't save the stars (App.tsx). */
  unsaved?: boolean;
  /** True once this level's first-play guide has been shown on this device. */
  guideSeen?: boolean;
  /** Called the moment the first-play guide shows, so it is never shown again. */
  onGuideSeen?: () => void;
  /** What the screen calls this riddle, before its number: "Level", or "Riddle" in the endless mode. */
  noun?: string;
  /** The words on the win card's button to `onNext`. */
  nextLabel?: string;
  /**
   * True for a riddle that must leave nothing on the device: the endless mode's (docs/endless-jugs.md).
   * Its moves are not kept as a level's are (levelSave.ts in the engine), and no save is read for it. Whatever
   * else the play screen comes to keep must be skipped when this is set; e2e/tests/endless-jugs.spec.ts holds that.
   */
  keepsNothing?: boolean;
}

export function PlayScreen({ level, onExit, onNext, onSolved, onWon, finale, unsaved = false, guideSeen = false, onGuideSeen, noun = 'Level', nextLabel = 'Next level', keepsNothing = false }: Props) {
  // A level left unfinished comes back as the player left it: moves, redo list and hints (levelSave.ts in the
  // engine). The save follows every move from then on, and is cleared on a win, a restart or leaving; a loss is
  // kept as one Undo leaves it. A win is kept at its move (`onWon`), before the save is cleared.
  // Not a riddle that keeps nothing (the endless mode's): it is neither read from a save nor written to one.
  const session = useMemo(() => createSession(level, keepsNothing ? null : resumeLevel(level)), [level, keepsNothing]);
  const onWonNow = useRef(onWon);
  onWonNow.current = onWon;
  // False from the moment the player leaves the level (Back to levels, Next level, the browser's back): its screen
  // fades out for 0.4 s or more after that (App.tsx), and in that time it writes no save, keeps no win and takes no
  // tap, held or new. Leaving cleared the save; a move that landed in the fade used to write it back, and the next
  // start of the app with no address opened the level just left. Read as this draws, ahead of any effect.
  const present = useIsPresent();
  const leftNow = useRef(!present);
  leftNow.current = !present;
  useEffect(
    () => (keepsNothing ? undefined : keepLevelSaved(session, { onWon: (n) => onWonNow.current?.(n), left: () => leftNow.current })),
    [session, keepsNothing],
  );
  // `?debug` exposes the session for automated play-tests: window.__riddle.getState().play(move)
  useEffect(() => {
    if (hasTestFlag('debug')) (window as any).__riddle = session;
  }, [session]);
  // The app's touch response for each move (nothing on the website).
  useEffect(() => watchMoves(session), [session]);
  // A move taken back (Undo, also from the "Oh no!" card or a key, or Restart) is silenced in that very instant:
  // what it still had sounding or planned to sound is cut off, and the scene's sounds stay unheard until it has
  // caught up (SoundsCaughtUp, in the canvas). Every level's sounds, in one place (soundLife.ts, takeBackSounds).
  const takenBack = useRef(0);
  useEffect(() => {
    const stop = session.subscribe((now, was) => {
      if (now.moves.length < was.moves.length || now.resetCount !== was.resetCount) takenBack.current = takeBackSounds();
    });
    return () => {
      stop();
      // Leaving the level: nothing waits for its scene any more.
      sceneCaughtUp();
    };
  }, [session]);
  const s = useStore(session);
  const state = s.history[s.history.length - 1];
  const previous = s.history.length > 1 ? s.history[s.history.length - 2] : null;
  const lastMove = s.moves.length ? s.moves[s.moves.length - 1] : null;
  const moveCount = s.moves.length;
  const [showRules, setShowRules] = useState(true);
  // Beside "Let's go!" or below the rules: where the rules card's how-to words fit (rulesPlace.ts).
  const howToPlace = useHowToPlace<HTMLDivElement>();
  const starLine = level.starLine ?? `Solve it in ${level.bestMoves} ${level.moveNoun}, with no hint, for three stars.`;
  // False until the scene has drawn its first frames; a curtain in the world's colours covers the wait.
  const [sceneReady, setSceneReady] = useState(false);
  // True when the scene's first drawing has taken longer than its wait: the guard then says so, over the curtain.
  const [sceneStuck, setSceneStuck] = useState(false);
  // False until the camera's fly-in has landed: until then everything in the scene stands elsewhere on the screen.
  // False again when the scene is built anew ("Try again"): its camera flies in once more.
  const [landed, setLanded] = useState(false);
  const [hintText, setHintText] = useState<string | null>(null);
  const hintUp = useRef(false);
  hintUp.current = !!hintText;
  // Upright phones show the whole scene but small: suggest turning sideways, once per visit (shown below, where the
  // rules card is known). `tipCut`: a hint or the turn itself ended it, so it goes at once, with no slide or fade.
  const [rotateTip, setRotateTip] = useState(false);
  const [tipCut, setTipCut] = useState(false);
  // How many times Hint was asked: each ask places the toast again and is read out again, even with the same words and
  // the toast still up. The session counts a hint once, however often it is shown (session.ts, askHint).
  const [hintAsks, setHintAsks] = useState(0);
  const showHint = (line: string | null) => {
    setHintText(line);
    setHintAsks((n) => n + 1);
    // A hint ends the turn-your-phone tip at once: grown words on a small phone held upright brought the hint over
    // the tip's first line. The player asked for the hint; the tip was only a passing word.
    if (line) {
      setTipCut(true);
      setRotateTip(false);
    }
  };
  // The hint toast steps up over any scene button it would cover (hintPlace.ts): grown words make it taller.
  const playRoot = useRef<HTMLDivElement>(null);
  const topBar = useRef<HTMLDivElement>(null);
  const hintPill = useRef<HTMLDivElement>(null);
  // The bottom controls: held sideways, they sit beside the toast, and it keeps clear of them at its sides.
  const bottomBar = useRef<HTMLDivElement>(null);
  // What the hint names, on the page: its marks in the scene and the board numbers its words count by. The toast
  // keeps clear of them too (hintNamed.ts). Read through HintEyes, inside the canvas, each time the toast is placed.
  const stage = useRef<StageView | null>(null);
  const hintNamed = useRef<(() => NamedBox[]) | null>(null);
  const hintPlaces = useMemo(() => hintPlaceNames(hintText ?? ''), [hintText]);
  // Grown, the toast also keeps off the board as measured, where a place allows it (hintNamed.ts, `boardBoxes`): at
  // the standard size it is one line at the bottom, and is placed as before.
  hintNamed.current = () => (stage.current ? namedBoxes(stage.current, hintPlaces, currentTextGrowth() > 1) : []);
  useLiftClear(!!hintText, hintAsks, hintPill, playRoot, topBar, bottomBar, hintNamed);
  // The hint's Close takes the toast away, and the focus with it. VoiceOver goes on from Hint, where the player
  // asked for it, not from the top of the screen; Rules if Hint can't be used now. A tap shows no ring (focusReturn.ts).
  const closeHint = () => {
    setHintText(null);
    const to = firstFocusable(playRoot.current, [HINT_BUTTON, RULES_BUTTON]);
    if (to) placeFocus(to);
  };
  const { quality, sound, toggleSound } = useSettings();
  const look = WORLDS[level.world];
  const stars = s.status.kind === 'won' ? starsFor(moveCount, level.bestMoves, s.hintsUsed) : 0;

  // First-play guide: only on a level that has one, only if it was never shown here, and only until the move it
  // teaches, a skip, or leaving the level. Decided once, on opening, so marking it seen does not take it away.
  // Between those it follows the player: the level says what to ring for the position on screen and what is
  // picked, so it steps aside during play and comes back after a loss and an Undo, or a Restart.
  const [guideOn, setGuideOn] = useState(() => !!level.guide && !guideSeen);
  const [picked, setPicked] = useState<string | null>(null);
  const guideRing = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (level.guide && guideLearned(level.guide, s.moves, s.history)) setGuideOn(false);
  }, [level.guide, s.moves, s.history]);
  // Skip takes the guide away, and the focus with it. VoiceOver goes on from Rules, the last button of the top bar:
  // the next swipe is the moves list (MovesList), where a VoiceOver player makes the first move. Not a move button
  // itself: a focus inside that list shows it on the screen, and a player who tapped Skip would see it open. Back to
  // levels if Rules can't take the focus. A tap shows no ring (focusReturn.ts).
  const skipGuide = () => {
    setGuideOn(false);
    const to = firstFocusable(playRoot.current, [RULES_BUTTON, 'button[aria-label="Back to levels"]']);
    if (to) placeFocus(to);
  };

  // End-of-level sounds and saving.
  useEffect(() => {
    if (!s.ended) return;
    // The win is kept first, before any sound: nothing the sound engine does can come between a win and its stars.
    if (s.status.kind === 'won') onSolved(stars);
    // The music dips under the card's fanfare or trombone, and the level's own end scene.
    musicLevelEnded();
    // Kept, not dropped, when the level ends in the first moment after the player comes back to the game.
    if (s.status.kind === 'won') playWhenHeard(sfx.win);
    else if (s.status.kind === 'lost') playWhenHeard(sfx.lose);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [s.ended]);

  // The tip is tried once a level, as its rules card first closes. Opening and closing the rules later in the level
  // never brings it, so it can't come in the middle of play (after H with the card up, then the hint closed).
  const [tipTried, setTipTried] = useState(false);
  /** The moves the level opened with: some, where a level left unfinished comes back. */
  const openedWith = useRef(moveCount);
  // Its 4.5 seconds run on if the rules open meanwhile: only leaving the level stops them, so it never stays up.
  const tipTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => () => clearTimeout(tipTimer.current), []);
  useEffect(() => {
    if (showRules || tipTried) return;
    // Not in the app: it holds an iPhone sideways, so an upright window there is an iPad, which the words do not fit.
    // Not over a hint already up (H on a keyboard works with the rules card up): it is kept for the next level.
    if (APP_SHELL || hintUp.current || moveCount !== openedWith.current || s.busy || !window.matchMedia(UPRIGHT_PHONE).matches) return setTipTried(true);
    // What it would cover is measured once, so it waits for the scene, and for the camera to land. A player who moves
    // first (above), or leaves, gets it in the next level.
    if (!sceneReady || !landed || leftNow.current) return;
    setTipTried(true);
    try {
      if (sessionStorage.getItem('riddle-rotate-tip')) return;
      sessionStorage.setItem('riddle-rotate-tip', '1');
    } catch {
      /* private mode: show it anyway */
    }
    setRotateTip(true);
    tipTimer.current = setTimeout(() => setRotateTip(false), 4500);
  }, [showRules, tipTried, sceneReady, landed, moveCount, s.busy]);
  // Once the phone is turned, the tip has done its work and goes at once. The motion library takes it away a frame late:
  // `landscape:invisible` on it keeps it out of that first sideways picture too.
  useEffect(() => {
    if (!rotateTip) return;
    const upright = window.matchMedia(UPRIGHT_PHONE);
    const turned = () => {
      if (upright.matches) return;
      setTipCut(true);
      setRotateTip(false);
    };
    turned();
    upright.addEventListener('change', turned);
    return () => upright.removeEventListener('change', turned);
  }, [rotateTip]);
  // The tip steps down below what a level pins under the top bar (level 5's clock, level 12's ledger), which stays put.
  // Where no step leaves it clear (level 12's columns, with the words grown), or it would cover what the player needs
  // (the pieces, their buttons and name tags, a board's numbers), it goes at once, unseen, and is kept for the next
  // level, as over a hint.
  const rotateTipHolder = useRef<HTMLDivElement>(null);
  const underTip = () => {
    const scene = playRoot.current?.querySelector('canvas')?.parentElement?.parentElement;
    if (!stage.current || !scene) return null;
    return [...boardBoxes(stage.current), ...[...scene.querySelectorAll('button, [data-hint-avoid]')].filter(seen).map((b) => b.getBoundingClientRect())];
  };
  useTipClear(rotateTip, rotateTipHolder, underTip, () => {
    clearTimeout(tipTimer.current);
    setTipCut(true);
    setRotateTip(false);
    try {
      sessionStorage.removeItem('riddle-rotate-tip');
    } catch {
      /* private mode: nothing was kept */
    }
  });

  // The hint stays until the player closes it, or until it leaves with the position it spoke of, or when a win or
  // loss card comes. It used to leave by itself after five seconds: a slow reader asked again, and (before a shown
  // hint was counted once) paid a second hint for it.
  useEffect(() => session.subscribe((now, before) => { if (hintOutlived(before, now)) setHintText(null); }), [session]);

  // Restart before the first move puts back a view the player turned (restart.ts), and nothing else: there is no move
  // to take back. The view's own restarts are counted here, beside the level's, for the CameraRig.
  const [viewTurnedNow, setViewTurnedNow] = useState(false);
  const [viewResets, setViewResets] = useState(0);
  const restartAction = restartDoes(moveCount, s.future.length, viewTurnedNow);
  const restart = () => {
    const now = session.getState();
    if (restartDoes(now.moves.length, now.future.length, true) === 'level') now.restart();
    else setViewResets((n) => n + 1);
  };
  const restartRef = useRef(restart);
  restartRef.current = restart;

  // Keyboard: Z / Ctrl+Z undo, Y redo, R restart, H hint. Not once the player has left the level: as it fades out,
  // its screen ignores keys as it ignores taps (`leftNow`).
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (leftNow.current) return;
      const k = e.key.toLowerCase();
      if (k === 'z') session.getState().undo();
      else if (k === 'y') session.getState().redo();
      else if (k === 'r') restartRef.current();
      else if (k === 'h') showHint(hintLine(session.getState()));
      else if (k === 'escape') setShowRules(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [session]);

  // The HUD steps aside while a card (rules, win or lose) is up: the card has every button the player needs.
  const cardOpen = showRules || (s.ended && s.status.kind !== 'playing');

  const guideStep = guideOn && level.guide && !cardOpen && sceneReady && tipTried && !rotateTip && !s.busy && !s.ended ? level.guide.stepFor(state, picked) : null;
  const guideShown = guideStep != null;
  useEffect(() => {
    if (guideShown) onGuideSeen?.();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [guideShown]);

  // With grown words the win and loss cards' buttons are pinned below its words, which scroll if they must.
  const grown = useTextGrown();
  // The win card's buttons stand apart from its words, always in view, when the words are many: grown, or with the
  // line that the stars can't be saved.
  const wonApart = grown || unsaved;
  const wonButtons = (
    <div className={`grid gap-2 ${grown ? 'mt-2' : 'mt-5 short:mt-3'}`}>
      {onNext && <Button tone="gold" className="!py-3 text-lg short:!py-2.5" onClick={onNext}>{nextLabel}</Button>}
      <div className="grid grid-cols-2 gap-2">
        <Button onClick={s.restart}>Play again</Button>
        <Button onClick={onExit}>All levels</Button>
      </div>
    </div>
  );

  // A loss that one Undo can't save leads with Restart, in a level that asks for it.
  const lostLeadsRestart = useMemo(() => s.ended && restartLeads(s), [s.ended, s.history, s.status, s.level]);
  const lostButtons = (
    <div className={`grid grid-cols-2 gap-2 ${grown ? 'mt-2' : 'mt-5 short:mt-4'}`}>
      {lostLeadsRestart ? (
        <>
          <Button tone="gold" onClick={s.restart}><RestartIcon />Restart</Button>
          <Button onClick={s.undo}><UndoIcon />Undo</Button>
        </>
      ) : (
        <>
          <Button tone="gold" onClick={s.undo}><UndoIcon />Undo</Button>
          <Button onClick={s.restart}><RestartIcon />Restart</Button>
        </>
      )}
    </div>
  );

  const Scene = level.Scene;
  const cam: NonNullable<RiddleLevel['camera']> = level.camera ?? { position: [0, 8, 12], target: [0, 0, 0], fov: 42 };

  return (
    <div ref={playRoot} className="relative h-full w-full select-none overflow-hidden" style={{ background: look.fog }}>
      {/* Never a blank level: a scene that can't be drawn, or loses its 3D context, says so and offers two ways out. */}
      <SceneGuard onExit={onExit} onRetry={() => { setSceneReady(false); setSceneStuck(false); setLanded(false); }} stuck={sceneStuck && !sceneReady}>
      {/* The sitting's one canvas and 3D context, put into this screen while the level is open (SceneCanvas.tsx). */}
      <SceneCanvas
        dpr={quality === 'high' ? [1, TOUCH ? 1.5 : 2] : [1, 1.25]}
        camera={{ position: cam.position, fov: cam.fov ?? 42, near: 0.1, far: 500 }}
        {...sceneTaps}
        // The scene itself is drawn, not made of controls: the canvas gets a name, so VoiceOver says where the player is.
        onCreated={({ gl, clock }) => {
          // Reduce Motion holds the scene's clock, so every level's ambient loops stand still (see reducedMotion.ts).
          steadyClock(clock);
          gl.domElement.setAttribute('role', 'img');
          gl.domElement.setAttribute('aria-label', `${noun} ${level.number}: ${level.title}, the riddle's scene`);
        }}
      >
        <DrawOnChange session={session} ready={sceneReady} />
        {/* Outermost, so that it lets go of the level's materials and geometries before the scene is taken down. */}
        <ReleaseOnLeave>
        <Suspense fallback={null}>
          <WorldStage world={level.world}>
            {/* Before the scene: it hears that the scene has the game as it is after an Undo before the scene's own effects run. */}
            <SoundsCaughtUp taken={takenBack.current} />
            {/* A tap made while a move still animates is held, and taken when the move is over (heldTaps.tsx). */}
            <HeldTaps session={session} animating={s.busy} blocked={showRules || !sceneReady} left={!present} moveCount={moveCount} resetCount={s.resetCount}>
              <Scene
                state={state}
                previous={previous}
                lastMove={lastMove}
                status={s.status}
                play={s.play}
                // Nothing in the scene takes a tap before it can be seen: not behind the rules card, not behind the loading curtain.
                busy={s.busy || showRules || !sceneReady}
                hint={s.hint}
                resetCount={s.resetCount}
                moveCount={moveCount}
                movedAt={s.movedAt}
                onPick={setPicked}
              />
              {/* A tap turned away because the line of waiting taps is full shows the usual refusal note (HeldTapNote.tsx). */}
              <HeldTapNote />
            </HeldTaps>
          </WorldStage>
          <CameraRig position={cam.position} target={cam.target} fitAspect={cam.fitAspect} tallPull={cam.tallPull} maxPolar={cam.maxPolar} resetCount={s.resetCount + viewResets} onTurned={setViewTurnedNow} onLanded={() => setLanded(true)} />
          {guideStep && <GuideTracker step={guideStep} ring={guideRing} />}
          <HintEyes into={stage} />
          <FirstFrames onReady={() => setSceneReady(true)} onStuck={() => setSceneStuck(true)} />
        </Suspense>
        </ReleaseOnLeave>
      </SceneCanvas>
      </SceneGuard>

      {/* Curtain while the scene builds */}
      <AnimatePresence>
        {!sceneReady && <LoadingCurtain key="curtain" gradient={look.uiGradient} number={level.number} quiet={showRules} />}
      </AnimatePresence>

      {/* First-play guide: rings the first thing to tap. It takes no taps itself, bar its Skip button. */}
      <AnimatePresence>
        {guideStep && <GuideOverlay key="guide" step={guideStep} ring={guideRing} onSkip={skipGuide} />}
      </AnimatePresence>

      {/* Top bar. Sideways on a phone the counter moves beside the home button, so the top middle stays free for a level's own labels.
          The counter, the level name and the round buttons use the tinted readout glass, so they stay readable over a white sky.
          The counter and the level name are marked data-hud-panel: a refused tap's note (RefusalMark) steps aside from them, as it is drawn under them.
          The row is marked data-top-bar: what a level pins under the bar keeps below it (packages/props/src/topBar.ts).
          Back to levels keeps to the top of its group: beside the level name (shown above the short breakpoint, as on an iPad), which
          grows with the words, a centred button would sink below the round buttons' line on the right. */}
      <div ref={topBar} data-top-bar className={`safe-top pointer-events-none absolute inset-x-0 top-0 z-10 flex items-start justify-between gap-2 p-3 transition-opacity duration-300 sm:p-4 short:justify-start short:pt-2 ${cardOpen ? 'invisible opacity-0' : ''}`}>
        <div className="pointer-events-auto flex items-start gap-2">
          <Button onClick={onExit} tone="readout" aria-label="Back to levels" className="!px-3">
            <HomeIcon />
          </Button>
          <div data-hud-panel className="glass-readout hidden rounded-2xl px-4 py-1.5 sm:block short:hidden">
            <div className="text-2xs font-bold uppercase tracking-widest text-white/90 contrast-more:text-white">{`${noun} ${level.number} · ${level.placeName ?? look.name}`}</div>
            <div className="font-display text-lg font-semibold leading-tight">{level.title}</div>
          </div>
        </div>
        <div role="img" data-hud-panel aria-label={moveCounterName(moveCount, level.moveNoun, level.bestMoves)} className="glass-readout pointer-events-auto rounded-2xl px-4 py-1.5 text-center short:flex short:h-[2.75rem] short:items-baseline short:gap-2 short:px-3.5 short:py-0 short:leading-[2.75rem]">
          <div className="font-display text-2xl font-bold leading-none tabular-nums short:leading-[inherit]">{moveCount}</div>
          <div className="whitespace-nowrap text-2xs font-bold uppercase tracking-widest text-white/90 contrast-more:text-white short:leading-[inherit]"><span className="hidden sm:inline grown:short:!hidden">{level.moveNoun} · </span>best {level.bestMoves}</div>
        </div>
        <div className="pointer-events-auto flex items-center gap-2 short:ml-auto">
          {/* The graphics switch: the word HD and a small switch, as tall as the round buttons and on their line (GraphicsSwitch.tsx). */}
          <GraphicsSwitch />
          <Button onClick={toggleSound} className="!px-3" tone="readout" aria-label="Sound" aria-pressed={sound}>
            <SoundIcon on={sound} />
          </Button>
          <Button onClick={() => setShowRules(true)} className="!px-3" tone="readout" aria-label="Rules">
            <InfoIcon />
          </Button>
        </div>
      </div>

      {/* The moves list, for VoiceOver: every move as a button, and the state said after each one. Only in a level
          whose rules can say their state (movesList.ts). Right after the top bar, so a swipe on from Rules finds it. */}
      {hasMovesList(level.rules) && (
        <MovesList
          rules={level.rules}
          state={state}
          status={s.status}
          moveCount={moveCount}
          resetCount={s.resetCount}
          moveNoun={level.moveNoun}
          open={!cardOpen}
          busy={s.busy || !sceneReady}
          play={s.play}
        />
      )}

      {/* Bottom controls. Sideways on a phone they sit in the two bottom corners, under the thumbs, and leave the scene's lower edge clear. */}
      <div ref={bottomBar} className={`pointer-events-none absolute inset-x-0 bottom-0 z-10 flex items-end justify-center p-4 pb-[max(1rem,env(safe-area-inset-bottom))] transition-opacity duration-300 short:justify-between short:pb-[max(0.5rem,env(safe-area-inset-bottom))] short:pl-[max(0.75rem,env(safe-area-inset-left))] short:pr-[max(0.75rem,env(safe-area-inset-right))] ${cardOpen ? 'invisible opacity-0' : ''}`}>
        <div className="glass pointer-events-auto flex gap-2 rounded-3xl p-2 short:flex-col short:gap-1.5 short:p-1.5">
          <Button onClick={s.undo} disabled={moveCount === 0} tone="readout" aria-label="Undo" className="short:!px-3"><UndoIcon /><span className="hidden sm:inline short:hidden">Undo</span></Button>
          <Button onClick={s.redo} disabled={s.future.length === 0} tone="readout" aria-label="Redo" className="short:!px-3"><RedoIcon /></Button>
          <Button onClick={restart} disabled={restartAction === null} tone="readout" aria-label="Restart" className="short:!px-3"><RestartIcon /><span className="hidden sm:inline short:hidden">Restart</span></Button>
          <Button tone="gold" className="touch-44 short:hidden" onClick={() => showHint(hintLine(s))} disabled={s.status.kind !== 'playing' || s.busy} aria-label="Hint"><BulbIcon /><span className="hidden sm:inline">Hint</span></Button>
        </div>
        <div className="pointer-events-auto hidden short:block">
          <Button tone="gold" className="!rounded-3xl !px-4 !py-3.5" onClick={() => showHint(hintLine(s))} disabled={s.status.kind !== 'playing' || s.busy} aria-label="Hint"><BulbIcon />Hint</Button>
        </div>
      </div>

      {/* Hint toast, just above the bottom bar, which grows with the words (2.75rem of padding and 1.5rem of words). Its wrapper is always in the page, a live region, so VoiceOver reads each new hint; it adds no box of its own.
          Where it would cover a button of the scene (grown words on an iPad), it is lifted over it by its bottom margin; elsewhere the margin is 0.
          Held sideways it sits between the bottom corners' controls. Its side padding here is the least room; where those controls reach further in
          (a phone's safe area, Larger Text), the holder's padding grows to keep a gap from them, and long words wrap (hintPlace.ts, sideRoom).
          Where it would cover what the hint itself names (Hint's marks in the scene, the board numbers its words count by), it takes a place
          clear of them: beside them in a lane (the holder's padding again), with its words a little smaller, or lifted (hintPlace.ts, seatClear).
          The refused-tap note (RefusalMark) steps aside from the words (data-refusal-avoid), as they are drawn above it. */}
      <div role="status" aria-live="polite" data-testid="hint-spoken">
      <AnimatePresence>
        {hintText && (
          <motion.div initial={{ y: HINT_SLIDE, opacity: 0 }} animate={{ y: 0, opacity: 1 }} exit={{ y: HINT_SLIDE, opacity: 0 }} transition={{ y: HINT_SPRING, opacity: HINT_FADE }} className="pointer-events-none absolute inset-x-0 bottom-[calc(max(1rem,env(safe-area-inset-bottom))+2.75rem+1.5rem*var(--text-grow))] z-10 flex justify-center px-4 short:bottom-[max(0.75rem,env(safe-area-inset-bottom))] short:px-28 grown:short:pr-36" data-hint-lift="0">
            <div ref={hintPill} data-testid="hint-toast" data-refusal-avoid className="relative rounded-2xl bg-amber-300 py-2 hint-toast-pad font-display text-lg font-semibold text-amber-950 shadow-xl max-sm:text-base max-sm:leading-snug short:py-2 short:text-base">
              {/* The bulb is only a picture: VoiceOver reads the hint's words alone, not "light bulb" before each one. */}
              <span aria-hidden="true">💡</span>{' '}
              {/* A hyphenated word ("mid-back" in level 29) goes to the next line whole, never split at its hyphen (hyphenParts.ts). The words read the same.
                  Every part has its own element: in a page that the browser translates, loose words kept the old hint, or blanked the page
                  when a hint with fewer parts took its place (docs/adding-a-level.md, part 3). */}
              {hyphenParts(hintText).map((p, i) => <span key={i} className={p.whole ? 'whitespace-nowrap' : undefined}>{p.text}</span>)}
              {/* Closes the hint. It sits in the toast's right padding, the padding only shifted from left to right (the
                  same 2.5rem in all, 2rem held sideways), so the toast is exactly as large as without it and finds the
                  same free place over the scene: a wider toast found none at the small iPhone's size with the largest
                  text. With Larger Text the ✕ grows and the padding shifts further, still the same in all (index.css,
                  `hint-toast-pad`, `hint-close`). Its pad for a finger is 44 points all the same (`touch-44`). Its cross is drawn
                  by CSS, so the toast's words are its whole text, for VoiceOver's live reading too. Only this button
                  takes a touch: the rest of the toast lets touches through to the scene. */}
              <motion.button type="button" aria-label="Close" onClick={closeHint} exit={{ pointerEvents: 'none' }} className="touch-44 hint-close pointer-events-auto absolute top-1/2 inline-flex -translate-y-1/2 items-center justify-center rounded-full bg-amber-950/15 leading-none text-amber-950 after:content-['✕']" />
            </div>
          </motion.div>
        )}
      </AnimatePresence>
      </div>

      {/* Turn-your-phone tip, on the top bar's tinted readout glass: white words on the plain glass were lost over a light sky
          (levels 8, 9 and 16). It is gone in seconds, so like the hint it is said through a live region, whose wrapper is
          always in the page. Under the top bar, or below what a level pins there (tipPlace.ts): its top margin.
          Drawn over the scene's own labels (their z-index goes up to 6) and under the top bar: stepped down, at the
          largest text size on a small phone it reaches level 5's name tags, which were drawn over its words. */}
      <div role="status" aria-live="polite" data-testid="tip-spoken">
      <AnimatePresence custom={tipCut}>
        {rotateTip && (
          <motion.div ref={rotateTipHolder} data-tip-drop="0" custom={tipCut} variants={TIP_MOTION} initial="away" animate="up" exit="gone" className="pointer-events-none absolute inset-x-0 top-[calc(env(safe-area-inset-top)+5rem)] z-[7] flex justify-center px-4 landscape:invisible" style={{ visibility: 'hidden' }}>
            <div data-hud-panel className="glass-readout flex items-center gap-3 rounded-2xl px-4 py-2 text-center font-display text-base font-semibold leading-snug">
              <TurnPhoneIcon className="h-7 w-7 shrink-0" />
              <span className="max-w-[14em] text-balance">Turn your phone sideways for a bigger view</span>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
      </div>

      {/* Rules */}
      <AnimatePresence>
        {showRules && (
          <Modal
            key="rules"
            label={`Rules: ${noun.toLowerCase()} ${level.number}, ${level.title}`}
            wide
            aside={
              <>
                {!howToPlace.below && <HowTo controls={level.controls} keyControls={level.keyControls} starLine={starLine} />}
                <Button tone="gold" className={`w-full !py-3 text-lg ${howToPlace.below ? '' : 'mt-4 short:mt-3'}`} onClick={() => setShowRules(false)}>Let's go!</Button>
                {/* As tall as its words, which wrap when grown: never a fixed box they could spill from, and never squeezed
                    (`shrink-0`: the words above scroll instead). Once the scene is ready it fades and then leaves the
                    drawing (`invisible`), keeping its room so the card doesn't jump. It is also where the card measures
                    its right column, to tell whether the how-to words fit beside the rules (rulesPlace.ts). */}
                <div ref={howToPlace.anchor} data-testid="rules-loading" className={`mt-2 flex min-h-4 shrink-0 items-center justify-center gap-2 text-xs font-bold uppercase tracking-widest text-white/60 contrast-more:text-white transition-[opacity,visibility] duration-500 ${sceneReady ? 'invisible opacity-0' : ''}`} aria-hidden={sceneReady}>
                  <span className="shrink-0 leading-none"><LoadingDots /></span>
                  <span>Setting the scene</span>
                </div>
              </>
            }
          >
            <div className="text-xs font-bold uppercase tracking-widest" style={{ color: look.accent }}>{`${noun} ${level.number} · ${level.placeName ?? look.name}`}</div>
            <h2 className="mt-1 font-display text-3xl font-bold short:text-2xl">{level.title}</h2>
            <ul className="mt-4 space-y-2 text-left short:mt-3 short:space-y-1.5 short:text-15 short:leading-snug">
              {level.instructions.map((t, i) => (
                <li key={i} className="flex gap-3"><span className="mt-0.5 grid h-6 w-6 shrink-0 place-items-center rounded-full bg-white/20 text-sm font-bold contrast-more:ring-1 contrast-more:ring-white/70 short:mt-0">{i + 1}</span><span>{t}</span></li>
              ))}
            </ul>
            {/* Where the right column is too short for the how-to words beside "Let's go!" (the smallest resized iPad
                windows, at the largest text sizes), they go here, below the rules, and scroll with them (rulesPlace.ts).
                Always in the card, empty otherwise, so the card's words see it change size. */}
            <div data-testid="rules-how-to-below" className={howToPlace.below ? 'mt-4 short:mt-3' : undefined}>{howToPlace.below && <HowToWords controls={level.controls} keyControls={level.keyControls} starLine={starLine} />}</div>
          </Modal>
        )}

        {s.ended && s.status.kind === 'won' && (
          <Modal key="won" label="Solved!" describedBy={[finale && FINALE_ID, unsaved && UNSAVED_ID].filter(Boolean).join(' ') || undefined} wide={wonApart} aside={wonApart ? wonButtons : undefined}>
            <h2 className="font-display text-4xl font-bold short:text-3xl"><span aria-hidden className="block text-6xl short:mr-2 short:inline short:text-3xl">🎉</span>Solved!</h2>
            <div className="mt-3 flex justify-center short:mt-2"><Stars count={stars} size={48} animate /></div>
            <p className="mt-3 text-white/85 contrast-more:text-white short:mt-2">
              {`${moveCount} ${level.moveNoun}${s.hintsUsed ? ` · ${s.hintsUsed} hint${s.hintsUsed > 1 ? 's' : ''}` : ''}. ${winLine(moveCount, level.bestMoves, s.hintsUsed)}`}
            </p>
            {finale && (
              // The end of the game. VoiceOver reads it as the card opens, after the card's name.
              <p id={FINALE_ID} className="mt-3 rounded-2xl bg-amber-300/15 px-3 py-2 font-display text-lg font-semibold leading-snug text-amber-100 ring-1 ring-amber-200/40 contrast-more:ring-amber-200/80 short:mt-2 short:py-1.5 short:text-base">
                <span aria-hidden className="mr-1.5">🏆</span>
                {finale}
              </p>
            )}
            {unsaved && (
              // Read by VoiceOver as the card opens, as the finale is.
              <p id={UNSAVED_ID} className="mt-3 rounded-2xl bg-black/25 px-3 py-2 text-sm font-semibold leading-snug text-balance text-white contrast-more:bg-black/45 short:mt-2 short:py-1.5">
                {UNSAVED_LINE}
              </p>
            )}
            {!wonApart && wonButtons}
          </Modal>
        )}

        {s.ended && s.status.kind === 'lost' && (
          <Modal key="lost" tone="red" label="Oh no!" returnTo={['button[aria-label="Undo"]', RULES_BUTTON]} aside={grown ? lostButtons : undefined}>
            <h2 className="font-display text-4xl font-bold short:text-3xl"><span aria-hidden className="block text-6xl short:mr-2 short:inline short:text-3xl">😱</span>Oh no!</h2>
            <p className="mt-3 text-lg text-white/90 contrast-more:text-white short:mt-2 short:text-base">{s.status.reason}</p>
            {!grown && lostButtons}
          </Modal>
        )}
      </AnimatePresence>
    </div>
  );
}

/**
 * The rules card's how-to box and the line on stars. With grown words this part scrolls if it must (on a tall
 * screen from a third of its height), and "Let's go!" stays in view below it. It then ends between two lines,
 * never through one, with a mark below it for "more" (wholeLines.ts).
 */
function HowTo({ controls, keyControls, starLine }: HowToProps) {
  const lines = useWholeLines<HTMLDivElement>();
  return (
    <>
      <div ref={lines.ref} onScroll={lines.onScroll} style={lines.fade} data-testid="rules-how-to" data-how-to className="min-h-0 overflow-y-auto overscroll-contain grown:tall:max-h-[30vh]">
        <HowToWords controls={controls} keyControls={keyControls} starLine={starLine} />
      </div>
      {lines.more && <MoreMark testid="rules-how-to-more" shown={lines.below} howTo />}
    </>
  );
}

interface HowToProps {
  controls: string[];
  keyControls?: string[];
  starLine: string;
}

/** The how-to words themselves, in their box beside "Let's go!" or below the rules (rulesPlace.ts). */
function HowToWords({ controls, keyControls = [], starLine }: HowToProps) {
  // Lines on keys only where a keyboard is likely: on an iPhone they would speak of keys the player doesn't have.
  const keys = useKeyboardLikely();
  return (
    <>
      <div data-how-to-box className="rounded-2xl bg-black/25 p-3 text-left text-sm text-white/90 contrast-more:bg-black/45 contrast-more:text-white">
        {(keys ? [...controls, ...keyControls] : controls).map((t, i) => (<p key={i}>{t}</p>))}
      </div>
      <p className="mt-3 text-sm text-white/75 contrast-more:text-white">{starLine}</p>
    </>
  );
}

/** The mark for "more to read" under a box that shows whole lines only (wholeLines.ts). It goes at the end of the words. */
function MoreMark({ testid, shown, howTo }: { testid: string; shown: boolean; howTo?: boolean }) {
  return (
    <div data-testid={testid} data-how-to={howTo ? '' : undefined} aria-hidden className={`pointer-events-none -mt-4 flex h-4 shrink-0 items-end justify-center text-white/60 contrast-more:text-white transition-opacity duration-200 ${shown ? '' : 'opacity-0'}`}>
      <svg width="20" height="10" viewBox="0 0 20 10" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><path d="M3 2l7 6 7-6" /></svg>
    </div>
  );
}

/** The play screen's Rules button: where the focus goes from a closing card when nothing better is there. */
const RULES_BUTTON = 'button[aria-label="Rules"]';
/** The play screen's Hint buttons (one of them shows, by the screen's shape): where the focus goes from the hint's Close. */
const HINT_BUTTON = 'button[aria-label="Hint"]';

/**
 * A card over the scene. It never grows past the screen: the body scrolls inside the card when it must,
 * and `aside` (the buttons) stays in view. On a phone held sideways a `wide` card puts `aside` in a second column.
 * A body that scrolls ends between two lines of its words, never through one, with a mark below it for "more"
 * (wholeLines.ts), as the rules card's how-to box does.
 */
/** The id of the last win card's closing line, which describes the card to VoiceOver. */
const FINALE_ID = 'finale-line';
/** The id of the win card's line that the stars can't be saved, which describes the card to VoiceOver too, and its words. */
const UNSAVED_ID = 'unsaved-line';
const UNSAVED_LINE = "This browser can't save new stars. They last only while this page is open.";

/** The leaving card's opacity, as drawn, at which it counts as out of sight (cardLeave.ts). */
const OUT_OF_SIGHT = 0.05;

function Modal({ children, aside, tone, wide, label, describedBy, returnTo = [RULES_BUTTON] }: { children: React.ReactNode; aside?: React.ReactNode; tone?: 'red'; wide?: boolean; label: string; describedBy?: string; returnTo?: string[] }) {
  // VoiceOver starts reading at the card when it opens, not at whatever was touched before it.
  const panel = useRef<HTMLDivElement>(null);
  const cover = useRef<HTMLDivElement>(null);
  const opener = useRef<Element | null>(null);
  useEffect(() => {
    opener.current = document.activeElement;
    panel.current?.focus({ preventScroll: true });
  }, []);
  // And when it closes, VoiceOver reads on from the control that opened it, or from one of `returnTo` if that
  // control is gone or can't be used. This runs as the card starts to leave, when the buttons under it are back.
  const present = useIsPresent();
  const words = useWholeLines<HTMLDivElement>();
  // Once it is leaving, the card takes no touch and does nothing more: a tap goes to the scene under it. Only the
  // place of the button that was just pressed is kept, for a double tap's second touch (cardLeave.ts): on the screen,
  // with its margin, and with the press's own time.
  const pressedOnScreen = useRef<Place | null>(null);
  const pressedAt = useRef<number | null>(null);
  const notePress = (e: React.MouseEvent) => {
    const button = (e.target as Element).closest?.('button');
    pressedOnScreen.current = button ? pressedPlace(button.getBoundingClientRect(), { left: 0, top: 0, width: 0, height: 0 }, PRESS_MARGIN) : null;
    pressedAt.current = e.timeStamp;
  };
  // Kept from the commit that starts the card's leaving, before the page can hand over a touch that waited behind it.
  // A card brought back before it had gone (the rules opened again at once) keeps nothing more: its own buttons are
  // there again. Each press is kept once.
  const kept = useRef<KeptPlace | null>(null);
  useLayoutEffect(() => {
    if (present) {
      kept.current?.dispose();
      kept.current = null;
    } else if (pressedOnScreen.current) {
      kept.current = keepPressedPlace(pressedOnScreen.current, pressedAt.current);
    }
    pressedOnScreen.current = null;
    pressedAt.current = null;
  }, [present]);
  // The card is out of sight once it has faded (its opacity, as drawn), or at the latest once it leaves the page.
  // Read only as it leaves: with it, motion runs the fade on the page's own frames, so what it reads is what is drawn.
  // Its coming in is left as it was.
  const fading = (drawn: { opacity?: unknown }) => {
    if (!present && typeof drawn.opacity === 'number' && drawn.opacity <= OUT_OF_SIGHT) kept.current?.outOfSight();
  };
  useLayoutEffect(() => () => kept.current?.left(), []);
  useEffect(() => {
    if (!present) returnFocus({ from: cover.current, opener: opener.current, root: cover.current?.parentElement, fallbacks: returnTo });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [present]);
  return (
    <motion.div
      ref={cover}
      className="absolute inset-0 z-20 flex items-center justify-center bg-slate-950/55 pb-[max(0.75rem,env(safe-area-inset-bottom))] pl-[max(0.75rem,env(safe-area-inset-left))] pr-[max(0.75rem,env(safe-area-inset-right))] pt-[max(0.75rem,env(safe-area-inset-top))] windowed:pt-[max(0.75rem,env(safe-area-inset-top),var(--window-controls-top,0px))]"
      style={{ pointerEvents: present ? undefined : 'none' }}
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
    >
      <motion.div
        ref={panel}
        onClickCapture={notePress}
        onUpdate={present ? undefined : fading}
        role="dialog"
        aria-modal="true"
        aria-label={label}
        aria-describedby={describedBy}
        tabIndex={-1}
        initial={{ scale: 0.8, y: 30 }}
        animate={{ scale: 1, y: 0 }}
        exit={{ scale: 0.9, y: 20, opacity: 0 }}
        transition={{ type: 'spring', stiffness: 260, damping: 20 }}
        className={`panel flex max-h-full w-full max-w-md grown:tall:max-w-xl flex-col outline-none overflow-hidden rounded-[2rem] text-center ${wide ? 'short:max-w-3xl short:flex-row' : ''} ${tone === 'red' ? 'panel-red' : ''}`}
      >
        <div className="flex min-h-0 flex-1 flex-col">
          <div ref={words.ref} onScroll={words.onScroll} style={words.fade} data-testid="card-words" className={`min-h-0 overflow-y-auto overscroll-contain p-5 sm:p-6 short:p-4 ${aside ? 'pb-3 sm:pb-3' : ''} ${wide ? 'short:pb-4 short:text-left' : ''}`}>{children}</div>
          {words.more && <MoreMark testid="card-words-more" shown={words.below} />}
        </div>
        {aside && (
          <div className={`shrink-0 px-5 pb-5 sm:px-6 sm:pb-6 ${wide ? 'short:flex short:w-[42%] short:flex-col short:justify-center short:overflow-y-auto short:border-l short:border-white/10 short:bg-black/15 contrast-more:short:border-white/40 short:p-4' : ''}`}>{aside}</div>
        )}
      </motion.div>
    </motion.div>
  );
}

/**
 * Tells the shell once the scene can really be seen. The renderer compiles its shaders in the background and
 * skips what is not ready yet, so the first frames are empty: wait for the compile, then for two drawn frames.
 * The curtain is never lifted from a scene that is not drawn. After a long wait `onStuck` is called instead,
 * and the shell's card offers a new try or the map; a scene that is drawn later after all is still reported.
 *
 * A context lost during the compile cuts it short: an iPhone takes it when its graphics process answers too late,
 * or when the app is sent away as a level opens. The compile is then made again once the context is back, and
 * only that one lifts the curtain. Before, a compile that threw on the lost context was never waited for again,
 * and the level stayed behind the "can't be shown" card although the context came back a moment later.
 *
 * The long wait counts only the time the page is shown (visibleTimeout.ts). Counting the time away too, it ran out
 * the moment a player came back after half a minute in another app, and the card flashed before the scene drew.
 */
/** Inside the canvas: hands the scene, the camera and the canvas to the play screen, which reads what the hint names from them (hintNamed.ts). */
/**
 * Tells the sound that the scene has caught up with a take-back (soundLife.ts, sceneCaughtUp). It sits in the canvas
 * just before the level's scene, so its effect runs in the scene's own commit: after the scene's effects of the
 * move taken back have been cleaned up (their timers cancelled), and before the effects that play the pieces going
 * back. Those are heard; anything the gone move still asked for until then was not.
 */
function SoundsCaughtUp({ taken }: { taken: number }) {
  useEffect(() => sceneCaughtUp(taken), [taken]);
  return null;
}

function HintEyes({ into }: { into: React.RefObject<StageView | null> }) {
  const scene = useThree((st) => st.scene);
  const camera = useThree((st) => st.camera);
  const gl = useThree((st) => st.gl);
  const get = useThree((st) => st.get);
  useEffect(() => {
    const view = { scene, camera, canvas: gl.domElement, taps: () => get().internal.interaction };
    into.current = view;
    // Only its own: a canvas built anew after a fault may have set its view before this one is cleared away.
    return () => {
      if (into.current === view) into.current = null;
    };
  }, [into, scene, camera, gl, get]);
  return null;
}

function FirstFrames({ onReady, onStuck }: { onReady(): void; onStuck(): void }) {
  const gl = useThree((st) => st.gl);
  const scene = useThree((st) => st.scene);
  const camera = useThree((st) => st.camera);
  const frames = useRef(-1);
  const done = useRef(false);
  const finish = useRef(onReady);
  finish.current = onReady;
  const stuck = useRef(onStuck);
  stuck.current = onStuck;
  useEffect(() => {
    const canvas = gl.domElement;
    const lostNow = () => gl.getContext().isContextLost();
    let live = true;
    let raf = 0;
    /** Times the context was lost: a compile that saw one is made again. */
    let losses = 0;
    /** The latest compile: only it may lift the curtain. */
    let latest = 0;
    const arm = () => {
      if (frames.current < 0) frames.current = 0;
    };
    const compile = () => {
      const mine = ++latest;
      const at = losses;
      const settled = () => {
        if (!live || mine !== latest || frames.current >= 0) return;
        if (losses === at && !lostNow()) return arm();
        // Cut short by a lost context: made again when it is back, here if it is back already.
        if (!lostNow()) compile();
      };
      cancelAnimationFrame(raf);
      // One frame first, so everything the scene mounts in its effects is in the graph.
      raf = requestAnimationFrame(() => {
        let compiling: Promise<unknown>;
        try {
          compiling = gl.compileAsync(scene, camera);
        } catch (thrown) {
          if (losses === at && !lostNow()) throw thrown;
          compiling = Promise.resolve();
        }
        compiling.then(settled, settled);
      });
    };
    const onLost = () => void losses++;
    const onRestored = () => {
      if (live && frames.current < 0) compile();
    };
    canvas.addEventListener('webglcontextlost', onLost);
    canvas.addEventListener('webglcontextrestored', onRestored);
    compile();
    // Only time on screen counts: a player who leaves while the level loads finds the loading sign on return, not the card.
    const giveUp = visibleTimeout(() => done.current || stuck.current(), sceneWaitMs());
    return () => {
      live = false;
      cancelAnimationFrame(raf);
      giveUp();
      canvas.removeEventListener('webglcontextlost', onLost);
      canvas.removeEventListener('webglcontextrestored', onRestored);
    };
  }, [gl, scene, camera]);
  useFrame(() => {
    if (done.current || frames.current < 0) return;
    if (++frames.current > 2) {
      done.current = true;
      finish.current();
    }
  });
  return null;
}

const LoadingDots = () => (
  <span className="loading-dots" aria-hidden>
    <i /><i /><i />
  </span>
);

/** Covers the canvas in the world's colours until the scene is ready, then fades away. */
function LoadingCurtain({ gradient, number, quiet }: { gradient: string; number: number; quiet: boolean }) {
  return (
    <motion.div className="pointer-events-none absolute inset-0 z-[6] overflow-hidden" style={{ background: gradient }} initial={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.6 }} role="status" aria-label="Loading level">
      <div className="absolute inset-0 bg-[radial-gradient(120%_80%_at_100%_0%,rgb(255_255_255/0.3),transparent_60%)]" />
      <div aria-hidden className="absolute -bottom-[0.18em] right-[4%] font-display text-[min(70vh,24rem)] font-bold leading-none text-white/15">{number}</div>
      {/* The rules card carries its own small indicator; without the card, show one here. */}
      {!quiet && (
        <div className="absolute inset-0 grid place-items-center">
          <div className="flex items-center gap-3 font-display text-lg font-semibold text-white/90 contrast-more:text-white"><LoadingDots />Setting the scene</div>
        </div>
      )}
    </motion.div>
  );
}

/**
 * Orbit within a small range around the target, with a short fly-in on start. Refits when the screen turns.
 * With Reduce Motion on there is no fly-in: the camera starts where the fly-in would end, and the loading curtain's fade is the only change.
 */
function CameraRig({ position, target, fitAspect, tallPull, maxPolar = 1.25, resetCount, onTurned, onLanded }: { position: [number, number, number]; target: [number, number, number]; fitAspect?: number; tallPull?: number; maxPolar?: number; resetCount: number; onTurned: (turned: boolean) => void; onLanded: () => void }) {
  const controls = useRef<any>(null);
  const camera = useThree((st) => st.camera);
  const size = useThree((st) => st.size);
  const start = useRef(performance.now());
  const flown = useRef(false);
  const told = useRef(false);
  const fit = fitFor(size.width, size.height, fitAspect, tallPull);
  const goal = useMemo(() => new THREE.Vector3(...target), [target]);
  const end = useMemo(() => {
    const offset = new THREE.Vector3(...position).sub(goal);
    const sph = new THREE.Spherical().setFromVector3(offset);
    sph.phi = Math.max(0.4, sph.phi - fit.tilt);
    return new THREE.Vector3().setFromSpherical(sph).multiplyScalar(fit.pull).add(goal);
  }, [position, goal, fit.pull, fit.tilt]);
  const dist = end.distanceTo(goal);
  const from = useMemo(() => end.clone().sub(goal).multiplyScalar(1.7).add(goal).add(new THREE.Vector3(6, 4, 0)), [end, goal]);

  // Where the camera stands with nobody's hand on it: the end of the fly-in, and after each Restart. Until the fly-in
  // ends there is none, and the view is not turned. A turned screen moves it as it moves an untouched camera. It is
  // the opening view as the controls hold it (restingPose): level 10's lies past the lowest tilt, and is settled there.
  const home = useRef<THREE.Vector3 | null>(null);
  // Measured round the level's own target: during a loss's zoom the controls' target is elsewhere for a while.
  const settled = (pos: THREE.Vector3) => {
    const c = controls.current;
    return c ? restingPose({ minAzimuthAngle: c.minAzimuthAngle, maxAzimuthAngle: c.maxAzimuthAngle, minPolarAngle: c.minPolarAngle, maxPolarAngle: c.maxPolarAngle, minDistance: c.minDistance, maxDistance: c.maxDistance, target: goal }, pos) : pos.clone();
  };
  const turned = useRef(false);
  const tell = useCallback(() => {
    const c = controls.current;
    const now = !!c && !!home.current && viewTurned(c, camera, home.current, home.current.distanceTo(goal));
    if (now === turned.current) return;
    turned.current = now;
    onTurned(now);
  }, [camera, goal, onTurned]);

  useEffect(() => {
    if (hasTestFlag('debug')) (window as any).__camera = { camera, controls };
  }, [camera]);

  // A finger whose lift the page never heard (a notification, a system gesture) is forgotten by the controls when
  // the next first finger comes down, so a one-finger slide turns the camera again and doesn't zoom (lostPointers.ts).
  useEffect(() => forgetLostPointers(() => controls.current?.domElement), []);

  // Wider lens on narrow screens. After the fly-in, a turned screen keeps the player's angle but refits the distance.
  useEffect(() => {
    const cam = camera as THREE.PerspectiveCamera;
    cam.zoom = fit.zoom;
    cam.updateProjectionMatrix();
    const c = controls.current;
    if (flown.current && c) {
      const offset = cam.position.clone().sub(c.target);
      cam.position.copy(c.target).add(offset.setLength(dist));
      if (home.current) home.current = settled(home.current.sub(goal).setLength(dist).add(goal));
      c.update();
      tell();
    }
  }, [camera, fit.zoom, dist]);

  // Restart shows the level from its starting view again: a drag that began just beside a thing to drag (level 18's
  // logs) turns the whole view, it stays turned, and nothing on the screen said how to get the level's own view back.
  // Turning itself is as it was, and so is Undo. During the fly-in there is nothing to put back: it ends on that view.
  const restarts = useRef(resetCount);
  useEffect(() => {
    if (restarts.current === resetCount) return;
    restarts.current = resetCount;
    const c = controls.current;
    if (!c || !flown.current) return;
    // What is left of the last drag's glide is spent first, where the view still is: with damping off, one update
    // takes all of it and forgets it. Left in, it would carry the starting view a little way on.
    c.enableDamping = false;
    c.update();
    c.enableDamping = true;
    home.current = settled(end);
    restartView(c, camera, { target: goal, pos: end });
    tell();
  }, [resetCount, camera, goal, end]);

  useFrame(() => {
    if (flown.current) {
      // Told one frame after the landing: only then has the camera turned to its target from where it landed, and the
      // scene's labels have followed it. After a long gap in the flight (the phone put away) that is a big step.
      if (!told.current) {
        told.current = true;
        onLanded();
      }
      return;
    }
    const t = reducedMotion() ? 1 : Math.min((performance.now() - start.current) / 2200, 1);
    const e = 1 - Math.pow(1 - t, 3);
    // On the last frame t is exactly 1, so the camera always lands on its end pose, even at low fps.
    camera.position.lerpVectors(from, end, e);
    controls.current?.target.copy(goal);
    if (t >= 1) {
      flown.current = true;
      home.current = settled(end);
    }
  });

  return (
    <OrbitControls
      ref={controls}
      makeDefault
      onChange={tell}
      target={target}
      enablePan={false}
      enableDamping
      dampingFactor={0.08}
      // Pinch range is measured from the scene's centre, so zooming back in always works after zooming out.
      minDistance={dist * 0.55}
      maxDistance={dist * 1.45}
      minPolarAngle={0.35}
      maxPolarAngle={maxPolar}
      minAzimuthAngle={-0.7}
      maxAzimuthAngle={0.7}
    />
  );
}
