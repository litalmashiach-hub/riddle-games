import type { FirstPlayGuide, GuideStep, SceneProps } from '@riddle/engine';
import { Burst, Clickable, ComicWord, DizzyStars, FightCloud, FocusCam, Shake, sfx, useChangedAt, usePath, usePhases, useFaceYaw, tapPadRaycast, tapBackdropRaycast, type PathSegment, type Vec3, useSeatTaps, type SceneTap } from '@riddle/fx';
import { Boat, Bubble, Farmer, HintRing, RefusalMark, RiverValley, Sheep, Wolf, groundHeight, type Mood, useRefusal, GO_BUTTON_MAIN, GO_BUTTON_WORDS, goButtonMore, pinGoButtonBottom } from '@riddle/props';
import { Html } from '@react-three/drei';
import { useEffect, useMemo, useRef, useState, type RefObject } from 'react';
import * as THREE from 'three';
import { ANIMALS, dangerBank, type Animal, type Move, type Side, type State } from './rules';

/** Invisible tap padding (see tapPadRaycast in @riddle/fx): a tap goes to a drawn figure first, to padding only where none is drawn. */
const animalPad = tapPadRaycast();
/** The boat is a backdrop for taps (see tapBackdropRaycast in @riddle/fx): a tap beside an animal on it still picks them, not the boat. */
const boatHits = tapBackdropRaycast();
const boatPad = tapPadRaycast({ rank: 1 });

const CROSS_MS = 1900;
/** Pause after docking before the passenger steps out. */
const DOCK_MS = 250;
const HOP_MS = 520;
export const MOVE_MS = CROSS_MS + DOCK_MS + HOP_MS;
/**
 * How much sooner than DOCK_MS the passenger steps out. Their ride and hop keep to the move's own clock (`startedAt`),
 * so they are over this long before the game takes taps again: the last of the hop is drawn in the first frame after
 * it ends, and that frame must come before then.
 */
const SPARE_MS = 100;

const sign = (s: Side) => (s === 'L' ? -1 : 1);
const boatX = (s: Side) => sign(s) * 1.55;
/** Passenger seat: the end of the boat nearest the bank it boarded from. */
const seat = (boatSide: Side, boardedFrom: Side): Vec3 => [boatX(boatSide) + sign(boardedFrom) * 0.72, 0.05, 0];

const SLOTS: Record<Animal, { x: number; z: number }> = {
  wolf: { x: 4.1, z: -0.3 },
  sheepA: { x: 3.9, z: 1.4 },
  sheepB: { x: 5.0, z: 0.8 },
};
const slot = (a: Animal, side: Side): Vec3 => {
  const x = sign(side) * SLOTS[a].x;
  const z = SLOTS[a].z;
  return [x, groundHeight(x, z), z];
};

/**
 * The fail scene, after the boat lands: the wolf growls (windup), leaps into a cartoon scuffle
 * (fight), then the cloud clears: the sheep is shorn and blushing, the wolf has a wool beard (after).
 */
export type FailPhase = 'windup' | 'fight' | 'after';
const FAIL_PHASES: [FailPhase, number][] = [
  ['windup', 800],
  ['fight', 1600],
  ['after', 60_000],
];
/** How long to wait before the "Oh no!" screen, so the whole gag plays. */
export const FAIL_MS = 800 + 1600 + 1500;
/**
 * The gag's own words, "Oops!" over the scene and the wolf's "*burp*", show from the start of `after` until just
 * before the "Oh no!" card comes up over the middle of the screen: left up, the card hid half of the burp and the
 * dimmed "Oops!" hung over it. The shorn sheep and the bearded wolf stay as they are behind the card.
 */
const GAG_WORDS: ['words' | 'card', number][] = [
  ['words', 1400],
  ['card', 600_000],
];

