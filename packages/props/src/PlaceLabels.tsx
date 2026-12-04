import { useEffect, useMemo } from 'react';
import * as THREE from 'three';
import { noHit } from './HintRing';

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
 */

/** The name every label's mesh carries, so a browser test can find the labels without asking how they are drawn. */
export const PLACE_LABEL = 'place-label';

export interface PlaceLabel {
  /** The words, a number or a letter or two: "3", "A", "10". */
  text: string;
  position: [number, number, number];
}

/** Pixels of one label's picture. Small: a board has up to 36 labels, each a texture on the graphics card. */
const PX = 96;

/** One label's picture: the words on a soft dark disc. Drawn again once the game's font has come. */
function paint(canvas: HTMLCanvasElement, text: string) {
  const g = canvas.getContext('2d');
  if (!g) return;
  g.clearRect(0, 0, PX, PX);
  g.beginPath();
  g.arc(PX / 2, PX / 2, PX / 2 - 3, 0, Math.PI * 2);
  g.fillStyle = 'rgba(18, 22, 32, 0.7)';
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

function useLabelTextures(texts: string[]) {
  const key = [...new Set(texts)].join('\u0000');
  const textures = useMemo(() => {
    const out = new Map<string, { canvas: HTMLCanvasElement; texture: THREE.CanvasTexture }>();
    for (const text of key.split('\u0000')) {
      const canvas = document.createElement('canvas');
      canvas.width = PX;
      canvas.height = PX;
      paint(canvas, text);
      const texture = new THREE.CanvasTexture(canvas);
      texture.colorSpace = THREE.SRGBColorSpace;
      texture.anisotropy = 4;
      out.set(text, { canvas, texture });
    }
    return out;
  }, [key]);
  useEffect(() => {
    let live = true;
    // The first paint may have used a stand-in font; paint again once Fredoka is ready.
    document.fonts?.ready.then(() => {
      if (!live) return;
      for (const [text, t] of textures) {
        paint(t.canvas, text);
        t.texture.needsUpdate = true;
      }
    });
    return () => {
      live = false;
      for (const t of textures.values()) t.texture.dispose();
    };
  }, [textures]);
  return textures;
}

/**
 * A board's labels. `size` is a label's width in the scene's units. By default a label lies flat on the ground,
 * read from the front of the board; `rotation` turns them all, as on the front edge of a shelf.
 */
export function PlaceLabels({ labels, size, rotation = [-Math.PI / 2, 0, 0], opacity = 1 }: { labels: PlaceLabel[]; size: number; rotation?: [number, number, number]; opacity?: number }) {
  const textures = useLabelTextures(labels.map((l) => l.text));
  const geometry = useMemo(() => new THREE.PlaneGeometry(1, 1), []);
  useEffect(() => () => geometry.dispose(), [geometry]);
  return (
    <group>
      {labels.map((l) => (
        <mesh key={`${l.text}@${l.position.join(',')}`} name={PLACE_LABEL} userData={{ text: l.text }} position={l.position} rotation={rotation} scale={size} geometry={geometry} raycast={noHit} renderOrder={1}>
          <meshBasicMaterial map={textures.get(l.text)?.texture} transparent opacity={opacity} depthWrite={false} toneMapped={false} fog={false} />
        </mesh>
      ))}
    </group>
  );
}
