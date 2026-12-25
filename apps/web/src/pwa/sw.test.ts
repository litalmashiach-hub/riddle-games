import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

/**
 * The offline service worker (sw-template.js), run as the browser would run it on the website: from
 * https://site.test/riddle-games/sw.js, with a cache store and a network that the test controls.
 * e2e/tests/public-pages.spec.ts runs the built worker in a real browser too.
 */
const SITE = 'https://site.test/riddle-games/';
const GAME = '<!doctype html><title>the game</title>';
const POLICY = '<!doctype html><title>the privacy policy</title>';
const SUPPORT = '<!doctype html><title>support</title>';

function worker() {
  const served: Record<string, string> = {
    [SITE]: GAME,
    [`${SITE}index.html`]: GAME,
    [`${SITE}privacy/`]: POLICY,
    [`${SITE}support/`]: SUPPORT,
    [`${SITE}assets/index-abc.js`]: 'console.log(1)',
  };
  const net = { online: true, asked: [] as string[] };
  const fetch = async (input: Request | string) => {
    const url = typeof input === 'string' ? new URL(input, SITE).href : input.url;
    net.asked.push(url);
    if (!net.online) throw new TypeError('Failed to fetch');
    const body = served[url.split('?')[0]];
    return body === undefined ? new Response('not here', { status: 404 }) : new Response(body, { status: 200 });
  };

  // One named cache store, keyed by full address, as the browser's is.
  const stores = new Map<string, Map<string, Response>>();
  const key = (r: Request | string, ignoreSearch = false) => {
    const u = new URL(typeof r === 'string' ? r : r.url, `${SITE}sw.js`);
    if (ignoreSearch) u.search = '';
    return u.href;
  };
  const open = async (name: string) => {
    if (!stores.has(name)) stores.set(name, new Map());
    const store = stores.get(name)!;
    return {
      put: async (r: Request | string, res: Response) => void store.set(key(r), res.clone()),
      match: async (r: Request | string, o?: { ignoreSearch?: boolean }) => {
        const k = key(r, o?.ignoreSearch);
        const hit = o?.ignoreSearch ? [...store].find(([s]) => s.split('?')[0] === k)?.[1] : store.get(k);
        return hit?.clone();
      },
      addAll: async (rs: Request[]) => {
        for (const r of rs) store.set(key(r), await fetch(r));
      },
    };
  };
  const caches = { open, keys: async () => [...stores.keys()], delete: async (n: string) => stores.delete(n) };

  const handlers: Record<string, (event: unknown) => void> = {};
  const self = {
    location: new URL(`${SITE}sw.js`),
    addEventListener: (type: string, fn: (event: unknown) => void) => void (handlers[type] = fn),
    skipWaiting: async () => {},
    clients: { claim: async () => {} },
  };
  const code = readFileSync(new URL('./sw-template.js', import.meta.url), 'utf8')
    .replace('__VERSION__', 'test')
    .replace('__FILES__', JSON.stringify(['./', './index.html', './assets/index-abc.js']));
  // In a worker, a relative address is read from the worker's own address.
  class WorkerRequest extends Request {
    constructor(input: string, init?: RequestInit) {
      super(new URL(input, self.location), init);
    }
  }
  new Function('self', 'caches', 'fetch', 'Request', code)(self, caches, fetch, WorkerRequest);

  const waitFor = async (type: string) => {
    let done: Promise<unknown> = Promise.resolve();
    handlers[type]({ waitUntil: (p: Promise<unknown>) => void (done = p) });
    await done;
  };

  /** A page opened by the player (a navigation): the worker's answer, or the network's when the worker leaves it be. */
  const navigate = async (url: string) => {
    let answer: Promise<Response> | undefined;
    handlers.fetch({ request: { url, method: 'GET', mode: 'navigate' }, respondWith: (p: Promise<Response>) => void (answer = p) });
    return (await (answer ?? fetch(url))).text();
  };

  /** A file the page asks for (not a navigation). */
  const get = async (url: string) => {
    let answer: Promise<Response> | undefined;
    handlers.fetch({ request: new Request(url), respondWith: (p: Promise<Response>) => void (answer = p) });
    return answer && (await (await answer).text());
  };

  return { net, waitFor, navigate, get, open };
}

describe('the offline service worker', () => {
  it('opens the game offline, not a page visited before it, such as the privacy policy', async () => {
    const sw = worker();
    await sw.waitFor('install');
    await sw.waitFor('activate');

    // Online: the game, then the policy and the support page, as a player who followed a link would.
    expect(await sw.navigate(SITE)).toBe(GAME);
    expect(await sw.navigate(`${SITE}privacy/`)).toBe(POLICY);
    expect(await sw.navigate(`${SITE}support/`)).toBe(SUPPORT);

    // Offline: the home-screen icon opens the game, with or without a query.
    sw.net.online = false;
    expect(await sw.navigate(SITE), 'the game, not the last page visited').toBe(GAME);
    expect(await sw.navigate(`${SITE}?quality=low`)).toBe(GAME);
    expect(await sw.navigate(`${SITE}index.html`)).toBe(GAME);
  });

  it('keeps only the game page as the start page', async () => {
    const sw = worker();
    await sw.waitFor('install');
    await sw.navigate(`${SITE}?all`);
    await sw.navigate(`${SITE}privacy/`);
    await sw.navigate(`${SITE}privacy/index.html`);
    await sw.navigate(`${SITE}support/?from=store`);
    const cache = await sw.open('riddle-games-test');
    expect(await (await cache.match('./'))!.text()).toBe(GAME);
  });

  it('still serves the game files from the cache offline', async () => {
    const sw = worker();
    await sw.waitFor('install');
    sw.net.online = false;
    expect(await sw.get(`${SITE}assets/index-abc.js`)).toBe('console.log(1)');
  });
});