const loneSheep = (state: State, bank: Side): Animal => (['sheepA', 'sheepB'] as Animal[]).find((a) => state[a] === bank)!;
/** Where the scuffle happens: between the wolf and the lone sheep. */
const fightSpot = (state: State, bank: Side): Vec3 => {
  const w = slot('wolf', bank), sh = slot(loneSheep(state, bank), bank);
  return [(w[0] + sh[0] * 2) / 3, (w[1] + sh[1] * 2) / 3, (w[2] + sh[2] * 2) / 3];
};

/** The opening position: everyone, the boat too, on the near bank. */
const atStart = (s: State) => s.farmer === 'L' && ANIMALS.every((a) => s[a] === 'L');
const wolfHome = slot('wolf', 'L');
const inBoat = seat('L', 'L');
/** Where the guide rings, and what it says, at the opening position (see GUIDE). */
export const GUIDE_STEPS = {
  // A VoiceOver player can't tap the wolf: they hear the moves list's button that makes this move.
  wolf: { at: [wolfHome[0], wolfHome[1] + 0.6, wolfHome[2]], radius: 0.72, say: 'Tap the wolf', spoken: 'Take the wolf across' },
  boat: { at: [boatX('L'), 0.35, 0], radius: 1.25, say: 'Tap the boat' },
  sheepOut: { at: [inBoat[0], inBoat[1] + 0.55, inBoat[2]], radius: 0.6, say: 'Take it out' },
} satisfies Record<string, GuideStep>;

/**
 * The first-play guide (shown by the shell, on the first play only). It teaches the first crossing, the wolf
 * across: it rings the wolf, then the boat once the wolf is in it. With a sheep in the boat it rings that sheep
 * and says how to take it out (a tap on the wolf swaps it in, too). It shows at the opening position only, so it
 * steps aside once the boat has left, and comes back there after a loss and an Undo, a Restart, or a crossing
 * alone and back, until the wolf has crossed first.
 */
export const GUIDE: FirstPlayGuide<State, Move> = {
  stepFor(state, picked) {
    if (!atStart(state)) return null;
    if (picked === 'wolf') return GUIDE_STEPS.boat;
    if (picked === 'sheepA' || picked === 'sheepB') return GUIDE_STEPS.sheepOut;
    return GUIDE_STEPS.wolf;
  },
  learned: (move, before) => atStart(before) && move.passenger === 'wolf',
};

