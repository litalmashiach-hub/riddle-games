// TEST ONLY (branch test/page-growth-cure-check, here test/safari-page-growth), never for merging. Runs before the game's code. Counts the app's
// screens (the children of #root) and the Web Animations the page makes, and how many of each the engine has freed
// (FinalizationRegistry), for the director's marks. window.__memtestConfig.probe picks a mode:
//   "plain"      counts only;
//   "nowaapi"    takes Element.prototype.animate away first, so the motion library animates on the main thread
//                and the page makes no Web Animations;
//   "dropeffect" a cancelled animation lets go of its effect (and so of its element and keyframes).
(() => {
  const mode = (window.__memtestConfig && window.__memtestConfig.probe) || 'plain';
  const P = (window.__probe = { mode, screensMade: 0, screensFreed: 0, animsMade: 0, animsFreed: 0 });
  const regS = new FinalizationRegistry(() => P.screensFreed++);
  const regA = new FinalizationRegistry(() => P.animsFreed++);
  if (mode === 'nowaapi') delete Element.prototype.animate;
  if (mode === 'dropeffect') {
    const cancel = Animation.prototype.cancel;
    Animation.prototype.cancel = function () { cancel.call(this); try { this.effect = null; } catch (e) { /* read-only */ } };
  }
  const note = (a) => { P.animsMade++; regA.register(a, 1); };
  // test/safari-page-growth: a Proxy, not a subclass, so that Animation.prototype stays the engine's own and the
  // game's freeCancelledAnimations.ts patches the cancel of every animation (made by animate() or by new Animation).
  const RealAnimation = window.Animation;
  window.Animation = new Proxy(RealAnimation, { construct(t, args, nt) { const a = Reflect.construct(t, args, nt); note(a); return a; } });
  const realAnimate = Element.prototype.animate;
  if (realAnimate) Element.prototype.animate = function (k, o) { const a = realAnimate.call(this, k, o); note(a); return a; };
  const watch = () => new MutationObserver((ms) => {
    for (const m of ms) for (const n of m.addedNodes) if (n.nodeType === 1 && n.parentElement && n.parentElement.id === 'root' && n.id !== 'boot') { P.screensMade++; regS.register(n, 1); }
  }).observe(document.documentElement, { childList: true, subtree: true });
  if (document.documentElement) watch(); else document.addEventListener('DOMContentLoaded', watch);
  P.read = () => ({ mode, sm: P.screensMade, sf: P.screensFreed, am: P.animsMade, af: P.animsFreed, waapi: typeof Element.prototype.animate === 'function' ? 1 : 0 });
})();
