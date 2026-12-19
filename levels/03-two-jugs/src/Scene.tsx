import type { SceneProps } from '@riddle/engine';
import { Sparkles } from '@riddle/fx';
import { useThree } from '@react-three/fiber';
import { Burst, sfx, type Vec3 } from '@riddle/fx';
import { Farmer, HintRing, RiverValley, Sheep, groundHeight } from '@riddle/props';
import { useEffect, useRef, useState, useSyncExternalStore, type CSSProperties } from 'react';
import { Jug } from './Jug';
import { Overlay, Pill } from './Overlay';
import { Pouring } from './Pouring';
import { Duck } from './Duck';
import { oopsSound } from './audio';
import { DIMS, FILL_BASE, HOME, MOVE_MS, PIER_LIP_X, PIER_Y, PIER_Z, PUMP_POS, type Anim } from './layout';
import { canDo, JUGS, LEVEL_3, otherJug, type JugId, type JugSpec, type Move, type State } from './rules';
import { PICK_UP_FIRST, whyNot, type Refusal } from './refusals';
import { Butterflies, Cobbles, GoalSign, Pump, RiverTarget, Well } from './Yard';

export { MOVE_MS };

const sameMove = (a: Move | null, b: Move | null) => !!a && !!b && a.kind === b.kind && a.jug === b.jug;

