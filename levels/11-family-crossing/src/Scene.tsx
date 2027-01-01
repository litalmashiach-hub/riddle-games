import type { SceneProps } from '@riddle/engine';
import { Burst, Clickable, DizzyStars, fadedOpacity, FocusCam, grownPx, Shake, textGrowth, sfx, useChangedAt, useFaceYaw, usePath, usePhases, type PathSegment, type Vec3, useSeatTaps, type SceneTap } from '@riddle/fx';
import { Bubble, HINT_LABEL_STYLE, HintRing, hudReader, hintToastBox, type Mood } from '@riddle/props';
import { Html } from '@react-three/drei';
import { useFrame, useThree } from '@react-three/fiber';
import { useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { CANAL_HALF, Canal, QUAY_Y } from './Canal';
import { Character, HEIGHT, PARASOL, POSED } from './People';
import { DECK_Y, Raft, RAFT_LENGTH } from './Raft';
import { sign, slot, thiefGetaway, thiefSpot } from './layout';
import { FAIL_PHASES, Mishap, gagSpot, type FailPhase } from './Mishaps';
import { padRaycast } from './tapTargets';
import { LABEL_WRAP, LabelStem, useLabelSpread, type LabelObstacle, type LabelSpread } from './useLabelSpread';
import { LabelButton, useLabelTaps, type LabelTaps } from './labelTaps';
import { PEOPLE, raftProblem, roleOf, trouble, type Move, type Person, type Role, type Side, type State } from './rules';

/** The go button sits in a bar just above the game's own buttons, so on a phone it never covers the boat or anyone on it. */
const pinAboveButtons = (_el: unknown, _cam: unknown, size: { width: number; height: number }) => [size.width / 2, size.height - 62 - size.height * 0.13];
/** Half the Cast off button's height at the standard text size: 8 points of padding and 2 of border above and below, and two lines of 17 and 12 points at line height 1.15. */
const CAST_OFF_HALF = (2 * 8 + 2 * 2 + 1.15 * (17 + 12)) / 2;
/**
 * The Cast off button's top edge, mid-screen: where it stands at the standard text size, its middle on `pinAboveButtons`.
 * Its words grow with the player's text size setting, and it is pinned by this edge, so it grows down into the empty
 * canal, between the undo buttons and Hint. Grown about its middle, it reached up over the raft and hid the people aboard
 * (on a 667 by 375 iPhone at the largest size only the daughters' heads showed above it).
 */
const pinCastOffTop = (el: unknown, cam: unknown, size: { width: number; height: number }) => {
  const [x, y] = pinAboveButtons(el, cam, size);
  // On a whole point: a part of one left the browser's own in-view ratio a hair under 1 for a button well inside the window.
  return [x, Math.round(y - CAST_OFF_HALF)];
};

const CROSS_MS = 2300;
const HOP_MS = 520;
const BOARD_MS = 300;
export const MOVE_MS = CROSS_MS + HOP_MS;
export { FAIL_MS } from './Mishaps';

const RAFT_X = CANAL_HALF - 1.22;
const raftX = (s: Side) => sign(s) * RAFT_X;
/** Two places to stand on the raft: 0 is nearest the bank it is docked at. */
const seat = (raftSide: Side, index: number, boardedFrom: Side): Vec3 => [raftX(raftSide) + sign(boardedFrom) * (index === 0 ? 0.5 : -0.38), DECK_Y, 0.12];

const LABEL: Record<Person, string> = {
  father: 'Dad',
  mother: 'Mom',
  sonA: 'Son',
  sonB: 'Son',
  daughterA: 'Daughter',
  daughterB: 'Daughter',
  guard: 'Guard',
  thief: 'Thief',
};
/** The Cast off button's word while the crew aboard breaks a rule and the raft can't go. */
const CANT_GO = 'can’t go';
/**
 * What VoiceOver says for a name label: the two sons and the two daughters each need a name of their own. Each starts
 * with the word written on the label, so a Voice Control player who says "Tap Son" finds it; which one comes after.
 */
const SPOKEN: Record<Person, string> = {
  father: 'Dad',
  mother: 'Mom',
  sonA: 'Son, the first',
  sonB: 'Son, the second',
  daughterA: 'Daughter, the first',
  daughterB: 'Daughter, the second',
  guard: 'Guard',
  thief: 'Thief',
};
/** Which of two a son or a daughter is, said after the Cast off button's shown words: "the first son". */
const WHICH: Partial<Record<Person, string>> = { sonA: 'the first son', sonB: 'the second son', daughterA: 'the first daughter', daughterB: 'the second daughter' };
const TWINS: Person[][] = [['sonA', 'sonB'], ['daughterA', 'daughterB']];

/**
 * The Cast off button's spoken name: its shown words as they stand, with nothing between them (the "+" too, which
 * VoiceOver reads as "plus"), so a Voice Control player can say what they see; then what the eye gets otherwise.
 * Which son or daughter rides, where only one of the two does ("Cast off, Son + Guard (the first son)"), and the
 * way back, which the button shows by its arrow ("…, going back"). In brackets, so that no name label's own name
 * ("Son, the first") is part of this one.
 */
function castOffName(raft: Side, loaded: Person[], pending: boolean) {
  const shown = loaded.length === 0 ? 'tap people to board' : `${pending ? `${CANT_GO}: ` : ''}${loaded.map((p) => LABEL[p]).join(' + ')}`;
  const which = TWINS.flatMap((two) => {
    const aboard = two.filter((p) => loaded.includes(p));
    return aboard.length === 1 ? [WHICH[aboard[0]]!] : [];
  });
  return `Cast off, ${shown}${which.length ? ` (${which.join(' and ')})` : ''}${raft === 'R' ? ', going back' : ''}`;
}

/** Invisible tap padding (see tapTargets.ts): a tap goes to a drawn figure first, to padding only where no figure is. */
const raftPad = padRaycast({ rank: 1 });
const personPad: Record<Role, ReturnType<typeof padRaycast>> = {
  father: padRaycast({ axis: HEIGHT.father + 0.2 }),
  mother: padRaycast({ axis: HEIGHT.mother + 0.2 }),
  son: padRaycast({ axis: HEIGHT.son + 0.2 }),
  daughter: padRaycast({ axis: HEIGHT.daughter + 0.2 }),
  guard: padRaycast({ axis: HEIGHT.guard + 0.2 }),
  thief: padRaycast({ axis: HEIGHT.thief + 0.2 }),
};
/**
 * The same padding for someone standing on the raft: solid (see tapTargets.ts), so that the deck drawn beside their
 * knees doesn't take a tap meant for them. That tap used to go to the raft, and could cast off.
 */
const riderPad = Object.fromEntries(Object.entries(HEIGHT).map(([role, h]) => [role, padRaycast({ axis: h + 0.2, solid: true })])) as Record<Role, ReturnType<typeof padRaycast>>;

/** Half a person's width, for the box that the name labels keep off (level 5 keeps the same round its explorers). */
const FIGURE_HALF = 0.22;
/**
 * How far down from the top of their head a person's own label may come: over the hat or hair, never the face.
 * Kept off the others' figures alone, a label with someone standing just behind its person can find going down
 * cheaper than going up, and sit on its own person's face.
 */
const OWN_HEAD = 0.12;

/**
 * Each person's box on the screen: from the feet to the top of the head, a body's width across. The name labels keep
 * off every box but their own person's (see `spreadLabels`), and off their own person's below the top of the head
 * (`OWN_HEAD`). A person drawn nowhere (the boys inside the brawl cloud) is no obstacle. Each box is where the person
 * comes to rest (`rest`), not where they are drawn in the middle of a hop: as the riders hop home after a crossing,
 * the labels already back would otherwise make way for them again at every frame, under a finger aiming at them.
 */
function figureObstacles(figures: Partial<Record<Person, THREE.Object3D>>, rest: (p: Person) => Vec3, camera: THREE.Camera, c: DOMRect, point: THREE.Vector3): LabelObstacle[] {
  const out: LabelObstacle[] = [];
  const box = (o: THREE.Object3D, at: Vec3, height: number) => {
    let left = Infinity;
    let right = -Infinity;
    let top = Infinity;
    let bottom = -Infinity;
    for (const [x, y] of [
      [-FIGURE_HALF, 0],
      [FIGURE_HALF, 0],
      [-FIGURE_HALF, height],
      [FIGURE_HALF, height],
    ]) {
      point.set(at[0] + x, at[1] + y, at[2]);
      (o.parent ?? o).localToWorld(point).project(camera);
      const sx = c.left + ((point.x + 1) / 2) * c.width;
      const sy = c.top + ((1 - point.y) / 2) * c.height;
      left = Math.min(left, sx);
      right = Math.max(right, sx);
      top = Math.min(top, sy);
      bottom = Math.max(bottom, sy);
    }
    return { x: left, y: top, w: right - left, h: bottom - top };
  };
  for (const p of PEOPLE) {
    const o = figures[p];
    if (!o || !o.visible || o.children[0]?.visible === false) continue;
    const h = HEIGHT[roleOf(p)];
    const at = rest(p);
    out.push({ id: p, box: box(o, at, h) });
    // Owned by nobody: their own label keeps off it too.
    out.push({ box: box(o, at, h - OWN_HEAD) });
  }
  return out;
}

/** A box in the world, from its lowest corner to its highest, as `screenBox` takes it. */
type WorldBox = [Vec3, Vec3];

/** The screen box round a box in the world, in page pixels. */
function screenBox([lo, hi]: WorldBox, camera: THREE.Camera, c: DOMRect, point: THREE.Vector3) {
  let left = Infinity;
  let right = -Infinity;
  let top = Infinity;
  let bottom = -Infinity;
  for (const x of [lo[0], hi[0]])
    for (const y of [lo[1], hi[1]])
      for (const z of [lo[2], hi[2]]) {
        point.set(x, y, z).project(camera);
        const sx = c.left + ((point.x + 1) / 2) * c.width;
        const sy = c.top + ((1 - point.y) / 2) * c.height;
        left = Math.min(left, sx);
        right = Math.max(right, sx);
        top = Math.min(top, sy);
        bottom = Math.max(bottom, sy);
      }
  return { x: left, y: top, w: right - left, h: bottom - top };
}

const parasolBox = new THREE.Box3();
const stillPose = new WeakMap<THREE.Object3D, THREE.Box3>();
const meshBox = new THREE.Box3();
const toPose = new THREE.Matrix4();

/**
 * The box round `part` in the still pose of the person it belongs to: in the frame of their `POSED` group, which their
 * idle motion moves (breathing, a bounce), so the box is the same on every frame. Taken once for each part, from
 * the shapes of its meshes, with a little room for the breathing.
 */
function posedBox(posed: THREE.Object3D, part: THREE.Object3D): THREE.Box3 {
  let box = stillPose.get(part);
  if (box) return box;
  box = new THREE.Box3();
  posed.updateWorldMatrix(true, true);
  const fromWorld = posed.matrixWorld.clone().invert();
  part.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh) return;
    if (!mesh.geometry.boundingBox) mesh.geometry.computeBoundingBox();
    // What lies between the posed group and the mesh holds still: only the posed group itself moves.
    box!.union(meshBox.copy(mesh.geometry.boundingBox!).applyMatrix4(toPose.multiplyMatrices(fromWorld, mesh.matrixWorld)));
  });
  box.expandByScalar(0.02);
  stillPose.set(part, box);
  return box;
}

