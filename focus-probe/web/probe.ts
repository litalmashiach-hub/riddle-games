/**
 * TEST ONLY (throwaway branch test/whole-update-focus-PA7Mb), never for merging.
 * The focus probe. VoiceOver can't run in the simulator, so the UI test can't hear where its cursor goes. What it
 * can read is what the page itself does with the focus: WebKit hands a focus that the page moves to VoiceOver,
 * which then reads on from there. This element reports, as its accessibility label:
 *   active=   the element that has the focus now ("page" for none: the body)
 *   last=     the last element that took the focus (a focusin event), and how long ago, in ms
 *   moves=    how many times the focus moved since the start
 *   rm=       whether Reduce Motion reaches the page; hash= the screen's address
 * It is unpainted, takes no touch, and sits in the top-left corner, under nothing the test taps.
 */
const describe = (el: Element | null) => {
  if (!el || el === document.body || el === document.documentElement) return 'page';
  const name = el.getAttribute('aria-label') || (el.textContent ?? '').trim().replace(/\s+/g, ' ').slice(0, 40);
  return `${el.tagName.toLowerCase()}:"${name}"`;
};

export function startProbe() {
  const marker = document.createElement('div');
  marker.setAttribute('role', 'img');
  marker.style.cssText = 'position:fixed;left:0;top:0;width:44px;height:44px;z-index:99999;pointer-events:none;';
  let moves = 0;
  let last = 'none';
  let lastAt = performance.now();
  const update = () => {
    const rm = matchMedia('(prefers-reduced-motion: reduce)').matches ? 1 : 0;
    const ago = Math.round(performance.now() - lastAt);
    marker.setAttribute('aria-label', `probe active=${describe(document.activeElement)} last=${last} ago=${ago} moves=${moves} rm=${rm} hash=${location.hash || '#/'}`);
  };
  document.addEventListener('focusin', (e) => {
    moves++;
    last = describe(e.target as Element);
    lastAt = performance.now();
    update();
  }, true);
  document.addEventListener('focusout', () => setTimeout(update, 0), true);
  const put = () => {
    if (!marker.isConnected) document.body.appendChild(marker);
    update();
  };
  put();
  setInterval(put, 300);
}
