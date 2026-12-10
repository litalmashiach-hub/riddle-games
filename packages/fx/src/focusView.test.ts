import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { finishGlide, glideBack, heldView, holdView, isZooming, restartView, restingPose, TURNED, viewTurned, zoomEnded, zoomStarted } from './focusView';

const rig = () => ({
  controls: { target: new THREE.Vector3(0, 0.9, -0.9) },
  camera: { position: new THREE.Vector3(0, 5.7, 9.61) },
});
const zoomIn = (r: ReturnType<typeof rig>) => {
  r.controls.target.set(-4.6, 1, 0.06);
  r.camera.position.set(-4.63, 3.88, 6.37);
};
/** Runs scheduled frames by hand, 16 ms apart. */
function frames() {
  const queue: ((now: number) => void)[] = [];
  let now = 0;
  return {
    schedule: (step: (now: number) => void) => queue.push(step),
    run(max = 2000) {
      let n = 0;
      while (queue.length && n < max) {
        now += 16;
        queue.shift()!(now);
        n++;
      }
      return n;
    },
    waiting: () => queue.length,
  };
}

describe('the view a fail zoom goes back to', () => {
  it('is the view from before the first zoom, also when a second zoom starts on top of it', () => {
    const r = rig();
    holdView(r.controls, r.camera);
    zoomIn(r);
    const again = holdView(r.controls, r.camera);
    expect(again.pos.toArray()).toEqual([0, 5.7, 9.61]);
    expect(again.target.toArray()).toEqual([0, 0.9, -0.9]);
  });

  it('glides back step by step and ends exactly on the saved view, then forgets it', () => {
    const r = rig();
    holdView(r.controls, r.camera);
    zoomIn(r);
    expect(glideBack(r.controls, r.camera, 0.1)).toBe(false);
    expect(r.camera.position.x).toBeGreaterThan(-4.63);
    let steps = 1;
    while (!glideBack(r.controls, r.camera, 0.1) && steps < 500) steps++;
    expect(steps).toBeLessThan(500);
    expect(r.camera.position.toArray()).toEqual([0, 5.7, 9.61]);
    expect(r.controls.target.toArray()).toEqual([0, 0.9, -0.9]);
    expect(heldView(r.controls)).toBeNull();
  });

  it('has nothing to do when no zoom was held', () => {
    const r = rig();
    expect(glideBack(r.controls, r.camera, 0.5)).toBe(true);
    expect(r.camera.position.toArray()).toEqual([0, 5.7, 9.61]);
  });
});

describe('a FocusCam that leaves the scene while zoomed in', () => {
  it('still brings the camera back to the whole scene', () => {
    const r = rig();
    holdView(r.controls, r.camera);
    zoomIn(r);
    const f = frames();
    finishGlide(r.controls, r.camera, 3, f.schedule);
    f.run();
    expect(f.waiting()).toBe(0);
    expect(r.camera.position.toArray()).toEqual([0, 5.7, 9.61]);
    expect(r.controls.target.toArray()).toEqual([0, 0.9, -0.9]);
    expect(heldView(r.controls)).toBeNull();
  });

  it('stands aside when the next loss zooms in, and keeps the first view for the way back', () => {
    const r = rig();
    holdView(r.controls, r.camera);
    zoomIn(r);
    const f = frames();
    finishGlide(r.controls, r.camera, 3, f.schedule);
    f.run(5);
    zoomStarted(r.controls);
    expect(isZooming(r.controls)).toBe(true);
    const at = r.camera.position.clone();
    f.run();
    expect(f.waiting()).toBe(0);
    expect(r.camera.position.toArray()).toEqual(at.toArray());
    expect(heldView(r.controls)?.pos.toArray()).toEqual([0, 5.7, 9.61]);
    zoomEnded(r.controls);
    expect(isZooming(r.controls)).toBe(false);
  });
});

describe('Restart puts the starting view back', () => {
  const START = { target: new THREE.Vector3(0, 0.9, -0.9), pos: new THREE.Vector3(0, 5.7, 9.61) };
  const turned = () => {
    const r = rig();
    // The player turned the view, low and to the side.
    r.camera.position.set(6.1, 2.2, 6.9);
    return r;
  };

  it('at once, when no fail zoom is to be undone, and tells the controls', () => {
    const r = turned();
    let updates = 0;
    restartView({ ...r.controls, update: () => updates++ }, r.camera, START);
    expect(r.camera.position.toArray()).toEqual([0, 5.7, 9.61]);
    expect(updates).toBe(1);
    expect(heldView(r.controls)).toBeNull();
  });

  it('as the end of the glide back, when Restart is pressed on a loss that zoomed in from a turned view', () => {
    const r = turned();
    holdView(r.controls, r.camera);
    zoomStarted(r.controls);
    zoomIn(r);
    // Restart: the level's fail scene goes, and the zoom is undone by a glide.
    zoomEnded(r.controls);
    restartView(r.controls, r.camera, START);
    // Not a jump: the camera is still where the zoom left it.
    expect(r.camera.position.toArray()).toEqual([-4.63, 3.88, 6.37]);
    const f = frames();
    finishGlide(r.controls, r.camera, 4.5, f.schedule);
    f.run();
    expect(r.camera.position.toArray()).toEqual([0, 5.7, 9.61]);
    expect(r.controls.target.toArray()).toEqual([0, 0.9, -0.9]);
    expect(heldView(r.controls)).toBeNull();
  });

  it('keeps the view it was given: a later change to the held view does not reach it', () => {
    const r = turned();
    holdView(r.controls, r.camera);
    restartView(r.controls, r.camera, START);
    heldView(r.controls)!.pos.set(9, 9, 9);
    expect(START.pos.toArray()).toEqual([0, 5.7, 9.61]);
  });
});

