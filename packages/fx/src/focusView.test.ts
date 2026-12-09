import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { finishGlide, glideBack, heldView, holdView, isZooming, restartView, zoomEnded, zoomStarted } from './focusView';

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
