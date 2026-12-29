import type { SceneProps } from '@riddle/engine';
import { Burst, Clickable, sfx, useChangedAt, useFaceYaw, usePath, useTextGrowth, tapPadRaycast, tapBackdropRaycast, type PathSegment, type Vec3, useSeatTaps, type SceneTap } from '@riddle/fx';
import { Bubble, HintHalo, HintRing, liftApart, type Mood, GO_BUTTON_MAIN, GO_BUTTON_WORDS, goButtonMore, pinGoButtonBottom } from '@riddle/props';
import { Html } from '@react-three/drei';
import { useFrame, useThree } from '@react-three/fiber';
import { useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { Balloon } from './Balloon';
import { Bird as BirdModel, COUPLE_COLORS, Steam } from './Bird';
import { FeatherPuff, MusicNotes, StormCloud, SweatDrop } from './Drama';
import { flyLow, pinFlyLow } from './flyButton';
import { BIRDS, coupleOf, gent, nameOf, roleOf, trouble, type Bird, type Move, type Side, type State } from './rules';
import { BALLOON_SCALE, BIRD_SCALE, DOCK_X, HALO_R, hintMark, seat, sign, slot } from './places';
import { ISLAND_X, SkyIslands } from './SkyIslands';

/** Invisible tap padding (see tapPadRaycast in @riddle/fx): a tap goes to what is drawn first, to padding only where nothing tappable is drawn. */
const birdPad = tapPadRaycast();
/** The balloon's padding lies behind every bird's, so a tap beside a bird in the basket picks the bird, not the balloon. */
const balloonPad = tapPadRaycast({ rank: 1 });
/** The balloon is a backdrop for taps (see tapBackdropRaycast in @riddle/fx): a tap beside a bird on it still picks them, not the balloon. */
const balloonHits = tapBackdropRaycast();

const FLY_MS = 2600;
const HOP_MS = 520;
const FLY_HEIGHT = 1.7;
const BOARD_MS = 420;
export const MOVE_MS = FLY_MS + HOP_MS + 200;
/**
 * How long each rider after the first waits before hopping off. Riders keep to the move's own clock (`startedAt`), so
 * the second one's hop is over at FLY_MS + RIDER_GAP_MS + HOP_MS, 100 ms before the game takes taps again: the last of
 * the hop is drawn in the first frame after it ends, and that frame must come before then. (At 180 ms, as before,
 * 20 ms were left: less than one frame of a phone at 30 frames a second.)
 */
const RIDER_GAP_MS = 100;

const balloonPos = (s: Side): Vec3 => [sign(s) * DOCK_X, 0, 0];

/** Faces toward the gap but turned three-quarters to the camera. */
const islandYaw = (s: Side) => (s === 'L' ? 0.9 : -0.9);

export function Scene({ state, previous, lastMove, status, play, busy, hint, resetCount, moveCount, movedAt }: SceneProps<State, Move>) {
  /** Birds the player has put in the basket but not flown yet (UI only). */
  const [loaded, setLoaded] = useState<Bird[]>([]);
  const [notice, setNotice] = useState<string | null>(null);
  const [burst, setBurst] = useState(0);
  /** Riders the player had in the basket when they pressed Fly (redo and hints skip boarding). */
  const boarded = useRef<Bird[]>([]);
  // Direction of the latest change, fixed until the next move so re-renders mid-flight don't restart animations.
  const dir = useRef({ count: moveCount, reset: resetCount, forward: false });
  if (dir.current.count !== moveCount || dir.current.reset !== resetCount) {
    const forward = dir.current.reset === resetCount && moveCount > dir.current.count;
    dir.current = { count: moveCount, reset: resetCount, forward };
    if (!forward) boarded.current = [];
  }
  const forward = dir.current.forward;
  useEffect(() => {
    setLoaded([]);
  }, [moveCount, resetCount]);

  useEffect(() => {
    if (!notice) return;
    const t = setTimeout(() => setNotice(null), 1600);
    return () => clearTimeout(t);
  }, [notice]);

  const over = status.kind !== 'playing';
  const won = status.kind === 'won';
  const fault = status.kind === 'lost' ? trouble(state) : null;

  useEffect(() => {
    if (!won) return;
    const t = setTimeout(() => setBurst((b) => b + 1), MOVE_MS - 300);
    return () => clearTimeout(t);
  }, [won]);

  const flying = busy && forward;
  // If the riders weren't already in the basket (redo), give them a moment to hop in before take-off.
  const riders = forward && lastMove ? lastMove.riders : [];
  const boardMs = riders.length && !riders.every((b) => boarded.current.includes(b)) ? BOARD_MS : 0;

  // ---- Balloon ----
  const balloon = useRef<THREE.Group>(null);
  const balloonSegs: PathSegment[] = forward
    ? [{ to: balloonPos(state.balloon), durationMs: FLY_MS - boardMs, delayMs: boardMs, height: FLY_HEIGHT, onStart: sfx.splash, onEnd: sfx.click }]
    : [{ to: balloonPos(state.balloon), durationMs: 450, height: 0.3 }];
  // Kept to the clock from the move itself, as its riders are (see BirdActor): a long frame on a phone can't make the
  // flight outlast the move's busy time, nor put the balloon out of step with the birds flying in its basket. Counted
  // from when the session made the move (`movedAt`), not from the drawing that brings it, which can come a slow task
  // later.
  usePath(balloon, balloonSegs, `${moveCount}|${resetCount}`, { face: false, startedAt: useChangedAt(`${moveCount}|${resetCount}`, movedAt) });

  const seatTaps = useSeatTaps<Bird>();
  const toggle = (b: Bird, tap?: SceneTap) => {
    if (busy || over) return;
    // The second touch of a fast double tap that has just seated a bird: let go (seatTaps.ts in @riddle/fx).
    if (seatTaps.sameTouch(b, loaded.includes(b), tap)) return;
    // The last crossing has finished. Stop treating its riders as riding, or the new selection would
    // replay their ride and put them back in the boat (one tap looked like two animals boarding).
    dir.current.forward = false;
    if (state.at[b] !== state.balloon) {
      sfx.denied();
      setNotice('The balloon is over there!');
      return;
    }
    if (loaded.includes(b)) {
      sfx.deselect();
      setLoaded(loaded.filter((x) => x !== b));
    } else if (loaded.length >= 2) {
      sfx.denied();
      setNotice('Only two fit in the basket!');
    } else {
      sfx.hop();
      seatTaps.seated(b, tap);
      setLoaded([...loaded, b]);
    }
  };
  const fly = () => {
    if (busy || over) return;
    if (loaded.length === 0) {
      sfx.denied();
      setNotice('Someone has to fly it!');
      return;
    }
    boarded.current = loaded;
    // Clear the selection in the same render as the move, so the riders' flight isn't restarted.
    setLoaded([]);
    play({ riders: loaded });
  };

  const hinted = hint ? hint.riders.filter((b) => !loaded.includes(b)) : [];
  const hintBalloon = hint && hinted.length === 0 && loaded.length === hint.riders.length;

  const low = flyLow(useThree((s) => s.size), useTextGrowth());
  const label = loaded.length ? loaded.map(nameOf).join(' + ') : 'tap birds to board';

  return (
    <group>
      <SkyIslands />

      <group ref={balloon}>
        {/* A fast double tap's second touch, on the balloon behind a bird that has just hopped in, is let go (seatTaps.ts). */}
        <Clickable onClick={(tap) => seatTaps.onBoat(tap) || fly()} disabled={busy || over} hoverScale={1.03}>
          <group scale={BALLOON_SCALE} raycast={balloonHits}>
            <Balloon burning={flying || (won && !busy)} />
          </group>
          {/* big invisible tap target around the basket */}
          <mesh position-y={0.5} visible={false} raycast={balloonPad}>
            <sphereGeometry args={[0.8, 8, 8]} />
          </mesh>
        </Clickable>
        {notice && (
          // Over the balloon's top, which on a phone held sideways is off the screen: kept whole and clear of the bars.
          <Bubble position={[0, 5.2, 0]} tone="white" clearOfBars="always">
            {notice}
          </Bubble>
        )}
        {hintBalloon && !busy && <HintRing position={[0, 0.05, 0]} radius={0.95} />}
      </group>

      {!busy && !over && (
        <Html calculatePosition={low ? pinFlyLow : pinGoButtonBottom} zIndexRange={[5, 0]}>
          <button
            onClick={fly}
            // VoiceOver reads this label in place of the text, so it never says "right arrow". It is the shown words
            // and nothing between them, the "+" too (read "plus"), so a Voice Control player can say what they see.
            aria-label={`${state.balloon === 'L' ? 'Fly over' : 'Fly back'}, ${label}`}
            style={{
              ...GO_BUTTON_WORDS,
              borderRadius: 999,
              border: '2px solid rgba(255,255,255,.85)',
              background: loaded.length ? 'linear-gradient(#ffe08a,#f4b03e)' : 'linear-gradient(#ffffff,#e0e7ff)',
              color: '#1f2937',
              boxShadow: '0 4px 0 rgba(0,0,0,.2), 0 10px 20px rgba(0,0,0,.25)',
              cursor: 'pointer',
            }}
          >
            <span style={GO_BUTTON_MAIN}>{state.balloon === 'L' ? 'Fly over ➜' : '⬅ Fly back'}</span>
            <span style={low ? { ...goButtonMore(0.7), display: 'block', marginLeft: 0 } : goButtonMore(0.7)}>{label}</span>
          </button>
        </Html>
      )}

      {BIRDS.map((b, i) => (
        <BirdActor
          key={b}
          bird={b}
          seed={i}
          state={state}
          previous={previous}
          lastMove={lastMove}
          forward={forward}
          boardMs={boardMs}
          seatIndex={loaded.indexOf(b)}
          moveKey={`${moveCount}|${resetCount}`}
          movedAt={movedAt}
          fault={fault}
          won={won}
          busy={busy}
          disabled={busy || over}
          onClick={(tap) => toggle(b, tap)}
        />
      ))}

      {!busy &&
        hinted.map((b) => {
          const p = slot(b, state.at[b]);
          return <HintRing key={b} position={[p[0], 0.04, p[2]]} radius={0.5} />;
        })}
      {/* The ring lies behind the rows in front: a halo round the bird itself shows from anywhere. */}
      {!busy && hinted.map((b) => <HintHalo key={b} position={hintMark(b, state.at[b])} radius={HALO_R} />)}
      <Burst trigger={burst} position={[ISLAND_X - 1.2, 1.4, 0.3]} />
      {won && !busy && <WinHearts state={state} />}
    </group>
  );
}

const LADIES = BIRDS.filter((b) => roleOf(b) === 'lady');

/**
 * A heart over each lady on a win. The three stand close together, so their hearts are stepped up over each other
 * to keep apart (liftApart, as every bubble does). Each stands over the spot where its lady ends the move, not on
 * the lady herself, so it keeps its place while the last riders hop home. None is seen until all three are on the
 * page and stepped apart: then they pop in together, each where it stays. Left to themselves, the hearts came one
 * at a time, each frame stepped apart anew around riders still hopping, and jumped and touched as they came.
 */
function WinHearts({ state }: { state: State }) {
  const boxes = useRef<(HTMLElement | null)[]>([]);
  const lifts = useRef<number[]>(LADIES.map(() => 0));
  const shown = useRef(false);
  const holders = useMemo(
    () =>
      LADIES.map((_, i) => (el: HTMLElement | null) => {
        boxes.current[i] = el;
        if (el && !shown.current) el.style.visibility = 'hidden';
      }),
    [],
  );
  // After drei has placed this frame's hearts: each <Html>'s own frame step is subscribed first, as a child's is.
  useFrame(() => {
    const els = boxes.current;
    if (LADIES.some((_, i) => !els[i]?.isConnected)) return;
    const rects = els.map((el, i) => {
      const r = el!.getBoundingClientRect();
      return { x: r.left, y: r.top - lifts.current[i], w: r.width, h: r.height };
    });
    if (rects.some((r) => !r.w || !r.h)) return;
    liftApart(rects).forEach((lift, i) => {
      const dy = Math.round(lift);
      if (dy === lifts.current[i]) return;
      lifts.current[i] = dy;
      els[i]!.style.transform = dy ? `translateY(${dy}px)` : '';
    });
    if (shown.current) return;
    shown.current = true;
    for (const el of els) {
      el!.style.visibility = '';
      // Each pop began when its heart was put on the page: all three start it again now, together.
      for (const pop of el!.getAnimations({ subtree: true })) pop.currentTime = 0;
    }
  });
  return (
    <>
      {LADIES.map((lady, i) => {
        const [x, y, z] = slot(lady, state.at[lady]);
        return (
          <Bubble key={lady} position={[x, y + 1.4, z]} tone="red" spreadRef={holders[i]}>
            {/* A picture only: VoiceOver would read "black heart suit" three times. */}
            <span aria-hidden="true">♥</span>
          </Bubble>
        );
      })}
    </>
  );
}

interface ActorProps {
  bird: Bird;
  seed: number;
  state: State;
  previous: State | null;
  lastMove: Move | null;
  forward: boolean;
  /** Time riders spend hopping into the basket before take-off (0 when already aboard). */
  boardMs: number;
  /** Index in the basket if the player loaded this bird, else -1. */
  seatIndex: number;
  /** Changes with every move, Undo, Redo and Restart, and with nothing else. */
  moveKey: string;
  /** When the session made the last move (SceneProps.movedAt). */
  movedAt?: number;
  fault: ReturnType<typeof trouble>;
  won: boolean;
  busy: boolean;
  disabled: boolean;
  onClick(tap: SceneTap): void;
}

function BirdActor({ bird, seed, state, previous, lastMove, forward, boardMs, seatIndex, moveKey, movedAt, fault, won, busy, disabled, onClick }: ActorProps) {
  const ref = useRef<THREE.Group>(null);
  const side = state.at[bird];
  const rideIndex = forward && previous && lastMove ? lastMove.riders.indexOf(bird) : -1;
  const rode = rideIndex >= 0;
  const loaded = seatIndex >= 0;

  // Who is in the drama on a loss: the lady, the other gent, and her jealous gent.
  const isLady = fault?.lady === bird;
  const isRival = fault?.rival === bird;
  const isJealous = fault ? gent(coupleOf(fault.lady)) === bird : false;
  const react = !busy;
  /**
   * A new path at every move, Undo, Redo and Restart, and when this bird gets into the basket, out of it, or moves to
   * the other place in it: not when another bird does. With the whole basket in the key, every pick sent each of the
   * other five birds up 0.4 in a hop on the spot, both islands' birds alike, and an Undo or a Restart did the same.
   */
  const animKey = `${moveKey}|${seatIndex}`;

  const segs = useMemo<PathSegment[]>(() => {
    const home = slot(bird, side);
    let out: PathSegment[];
    if (rode) {
      const from = previous!.balloon;
      out = [
        ...(boardMs ? [{ to: seat(from, rideIndex), durationMs: boardMs, height: 0.8 }] : []),
        { to: seat(state.balloon, rideIndex), durationMs: FLY_MS - boardMs, height: FLY_HEIGHT },
        { to: home, durationMs: HOP_MS, height: 0.9, delayMs: rideIndex * RIDER_GAP_MS, onStart: sfx.hop },
      ];
    } else if (loaded) {
      out = [{ to: seat(state.balloon, seatIndex), durationMs: 480, height: 0.9 }];
    } else {
      // One hop home, from the basket or the other island. After an Undo or a Restart, a bird already standing there
      // stays put, with no hop on the spot: taps are open again at once, and the hop had the bird 0.4 up in the air,
      // off the place a quick tap on it aimed at. As the balloon sets off, and on a loss, the hop is kept as it was:
      // taps wait then. (Levels 1 and 6 do the same.)
      const cur = ref.current?.position;
      const there = !forward && !fault && !!cur && Math.hypot(cur.x - home[0], cur.y - home[1], cur.z - home[2]) <= 0.05;
      out = [there ? { to: home, durationMs: 1, height: 0 } : { to: home, durationMs: forward ? 480 : 380, height: forward ? 0.7 : 0.4 }];
    }
    if (isJealous && fault) {
      // Storm toward the lady: across the island if she is here, else to the end of the dock.
      const ladyPos = slot(fault.lady, state.at[fault.lady]);
      const target: Vec3 =
        fault.where !== 'basket' && fault.where === side
          ? [(ladyPos[0] * 2 + home[0]) / 3, 0, (ladyPos[2] * 2 + home[2]) / 3 + 0.3]
          : [sign(side) * 2.75, 0, 0.7];
      const wait = forward && !rode ? FLY_MS + 250 : 120;
      out = [...out, { to: target, durationMs: 480, height: 0.9, delayMs: wait, onStart: sfx.growl }];
    }
    return out;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [animKey, fault?.lady]);

  // A rider's ride (in, across, and the hop home) keeps to the move's own clock, as the balloon does: each leg starts
  // when the one before was due to end, so the riders are home before the game takes taps again. Counted from the
  // frame each leg ended in, as before, one frame of half a second during the flight left them flying or hopping for
  // up to half a second after taps were back.
  // And counted from when the session made the move (`movedAt`), not from the drawing that brings it: on a tap on Fly
  // the scene first draws the emptied basket, and the move only in a later task of its own, so one slow task between
  // the two put the whole ride that much later, and the riders were still hopping home when the game took taps again.
  // The clock's key leaves out the bird's place in the basket (`seatIndex`, in `animKey`): emptying it is no move, and
  // a key that changes only with the session's own changes is what useChangedAt asks for when it is given `movedAt`.
  const pathKey = `${animKey}|${fault?.lady ?? ''}`;
  const changedAt = useChangedAt(`${moveKey}|${fault?.lady ?? ''}`, movedAt);
  usePath(ref, segs, pathKey, { face: false, startedAt: rode ? changedAt : undefined });

  const facing = useRef<THREE.Group>(null);
  const inBasket = loaded || (rode && busy);
  useFaceYaw(facing, inBasket ? 0 : islandYaw(side), 5);

  const mood: Mood = !react ? 'idle' : won ? 'happy' : isJealous ? 'angry' : isLady ? 'scared' : 'idle';

  return (
    <group ref={ref}>
      <group ref={facing}>
        <Clickable onClick={onClick} disabled={disabled}>
          <group scale={BIRD_SCALE}>
            <BirdModel couple={coupleOf(bird)} role={roleOf(bird)} mood={mood} seed={seed} act={react && isRival ? 'whistle' : react && isLady ? 'fluster' : undefined} />
          </group>
          {/* bigger invisible hit area, easier to tap on phones */}
          <mesh position-y={0.5} visible={false} raycast={birdPad}>
            <sphereGeometry args={[0.55, 8, 8]} />
          </mesh>
        </Clickable>
      </group>
      {react && isJealous && (
        <>
          <group position={[0, 1.75, 0]} scale={1.7}>
            <StormCloud position={[0, 0, 0]} />
          </group>
          <Steam position={[0, 1.0, 0]} />
          <FeatherPuff color={COUPLE_COLORS[coupleOf(bird)].body} />
          <Bubble position={[0, 2.55, 0]} tone="red">HEY!!</Bubble>
        </>
      )}
      {react && isLady && <Bubble position={[0, 1.4, 0]} tone="gold">Oh my!</Bubble>}
      {react && isRival && (
        <group rotation-y={0.9}>
          <group position={[0, 0.55, 0.35]} scale={1.5}>
            <MusicNotes position={[0, 0, 0]} />
          </group>
          <SweatDrop position={[-0.24, 0.78, 0.12]} />
        </group>
      )}
      {loaded && <HintRing position={[0, 0.06, 0]} radius={0.38} color="#7ee0b0" />}
    </group>
  );
}