/**
 * Things, not people, that the name labels keep off where they can (`soft`, see `spreadLabels`): Mom's parasol, whose
 * canopy a label could cover on the iPads, and the raft, whose edge a label could cover on a small iPhone (and take a
 * tap meant to cast off). Mom's own label may stand over her parasol, and the riders' over the raft they stand on.
 * Each is taken where it comes to rest, as the people are (see `figureObstacles`), and still: the parasol in Mom's
 * still pose, not as her idle motion sways it. Taken as it was drawn, its box crossed a pixel now and then while
 * nobody moved, and the labels near it were laid out again each time: one slid a pixel or two to and fro for as long
 * as the level was open.
 */
function thingObstacles(figures: Partial<Record<Person, THREE.Object3D>>, rest: (p: Person) => Vec3, raftAt: number, riders: Person[], camera: THREE.Camera, c: DOMRect, point: THREE.Vector3): LabelObstacle[] {
  const out: LabelObstacle[] = [];
  const mom = figures.mother;
  const parasol = mom?.getObjectByName(PARASOL);
  const posed = mom?.getObjectByName(POSED);
  if (mom && parasol && posed?.parent && mom.visible) {
    // The parasol in Mom's still pose, as she faces now, moved by as much as she still has to go to her place.
    posed.parent.updateWorldMatrix(true, false);
    parasolBox.copy(posedBox(posed, parasol)).applyMatrix4(posed.parent.matrixWorld);
    const at = rest('mother');
    const [dx, dy, dz] = [at[0] - mom.position.x, at[1] - mom.position.y, at[2] - mom.position.z];
    const { min, max } = parasolBox;
    out.push({ id: 'mother', soft: true, box: screenBox([[min.x + dx, min.y + dy, min.z + dz], [max.x + dx, max.y + dy, max.z + dz]], camera, c, point) });
  }
  // The raft where it is moored: its deck with the paddle wheels, its boiler and chimney, and its lamp post.
  const half = RAFT_LENGTH / 2;
  for (const [lo, hi] of RAFT_PARTS(half)) out.push({ id: riders, soft: true, box: screenBox([[raftAt + lo[0], lo[1], lo[2]], [raftAt + hi[0], hi[1], hi[2]]], camera, c, point) });
  return out;
}

