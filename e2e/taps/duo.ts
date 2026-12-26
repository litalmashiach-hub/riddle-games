import type { CDPSession, Page } from '@playwright/test';
/** TEST ONLY. Two screens of a folding phone, as sizes of the browser's window. */
export interface Screen { width: number; height: number; left: number; right: number; bottom: number }
export const parse = (s: string): Screen => {
  const [wh, left, right, bottom] = s.split('-');
  const [width, height] = wh.split('x').map(Number);
  return { width, height, left: +left || 0, right: +right || 0, bottom: +bottom || 0 };
};
export async function insets(cdp: CDPSession, s: Screen) {
  await cdp.send('Emulation.setSafeAreaInsetsOverride' as any, { insets: { left: s.left, right: s.right, bottom: s.bottom, top: 0 } } as any);
}
/** What must be the same before and after a fold. */
export const kept = (page: Page) => page.evaluate(() => {
  const s = window.__riddle!.getState();
  return JSON.stringify({ moves: s.moves, history: s.history, status: s.status.kind, hints: s.hintsUsed });
});
/** The window, the scene's place, its drawing buffer, and every shown control whose middle a finger can't reach. */
export const look = (page: Page) => page.evaluate(() => {
  const c = document.querySelector('canvas');
  const r = c?.getBoundingClientRect();
  const W = window.innerWidth, H = window.innerHeight;
  const hidden: string[] = [];
  let controls = 0;
  for (const b of document.querySelectorAll<HTMLElement>('button, a[href], [role=button], [role=switch]')) {
    if (b.closest('[inert],[aria-hidden=true]')) continue;
    const q = b.getBoundingClientRect(), st = getComputedStyle(b);
    if (!q.width || !q.height || st.visibility === 'hidden' || st.pointerEvents === 'none' || q.width < 3) continue;
    let o = 1; for (let n: HTMLElement | null = b; n; n = n.parentElement) o *= +getComputedStyle(n).opacity;
    if (o < 0.05) continue;
    controls++;
    const name = (b.getAttribute('aria-label') ?? b.textContent ?? '').trim().slice(0, 40);
    const x = q.left + q.width / 2, y = q.top + q.height / 2;
    const cut = q.left < -1 || q.top < -1 || q.right > W + 1 || q.bottom > H + 1;
    const top = document.elementFromPoint(x, y);
    if (cut) hidden.push(`${name}: cut by the screen (${Math.round(q.left)},${Math.round(q.top)} to ${Math.round(q.right)},${Math.round(q.bottom)})`);
    else if (!top || !(top === b || b.contains(top) || top.contains(b))) hidden.push(`${name}: under ${top ? top.tagName.toLowerCase() + ' "' + (top.textContent ?? '').trim().slice(0, 30) + '"' : 'nothing'}`);
  }
  return { win: `${W}x${H}`, scene: r ? `${Math.round(r.width)}x${Math.round(r.height)}@${Math.round(r.left)},${Math.round(r.top)}` : null, buffer: c ? `${c.width}x${c.height}` : null, controls, hidden };
});
export async function toScreen(page: Page, cdp: CDPSession, s: Screen) {
  await page.setViewportSize({ width: s.width, height: s.height });
  await insets(cdp, s);
}
