/**
 * A Web Animation lets go of its effect when it is cancelled, so the screen it animated can be freed.
 *
 * iOS WebKit (the iPhone app's web view, and Safari on iPhone and iPad) never frees a Web Animation once it has run,
 * even after it is cancelled. motion already removes a cancelled animation's handlers for that reason, but the
 * animation's effect still holds the element it animated, and that element holds its whole screen. So every screen
 * the player left stayed in the page's memory: each visit's map, with its four drifting backdrop blobs and their long
 * keyframe tracks, and each level's screen, about 4 MB a level that no memory warning gave back. Apple's heap tool
 * showed it in the iPhone simulator, and showed that with this change the screens left are freed in the app; only the
 * small, empty animation objects stay. The website in Safari runs on the same engine and kept the same animations and
 * keyframe tracks; with this change they go there too (about 48 MB less after ten levels in the simulator), though
 * Safari still kept the screens' elements by some other link (its Reader check: freeLeftScreens.ts).
 *
 * motion cancels an animation when it is done with it (at its end, or when it stops it or its element goes), and
 * nothing in the game plays a cancelled one again, so nothing on screen changes. Nothing else in the game uses Web
 * Animations. main.tsx imports this second, after steadyScheduler.ts and before motion's first animation.
 */
if (typeof Animation === 'function') {
  const cancel = Animation.prototype.cancel;
  Animation.prototype.cancel = function cancelAndLetGo(this: Animation) {
    cancel.call(this);
    try {
      this.effect = null;
    } catch {
      // An engine that won't take it keeps the effect, as before.
    }
  };
}