/** The raft's parts, as boxes round its middle at the waterline (see Raft.tsx): the deck and wheels, the boiler, the lamp. */
const RAFT_PARTS = (half: number): WorldBox[] => [
  [
    [-half - 0.03, -0.15, -0.84],
    [half + 0.03, DECK_Y + 0.03, 0.84],
  ],
  [
    [-0.22, DECK_Y, -0.58],
    [0.22, DECK_Y + 1.11, -0.14],
  ],
  [
    [half - 0.19, DECK_Y, -0.62],
    [half - 0.05, DECK_Y + 0.81, -0.48],
  ],
];

/** How high above a person's head their name label's middle sits (see `Actor`). */
const LABEL_LIFT = 0.18;

/**
 * Where each person's name label sits at its own spot once they come to rest (`rest`), in page pixels. The label
 * spreader places the labels there (see `useLabelSpread`): each label rides along with its person as they hop to
 * their place, without moving the others, and a label that is away keeps its room.
 */
function labelSpots(figures: Partial<Record<Person, THREE.Object3D>>, rest: (p: Person) => Vec3, camera: THREE.Camera, c: DOMRect, point: THREE.Vector3) {
  const out: Partial<Record<Person, { x: number; y: number }>> = {};
  for (const p of PEOPLE) {
    const o = figures[p];
    if (!o) continue;
    const at = rest(p);
    point.set(at[0], at[1] + HEIGHT[roleOf(p)] + LABEL_LIFT, at[2]);
    (o.parent ?? o).localToWorld(point).project(camera);
    out[p] = { x: c.left + ((point.x + 1) / 2) * c.width, y: c.top + ((1 - point.y) / 2) * c.height };
  }
  return out;
}

