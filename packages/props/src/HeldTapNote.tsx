import { useThree } from '@react-three/fiber';
import { useLineFullTaps, type TapPoint, type Vec3 } from '@riddle/fx';
import { useMemo, useRef } from 'react';
import * as THREE from 'three';
import { RefusalMark, useRefusal } from './RefusalMark';

/*
 * A tap turned away because the line of waiting taps is full (heldTaps.tsx in @riddle/fx): while a move animates,
 * HELD_TAPS_MAX taps already wait, and one more is not kept. It plays the short "no" sound, and now shows the same
 * red refusal note as every other refused tap (RefusalMark), where the tap was made, so that a player with the
 * sound off still sees that the tap did nothing. A tap that went into the line shows nothing: it is acted on once
 * the move is over.
 *
 * One for the whole play screen, inside <HeldTaps> and the scene's canvas: it hears every level's taps, including
 * the levels that have no refusal note of their own. It shares the canvas's one live region with the scene's own
 * mark (so VoiceOver hears it the same way), and the newest note puts away one still up. Taps turned away in a
 * quick run share one note (LINE_FULL_AGAIN_MS).
 */

/** The note's words: why the tap did nothing. Short enough for one line on the smallest iPhone held sideways. */
export const LINE_FULL_SAY = 'Too many taps at once';

/** Where in the scene a note for a tap at this screen point goes: on the first thing drawn there, else on the ground. */
export function useScenePointAt() {
  const camera = useThree((s) => s.camera);
  const scene = useThree((s) => s.scene);
  const gl = useThree((s) => s.gl);
  const ray = useMemo(() => new THREE.Raycaster(), []);
  const ground = useMemo(() => new THREE.Plane(new THREE.Vector3(0, 1, 0), 0), []);
  return (at: TapPoint | null): Vec3 => {
    const rect = gl.domElement.getBoundingClientRect();
    const inside = at && rect.width > 0 && rect.height > 0;
    const ndc = inside
      ? new THREE.Vector2(((at.x - rect.left) / rect.width) * 2 - 1, -((at.y - rect.top) / rect.height) * 2 + 1)
      : // No place known (a key, a switch): the middle of the screen.
        new THREE.Vector2(0, 0);
    ray.setFromCamera(ndc, camera);
    const shown = (o: THREE.Object3D) => {
      for (let n: THREE.Object3D | null = o; n; n = n.parent) if (!n.visible) return false;
      return true;
    };
    const hit = ray.intersectObjects(scene.children, true).find((h) => shown(h.object) && (h.object as THREE.Mesh).isMesh);
    const reach = camera.position.length() * 2;
    if (hit && hit.distance < reach) return [hit.point.x, hit.point.y, hit.point.z];
    const p = new THREE.Vector3();
    if (ray.ray.intersectPlane(ground, p) && p.distanceTo(camera.position) < reach) return [p.x, p.y, p.z];
    ray.ray.at(camera.position.length(), p);
    return [p.x, p.y, p.z];
  };
}

/** The note for a tap turned away while taps wait. Put it inside <HeldTaps>, in the scene's canvas, for as long as the level is open. */
export function HeldTapNote() {
  const nope = useRefusal();
  const placeOf = useScenePointAt();
  const last = useRef(-Infinity);
  useLineFullTaps((at) => {
    // Taps turned away in a quick run (two fingers at once, a key held down and repeating every 30 ms) share one
    // note: a new one at each would restart its shake and say the same words to VoiceOver again and again.
    const now = performance.now();
    if (!lineFullNoteAgain(last.current, now)) return;
    last.current = now;
    nope.refuse(placeOf(at), LINE_FULL_SAY);
  });
  return <RefusalMark refusal={nope.refusal} />;
}

/** Within this long of the last note, a tap turned away for a full line raises no new one: it is still up (REFUSAL_MS). */
export const LINE_FULL_AGAIN_MS = 700;
/** Whether a tap turned away now raises a new note, the last one having come up at `last`. */
export const lineFullNoteAgain = (last: number, now: number) => now - last >= LINE_FULL_AGAIN_MS;
