import { Html } from '@react-three/drei';
import { useFrame } from '@react-three/fiber';
import { useEffect, useMemo, type ReactNode } from 'react';

/** Clear space kept between two speech bubbles on the screen, in CSS pixels. */
export const BUBBLE_GAP = 6;
/** Space kept free at the screen's top edge when a bubble steps up. */
const EDGE = 6;

/** A bubble on the page that keeps clear of the others by itself: its wrapper, and how far it is lifted now. */
interface Live {
  el: HTMLElement | null;
  dy: number;
}

/** Bubbles shown now that keep apart by themselves (those without `spreadRef`). The game draws one scene at a time. */
const live = new Set<Live>();
let settledAt = Number.NaN;

/**
 * Lifts bubbles that would lie on each other, once a frame. Each bubble is put where it wants to be, the lowest on
 * the screen first (nearest the camera); a later one that would meet one already placed steps up over it, with
 * `BUBBLE_GAP` to spare, as often as it takes. A bubble that meets none stays where it is, so a lone bubble never
 * moves. Pure screen arithmetic, after drei has placed every bubble for this frame.
 */
export function liftApart(boxes: { x: number; y: number; w: number; h: number }[], gap = BUBBLE_GAP, top = EDGE): number[] {
  const order = boxes.map((_, i) => i).sort((a, b) => boxes[b].y + boxes[b].h - (boxes[a].y + boxes[a].h) || a - b);
  const placed: { x: number; y: number; w: number; h: number }[] = [];
  const lift = boxes.map(() => 0);
  for (const i of order) {
    const b = boxes[i];
    let y = b.y;
    for (let pass = 0; pass <= placed.length; pass++) {
      const hit = placed.filter((p) => b.x < p.x + p.w + gap && p.x < b.x + b.w + gap && y < p.y + p.h + gap && p.y < y + b.h + gap);
      if (!hit.length) break;
      y = Math.min(...hit.map((p) => p.y)) - gap - b.h;
    }
    // Never off the top of the screen: there it would rather touch than be cut off.
    y = Math.max(y, Math.min(b.y, top));
    placed.push({ x: b.x, y, w: b.w, h: b.h });
    lift[i] = y - b.y;
  }
  return lift;
}

function settle(frame: number) {
  if (frame === settledAt) return;
  settledAt = frame;
  const items: Live[] = [];
  const boxes: { x: number; y: number; w: number; h: number }[] = [];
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
 */
export function Bubble({
  position,
  children,
  tone = 'white',
  spreadRef,
  stem,
}: {
  position: [number, number, number];
  children: ReactNode;
  tone?: 'white' | 'red' | 'gold';
  spreadRef?: (el: HTMLElement | null) => void;
  stem?: ReactNode;
}) {
  const bg = tone === 'red' ? '#ef476f' : tone === 'gold' ? '#ffd166' : '#ffffff';
  const fg = tone === 'red' ? '#fff' : '#1f2937';
  const self = useMemo<Live>(() => ({ el: null, dy: 0 }), []);
  useEffect(() => {
    if (spreadRef) return;
    live.add(self);
    return () => void live.delete(self);
  }, [self, spreadRef]);
  // After drei has placed this frame's bubbles: <Html>'s own frame step is subscribed first, as a child's is.
  useFrame((st) => {
    if (!spreadRef) settle(st.clock.elapsedTime);
  });
  const bubble = (
    <div
      data-speech=""
      style={{
        background: bg,
        color: fg,
        padding: '4px 12px',
        borderRadius: 999,
        fontFamily: 'Fredoka, system-ui, sans-serif',
        fontWeight: 700,
        fontSize: 20,
        boxShadow: '0 6px 16px rgba(0,0,0,.3)',
        whiteSpace: 'nowrap',
        animation: 'riddle-pop .35s cubic-bezier(.34,1.56,.64,1)',
      }}
    >
      {children}
    </div>
  );
  return (
    <Html position={position} center zIndexRange={[5, 0]} style={{ pointerEvents: 'none' }}>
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
