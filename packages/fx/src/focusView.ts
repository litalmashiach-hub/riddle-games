import * as THREE from 'three';

/*
 * The whole-scene view that FocusCam glides back to after a fail scene's zoom.
 *
 * It is kept here, by the shell's controls, and not inside the FocusCam that zoomed in: a level may
 * mount its FocusCam only while there is a loss to show, and drop it at the very moment the player
 * undoes that loss. The view then has to outlive the component, or the camera stays zoomed in for
 * the rest of the level.
 */

export interface View {
  target: THREE.Vector3;
  pos: THREE.Vector3;
}
export interface Cam {
  position: THREE.Vector3;
}
export interface Controls {
  target: THREE.Vector3;
}

const homes = new WeakMap<Controls, View>();
/** How many FocusCams are zooming in on these controls right now. */
const zooming = new WeakMap<Controls, number>();

/** Closer than this, the glide back ends and the camera is put exactly on the saved view. */
const ARRIVED = 0.02;

/** Remember the whole-scene view before the first zoom. A second zoom on top of it keeps the first view. */
export function holdView(controls: Controls, camera: Cam): View {
  let home = homes.get(controls);
  if (!home) {
    home = { target: controls.target.clone(), pos: camera.position.clone() };
    homes.set(controls, home);
  }
  return home;
}

/** The view to go back to, if a zoom is still to be undone. */
export const heldView = (controls: Controls) => homes.get(controls) ?? null;

export function zoomStarted(controls: Controls) {
  zooming.set(controls, (zooming.get(controls) ?? 0) + 1);
}
export function zoomEnded(controls: Controls) {
  zooming.set(controls, Math.max(0, (zooming.get(controls) ?? 0) - 1));
}
export const isZooming = (controls: Controls) => (zooming.get(controls) ?? 0) > 0;

/**
 * One step of the glide back; `k` is the share of the remaining way to cover (0..1).
 * Returns true once there is nothing left to do: the camera then sits exactly on the saved view, and the view is forgotten.
 */
export function glideBack(controls: Controls, camera: Cam, k: number): boolean {
  const home = homes.get(controls);
  if (!home) return true;
  controls.target.lerp(home.target, k);
  camera.position.lerp(home.pos, k);
  if (camera.position.distanceTo(home.pos) >= ARRIVED) return false;
  controls.target.copy(home.target);
  camera.position.copy(home.pos);
  homes.delete(controls);
  return true;
}

/**
 * Restart: the whole-scene view is `view` again, the level's starting view, however the player had turned it.
 * If a fail scene's zoom is still to be undone, its glide back now ends there; else the camera is put there at once.
 */
export function restartView(controls: Controls & { update?(): void }, camera: Cam, view: View) {
  const home = homes.get(controls);
  if (home) {
    home.target.copy(view.target);
    home.pos.copy(view.pos);
    return;
  }
  controls.target.copy(view.target);
  camera.position.copy(view.pos);
  controls.update?.();
}

/** The limits that orbit controls keep a camera within, by their own names. */
export interface OrbitLimits {
  target: THREE.Vector3;
  minAzimuthAngle: number;
  maxAzimuthAngle: number;
  minPolarAngle: number;
  maxPolarAngle: number;
  minDistance: number;
  maxDistance: number;
}

/**
 * Where orbit controls with these limits hold a camera put at `pos` (the scene's up being +y): its turn, tilt and
 * distance are clamped as the controls' own update clamps them (three's OrbitControls). A level's opening view can
 * lie a little past a limit (level 10's is tilted past the lowest view the player may turn to): the controls then
 * settle it there on their next update, and that settled view, not the asked-for one, is the camera's untouched view.
 */
export function restingPose(c: OrbitLimits, pos: THREE.Vector3): THREE.Vector3 {
  const s = new THREE.Spherical().setFromVector3(pos.clone().sub(c.target));
  let [min, max] = [c.minAzimuthAngle, c.maxAzimuthAngle];
  if (isFinite(min) && isFinite(max)) {
    const wrap = (a: number) => (a < -Math.PI ? a + 2 * Math.PI : a > Math.PI ? a - 2 * Math.PI : a);
    [min, max] = [wrap(min), wrap(max)];
    if (min <= max) s.theta = Math.max(min, Math.min(max, s.theta));
    else s.theta = s.theta > (min + max) / 2 ? Math.max(min, s.theta) : Math.min(max, s.theta);
  }
  s.phi = Math.max(c.minPolarAngle, Math.min(c.maxPolarAngle, s.phi));
  s.makeSafe();
  s.radius = Math.max(c.minDistance, Math.min(c.maxDistance, s.radius));
  return new THREE.Vector3().setFromSpherical(s).add(c.target);
}

/** Farther than this share of the camera's distance from its target, the view counts as turned: about one degree. */
export const TURNED = 0.02;

/**
 * Whether the player has turned or pinched the view away from `home`, where the camera stands with nobody's hand on
 * it, `dist` from its target. A fail scene's zoom is not the player's doing: while one is to be undone, the view it
 * goes back to is what counts.
 */
export function viewTurned(controls: Controls, camera: Cam, home: THREE.Vector3, dist: number): boolean {
  const pos = homes.get(controls)?.pos ?? camera.position;
  return pos.distanceTo(home) > dist * TURNED;
}

type Schedule = (step: (nowMs: number) => void) => unknown;

/**
 * Finish the glide back without a FocusCam, frame by frame, for one that left the scene while zoomed in.
 * It stands aside as soon as another FocusCam zooms in (the saved view stays, for that one's way back).
 */
export function finishGlide(
  controls: Controls,
  camera: Cam,
  speed: number,
  schedule: Schedule = (step) => requestAnimationFrame(step),
) {
  let last: number | null = null;
  const step = (now: number) => {
    if (isZooming(controls) || !homes.has(controls)) return;
    // No cap on a long frame: the step is a share of the way left, so a slow frame only covers more of it.
    const dt = last == null ? 1 / 60 : Math.max(0, (now - last) / 1000);
    last = now;
    if (!glideBack(controls, camera, 1 - Math.exp(-speed * dt))) schedule(step);
  };
  schedule(step);
}
