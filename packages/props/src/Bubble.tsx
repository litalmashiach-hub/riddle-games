import { Html } from '@react-three/drei';
import { grownPx, openCard, type CardBox } from '@riddle/fx';
import { useFrame, useThree } from '@react-three/fiber';
import { useEffect, useMemo, useRef, type ReactNode } from 'react';
import * as THREE from 'three';
import { hudClearPlace, safeInsets, type Insets } from './topBar';

/** Clear space kept between two speech bubbles on the screen, in CSS pixels. */
export const BUBBLE_GAP = 6;
/** Space kept free at the screen's top edge when a bubble steps up. */
const EDGE = 6;

/** A bubble on the page that keeps clear of the others by itself: its wrapper, and how far it is lifted now. */
interface Live {
  el: HTMLElement | null;
  dy: number;
}

const bubbleAt = new THREE.Vector3();
const underAt = new THREE.Vector3();

/**
 * Where a bubble kept `under` something goes on the screen: where its point is drawn, or lower, just as far as it
 * takes for its top to keep `BUBBLE_GAP` below the lowest reach of what it is under (`aboveY`, drawn there, reaching
 * `reach` pixels down). `half` is half the bubble's height. A bubble that is low enough already stays where it is.
 */
export function bubbleUnder(drawn: [number, number], aboveY: number, reach: number, half: number, gap = BUBBLE_GAP): [number, number] {
  return [drawn[0], Math.max(drawn[1], aboveY + reach + gap + half)];
}

/** Space kept between a bubble kept off the card (`besideCard`) and the card, in CSS pixels. */
export const CARD_GAP = 8;

/**
 * Where a bubble kept off the open card (`besideCard`, the "Oh no!" card) goes while the card is up: `at` is its
 * middle where it would be drawn, `half` half its size, `card` the card's box (null with none open), `screen` the
 * screen's size and `safe` its safe area (the Dynamic Island's side). A bubble that already keeps `gap` from the card,
 * or with no card open, stays where it is. Otherwise it goes the least way that keeps it whole, at its own size, on
 * the screen (`edge` pixels in from the safe area) and `gap` clear of the card: over it, under it, or beside it, its
 * middle held as near where it was as the screen lets it. Where none of the four has the room, `at` is null: the
 * bubble is hidden while the card is up, and not left half under it.
 *
 * Level 12's fake coin giggles "Hehe! It could just as well be me, lighter!" over the showcase, which the loss's zoom
 * puts in the middle of the screen, where the "Oh no!" card comes up over it: on an iPhone held sideways (852 by 393),
 * at the standard text size it lay wholly under the card, and at the largest its two ends stuck out at the card's
 * sides. At the standard size it now shows over the card; at the largest, where the card leaves no such room, it
 * steps away while the card is up (the card says the same in words).
 */
export function bubbleOffCard(
  at: [number, number],
  half: { w: number; h: number },
  card: CardBox | null,
  screen: { width: number; height: number },
  safe: Insets = { left: 0, right: 0, top: 0, bottom: 0 },
  gap = CARD_GAP,
  edge = EDGE,
): { at: [number, number] | null } {
  const [x, y] = at;
  if (!card || card.right <= card.left || card.bottom <= card.top) return { at };
  const meets = x + half.w > card.left - gap && x - half.w < card.right + gap && y + half.h > card.top - gap && y - half.h < card.bottom + gap;
  if (!meets) return { at };
  const lo = { x: safe.left + edge + half.w, y: safe.top + edge + half.h };
  const hi = { x: screen.width - safe.right - edge - half.w, y: screen.height - safe.bottom - edge - half.h };
  if (lo.x > hi.x || lo.y > hi.y) return { at: null };
  const hold = (v: number, a: number, b: number) => Math.min(Math.max(v, a), b);
  const ways: [number, number][] = [];
  const over = card.top - gap - half.h;
  if (over >= lo.y) ways.push([hold(x, lo.x, hi.x), over]);
  const under = card.bottom + gap + half.h;
  if (under <= hi.y) ways.push([hold(x, lo.x, hi.x), under]);
  const left = card.left - gap - half.w;
  if (left >= lo.x) ways.push([left, hold(y, lo.y, hi.y)]);
  const right = card.right + gap + half.w;
  if (right <= hi.x) ways.push([right, hold(y, lo.y, hi.y)]);
  if (!ways.length) return { at: null };
  return { at: ways.reduce((a, b) => (Math.hypot(b[0] - x, b[1] - y) < Math.hypot(a[0] - x, a[1] - y) ? b : a)) };
}