export function Scene({ state, previous, lastMove, status, play, busy, hint, resetCount, moveCount, movedAt, onPick }: SceneProps<State, Move>) {
  /** The animal the player has put in the boat but not rowed yet (UI only, not a move). */
  const [loaded, setLoaded] = useState<Animal | null>(null);
  // The shell's first-play guide follows what is in the boat.
  useEffect(() => onPick?.(loaded), [loaded, onPick]);
  const [burst, setBurst] = useState(0);
  // Work out the move direction during render (not in an effect), so the render that shows a new
  // move sees forward = true and the passenger rides the boat. An effect would flip it back to false
  // one render later and restart the ride as a plain hop.
  const dir = useRef({ count: moveCount, reset: resetCount, forward: false });
  if (dir.current.count !== moveCount || dir.current.reset !== resetCount) {
    dir.current = { count: moveCount, reset: resetCount, forward: resetCount === dir.current.reset && moveCount > dir.current.count };
    // Undo or restart from the shell: drop any half-loaded animal.
    if (loaded) setLoaded(null);
  }
  const forward = dir.current.forward;

  const over = status.kind !== 'playing';
  const danger = status.kind === 'lost' ? dangerBank(state) : null;
  const won = status.kind === 'won';
  const fail = usePhases<FailPhase>(danger != null && !busy, FAIL_PHASES);
  const spot = danger ? fightSpot(state, danger) : null;
  const gagWords = usePhases(fail === 'after', GAG_WORDS) === 'words';
  const [woolBurst, setWoolBurst] = useState(0);
  const [shake, setShake] = useState(0);

  // Sound and effects for each beat of the fail scene.
  useEffect(() => {
    if (fail === 'windup') sfx.growl();
    if (fail === 'fight') {
      sfx.boing();
      setShake((n) => n + 1);
      const t1 = setTimeout(() => {
        sfx.poof();
        sfx.scuffle();
        setWoolBurst((n) => n + 1);
      }, 250);
      const t2 = setTimeout(() => {
        sfx.chomp();
        setShake((n) => n + 1);
      }, 1250);
      return () => {
        clearTimeout(t1);
        clearTimeout(t2);
      };
    }
    if (fail === 'after') {
      sfx.poof();
      const t = setTimeout(sfx.burp, 450);
      const t2 = setTimeout(sfx.squeak, 900);
      return () => {
        clearTimeout(t);
        clearTimeout(t2);
      };
    }
  }, [fail]);

  useEffect(() => {
    if (!won) return;
    const t = setTimeout(() => setBurst((b) => b + 1), MOVE_MS);
    return () => clearTimeout(t);
  }, [won]);

  const rowing = busy && forward && !over ? true : busy && forward;

  // ---- Boat ----
  const boat = useRef<THREE.Group>(null);
  const boatSegs: PathSegment[] = forward
    ? [{ to: [boatX(state.farmer), 0, 0], durationMs: CROSS_MS, height: 0, onStart: sfx.row }]
    : [{ to: [boatX(state.farmer), 0, 0], durationMs: 400, height: 0 }];
  // Kept to the clock from the move itself, as its passenger is (see the actor): one long frame on a phone can't make
  // the crossing outlast the move's busy time, nor leave the passenger out of step with the boat they sit in. Counted
  // from when the session made the move (`movedAt`), not from the drawing that brings it, which can come a slow task
  // later.
  usePath(boat, boatSegs, `${moveCount}|${resetCount}`, { face: false, startedAt: useChangedAt(`${moveCount}|${resetCount}`, movedAt) });

  const nope = useRefusal();
  const seatTaps = useSeatTaps<Animal>();
  const toggle = (a: Animal, tap?: SceneTap) => {
    if (busy || over) return;
    // The second touch of a fast double tap that has just seated a figure: let go (seatTaps.ts in @riddle/fx).
    if (seatTaps.sameTouch(a, loaded === a, tap)) return;
    // The last crossing has finished. Stop treating its riders as riding, or the new selection would
    // replay their ride and put them back in the boat (one tap looked like two animals boarding).
    dir.current.forward = false;
    if (state[a] !== state.farmer) {
      sfx.denied();
      const at = slot(a, state[a]);
      nope.refuse([at[0], at[1] + 1.6, at[2]], 'The boat is on the other side');
      return;
    }
    if (loaded === a) {
      sfx.deselect();
      setLoaded(null);
    } else {
      sfx.hop();
      seatTaps.seated(a, tap);
      setLoaded(a);
    }
  };
  const row = () => {
    if (busy || over) return;
    // Clear the selection in the same update as the move, so the ride animation starts only once.
    setLoaded(null);
    play({ passenger: loaded });
  };

  const hintTarget: Vec3 | null = hint
    ? hint.passenger && hint.passenger !== loaded
      ? slot(hint.passenger, state.farmer)
      : [boatX(state.farmer), 0.25, 0]
    : null;

  return (
    <Shake trigger={shake} intensity={0.16} durationMs={450}>
      <RiverValley />

      <group ref={boat}>
        {/* A fast double tap's second touch, on the boat behind a figure that has just hopped in, is let go (seatTaps.ts). */}
        <Clickable onClick={(tap) => seatTaps.onBoat(tap) || row()} disabled={busy || over} hoverScale={1.03}>
          <group raycast={boatHits}>
            <Boat rowing={rowing}>
              <FarmerInBoat side={state.farmer} rowing={rowing} won={won && !busy} />
            </Boat>
          </group>
          {/* The hull alone is a thin target on a phone: an invisible padding round it, behind every animal's. */}
          <mesh position-y={0.3} visible={false} raycast={boatPad}>
            <boxGeometry args={[2.8, 0.9, 1.5]} />
          </mesh>
        </Clickable>
        {!busy && !over && (
          <Html calculatePosition={pinGoButtonBottom} zIndexRange={[5, 0]}>
            <button
              onClick={row}
              // VoiceOver reads this label in place of the text, so it never says "right arrow".
              aria-label={`${state.farmer === 'L' ? 'Row across' : 'Row back'}, ${loaded ? (loaded === 'wolf' ? 'with wolf' : 'with sheep') : 'alone'}`}
              style={{
                ...GO_BUTTON_WORDS,
                borderRadius: 999,
                border: '2px solid rgba(255,255,255,.8)',
                background: loaded ? 'linear-gradient(#ffe08a,#f4b03e)' : 'linear-gradient(#ffffff,#dbeafe)',
                color: '#1f2937',
                boxShadow: '0 4px 0 rgba(0,0,0,.2), 0 10px 20px rgba(0,0,0,.25)',
                cursor: 'pointer',
              }}
            >
              <span style={GO_BUTTON_MAIN}>{state.farmer === 'L' ? 'Row across ➜' : '⬅ Row back'}</span>
              <span style={goButtonMore(0.7)}>{loaded ? (loaded === 'wolf' ? 'with wolf' : 'with sheep') : 'alone'}</span>
            </button>
          </Html>
        )}
      </group>

      {ANIMALS.map((a, i) => (
        <AnimalActor
          key={a}
          kind={a}
          seed={i}
          state={state}
          previous={previous}
          lastMove={lastMove}
          forward={forward}
          loaded={loaded === a}
          moveKey={`${moveCount}|${resetCount}`}
          movedAt={movedAt}
          danger={danger}
          fail={fail}
          gagWords={gagWords}
          won={won}
          disabled={busy || over}
          busy={busy}
          boat={boat}
          onClick={(tap) => toggle(a, tap)}
        />
      ))}

      <RefusalMark refusal={nope.refusal} />
      {hintTarget && !busy && <HintRing position={[hintTarget[0], hintTarget[1] + 0.03, hintTarget[2]]} radius={hint?.passenger && hint.passenger !== loaded ? 0.6 : 1.4} />}
      <Burst trigger={burst} position={[4.3, 1.2, 0.6]} />

      {/* Fail scene */}
      {spot && (
        <>
          <FocusCam target={[spot[0], spot[1] + 0.5, spot[2]]} active={fail != null} closer={0.5} />
          <FightCloud position={spot} active={fail === 'fight'} scale={1.15} limbColors={['#6f7480', '#3b2f2b', '#f6f1e6', '#3a3d45']} />
          <Burst trigger={woolBurst} position={[spot[0], spot[1] + 0.8, spot[2]]} count={90} colors={['#ffffff', '#f6f1e6', '#efe6d2']} power={0.55} size={1.6} />
          {fail === 'fight' && <ComicWord position={[spot[0], spot[1] + 2.0, spot[2]]} text="CHOMP!" />}
          {/* Kept whole: on a phone held sideways the camera is drawn in so far that its point lies over the top edge. */}
          {fail === 'after' && gagWords && <ComicWord position={[spot[0], spot[1] + 2.7, spot[2]]} text="Oops!" color="#ff8fab" size={38} tilt={6} keepOnScreen />}
        </>
      )}
    </Shake>
  );
}

