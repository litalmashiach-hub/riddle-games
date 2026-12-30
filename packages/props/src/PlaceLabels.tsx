import { useFrame } from '@react-three/fiber';
import { useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { noHit } from './HintRing';
import { HINT_GOLD } from './hintMark';

/**
 * Small, quiet name tags painted on a board: the row and column numbers round a grid of lily pads, the number in
 * front of a burrow. They are there so that what Hint says ("Turn the crystal on row 5, column 3", "Leap from
 * burrow 4 over 2 into 1") names a place the player can see, and so that what VoiceOver's moves list says is what a
 * sighted friend would read off the screen. Each level that names its places by number or letter draws them with
 * this, from the same list that it declares as `drawnLabels` (packages/engine/src/types.ts), and a unit test holds
 * every hint and every line of the moves list to that list (apps/web/src/placeNames.test.ts).
 *
 * - Pale words on a soft dark disc: they read on water, ice, sand and wood alike, and stay well under the gold of
 *   Hint's marks, which are what the eye should go to first.
 * - Paint on a flat card in the scene, not page text: they belong to the board, move with the camera, and are not
 *   read out by VoiceOver, which has the moves list's own words instead.
 * - No ray hits them: a tap on a label goes to whatever is under it, so no piece gets harder to tap.
 * - What Hint names stays readable: the label of a place that Hint rings now, or that a glow passes over (`strong`),
 *   is drawn on a solid disc, over the ring or the glow, so the ring frames the number and never runs through it. A
 *   scene whose glow is drawn late (the moonbeam) draws its labels later still (`renderOrder`), and a board whose far
 *   labels come out small on a small screen gives them a smallest size on the screen (`minPx`).
 * - A board whose ground is too light for the soft disc (the bunnies' grass) puts every label on the solid disc, at
 *   all times (`solid`), and marks what Hint names by a band of Hint's gold round its disc, edged in dark, outside
 *   the disc the words are read against: the named labels stand out by the band, in grey too, not by fading the
 *   others.
 * - A board whose numbers fill the middle of the screen down to where the hint's words sit (the bunnies' burrows)
 *   asks those words to keep off every number, the ones they don't name too (`spare`): each label's card counts as a
 *   piece the words keep off where a place allows it (apps/web/src/hintPlace.ts, `seatSpare`).
 */

/** The name every label's mesh carries, so a browser test can find the labels without asking how they are drawn. */
export const PLACE_LABEL = 'place-label';

export interface PlaceLabel {
  /** The words, a number or a letter or two: "3", "A", "10". */
  text: string;
  position: [number, number, number];
  /**
   * The word the level's lines put before this name ("row", "column"), where a board paints the same name twice:
   * a pond with rows 1 to 5 and columns 1 to 5. The hint's words then keep clear of the one "5" they name, not of
   * both (apps/web/src/hintNamed.ts). A board that paints each name once needs none.
   */
  word?: string;
}

/** The name of the gold band round a named label on a `solid` board: no label itself, so a test counting labels passes it by. */
export const PLACE_LABEL_BAND = 'place-label-band';

/**
 * The band round a named label on a `solid` board, in the label's own size (its card is 1 across): Hint's gold
 * from just outside the painted disc and its pale rim (which end at 0.485), then a dark edge that parts the gold
 * from light ground. Wide enough to show on the smallest iPhone, where a label is about 20 points across.
 */
export const LABEL_BAND = { inner: 0.49, gold: 0.62, outer: 0.68, edge: 'rgb(18, 22, 32)' };

/** Pixels of one label's picture. Small: a board has up to 36 labels, each a texture on the graphics card. */
const PX = 96;

/** The disc under the words: soft, or solid for a label of a place that Hint rings or a glow passes over. */
export const LABEL_DISC = { soft: 'rgba(18, 22, 32, 0.7)', strong: 'rgb(18, 22, 32)' };

/** One label's picture: the words on a soft (or solid) dark disc. Drawn again once the game's font has come. */
function paint(canvas: HTMLCanvasElement, text: string, strong = false) {
  const g = canvas.getContext('2d');
  if (!g) return;
  g.clearRect(0, 0, PX, PX);
  g.beginPath();
  g.arc(PX / 2, PX / 2, PX / 2 - 3, 0, Math.PI * 2);
  g.fillStyle = strong ? LABEL_DISC.strong : LABEL_DISC.soft;
  g.fill();
  g.lineWidth = 3;
  g.strokeStyle = 'rgba(255, 248, 228, 0.35)';
  g.stroke();
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.font = `700 ${text.length > 1 ? 50 : 60}px Fredoka, system-ui, sans-serif`;
  g.fillStyle = '#fbf1d8';
  g.fillText(text, PX / 2, PX / 2 + 3);
}

/** One picture per text, on a soft disc or on a solid one. Made again only when the texts change. */
function useLabelTextures(texts: string[], strong: boolean) {
  const key = [...new Set(texts)].join('\u0000');
  const textures = useMemo(() => {
    const out = new Map<string, { canvas: HTMLCanvasElement; texture: THREE.CanvasTexture }>();
    for (const text of key ? key.split('\u0000') : []) {
      const canvas = document.createElement('canvas');
      canvas.width = PX;
      canvas.height = PX;
      paint(canvas, text, strong);
      const texture = new THREE.CanvasTexture(canvas);
      texture.colorSpace = THREE.SRGBColorSpace;
      texture.anisotropy = 4;
      out.set(text, { canvas, texture });
    }
    return out;
  }, [key, strong]);
  useEffect(() => {
    let live = true;
    // The first paint may have used a stand-in font; paint again once Fredoka is ready.
    document.fonts?.ready.then(() => {
      if (!live) return;
      for (const [text, t] of textures) {
        paint(t.canvas, text, strong);
        t.texture.needsUpdate = true;
      }
    });
    return () => {
      live = false;
      for (const t of textures.values()) t.texture.dispose();
    };
  }, [textures, strong]);
  return textures;
}

const never = () => false;

/** Above Hint's rings (0) and a level's ordinary see-through things: a label is drawn after them, so it is never washed out. */
export const LABEL_RENDER_ORDER = 1;

/**
 * A board's labels. `size` is a label's width in the scene's units. By default a label lies flat on the ground,
 * read from the front of the board; `rotation` turns them all, as on the front edge of a shelf.
 *
 * - `strong`: picks the labels of the places that Hint rings now, or that a glow passes over. They get a solid
 *   disc, so the ring or the glow, where it reaches them, shows round the number and not through it.
 * - `renderOrder`: raise it over a glow that the scene draws late (the moonbeam's 3), so the glow can't wash a
 *   label out where it passes over it. Pieces in front of a label still hide it: the label still tests depth.
 * - `solid`: every label stands on the solid disc, for a board whose ground is too light for the soft one, and the
 *   labels `strong` picks get Hint's gold band round their disc (LABEL_BAND), so what Hint names still stands out.
 * - `minPx`: the smallest a label may be on the screen, across its narrower way, in page pixels. A label lying
 *   on the ground far off is seen flattened as well as small; one that comes out smaller than this, far off or on
 *   a small screen, grows until its narrower way reaches it, about its own middle. Nearer labels keep `size`.
 * - `spare`: the hint's words keep off every label's card, not only the ones they name, where a place allows it
 *   (apps/web/src/hintNamed.ts): as a level's `HintSpare` asks for its pieces.
 */
export function PlaceLabels({
  labels,
  size,
  rotation = [-Math.PI / 2, 0, 0],
  opacity = 1,
  strong = never,
  renderOrder = LABEL_RENDER_ORDER,
  minPx = 0,
  solid = false,
  spare = false,
}: {
  labels: PlaceLabel[];
  size: number;
  rotation?: [number, number, number];
  opacity?: number;
  strong?: (label: PlaceLabel) => boolean;
  renderOrder?: number;
  minPx?: number;
  solid?: boolean;
  spare?: boolean;
}) {
  const soft = useLabelTextures(solid ? [] : labels.map((l) => l.text), false);
  const onSolid = useLabelTextures((solid ? labels : labels.filter(strong)).map((l) => l.text), true);
  const geometry = useMemo(() => new THREE.PlaneGeometry(1, 1), []);
  const gold = useMemo(() => new THREE.RingGeometry(LABEL_BAND.inner, LABEL_BAND.gold, 48), []);
  const edge = useMemo(() => new THREE.RingGeometry(LABEL_BAND.gold, LABEL_BAND.outer, 48), []);
  useEffect(
    () => () => {
      geometry.dispose();
      gold.dispose();
      edge.dispose();
    },
    [geometry, gold, edge],
  );
  const meshes = useRef<(THREE.Mesh | null)[]>([]);
  const pts = useMemo(() => [0, 1, 2, 3].map(() => new THREE.Vector3()), []);
  useFrame(({ camera, size: screen }) => {
    if (!minPx) return;
    // Pixels between two points of a label's card, on the page.
    const px = (a: THREE.Vector3, b: THREE.Vector3) => Math.hypot(((a.x - b.x) * screen.width) / 2, ((a.y - b.y) * screen.height) / 2);
    for (const m of meshes.current) {
      if (!m) continue;
      m.scale.setScalar(size);
      m.updateMatrixWorld();
      const [l, r, t, b] = pts;
      l.set(-0.5, 0, 0);
      r.set(0.5, 0, 0);
      t.set(0, 0.5, 0);
      b.set(0, -0.5, 0);
      for (const v of pts) v.applyMatrix4(m.matrixWorld).project(camera);
      const seen = Math.min(px(l, r), px(t, b));
      if (seen > 0 && seen < minPx) m.scale.setScalar((size * minPx) / seen);
    }
  });
  return (
    <group>
      {labels.map((l, i) => {
        const named = strong(l);
        const look = solid ? (named ? 'banded' : 'solid') : named ? 'solid' : 'soft';
        return (
          <mesh
            key={`${l.text}@${l.position.join(',')}`}
            ref={(m) => void (meshes.current[i] = m)}
            name={PLACE_LABEL}
            userData={{ text: l.text, strong: named, look, word: l.word, spare }}
            position={l.position}
            rotation={rotation}
            scale={size}
            geometry={geometry}
            raycast={noHit}
            renderOrder={renderOrder}
          >
            <meshBasicMaterial map={(solid || named ? onSolid : soft).get(l.text)?.texture} transparent opacity={opacity} depthWrite={false} toneMapped={false} fog={false} />
            {/* Drawn just before the label (the band lies outside its disc), after Hint's rings. */}
            {look === 'banded' && (
              <>
                <mesh name={PLACE_LABEL_BAND} geometry={gold} raycast={noHit} renderOrder={renderOrder - 0.5}>
                  <meshBasicMaterial color={HINT_GOLD} transparent opacity={opacity} depthWrite={false} toneMapped={false} fog={false} />
                </mesh>
                <mesh name={PLACE_LABEL_BAND} geometry={edge} raycast={noHit} renderOrder={renderOrder - 0.5}>
                  <meshBasicMaterial color={LABEL_BAND.edge} transparent opacity={opacity} depthWrite={false} toneMapped={false} fog={false} />
                </mesh>
              </>
            )}
          </mesh>
        );
      })}
    </group>
  );
}