describe('viewTurned', () => {
  // Level 18's camera (levels/18-log-jam/src/index.ts): its target and where it stands once landed.
  const target = new THREE.Vector3(0, 0, 0.2);
  const home = new THREE.Vector3(0, 9.2, 7.4);
  const dist = home.distanceTo(target);
  const rig = () => ({ controls: { target: target.clone(), update() {} }, camera: { position: home.clone() } });
  /** Turns the camera round the target by `angle` radians, as a sideways drag does. */
  const turn = (pos: THREE.Vector3, angle: number) => pos.sub(target).applyAxisAngle(new THREE.Vector3(0, 1, 0), angle).add(target);

  it('is false on the starting view, and for a turn too small to see (a finger that shook on a tap)', () => {
    const r = rig();
    expect(viewTurned(r.controls, r.camera, home, dist)).toBe(false);
    turn(r.camera.position, 0.005);
    expect(viewTurned(r.controls, r.camera, home, dist)).toBe(false);
  });

  it('is true once a drag has turned the view, or a pinch has moved the camera in or out', () => {
    const r = rig();
    turn(r.camera.position, 0.3);
    expect(viewTurned(r.controls, r.camera, home, dist)).toBe(true);
    const p = rig();
    p.camera.position.sub(target).multiplyScalar(0.8).add(target);
    expect(viewTurned(p.controls, p.camera, home, dist)).toBe(true);
  });

  it('is false again once Restart has put the starting view back', () => {
    const r = rig();
    turn(r.camera.position, 0.4);
    restartView(r.controls, r.camera, { target, pos: home });
    expect(viewTurned(r.controls, r.camera, home, dist)).toBe(false);
  });

  it('goes by the view a fail zoom will go back to, not by the zoom itself', () => {
    const r = rig();
    holdView(r.controls, r.camera);
    r.camera.position.set(-4.6, 3.9, 6.4);
    expect(viewTurned(r.controls, r.camera, home, dist)).toBe(false);
  });
});

describe('restingPose', () => {
  const target = new THREE.Vector3(0, 0.6, 0);
  const limits = { target, minAzimuthAngle: -0.7, maxAzimuthAngle: 0.7, minPolarAngle: 0.35, maxPolarAngle: 1.0, minDistance: 6, maxDistance: 14 };
  const at = (theta: number, phi: number, r: number) => new THREE.Vector3().setFromSpherical(new THREE.Spherical(r, phi, theta)).add(target);

  it('leaves a view inside every limit where it is', () => {
    const pos = at(0.2, 0.8, 10);
    expect(restingPose(limits, pos).distanceTo(pos)).toBeLessThan(1e-9);
  });

  it('settles a view tilted past the lowest one at that lowest tilt, as the controls do (level 10 opens so)', () => {
    const pos = at(0, 1.08, 10);
    const rest = restingPose(limits, pos);
    const s = new THREE.Spherical().setFromVector3(rest.clone().sub(target));
    expect(s.phi).toBeCloseTo(1.0, 9);
    expect(s.radius).toBeCloseTo(10, 9);
    // The settled view is more than TURNED away from the asked-for one, so it, not the asked-for one, must be home.
    expect(rest.distanceTo(pos)).toBeGreaterThan(10 * TURNED);
  });

  it('holds the turn and the distance within their limits too', () => {
    const s = new THREE.Spherical().setFromVector3(restingPose(limits, at(1.2, 0.8, 20)).sub(target));
    expect(s.theta).toBeCloseTo(0.7, 9);
    expect(s.radius).toBeCloseTo(14, 9);
  });

  it('with home taken where the controls settle the opening view, an untouched camera there is not turned', () => {
    const asked = at(0, 1.08, 10);
    const home = restingPose(limits, asked);
    const r = { controls: { target: target.clone() }, camera: { position: home.clone() } };
    expect(viewTurned(r.controls, r.camera, home, 10)).toBe(false);
    expect(viewTurned(r.controls, r.camera, asked, 10)).toBe(true);
  });
});