/** `spec`: the riddle's numbers, level 3's when left out. The endless mode plays its riddles in this scene (see `makeScene`). */
export function Scene({ state, previous, lastMove, status, play, busy, hint, resetCount, moveCount, spec = LEVEL_3 }: SceneProps<State, Move> & { spec?: JugSpec }) {
  const { capacity: CAPACITY, goal: GOAL } = spec;
  /** The jug the player has picked up (UI only, not a move). */
  const [selected, setSelected] = useState<JugId | null>(null);
  const [burst, setBurst] = useState(0);
  /** The last move whose animation has played out, by its id in `anim` (see `settled` below). */
  const [settledId, setSettledId] = useState(0);
  /** A refused tap: which jug shakes "no", and the funny reason shown over it. */
  const [oops, setOops] = useState<{ n: number; jug: JugId | null; at: number; note: Refusal; where: Vec3 } | null>(null);
  useEffect(() => {
    if (!oops) return;
    const t = setTimeout(() => setOops(null), 1500);
    return () => clearTimeout(t);
  }, [oops]);
  const refuse = (jug: JugId | null, note: Refusal, where?: Vec3) => {
    oopsSound();
    const w: Vec3 = where ?? (jug ? [HOME[jug][0], HOME[jug][1] + DIMS[jug].h + 0.75, HOME[jug][2]] : [0, 0, 0]);
    setOops((o) => ({ n: (o?.n ?? 0) + 1, jug, at: performance.now(), note, where: w }));
  };
  const won = status.kind === 'won';
  const over = status.kind !== 'playing';
  const locked = busy || over;

  // One shared clock for the jugs, the stream and the pump.
  const lastCount = useRef(moveCount);
  const idRef = useRef(0);
  const anim = useRef<Anim>({ id: 0, forward: false, move: null, prev: state, next: state, start: -1e9 });
  // Computed during render (so the very first frame of a move is right), once per move.
  // Keyed, so StrictMode's double render does not turn a move into a "no-op".
  const animKey = useRef('');
  const key = `${moveCount}|${resetCount}`;
  if (animKey.current !== key) {
    const forward = animKey.current !== '' && moveCount > lastCount.current && !!lastMove && !!previous;
    animKey.current = key;
    lastCount.current = moveCount;
    idRef.current += 1;
    anim.current = {
      id: idRef.current,
      forward,
      move: forward ? lastMove : null,
      prev: previous ?? state,
      next: state,
      start: performance.now(),
    };
  }

  // A move played forward has settled once its animation is over; any other change (a start, an undo, a restart) at once.
  // Read during render from the move's own id, so the winning move's first drawing already knows its pour is still to
  // come: a flag set false by an effect would come one drawing late, and the celebration would flash up before the pour.
  const settled = !anim.current.forward || settledId === anim.current.id;
  useEffect(() => {
    setSelected(null);
    if (!anim.current.forward) return;
    const id = anim.current.id;
    const t = setTimeout(() => setSettledId(id), MOVE_MS);
    return () => clearTimeout(t);
  }, [moveCount, resetCount]);

  useEffect(() => {
    if (!won) return;
    const t = setTimeout(() => setBurst((b) => b + 1), anim.current.forward ? MOVE_MS - 200 : 0);
    return () => clearTimeout(t);
  }, [won]);

  const winner: JugId | null = won ? (state.big === GOAL ? 'big' : 'small') : null;
  const celebrate = won && settled;

  const pick = (j: JugId) => {
    if (locked) return;
    if (selected === j) {
      sfx.deselect();
      setSelected(null);
      return;
    }
    if (selected && selected !== j) {
      // Tapping the other jug while one is held pours into it.
      act({ kind: 'pour', jug: selected });
      return;
    }
    sfx.select();
    setSelected(j);
  };
  const act = (m: Move) => {
    if (locked) return;
    if (!canDo(state, m, CAPACITY)) {
      setSelected(null);
      refuse(m.jug, whyNot(state, m, CAPACITY));
      return;
    }
    play(m);
  };
  const atPump = () => (selected ? act({ kind: 'fill', jug: selected }) : refuse(null, PICK_UP_FIRST, [PUMP_POS[0], PUMP_POS[1] + 1.75, PUMP_POS[2]]));
  const atRiver = () => (selected ? act({ kind: 'empty', jug: selected }) : refuse(null, PICK_UP_FIRST, [PIER_LIP_X + 0.3, PIER_Y + 1.1, PIER_Z]));

  // Hint: first point at the jug to pick up, then at where it goes.
  let hintAt: { p: Vec3; r: number } | null = null;
  if (hint && !busy) {
    if (selected !== hint.jug) hintAt = { p: HOME[hint.jug], r: DIMS[hint.jug].r + 0.25 };
    else if (hint.kind === 'fill') hintAt = { p: FILL_BASE, r: 0.45 };
    else if (hint.kind === 'empty') hintAt = { p: [PIER_LIP_X + 0.3, PIER_Y, PIER_Z], r: 0.5 };
    else hintAt = { p: HOME[otherJug(hint.jug)], r: DIMS[otherJug(hint.jug)].r + 0.25 };
  }

  const farmerPos: Vec3 = [6.75, groundHeight(6.75, 0.55) + 0.05, 0.55];

  return (
    <group>
      <RiverValley />
      <Cobbles />
      <Well position={[6.55, 0.22, -1.85]} />
      <Pump anim={anim} onClick={atPump} disabled={locked} />
      <GoalSign position={[3.6, groundHeight(3.6, -2.0), -2.0]} rotation={0.3} goal={GOAL} />
      <RiverTarget onClick={atRiver} disabled={locked} holding={selected != null && !busy} />
      <Butterflies />
      <Pouring anim={anim} capacity={CAPACITY} />
      <Duck anim={anim} capacity={CAPACITY} />
      {oops && (
        <Overlay key={oops.n} position={oops.where} zIndex={7}>
          {/* VoiceOver reads the words alone: the emoji is for the eye. */}
          <Pill>
            {oops.note.say} <span aria-hidden="true">{oops.note.emoji}</span>
          </Pill>
        </Overlay>
      )}

      {JUGS.map((j) => (
        <Jug
          key={j}
          id={j}
          anim={anim}
          state={state}
          selected={selected === j && !busy}
          glow={celebrate && winner === j}
          disabled={locked}
          oops={oops?.jug === j ? oops.at : -1e9}
          onClick={() => pick(j)}
          spec={spec}
        />
      ))}

      {/* Shadow-catching rings where the jugs live. */}
      {JUGS.map((j) => (
        <mesh key={j} position={[HOME[j][0], HOME[j][1] + 0.004, HOME[j][2]]} rotation-x={-Math.PI / 2}>
          <ringGeometry args={[DIMS[j].r + 0.04, DIMS[j].r + 0.09, 40]} />
          <meshBasicMaterial color={j === 'small' ? '#3aa58d' : '#e07a5f'} transparent opacity={0.55} depthWrite={false} />
        </mesh>
      ))}

      {selected && !busy && !over && <ActionMenu jug={selected} state={state} hint={hint} onAct={act} capacity={CAPACITY} />}
      {selected && !busy && <HintRing position={[HOME[selected][0], HOME[selected][1] + 0.02, HOME[selected][2]]} radius={DIMS[selected].r + 0.2} color="#7ee0b0" />}
      {hintAt && <HintRing position={[hintAt.p[0], hintAt.p[1] + 0.03, hintAt.p[2]]} radius={hintAt.r} />}

      <group position={farmerPos} rotation-y={-1.15}>
        <Farmer seated={false} mood={celebrate ? 'happy' : 'idle'} seed={2} />
      </group>
      <group position={[7.4, groundHeight(7.4, -0.6), -0.6]} rotation-y={-1.9}>
        <Sheep mood={celebrate ? 'happy' : 'idle'} seed={1} />
      </group>
      <group position={[7.6, groundHeight(7.6, 1.5), 1.5]} rotation-y={-2.6} scale={0.9}>
        <Sheep mood={celebrate ? 'happy' : 'idle'} seed={4} />
      </group>

      {celebrate && winner && (
        <>
          <Overlay position={[HOME[winner][0], HOME[winner][1] + DIMS[winner].h + 0.85, HOME[winner][2]]}>
            {/* Spoken as "4 litres!": VoiceOver reads "L" as a letter, and the emoji by its name. */}
            <Pill tone="gold"><span role="img" aria-label={`${GOAL} ${GOAL === 1 ? 'litre' : 'litres'}!`}>{GOAL} L! 🎉</span></Pill>
          </Overlay>
          <HintRing position={[HOME[winner][0], HOME[winner][1] + 0.03, HOME[winner][2]]} radius={DIMS[winner].r + 0.3} color="#ffd166" />
          <Sparkles count={40} scale={[1.2, 1.4, 1.2]} position={[HOME[winner][0], HOME[winner][1] + 0.6, HOME[winner][2]]} size={6} speed={0.8} color="#ffd166" />
        </>
      )}
      <Burst trigger={burst} position={[HOME.big[0] - 0.6, 1.4, HOME.big[2]]} />
    </group>
  );
}

