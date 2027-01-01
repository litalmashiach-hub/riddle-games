/** TEST ONLY. The few parts of Playwright's Page and Locator that the repository's tap players use, answered by the page's own test script (page.js). */
import type { Site } from './server';
import type { Point } from './phone';

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
type Text = string | { re: string; flags: string };
const pack = (t: string | RegExp): Text => (typeof t === 'string' ? t : { re: t.source, flags: t.flags });
interface Q { role?: string; name?: Text; exact?: boolean; text?: Text; css?: string; has?: Text[] }

export class LocatorLike {
  constructor(readonly page: PageLike, readonly q: Q) {}
  filter(o: { hasText?: string | RegExp }) { return new LocatorLike(this.page, { ...this.q, has: [...(this.q.has ?? []), ...(o.hasText === undefined ? [] : [pack(o.hasText)])] }); }
  private ask<T>(body: string, arg?: unknown) { return this.page.js<T>(`(a) => { const el = window.__qa.find(a.q); return (${body})(el, a.arg); }`, { q: this.q, arg: arg ?? null }); }
  async waitFor(o: { state?: string; timeout?: number } = {}) {
    const want = o.state !== 'hidden';
    for (const end = Date.now() + (o.timeout ?? 30_000); ; await sleep(150)) {
      if ((await this.ask<boolean>('(el) => !!el')) === want) return;
      if (Date.now() > end) throw new Error(`${JSON.stringify(this.q)} not ${want ? 'seen' : 'gone'} in time`);
    }
  }
  private async there() { await this.waitFor({ timeout: 30_000 }); }
  async textContent() { await this.there(); return this.ask<string | null>('(el) => el && el.textContent'); }
  async innerText() { await this.there(); return (await this.ask<string | null>('(el) => el && el.innerText')) ?? ''; }
  boundingBox() { return this.ask<{ x: number; y: number; width: number; height: number } | null>('(el) => { if (!el) return null; const r = el.getBoundingClientRect(); return { x: r.x, y: r.y, width: r.width, height: r.height }; }'); }
  evaluate<T>(f: (el: any, arg: any) => T, arg?: unknown) { return this.ask<T>(`(el, x) => (${f.toString()})(el, x)`, arg); }
}

export class PageLike {
  constructor(readonly site: Site, private readonly touch: (p: Point) => Promise<unknown>) {}
  js<T>(src: string, arg?: unknown) { return this.site.run<T>(src, arg); }
  evaluate<T>(f: (arg: any) => T, arg?: unknown): Promise<T> { return this.js<T>(f.toString(), arg); }
  async waitForFunction(f: (arg: any) => unknown, arg?: unknown, o: { timeout?: number } = {}) {
    for (const end = Date.now() + (o.timeout ?? 30_000); ; await sleep(150)) {
      if (await this.js<boolean>(`(a) => !!(${f.toString()})(a)`, arg)) return;
      if (Date.now() > end) throw new Error(`not so in ${(o.timeout ?? 30_000) / 1000} s: ${f.toString().slice(0, 120)}`);
    }
  }
  waitForTimeout(ms: number) { return sleep(ms); }
  touchscreen = { tap: (x: number, y: number) => this.touch({ x, y }) };
  locator(css: string) { return new LocatorLike(this, { css }); }
  getByText(t: string | RegExp) { return new LocatorLike(this, { text: pack(t) }); }
  getByRole(role: string, o: { name?: string | RegExp; exact?: boolean } = {}) { return new LocatorLike(this, { role, ...(o.name === undefined ? {} : { name: pack(o.name) }), exact: !!o.exact }); }
}