const towardRiver = (side: Side) => (side === 'L' ? Math.PI / 2 : -Math.PI / 2);
const yawTo = (from: Vec3, to: Vec3) => Math.atan2(to[0] - from[0], to[2] - from[2]);

/** Pick actual people for a hinted move, preferring twins the player already seated. */
function hintPeople(hint: Move | null, loaded: Person[]): Person[] {
  if (!hint) return [];
  const out: Person[] = [];
  for (const p of hint.riders) {
    const role = roleOf(p);
    const twin = PEOPLE.find((q) => roleOf(q) === role && q !== p);
    const pick = twin && loaded.includes(twin) && !loaded.includes(p) && !out.includes(twin) ? twin : p;
    out.push(pick);
  }
  return out;
}

export function Scene({ state, previous, lastMove, status, play, busy, hint, resetCount, moveCount, movedAt }: SceneProps<State, Move>) {
  /** People the player has put on the raft but not sent yet (UI only). */
  const [loaded, setLoaded] = useState<Person[]>([]);
  const [warning, setWarning] = useState<string | null>(null);
  const [burst, setBurst] = useState(0);
  // The name labels step aside for each other when people stand close together, 6 pixels apart, and keep 3 pixels
  // off the other people's figures and their own person's face: on a small iPhone eight labels on one bank lay over
  // most of the small figures, and a tap aimed at a figure landed on a label.
  const getThree = useThree((st) => st.get);
  const figures = useRef<Partial<Record<Person, THREE.Object3D>>>({});
  const figurePoint = useMemo(() => new THREE.Vector3(), []);
  // While the labels come back after a move, one at a time, those still away keep their room, so that the ones
  // already back stay put under a finger aiming at them. Once the level is over the labels are gone for good.
  const playing = useRef(true);
  playing.current = status.kind === 'playing';
  // Where each person comes to rest: on the raft if seated, else at their own place on their bank (as `Actor` moves them).
  const rest = useRef<(p: Person) => Vec3>((p) => slot(p, state[p]));
  rest.current = (p) => (loaded.includes(p) ? seat(state.raft, loaded.indexOf(p), state.raft) : slot(p, state[p]));
  // Where the raft is moored, and who stands on it, for the labels to keep off it (see `thingObstacles`).
  const moored = useRef({ at: raftX(state.raft), riders: [] as Person[] });
  moored.current = { at: raftX(state.raft), riders: loaded };
  const canvasEl = useThree((st) => st.gl.domElement);
  const hud = useMemo(() => hudReader(canvasEl), [canvasEl]);
  const spread = useLabelSpread(
    () => {
      const { camera, gl } = getThree();
      const c = gl.domElement.getBoundingClientRect();
      return [
        ...figureObstacles(figures.current, rest.current, camera, c, figurePoint),
        ...thingObstacles(figures.current, rest.current, moored.current.at, moored.current.riders, camera, c, figurePoint),
        // Grown with the player's text size, the labels of the crowd on the bank reached under the top bar on a small
        // iPhone held sideways: they keep off the shell's bars and buttons too (none at the standard size).
        ...(textGrowth() > 1 ? hud() : []).map((box) => ({ box })),
        ...[hintToastBox()].filter((box) => box !== null).map((box) => ({ box: box! })),
      ];
    },
    undefined,
    undefined,
    () => {
      if (!playing.current) return {};
      const { camera, gl } = getThree();
      return labelSpots(figures.current, rest.current, camera, gl.domElement.getBoundingClientRect(), figurePoint);
    },
    // Where each label's middle is drawn now, above its person where they are on this frame (on the move or not).
    () => {
      if (!playing.current) return {};
      const { camera, gl } = getThree();
      return labelSpots(figures.current, (p) => figures.current[p]?.position.toArray() ?? rest.current(p), camera, gl.domElement.getBoundingClientRect(), figurePoint);
    },
  );
  // `forward` stays true from a new move until the next undo or restart, so the
  // crossing animation is not cut short when the seated people are cleared.
  const seen = useRef({ moveCount, resetCount, forward: false });
  if (seen.current.moveCount !== moveCount || seen.current.resetCount !== resetCount) {
    const forward = seen.current.resetCount === resetCount && moveCount > seen.current.moveCount;
    seen.current = { moveCount, resetCount, forward };
  }
  const forward = seen.current.forward;
  useEffect(() => {
    setLoaded([]);
    setWarning(null);
  }, [moveCount, resetCount]);

  useEffect(() => {
    if (!warning) return;
    const t = setTimeout(() => setWarning(null), 2400);
    return () => clearTimeout(t);
  }, [warning]);

  const over = status.kind !== 'playing';
  const won = status.kind === 'won';
  const problem = status.kind === 'lost' ? trouble(state) : null;
  const fail = usePhases<FailPhase>(problem != null && !busy, FAIL_PHASES);
  const [shake, setShake] = useState(0);
  useEffect(() => {
    if (!problem || !fail) return;
    if (fail === 'windup') sfx[problem.kind === 'thief' ? 'growl' : problem.kind === 'dad' ? 'squeak' : 'boing']();
    if (fail === 'gag') {
      setShake((n) => n + 1);
      if (problem.kind === 'thief') sfx.scuffle();
      if (problem.kind === 'dad') sfx.boing();
      if (problem.kind === 'mom') sfx.scuffle();
    }
    if (fail === 'after') {
      const t = setTimeout(sfx.sadTrombone, 300);
      return () => clearTimeout(t);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fail]);

  useEffect(() => {
    if (!won) return;
    const t = setTimeout(() => setBurst((b) => b + 1), MOVE_MS);
    return () => clearTimeout(t);
  }, [won]);

  const crossing = busy && forward;

  // ---- Raft ----
  const raft = useRef<THREE.Group>(null);
  const raftSegs: PathSegment[] = forward
    ? [{ to: [raftX(state.raft), 0, 0], durationMs: CROSS_MS - BOARD_MS, delayMs: BOARD_MS, height: 0, onStart: sfx.row }]
    : [{ to: [raftX(state.raft), 0, 0], durationMs: 400, height: 0 }];
  const raftKey = `${moveCount}|${resetCount}`;
  // Counted from when the session made the move (`movedAt`), as its riders are (see Actor), not from the drawing that
  // brings it, which can come a slow task later.
  usePath(raft, raftSegs, raftKey, { face: false, startedAt: useChangedAt(raftKey, movedAt) });

  const seatTaps = useSeatTaps<Person>();
  const toggle = (p: Person, tap?: SceneTap) => {
    if (busy || over) return;
    // The second touch of a fast double tap that has just seated a person: let go (seatTaps.ts in @riddle/fx).
    if (seatTaps.sameTouch(p, loaded.includes(p), tap)) return;
    // The last crossing has finished. Stop treating its riders as riding, or the new selection would
    // replay their ride and put them back in the boat (one tap looked like two animals boarding).
    seen.current.forward = false;
    if (state[p] !== state.raft) {
      sfx.denied();
      setWarning('The raft is on the other side.');
      return;
    }
    if (loaded.includes(p)) {
      sfx.deselect();
      setLoaded(loaded.filter((q) => q !== p));
      return;
    }
    if (loaded.length >= 2) {
      sfx.denied();
      setWarning('The raft only holds two.');
      return;
    }
    sfx.hop();
    seatTaps.seated(p, tap);
    setLoaded([...loaded, p]);
    setWarning(null);
  };

  // A tap on a name label picks that person, the same as a tap on the body (see labelTaps.tsx): the labels are
  // what people aim at, and on the crowded far bank the label spreader moves them over other people.
  const labelTaps = useLabelTaps(PEOPLE, toggle, figures);

  const castOff = () => {
    if (busy || over) return;
    const why = raftProblem(loaded);
    if (why) {
      sfx.denied();
      setWarning(why);
      return;
    }
    play({ riders: loaded });
  };

  const pending = raftProblem(loaded);
  const hinted = hintPeople(hint, loaded);
  const hintAtRaft = hint && hinted.length === loaded.length && hinted.every((p) => loaded.includes(p));

  return (
    <Shake trigger={shake} intensity={0.12} durationMs={450}>
      <Canal />

      <group ref={raft}>
        {/* A fast double tap's second touch, on the boat behind a figure that has just hopped in, is let go (seatTaps.ts). */}
        <Clickable onClick={(tap) => seatTaps.onBoat(tap) || castOff()} disabled={busy || over} hoverScale={1.03}>
          <Raft moving={crossing} dir={state.raft === 'R' ? 1 : -1} />
          {/*
            Bigger invisible hit box; anyone standing on the raft is picked before it. It reaches over the whole sweep
            of the paddle wheels (z 0.76 each side, blades 0.31 long and 0.16 wide, turning even at rest): a tap on the
            front wheel, low on the screen next to the Cast off button, otherwise landed between two blades and did nothing.
          */}
          <mesh position={[0, 0.2, 0]} visible={false} raycast={raftPad}>
            <boxGeometry args={[2.3, 0.84, 1.8]} />
          </mesh>
        </Clickable>
        {/* Only the button itself takes taps: the box drei wraps round it is larger, and lay over the raft on a small phone. */}
        {!busy && !over && (
          <Html calculatePosition={pinCastOffTop} zIndexRange={[6, 0]} style={{ pointerEvents: 'none' }}>
            <button
              onClick={castOff}
              // VoiceOver reads this label in place of the text, so it never says "right arrow" (castOffName): the shown
              // words first, then which son or daughter, so two of a kind aboard are told apart.
              aria-label={castOffName(state.raft, loaded, !!pending)}
              style={{
                pointerEvents: 'auto',
                fontFamily: 'Fredoka, system-ui, sans-serif',
                fontWeight: 700,
                // Grows with the player's text size setting, as the shell's buttons and level 3's jug buttons do
                // (--text-grow on <html>, apps/web/src/textSize.ts; 1 at the standard size and on the website).
                fontSize: grownPx(17),
                // Grown, a little less room above and below the words (8 points at the standard size, 4 at the
                // largest), so the button ends above the hint's words at the bottom of a 667 by 375 iPhone.
                padding: 'calc(8px - 4px * (var(--text-grow, 1) - 1)) 16px',
                borderRadius: 999,
                border: '2px solid rgba(255,255,255,.8)',
                background: loaded.length === 0 ? 'linear-gradient(#ffffff,#e7dccb)' : pending ? 'linear-gradient(#ffd1d1,#f59e9e)' : 'linear-gradient(#ffe08a,#f4b03e)',
                color: '#1f2937',
                boxShadow: '0 4px 0 rgba(0,0,0,.25), 0 10px 20px rgba(0,0,0,.3)',
                whiteSpace: 'nowrap',
                cursor: 'pointer',
                textAlign: 'center',
                // 1.15 at the standard size, 1.05 at the largest, for the same reason.
                lineHeight: 'calc(1.15 - 0.1 * (var(--text-grow, 1) - 1))',
                // Centred on the screen's middle; its top edge is pinned (`pinCastOffTop`).
                transform: 'translateX(-50%)',
              }}
            >
              <span>{state.raft === 'L' ? 'Cast off ➜' : '⬅ Cast off'}</span>
              <div style={{ opacity: fadedOpacity(0.75), fontSize: grownPx(12), fontWeight: 600 }}>
                {/* A crew that breaks a rule says so in words too, not by the button's pink alone: to a player who can't
                    tell blue from yellow, pink and gold look the same. A press still gives the reason. */}
                {loaded.length === 0 ? 'tap people to board' : `${pending ? `✕ ${CANT_GO}: ` : ''}${loaded.map((p) => LABEL[p]).join(' + ')}`}
              </div>
            </button>
          </Html>
        )}
        {warning && !busy && <Bubble position={[0, 3.2, 0]} tone="red">{warning}</Bubble>}
      </group>

      {PEOPLE.map((p, i) => (
        <Actor
          key={p}
          who={p}
          seed={i}
          state={state}
          previous={previous}
          lastMove={lastMove}
          forward={forward}
          seatIndex={loaded.indexOf(p)}
          resetCount={resetCount}
          moveCount={moveCount}
          movedAt={movedAt}
          problem={problem}
          fail={fail}
          won={won}
          busy={busy}
          disabled={busy || over}
          showLabel={!over}
          hinted={!busy && !over && hinted.includes(p) && !loaded.includes(p)}
          onClick={(tap) => toggle(p, tap)}
          spread={spread}
          taps={labelTaps}
          register={(o) => (figures.current[p] = o ?? undefined)}
        />
      ))}

      {!busy && !over &&
        hinted
          .filter((p) => !loaded.includes(p))
          .map((p) => {
            const at = slot(p, state[p]);
            return <HintRing key={p} position={[at[0], at[1] + 0.04, at[2]]} radius={0.5} />;
          })}
      {!busy && !over && hintAtRaft && <HintRing position={[raftX(state.raft), DECK_Y + 0.04, 0]} radius={1.3} />}
      {problem && fail && <Mishap key={`${moveCount}|${resetCount}`} problem={problem} phase={fail} />}
      {problem && <FocusCam target={gagSpot(problem, 0.6)} active={fail != null} closer={0.6} />}
      <Burst trigger={burst} position={[3.9, 1.6, 0.2]} />
    </Shake>
  );
}

interface ActorProps {
  who: Person;
  seed: number;
  state: State;
  previous: State | null;
  lastMove: Move | null;
  forward: boolean;
  /** Index on the raft if seated (not yet sent), else -1. */
  seatIndex: number;
  resetCount: number;
  moveCount: number;
  /** When the session made the last move (SceneProps.movedAt). */
  movedAt?: number;
  problem: ReturnType<typeof trouble>;
  fail: FailPhase | null;
  won: boolean;
  busy: boolean;
  disabled: boolean;
  showLabel: boolean;
  /** Hint points at this person: their name label wears the hint's gold band. */
  hinted: boolean;
  onClick(tap: SceneTap): void;
  spread: LabelSpread;
  taps: LabelTaps<Person>;
  register(o: THREE.Object3D | null): void;
}

function Actor({ who, seed, state, previous, lastMove, forward, seatIndex, resetCount, moveCount, movedAt, problem, fail, won, busy, disabled, showLabel, hinted, onClick, spread, taps, register }: ActorProps) {
  const ref = useRef<THREE.Group>(null);
  const side = state[who];
  const rideIndex = forward && previous ? (lastMove?.riders.indexOf(who) ?? -1) : -1;
  const rode = rideIndex >= 0;
  const seated = seatIndex >= 0;
  const home = slot(who, side);

  // Loss reaction roles.
  const culprit = problem?.who[0] === who;
  const victim = !!problem && !culprit && problem.who.includes(who);
  const react = !busy && fail != null;
  const inGag = !!problem && problem.who.includes(who);

  const animKey = `${moveCount}|${resetCount}|${rode ? 'ride' : seatIndex}|${inGag ? fail : ''}`;

  const segs = useMemo<PathSegment[]>(() => {
    const out: PathSegment[] = [];
    if (rode && previous) {
      const from = previous[who];
      out.push({ to: seat(from, rideIndex, from), durationMs: BOARD_MS, height: 0.45 });
      out.push({ to: seat(state.raft, rideIndex, from), durationMs: CROSS_MS - BOARD_MS, height: 0 });
      out.push({ to: home, durationMs: HOP_MS, height: 0.8, onStart: sfx.hop });
    } else if (seated) {
      out.push({ to: seat(state.raft, seatIndex, state.raft), durationMs: 460, height: 0.7 });
    } else {
      // Hop home, unless already standing there (then just settle).
      const away = ref.current ? ref.current.position.distanceTo(new THREE.Vector3(...home)) > 0.05 : false;
      out.push({ to: home, durationMs: away ? 480 : 10, height: away ? 0.6 : 0 });
    }
    if (problem && inGag && fail) out.push(...gagMoves(who, problem, fail, home));
    return out;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [animKey]);

  // A rider's ride (on, across, and the hop home) keeps to the move's own clock, as the raft does: it ends when the
  // move's busy time does, so the riders stand at their places when the labels come back, and theirs come back with
  // the others'. Counted from each leg's first frame, as before, it ran late on a slow phone (in the test browser the
  // riders were still hopping half a second after the other labels were back, and their labels came last).
  // And counted from when the session made the move (`movedAt`), not from the drawing that brings it: the 3D scene is
  // drawn in a task of its own after the move is made, so one slow task before that drawing put the whole ride that
  // much later. The clock's key leaves out the seat (`seatIndex`, in `animKey`): a seat taken or emptied is no move,
  // and a key that changes only with the session's own changes is what useChangedAt asks for when it is given
  // `movedAt`.
  const changedAt = useChangedAt(`${moveCount}|${resetCount}|${inGag ? fail : ''}`, movedAt);
  usePath(ref, segs, animKey, { face: false, startedAt: rode ? changedAt : undefined });

  // While a rider hops home after a crossing, their label is switched off and not drawn (`data-off`): it would ride
  // over the labels already back, and a tap aimed at one of those would land on it and pick the rider (a tap inside
  // Dad's label picked the daughter hopping past). The label spreader keeps its room meanwhile, and it comes back on
  // once they stand at their place.
  const wrap = useRef<HTMLDivElement | null>(null);
  const homeAt = useMemo(() => new THREE.Vector3(...home), [home[0], home[1], home[2]]);
  const settle = () => {
    const el = wrap.current;
    const o = ref.current;
    if (!el || !o) return;
    const hopping = rode && !seated && o.position.distanceTo(homeAt) > 0.05;
    if (hopping === (el.dataset.off != null)) return;
    if (hopping) {
      el.dataset.off = '';
      el.style.visibility = 'hidden';
    } else {
      delete el.dataset.off;
      el.style.visibility = '';
    }
  };
  useFrame(settle);
  const labelWrap = (el: HTMLDivElement | null) => {
    spread.ref(who)(el);
    if (el) {
      wrap.current = el;
      settle();
    }
  };

  useEffect(() => {
    register(ref.current);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Facing: toward the river on a bank, toward the far bank on the raft, toward the trouble on a loss.
  const facing = useRef<THREE.Group>(null);
  let yaw = seated ? towardRiver(state.raft) : towardRiver(side);
  if (problem && react && inGag) {
    const thiefAt = problem.kind === 'thief' ? (fail === 'after' ? thiefGetaway(problem.side) : thiefSpot(problem.who[1], problem.side).end) : null;
    const target = culprit ? slot(problem.who[1], problem.side) : (thiefAt ?? slot(problem.who[0], problem.side));
    yaw = yawTo(home, target);
    if (problem.kind === 'mom' && victim) yaw = 0;
    if (fail === 'after' && (problem.kind === 'thief' ? culprit : victim)) yaw = 0; // play to the camera
  }
  if (won && react) yaw = 0;
  useFaceYaw(facing, yaw, 5);

  let mood: Mood = 'idle';
  if (react && won) mood = 'happy';
  else if (react && problem) {
    if (problem.kind === 'thief') mood = culprit ? (fail === 'after' ? 'happy' : 'angry') : victim ? 'scared' : 'idle';
    if (problem.kind === 'dad') mood = culprit ? (fail === 'after' ? 'idle' : 'happy') : victim ? 'scared' : 'idle';
    if (problem.kind === 'mom') mood = culprit ? 'angry' : victim ? (fail === 'after' ? 'idle' : 'happy') : 'idle';
  }

  const role = roleOf(who);
  const h = HEIGHT[role];
  const bubble = react && problem && fail ? reactionBubble(problem.kind, fail, culprit, problem.who.indexOf(who)) : null;
  // The boys vanish into the brawl cloud while it boils.
  const hidden = problem?.kind === 'mom' && victim && fail === 'gag';
  const dizzy = problem?.kind === 'mom' && victim && fail === 'after';

  return (
    <group ref={ref}>
      <group ref={facing} visible={!hidden}>
        <Clickable onClick={onClick} disabled={disabled}>
          <Character who={who} mood={mood} seed={seed} flushed={react && problem?.kind === 'mom' && culprit} bigSack={react && problem?.kind === 'thief' && culprit} />
          {/* wider invisible tap padding; a figure the player can see is picked before it */}
          <mesh position-y={h * 0.5} visible={false} raycast={seated ? riderPad[role] : personPad[role]}>
            <cylinderGeometry args={[0.38, 0.38, h + 0.2, 8]} />
          </mesh>
        </Clickable>
      </group>
      {showLabel && !busy && (
        <Html position={[0, h + LABEL_LIFT, 0]} center zIndexRange={[4, 0]} style={{ pointerEvents: 'none' }}>
          <div ref={labelWrap} style={LABEL_WRAP} data-reach={hinted ? '' : undefined}>
          <LabelButton taps={taps} id={who} name={SPOKEN[who]} pressed={seated} live={!disabled}>
          <div
            style={{
              fontFamily: 'Fredoka, system-ui, sans-serif',
              fontWeight: 700,
              // Grows with the player's text size setting (docs/larger-text.md): who is who is what the level is solved by.
              fontSize: grownPx(11),
              letterSpacing: 0.3,
              padding: '1px 7px',
              borderRadius: 999,
              background: seated ? 'rgba(126,224,176,.95)' : 'rgba(255,248,235,.82)',
              color: '#2a1f2b',
              boxShadow: '0 2px 6px rgba(0,0,0,.25)',
              whiteSpace: 'nowrap',
              // The ring at a hinted person's feet is mostly behind the crowd: the label is always on top.
              ...(hinted ? { background: 'rgba(255,248,235,1)', ...HINT_LABEL_STYLE } : null),
            }}
          >
            {LABEL[who]}
          </div>
          </LabelButton>
          <LabelStem color="rgba(255,248,235,.95)" />
          </div>
        </Html>
      )}
      {bubble && (
        <Bubble position={[0, h + 0.45, 0]} tone={bubble.tone}>
          {bubble.text}
        </Bubble>
      )}
      {dizzy && <DizzyStars position={[0, h + 0.05, 0]} radius={0.24} />}
      {seated && <HintRing position={[0, 0.05, 0]} radius={0.36} color="#7ee0b0" />}
    </group>
  );
}

function reactionBubble(kind: 'thief' | 'dad' | 'mom', fail: FailPhase, culprit: boolean, index: number): { text: string; tone: 'white' | 'red' | 'gold' } | null {
  if (kind === 'thief') {
    if (fail === 'windup') return culprit ? { text: 'Hehehe…', tone: 'white' } : index === 1 ? { text: '!', tone: 'red' } : null;
    if (fail === 'after') return culprit ? { text: 'All mine!', tone: 'gold' } : index === 1 ? { text: 'My watch!', tone: 'red' } : null;
    return null;
  }
  if (kind === 'dad') {
    if (fail === 'windup') return culprit ? { text: 'Why did the cog blush?', tone: 'white' } : null;
    if (fail === 'gag') return culprit ? { text: 'It saw the gear change!', tone: 'white' } : null;
    return culprit ? { text: 'Tough crowd…', tone: 'white' } : null;
  }
  if (fail === 'windup') return culprit ? null : index === 1 ? { text: 'Wheee!', tone: 'gold' } : null;
  if (fail === 'after') return culprit ? { text: 'BOYS!!', tone: 'red' } : null;
  return null;
}

/** How each person moves during a fail scene. */
function gagMoves(who: Person, problem: NonNullable<ReturnType<typeof trouble>>, fail: FailPhase, home: Vec3): PathSegment[] {
  const side = problem.side;
  const culprit = problem.who[0] === who;
  if (problem.kind === 'thief' && culprit) {
    const { near, end } = thiefSpot(problem.who[1], side);
    if (fail === 'windup') return [{ to: near, durationMs: 700, height: 0.5 }];
    if (fail === 'gag')
      return [
        { to: [near[0] + 0.25, QUAY_Y, near[2] + 0.2], durationMs: 300, height: 0.4, onStart: sfx.squeak },
        { to: [near[0] - 0.2, QUAY_Y, near[2] + 0.05], durationMs: 300, height: 0.4, onStart: sfx.squeak },
        { to: end, durationMs: 300, height: 0.4, onStart: sfx.squeak },
      ];
    // Off he hops to an open spot to show off the loot.
    return [{ to: thiefGetaway(side), durationMs: 520, height: 0.9, onStart: sfx.boing }];
  }
  if (problem.kind === 'dad' && culprit) {
    const t = slot(problem.who[1], side);
    return [{ to: [(t[0] + home[0]) / 2, QUAY_Y, (t[2] + home[2]) / 2 - 0.2], durationMs: 420, height: 0.3 }];
  }
  if (problem.kind === 'mom' && !culprit) {
    const c = slot('mother', side);
    const spot = gagSpot(problem, 0);
    if (fail === 'windup') {
      const out: PathSegment[] = [];
      const ofs = problem.who.indexOf(who) * Math.PI;
      for (let i = 1; i <= 4; i++) {
        const a = ofs + (i / 4) * Math.PI * 1.6;
        out.push({ to: [c[0] + Math.cos(a) * 0.8, QUAY_Y, c[2] + Math.sin(a) * 0.8], durationMs: 210, height: 0.35, onStart: i % 2 ? sfx.hop : undefined });
      }
      return out;
    }
    if (fail === 'gag') return [{ to: spot, durationMs: 300, height: 0.8 }];
    const i = problem.who.indexOf(who);
    return [{ to: [spot[0] + (i === 1 ? -0.35 : 0.35), QUAY_Y, spot[2] + (i === 1 ? 0.2 : -0.2)], durationMs: 380, height: 0.5, onStart: sfx.poof }];
  }
  return [];
}