function FarmerInBoat({ side, rowing, won }: { side: Side; rowing: boolean; won: boolean }) {
  const ref = useRef<THREE.Group>(null);
  // Face the far bank: +x is yaw +PI/2.
  useFaceYaw(ref, side === 'L' ? Math.PI / 2 : -Math.PI / 2, 3);
  return (
    <group ref={ref} position={[0, 0.0, 0]}>
      <Farmer rowing={rowing} mood={won ? 'happy' : 'idle'} />
    </group>
  );
}

interface ActorProps {
  kind: Animal;
  seed: number;
  state: State;
  previous: State | null;
  lastMove: Move | null;
  forward: boolean;
  loaded: boolean;
  /** Changes with every move, Undo, Redo and Restart, and with nothing else. */
  moveKey: string;
  /** When the session made the last move (SceneProps.movedAt). */
  movedAt?: number;
  danger: Side | null;
  fail: FailPhase | null;
  /** The gag's own words are up: the wolf's "*burp*" goes when the "Oh no!" card comes. */
  gagWords: boolean;
  won: boolean;
  disabled: boolean;
  busy: boolean;
  boat: RefObject<THREE.Group | null>;
  onClick(tap: SceneTap): void;
}

function AnimalActor({ kind, seed, state, previous, lastMove, forward, loaded, moveKey, movedAt, danger, fail, gagWords, won, disabled, busy, boat, onClick }: ActorProps) {
  const ref = useRef<THREE.Group>(null);
  const side = state[kind];
  const rode = forward && lastMove?.passenger === kind && previous != null;
  const isWolf = kind === 'wolf';

  // Who gets into trouble on a loss: the wolf and the lone sheep on the danger bank.
  const lonelySheep = danger && !isWolf && side === danger;
  const pouncing = danger && isWolf;
  // Reactions wait until the boat has landed.
  const react = !busy;
  /**
   * A new path at every move, Undo, Redo and Restart, and when this animal gets into the boat or out of it: not when
   * another one does. With the whole boat's load in the key, a tap that seated the wolf sent both sheep up 0.7 in a hop
   * on the spot for half a second, and a quick tap on a sheep then fell on the empty place where it had stood, and was
   * lost: two taps in a row, the wolf and then a sheep, left the wolf in the boat. Level 2 keys its figures so too.
   */
  const animKey = `${moveKey}|${loaded}`;
  /**
   * The fail scene's beats, for the two animals in the scuffle alone. With every animal's path started again at each
   * beat, the animal that had just crossed was put back in the boat (its ride, following the boat, began again) at the
   * windup, the fight and the end, and sat there for most of the scene; and a sheep standing with the farmer, out of
   * it, hopped 0.7 on the spot at each beat.
   */
  const failKey = pouncing || lonelySheep ? fail : null;

  const segs = useMemo<PathSegment[]>(() => {
    if (rode && previous) {
      const from = previous[kind];
      const ride = seat(state.farmer, from);
      return [
        // Sit in the boat for the whole crossing, then step out once it has docked.
        { to: ride, follow: boat, offset: [sign(from) * 0.72, 0.05, 0], durationMs: CROSS_MS + DOCK_MS - SPARE_MS },
        { to: slot(kind, side), durationMs: HOP_MS, height: 0.9, onStart: sfx.hop },
      ];
    }
    if (loaded) return [{ to: seat(state.farmer, state.farmer), durationMs: 480, height: 0.9 }];
    // One hop home, from the boat or the other bank. After an Undo or a Restart, an animal already standing there stays
    // put, with no hop on the spot: they open taps at once, and such a hop had a sheep 0.6 up in the air, off the place
    // a quick tap on it aimed at. As the boat sets off, and through a loss, the hop is kept as it was: taps wait then.
    const to = slot(kind, side);
    const cur = ref.current?.position;
    const there = !forward && !danger && !!cur && Math.hypot(cur.x - to[0], cur.y - to[1], cur.z - to[2]) <= 0.05;
    const home: PathSegment = there ? { to, durationMs: 1, height: 0 } : { to, durationMs: 480, height: 0.7 };
    // Fail scene: the wolf leaps at the sheep, and after the scuffle both end up beside the cloud.
    if (danger && (fail === 'fight' || fail === 'after') && (pouncing || lonelySheep)) {
      const spot = fightSpot(state, danger);
      const dx = home.to[0] - spot[0], dz = home.to[2] - spot[2];
      const len = Math.hypot(dx, dz) || 1;
      const out = pouncing ? 0.55 : 0.6;
      const beside: Vec3 = [spot[0] + (dx / len) * out, spot[1], spot[2] + (dz / len) * out];
      return fail === 'fight' ? [{ to: spot, durationMs: 300, height: pouncing ? 1.4 : 0.4 }] : [{ to: beside, durationMs: 380, height: 0.6 }];
    }
    return [home];
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [animKey, danger, failKey]);

  // A passenger's ride and hop off keep to the move's own clock, as the boat does: the hop is over before the game
  // takes taps again, however late a frame was drawn. Counted from the frame the ride ended in, as before, one frame
  // of half a second during a crossing left the passenger hopping off for that long after taps were back.
  // And counted from when the session made the move (`movedAt`), not from the drawing that brings it: on a tap on Row
  // the scene first draws the emptied seat, and the move only in a later task of its own, so one slow task between the
  // two put the whole ride that much later, and with SPARE_MS to spare the passenger was still on the boat's edge, about
  // to hop off, when the game took taps again. The key leaves out the seat (`loaded`, in `animKey`): emptying it is no
  // move, and a key that changes only with the session's own changes (and the danger, and the fail phases for the two
  // in the scuffle) is what useChangedAt asks for when it is given `movedAt`.
  const changedAt = useChangedAt(`${moveKey}|${danger}|${failKey}`, movedAt);
  usePath(ref, segs, `${animKey}|${danger}|${failKey}`, { face: true, startedAt: rode ? changedAt : undefined });

  // Face the river when standing on a bank.
  const facing = useRef<THREE.Group>(null);
  let yaw = loaded ? (state.farmer === 'L' ? Math.PI / 2 : -Math.PI / 2) : side === 'L' ? Math.PI / 2 : -Math.PI / 2;
  if (fail && danger && (pouncing || lonelySheep)) {
    // Face each other during the fail scene (the wolf stares at the sheep, the sheep at the wolf).
    const me = slot(kind, danger);
    const them = pouncing ? slot(loneSheep(state, danger), danger) : slot('wolf', danger);
    yaw = Math.atan2(them[0] - me[0], them[2] - me[2]);
    if (fail === 'after' && pouncing) yaw += Math.PI * 0.6; // smug, looking at the camera-ish
  }
  useFaceYaw(facing, yaw, 6);

  const inFight = fail === 'fight' && (pouncing || lonelySheep);
  const after = fail === 'after';
  const mood: Mood = !react
    ? 'idle'
    : won
      ? 'happy'
      : lonelySheep
        ? 'scared'
        : pouncing
          ? after
            ? 'happy'
            : 'angry'
          : 'idle';

  return (
    <group ref={ref}>
      <group ref={facing} visible={!inFight}>
        <Clickable onClick={onClick} disabled={disabled}>
          {isWolf ? (
            <Wolf mood={mood} seed={seed} scale={1.15} woolBeard={!!pouncing && after} />
          ) : (
            <Sheep mood={mood} seed={seed} scale={1.05} shorn={!!lonelySheep && after} />
          )}
          {/* bigger invisible hit area, easier to tap on phones */}
          <mesh position-y={0.5} visible={false} raycast={animalPad}>
            <sphereGeometry args={[0.6, 8, 8]} />
          </mesh>
        </Clickable>
      </group>
      {/* Grown with the text size, the wolf's "GRRR!" rose with its leap under the first-play guide's Skip button and the move counter (667 by 375); at the standard size it still touched the counter at the top of the leap there. The bubbles step off the bars at every size. */}
      {fail === 'windup' && lonelySheep && <Bubble position={[0, 1.3, 0]} tone="red" clearOfBars="always">!</Bubble>}
      {fail === 'windup' && pouncing && <Bubble position={[0, 1.5, 0]} tone="white" clearOfBars="always">GRRR!</Bubble>}
      {after && gagWords && pouncing && <Bubble position={[0, 1.55, 0]} tone="gold" clearOfBars="always">*burp*</Bubble>}
      {after && lonelySheep && <DizzyStars position={[0, 1.0, 0]} radius={0.28} />}
      {loaded && <HintRing position={[0, 0.06, 0]} radius={0.45} color="#7ee0b0" />}
    </group>
  );
}