/** Bubbles shown now that keep apart by themselves (those without `spreadRef`). The game draws one scene at a time. */
const live = new Set<Live>();

/**
 * Lifts bubbles that would lie on each other, once a frame. Each bubble is put where it wants to be, the lowest on
 * the screen first (nearest the camera); a later one that would meet one already placed steps up over it, with
 * `BUBBLE_GAP` to spare, as often as it takes. A bubble that meets none stays where it is, so a lone bubble never
 * moves. Pure screen arithmetic, after drei has placed every bubble for this frame.
 *
 * A bubble is never lifted off the top of the screen (`top` pixels kept free). Where the top stops one short, the
 * bubbles are then gone through once more, the last placed first (the highest of a stack), each keeping its place
 * above or below the others: one that meets a bubble gone through before it goes down under it, with `BUBBLE_GAP`
 * to spare, as often as it takes (pushDown). So no two meet, whatever the stack: at the largest text size on a small
 * iPhone held sideways, level 14's "Zzz…" stopped at the top lay 4 pixels on "*yaaawn*" (667 by 375, with Reduce
 * Motion on, where the camera does not glide in); and with four stacked near the top, a bubble that went down only
 * by what the top one lacked could land on one it had never stepped over.
 */
export function liftApart(boxes: Box[], gap = BUBBLE_GAP, top = EDGE): number[] {
  const order = boxes.map((_, i) => i).sort((a, b) => boxes[b].y + boxes[b].h - (boxes[a].y + boxes[a].h) || a - b);
  const placed: Placed[] = [];
  let stopped = false;
  for (const i of order) {
    const b = boxes[i];
    let y = b.y;
    for (let pass = 0; pass <= placed.length; pass++) {
      const hit = placed.filter((p) => meets(b.x, y, b, p, gap));
      if (!hit.length) break;
      y = Math.min(...hit.map((p) => p.y)) - gap - b.h;
    }
    // Never off the top of the screen (a bubble drawn higher than that already is left where it is).
    const floor = Math.min(b.y, top);
    if (y < floor) {
      y = floor;
      stopped = true;
    }
    placed.push({ i, x: b.x, y, w: b.w, h: b.h });
  }
  if (stopped) pushDown(placed, gap);
  const lift = boxes.map(() => 0);
  for (const p of placed) lift[p.i] = p.y - boxes[p.i].y;
  return lift;
}

interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}
interface Placed extends Box {
  i: number;
}

/** Whether a bubble `b`, drawn with its corner at (`x`, `y`), comes nearer than `gap` to `p`. */
function meets(x: number, y: number, b: { w: number; h: number }, p: Box, gap: number) {
  return x < p.x + p.w + gap && p.x < x + b.w + gap && y < p.y + p.h + gap && p.y < y + b.h + gap;
}

/**
 * Takes the bubbles in the reverse of the order they were placed in (`placed` runs from the one nearest the camera,
 * drawn lowest, up), and puts each one that meets a bubble already taken just under it, with `gap` to spare, as often
 * as it takes. Bubbles only ever go down here, so none goes off the top; one that meets nothing stays where it is;
 * and every bubble taken keeps clear of all those taken before it, so at the end no two meet.
 *
 * Going by the order of placing, not by where each lies after the lift, keeps each bubble on the side of the others
 * that the lift put it: a bubble that stepped up over another stays above it. Sorted by where they lay after the lift,
 * a bubble stopped at the top could be taken after one it had stepped over but that was drawn within `top` pixels of
 * the screen's top, and go under it: the two swapped places (in a few stacks of two or three near the top), and
 * as the camera glides they jumped past each other.
 */
function pushDown(placed: Placed[], gap: number) {
  const done: Placed[] = [];
  for (const b of [...placed].reverse()) {
    for (let pass = 0; pass <= done.length; pass++) {
      const hit = done.filter((p) => meets(b.x, b.y, b, p, gap));
      if (!hit.length) break;
      b.y = Math.max(...hit.map((p) => p.y + p.h)) + gap;
    }
    done.push(b);
  }
}