/** A jug button's least size, in points: what Apple asks of a touch target, here of the drawing itself. */
const LEAST = 44;
/**
 * Up to this growth of the player's text size (iOS's largest setting short of the accessibility sizes) the buttons keep
 * their whole words. Beyond it the words are cut to one each, so that three buttons at twice the size still stand in
 * a row between the top bar and the jugs' own labels on a small iPhone held sideways.
 */
const WHOLE_WORDS_TO = 1.36;

/**
 * How much the player's text size setting grows the words: 1 at the standard size and on the website, up to 2.
 * The shell writes it to <html> (`data-text-grow` and `--text-grow`, apps/web/src/textSize.ts).
 */
const textGrow = () => Number(document.documentElement.dataset.textGrow ?? 1) || 1;
function watchTextGrow(changed: () => void) {
  const watch = new MutationObserver(changed);
  watch.observe(document.documentElement, { attributes: true, attributeFilter: ['data-text-grow'] });
  return () => watch.disconnect();
}

const btn = (on: boolean, glow: boolean): CSSProperties => ({
  boxSizing: 'border-box',
  // Drawn no smaller than a touch target, so nothing unseen is needed to take the touch.
  minWidth: LEAST,
  minHeight: LEAST,
  fontFamily: 'Fredoka, system-ui, sans-serif',
  fontWeight: 700,
  // Grows with the player's text size setting, as the shell's buttons do.
  fontSize: 'calc(15px * var(--text-grow, 1))',
  // A set line height: the emoji's own taller line would add 9 points at twice the size.
  lineHeight: 1.2,
  padding: '7px 13px',
  borderRadius: 999,
  border: glow ? '2px solid #fff3b0' : '2px solid rgba(255,255,255,.8)',
  background: !on ? 'rgba(229,231,235,.75)' : glow ? 'linear-gradient(#ffe08a,#f4b03e)' : 'linear-gradient(#ffffff,#dbeafe)',
  color: on ? '#1f2937' : '#9ca3af',
  boxShadow: on ? '0 3px 0 rgba(0,0,0,.2), 0 8px 16px rgba(0,0,0,.22)' : 'none',
  whiteSpace: 'nowrap',
  cursor: 'pointer',
  animation: glow ? 'jugs-pulse 1s ease-in-out infinite' : undefined,
});

