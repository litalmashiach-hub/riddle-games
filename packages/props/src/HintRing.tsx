import { useFrame } from '@react-three/fiber';
import { useMemo, useRef } from 'react';
import * as THREE from 'three';
import { reducedMotion } from '@riddle/fx';
import { HINT_EDGE, HINT_GOLD, HINT_SWELL, RING_OPACITY, pickDashes, ringBands } from './hintMark';

/** A mark is looked at, never tapped: no ray hits it, so it takes no touch from what it marks. */
export const noHit = () => null;

/** The name every hint mark's mesh carries, so a test can find the marks without asking how they pick. */
export const HINT_MARK = 'hint-mark';

/**
 * The name a level gives a mesh of its own that shows where a move can go, such as the soft rings on the toadstools
 * the picked cricket can leap to (levels 21 and 29). It is no hint, but the player must still see it: a refused
 * tap's note (RefusalMark) steps aside from it as from Hint's marks, and a test can find it by this name.
 */
export const PLAY_MARK = 'play-mark';

interface Band {
  from: number;
  to: number;
  color: string;
  /** Where the band starts and how far round it goes, in radians: a whole turn unless given. */
  start?: number;
  length?: number;
}

/** Flat bands round the middle, one colour each, as one mesh: the dark edges can never be drawn over the band. */
function bandsGeometry(bands: Band[], segments: number, thetaStart = 0) {
  const positions: number[] = [];
  const colors: number[] = [];
  const index: number[] = [];
  const c = new THREE.Color();
  for (const band of bands) {
    // Read the way a material reads its colour, so a band looks the same as a mesh of that colour.
    c.set(band.color);
    const base = positions.length / 3;
    const start = band.start ?? thetaStart;
    const length = band.length ?? Math.PI * 2;
    // A piece of a turn gets as many straight pieces as its share of a whole band, and at least two.
    const n = band.length === undefined ? segments : Math.max(2, Math.ceil((segments * length) / (Math.PI * 2)));
    for (let i = 0; i <= n; i++) {
      const a = start + (i / n) * length;
      for (const r of [band.from, band.to]) {
        positions.push(Math.cos(a) * r, Math.sin(a) * r, 0);
        colors.push(c.r, c.g, c.b);
      }
    }
    for (let i = 0; i < n; i++) {
      const a = base + i * 2;
      index.push(a, a + 1, a + 3, a, a + 3, a + 2);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  g.setIndex(index);
  return g;
}

/** A band from `inner` to `outer` in `color`, with a dark edge inside and outside it. `segments` 4 makes it a square. */
export function edgedBandGeometry(inner: number, outer: number, edge: number, color: string, segments = 48, thetaStart = 0) {
  // With few segments the band's sides are straight and lie nearer the middle than its corners: keep the edge as wide there.
  const e = edge / Math.cos(Math.PI / segments);
  return bandsGeometry(
    [
      { from: Math.max(0, inner - e), to: inner, color: HINT_EDGE },
      { from: inner, to: outer, color },
      { from: outer, to: outer + e, color: HINT_EDGE },
    ],
    segments,
    thetaStart,
  );
}

/**
 * A band like `edgedBandGeometry`'s, broken into `count` pieces with a clear gap of `gap` (along the band's middle)
 * between them. Each piece has the dark edge all round it, its two ends too, so it shows on ground of its own colour.
 * The first piece is centred at `thetaStart`.
 */
export function dashedBandGeometry(inner: number, outer: number, edge: number, color: string, count: number, gap: number, thetaStart = 0) {
  const mid = (inner + outer) / 2;
  const turn = (Math.PI * 2) / count;
  // A dark end as wide as the edge at the inside of the band, where an angle is shortest.
  const cap = edge / inner;
  const fill = turn - gap / mid - 2 * cap;
  const bands: Band[] = [];
  for (let i = 0; i < count; i++) {
    const at = thetaStart + i * turn - fill / 2;
    bands.push(
      { from: inner, to: outer, color, start: at, length: fill },
      { from: inner, to: outer, color: HINT_EDGE, start: at - cap, length: cap },
      { from: inner, to: outer, color: HINT_EDGE, start: at + fill, length: cap },
      { from: Math.max(0, inner - edge), to: inner, color: HINT_EDGE, start: at - cap, length: fill + 2 * cap },
      { from: outer, to: outer + edge, color: HINT_EDGE, start: at - cap, length: fill + 2 * cap },
    );
  }
  return bandsGeometry(bands, 48);
}

/**
 * The gentle pulse every hint mark shares: a little larger and smaller, and never fainter than RING_OPACITY.low.
 * With Reduce Motion on, the mark holds still at its full size and its strongest (RING_OPACITY.high).
 */
export function useHintPulse(ref: React.RefObject<THREE.Mesh | null>) {
  useFrame(({ clock }) => {
    const m = ref.current;
    if (!m) return;
    const wave = reducedMotion() ? 1 : Math.sin(clock.elapsedTime * 5);
    const s = 1 + wave * HINT_SWELL;
    m.scale.set(s, s, s);
    (m.material as THREE.MeshBasicMaterial).opacity = (RING_OPACITY.low + RING_OPACITY.high) / 2 + (wave * (RING_OPACITY.high - RING_OPACITY.low)) / 2;
  });
}

/**
 * A glowing pulsing ring on the ground, to point at something (hints, selection).
 * It has a dark edge, so it shows on ground of its own colour too, and it takes no taps.
 * Hint's own ring is whole. Any other ring (a pick, a place a piece can go) is dashed, so the two differ by shape,
 * not by colour alone: to a red-green colour-blind player the green pick ring and Hint's gold ring look alike.
 * Where the ground at a figure's feet can be hidden by other figures, add a `HintHalo` round the figure.
 *
 * The hint's words keep clear of Hint's own rings and of what stands in them (apps/web/src/hintNamed.ts). The ring
 * says which it is in its `userData`: `hintOwn`, true for a gold ring and false for one in another colour, which
 * marks a pick; and `stands`, as it lies on the ground at the feet of what it marks.
 */
export function HintRing({
  position,
  radius = 0.55,
  color = HINT_GOLD,
  visible = true,
  renderOrder = 0,
  hint,
}: {
  position: [number, number, number];
  radius?: number;
  color?: string;
  visible?: boolean;
  /** Raise it where a glow is drawn over the ground late (a sprite with a `renderOrder` of its own), so the glow doesn't wash the ring out. */
  renderOrder?: number;
  /** Whether this is Hint's own mark. By default a gold ring is, and a ring in another colour (a pick) is not: say so where Hint's ring wears another colour (level 12). */
  hint?: boolean;
}) {
  const ref = useRef<THREE.Mesh>(null);
  useHintPulse(ref);
  const hintOwn = hint ?? color === HINT_GOLD;
  const geometry = useMemo(() => {
    const b = ringBands(radius);
    if (hintOwn) return edgedBandGeometry(b.inner, b.outer, b.edge, color);
    const d = pickDashes(radius);
    // A piece straight in front of what the ring is round, and one behind it (an even count), where the eye looks first.
    return dashedBandGeometry(b.inner, b.outer, b.edge, color, d.count, d.gap, Math.PI / 2);
  }, [radius, color, hintOwn]);
  if (!visible) return null;
  return (
    <mesh ref={ref} position={position} rotation-x={-Math.PI / 2} geometry={geometry} renderOrder={renderOrder} raycast={noHit} name={HINT_MARK} userData={{ hintOwn, dashed: !hintOwn, stands: true }}>
      {/* No fog: a world's haze would fade the mark towards the colour of the ground it lies on. */}
      <meshBasicMaterial vertexColors transparent toneMapped={false} depthWrite={false} fog={false} />
    </mesh>
  );
}