/**
 * Counts the bubbles' frame steps, and calls `settle` once a frame, at the step that leaves no bubble in `live` still
 * to be placed for this frame: lifted at the first, the others were still where the last frame left them, and while
 * the camera glides (level 14's loss) the two drew a frame or two into each other ("*yaaawn*" on "Zzz…" at 956 by 440
 * at the largest text size).
 *
 * A new frame is known by a bubble stepping a second time, not by the scene's clock: with Reduce Motion on, the clock
 * stands still (steadyClock), and a step keyed on `clock.elapsedTime` saw every frame as the first one, so the bubbles
 * were lifted apart once at most and never again ("*yaaawn*" lay on "Zzz…" at 667 by 375 and 852 by 393).
 */
export function frameSteps<T>(live: ReadonlySet<T>, settle: () => void): (self: T) => void {
  const stepped = new Set<T>();
  let settled = false;
  return (self) => {
    if (stepped.has(self)) {
      stepped.clear();
      settled = false;
    }
    stepped.add(self);
    if (settled) return;
    for (const l of live) if (!stepped.has(l)) return;
    settled = true;
    settle();
  };
}

/** Called by every bubble in `live` once a frame, after drei has placed it. */
const stepFrame = frameSteps(live, settle);

function settle() {
  const items: Live[] = [];
  const boxes: Box[] = [];
  for (const l of live) {
    if (!l.el || !l.el.isConnected) continue;
    const r = l.el.getBoundingClientRect();
    if (r.width === 0 || r.height === 0) continue;
    items.push(l);
    boxes.push({ x: r.left, y: r.top - l.dy, w: r.width, h: r.height });
  }
  const lift = liftApart(boxes);
  items.forEach((l, i) => {
    const dy = Math.round(lift[i]);
    if (dy === l.dy) return;
    l.dy = dy;
    l.el!.style.transform = dy ? `translateY(${dy}px)` : '';
  });
}

/**
 * A speech/emote bubble floating in 3D space, drawn as HTML.
 *
 * Bubbles shown at once keep off each other on the screen: where two would meet (two characters side by side, a
 * character and a bubble over the scene), the one higher up steps up over the other. A level that moves its
 * bubbles itself gives `spreadRef`: the bubble is then wrapped in an element that the level's own label spreading
 * moves (level 5's and level 9's `useLabelSpread`, which also keep bubbles off their own panels), with `stem`
 * inside it, the thin line back to the speaker, and it is left out of the stepping up here.
 *
 * `under`: a thing drawn over the bubble's speaker that it must not meet, such as a comic word (level 14's frog says
 * "Blub!" under "SPLOOSH!"), given by its point in the scene and how far it reaches down from there on the screen, in
 * CSS pixels. The bubble is drawn below it where it would meet it (bubbleUnder), whatever the screen's size.
 *
 * `clearOfBars`: while the words are grown, the bubble steps the least it takes off the shell's bars and buttons
 * (hudClearPlace), as a readout does. Grown, level 12's "Perfect balance!" over the scales reached up under the top
 * bar on an iPad at 1024 by 768. At the standard size it stays exactly where it was. `clearOfBars="always"`: at every
 * text size (level 1's bubbles, whose "GRRR!" rises with the wolf's leap and touched the move counter at the standard
 * size on a small iPhone held sideways).
 *
 * `besideCard`: while a card is open over the play screen (the "Oh no!" card), the bubble keeps whole and clear of
 * it, over, under or beside it, or is hidden while the card is up where none of those has the room (bubbleOffCard).
 * The card's place is taken as it stands once it has sprung in, so the bubble does not follow its spring.
 */