/**
 * Floating buttons above the held jug: fill, empty, pour. On a phone held sideways there is no room
 * for three of them one above the other between the top edge and the jug's own label, so they stand in a row.
 * Each is drawn at least 44 by 44 points and grows with the player's text size setting.
 */
function ActionMenu({ jug, state, hint, onAct, capacity: CAPACITY }: { jug: JugId; state: State; hint: Move | null; onAct(m: Move): void; capacity: Record<JugId, number> }) {
  const row = useThree((s) => s.size.width > s.size.height && s.size.height <= 500);
  const brief = useSyncExternalStore(watchTextGrow, () => textGrow() > WHOLE_WORDS_TO);
  const to = otherJug(jug);
  const arrow = to === 'big' ? '➜' : '⬅';
  // `say` is what VoiceOver reads in place of the label, so it never says "droplet" or "right arrow". It starts with
  // the label's own words, so that a Voice Control player who says what they see finds it ("Tap Pour into 3 L"), and
  // any detail comes after them: "the 3 litre jug", as VoiceOver reads "L" as a letter (see docs/voiceover.md).
  // `short` is the label at the accessibility text sizes.
  const items: { m: Move; label: string; short: string; say: string }[] = [
    { m: { kind: 'fill', jug }, label: '💧 Fill at pump', short: '💧 Fill', say: 'Fill at pump' },
    { m: { kind: 'pour', jug }, label: `Pour into ${CAPACITY[to]} L ${arrow}`, short: `Pour ${arrow}`, say: `Pour into ${CAPACITY[to]} L, the ${CAPACITY[to]} litre jug` },
    { m: { kind: 'empty', jug }, label: '🌊 Empty in river', short: '🌊 Empty', say: 'Empty in river' },
  ];
  const home = HOME[jug];
  // A row is wide enough to reach over the other jug, so it clears the taller jug's label.
  const top = row ? Math.max(DIMS.small.h, DIMS.big.h) : DIMS[jug].h;
  return (
    <Overlay position={[home[0], home[1] + top + 0.62, home[2]]} zIndex={6} interactive anchor="bottom" keepOnScreen>
      <style>{`@keyframes jugs-pulse{0%,100%{transform:scale(1)}50%{transform:scale(1.07)}}@keyframes jugs-pop{from{transform:scale(0)}to{transform:scale(1)}}`}</style>
      <div style={{ display: 'flex', flexDirection: row ? 'row' : 'column', gap: row ? 8 : 6, alignItems: 'center', animation: 'jugs-pop .3s cubic-bezier(.34,1.56,.64,1)' }}>
        {items.map(({ m, label, short, say }) => {
          const on = canDo(state, m, CAPACITY);
          return (
            <button key={m.kind} className="jugs-act" aria-label={say} aria-disabled={!on} style={btn(on, sameMove(hint, m))} onClick={() => onAct(m)}>
              {brief ? short : label}
            </button>
          );
        })}
      </div>
    </Overlay>
  );
}

/** This scene for a riddle with other numbers than level 3's. */
export function makeScene(spec: JugSpec) {
  return function CustomScene(props: SceneProps<State, Move>) {
    return <Scene {...props} spec={spec} />;
  };
}
