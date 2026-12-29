import { describe, expect, it } from 'vitest';
import { fitFor } from './cameraFit';

/** How tall the scene stands in the picture, against a phone held sideways: the lens widens by `zoom`, the camera stands back by `pull`. */
const scene = (f: { zoom: number; pull: number }) => f.zoom / f.pull;

describe('fitFor', () => {
  it('leaves a level that asks for nothing as it was, on every screen', () => {
    for (const [w, h] of [[667, 375], [852, 393], [956, 440], [1024, 768], [1133, 744], [1366, 1024], [1280, 720], [1920, 1080], [393, 852]]) {
      const aspect = w / h;
      const need = Math.max(1, 1.7 / aspect);
      const zoom = Math.max(1 / need, 0.62);
      const short = aspect > 1 && h < 480 ? 1.08 : 1;
      expect(fitFor(w, h), `${w} by ${h}`).toEqual({ zoom, pull: need * zoom * short, tilt: Math.min(0.22, (need - 1) * 0.12) });
      expect(fitFor(w, h, 1.7, 1), `${w} by ${h}`).toEqual(fitFor(w, h));
    }
  });

  it('pulls a level that asks for it back on an iPad held sideways by just what it asks, as before', () => {
    // Every iPad's window held sideways, the widest (the iPad mini) first.
    for (const [w, h] of [[1133, 744], [1024, 768], [1080, 810], [1180, 820], [1194, 834], [1210, 834], [1366, 1024], [1376, 1032]]) {
      const plain = fitFor(w, h);
      const pulled = fitFor(w, h, 1.7, 1.25);
      expect(pulled.pull, `${w} by ${h}`).toBe(plain.pull * 1.25);
      expect(pulled.zoom).toBe(plain.zoom);
      expect(pulled.tilt).toBe(plain.tilt);
    }
  });

  it('changes nothing on a phone, sideways or upright', () => {
    for (const [w, h] of [[667, 375], [852, 393], [956, 440], [375, 667], [393, 852], [440, 956]]) expect(fitFor(w, h, 1.7, 1.25), `${w} by ${h}`).toEqual(fitFor(w, h));
  });

  it('shows the scene no taller in a window wider than any iPad than on the widest iPad (level 22 at 1280 by 720)', () => {
    const mini = scene(fitFor(1133, 744, 1.7, 1.25));
    for (const [w, h] of [[1280, 720], [1366, 768], [1440, 900], [1920, 1080], [2560, 1080], [1000, 560]]) {
      const here = scene(fitFor(w, h, 1.7, 1.25));
      expect(here, `${w} by ${h}`).toBeCloseTo(mini, 10);
      // Without the mend it stood taller here than on the iPad mini: by a ninth at 16 to 9 and wider.
      expect(scene({ zoom: fitFor(w, h).zoom, pull: fitFor(w, h).pull * 1.25 }) / mini, `${w} by ${h}, as it was`).toBeGreaterThan(w / h >= 16 / 9 ? 1.1 : 1.04);
    }
  });
});