export function Bubble({
  position,
  children,
  tone = 'white',
  spreadRef,
  stem,
  under,
  clearOfBars = false,
  besideCard = false,
}: {
  position: [number, number, number];
  children: ReactNode;
  tone?: 'white' | 'red' | 'gold';
  spreadRef?: (el: HTMLElement | null) => void;
  stem?: ReactNode;
  under?: { position: [number, number, number]; reach: number };
  clearOfBars?: boolean | 'always';
  besideCard?: boolean;
}) {
  const bg = tone === 'red' ? '#ef476f' : tone === 'gold' ? '#ffd166' : '#ffffff';
  const fg = tone === 'red' ? '#fff' : '#1f2937';
  const self = useMemo<Live>(() => ({ el: null, dy: 0 }), []);
  const box = useRef<HTMLDivElement>(null);
  const canvas = useThree((st) => st.gl.domElement);
  const offBars = useMemo(() => (clearOfBars ? hudClearPlace(canvas, box, undefined, clearOfBars === 'always') : undefined), [clearOfBars, canvas]);
  // Whether the bubble was last placed with a card open (`besideCard`), and showing it or hiding it under the card.
  const placedWithCard = useRef(false);
  const show = (on: boolean) => {
    const v = on ? '' : 'hidden';
    if (box.current && box.current.style.visibility !== v) box.current.style.visibility = v;
  };
  // The card is put on the page between two drawings of the scene, which is drawn a frame or two later (on demand):
  // hidden from the card's arrival until the bubble is next placed with it, so it is never seen half under it.
  useEffect(() => {
    if (!besideCard) return;
    const watch = new MutationObserver(() => {
      if (!placedWithCard.current && openCard(canvas)) show(false);
    });
    watch.observe(document.body, { childList: true, subtree: true });
    return () => watch.disconnect();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [besideCard, canvas]);
  const place = useMemo(() => {
    const onScreen = (p: THREE.Vector3, view: { width: number; height: number }): [number, number] => [((p.x + 1) * view.width) / 2, ((1 - p.y) * view.height) / 2];
    const base = under
      ? (el: THREE.Object3D, camera: THREE.Camera, view: { width: number; height: number }) => {
          const drawn = onScreen(bubbleAt.setFromMatrixPosition(el.matrixWorld).project(camera), view);
          underAt.set(...under.position);
          el.parent?.localToWorld(underAt);
          return bubbleUnder(drawn, onScreen(underAt.project(camera), view)[1], under.reach, (box.current?.offsetHeight ?? 0) / 2);
        }
      : offBars ?? (besideCard ? (el: THREE.Object3D, camera: THREE.Camera, view: { width: number; height: number }) => onScreen(bubbleAt.setFromMatrixPosition(el.matrixWorld).project(camera), view) : undefined);
    if (!besideCard || !base) return base;
    return (el: THREE.Object3D, camera: THREE.Camera, view: { width: number; height: number }): [number, number] => {
      const at = base(el, camera, view);
      const card = openCard(canvas);
      placedWithCard.current = !!card;
      const b = box.current;
      if (!card || !b || b.offsetWidth === 0) {
        show(true);
        return at;
      }
      // Where it is drawn, with the step up it may take to keep off other bubbles (liftApart).
      const off = bubbleOffCard([at[0], at[1] + self.dy], { w: b.offsetWidth / 2, h: b.offsetHeight / 2 }, card, view, safeInsets());
      show(!!off.at);
      return off.at ? [off.at[0], off.at[1] - self.dy] : at;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [under?.position[0], under?.position[1], under?.position[2], under?.reach, offBars, besideCard, canvas, self]);
  useEffect(() => {
    if (spreadRef) return;
    live.add(self);
    return () => void live.delete(self);
  }, [self, spreadRef]);
  // After drei has placed this bubble for this frame: <Html>'s own frame step is subscribed first, as a child's is.
  useFrame(() => {
    if (!spreadRef) stepFrame(self);
  });
  const bubble = (
    <div
      ref={box}
      data-speech=""
      style={{
        background: bg,
        color: fg,
        padding: '4px 12px',
        borderRadius: 999,
        fontFamily: 'Fredoka, system-ui, sans-serif',
        fontWeight: 700,
        // Grows with the player's text size setting, as the shell's words do (docs/larger-text.md).
        fontSize: grownPx(20),
        boxShadow: '0 6px 16px rgba(0,0,0,.3)',
        whiteSpace: 'nowrap',
        animation: 'riddle-pop .35s cubic-bezier(.34,1.56,.64,1)',
      }}
    >
      {children}
    </div>
  );
  return (
    <Html
      position={position}
      center
      zIndexRange={[5, 0]}
      style={{ pointerEvents: 'none' }}
      calculatePosition={place}
    >
      {spreadRef ? (
        <div ref={spreadRef} style={{ position: 'relative', willChange: 'transform' }}>
          {bubble}
          {stem}
        </div>
      ) : (
        <div
          ref={(el) => {
            self.el = el;
            if (el) el.style.transform = self.dy ? `translateY(${self.dy}px)` : '';
          }}
        >
          {bubble}
        </div>
      )}
      <style>{`@keyframes riddle-pop{from{transform:scale(0)}to{transform:scale(1)}}`}</style>
    </Html>
  );
}
