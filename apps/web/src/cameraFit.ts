/**
 * How a level's camera is fitted to the screen it is shown on (PlayScreen's CameraRig).
 */

/** Most dioramas are framed for a landscape screen about this wide. Narrower screens pull back to keep all of it. */
export const DESIGN_ASPECT = 1.7;
/** Screens higher than this (CSS pixels) have the move counter at the top middle: the `tall` variant of index.css. */
const TALL_FROM = 500;
/**
 * The widest iPad held sideways, as width over height (the iPad mini: 1133 by 744). A level's `tallPull` is set
 * by eye on the iPads. A window wider than any of them (a desktop browser at 1280 by 720) is not pulled back for
 * its width at all, so there the scene stood taller in the picture than on any iPad, and level 22's stack reached
 * up under the move counter again.
 */
const WIDEST_IPAD = 1133 / 744;

/**
 * How to frame the scene on this screen: `zoom` widens the lens a little, `pull` moves the camera back for the rest.
 * Together they keep the full width of the designed view visible on phones held upright.
 */
export function fitFor(width: number, height: number, designAspect = DESIGN_ASPECT, tallPull = 1) {
  const aspect = width / Math.max(height, 1);
  const need = Math.max(1, designAspect / aspect);
  const zoom = Math.max(1 / need, 0.62);
  // Short landscape phones lose a lot of height to the top and bottom buttons.
  const short = aspect > 1 && height < 480 ? 1.08 : 1;
  // On a taller screen the move counter sits at the top middle (the `tall` screens of index.css): a level whose
  // scene reaches up there asks for more room. Not upright, where the scene is pulled far back already.
  // A window wider than the widest iPad stands back further still, by as much as that iPad is pulled back for its
  // width: the scene is then no taller in the picture than there. On every iPad this factor is 1.
  const wide = Math.max(1, designAspect / WIDEST_IPAD / need);
  const tall = aspect > 1 && height > TALL_FROM && tallPull !== 1 ? tallPull * wide : 1;
  // Upright phones look down a little more steeply, so the tall screen is filled with the scene, not foreground.
  const tilt = Math.min(0.22, (need - 1) * 0.12);
  return { zoom, pull: need * zoom * short * tall, tilt };
}
