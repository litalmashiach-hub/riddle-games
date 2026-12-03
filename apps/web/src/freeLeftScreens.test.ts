import { afterEach, describe, expect, it, vi } from 'vitest';
import { freeLeftScreens, LEFT_SCREEN_WAIT_MS, takeApart } from './freeLeftScreens';

/** Just enough of a DOM node for the tree walk: children in order, a parent, and whether it is in the page. */
class FakeNode {
  parentNode: FakeNode | null = null;
  children: FakeNode[] = [];
  inPage = false;
  constructor(readonly name: string) {}
  get firstChild() { return this.children[0] ?? null; }
  get lastChild() { return this.children[this.children.length - 1] ?? null; }
  get nextSibling() {
    const siblings = this.parentNode?.children ?? [];
    return siblings[siblings.indexOf(this) + 1] ?? null;
  }
  get isConnected(): boolean { return this.inPage || (this.parentNode?.isConnected ?? false); }
  append(...kids: FakeNode[]) {
    for (const kid of kids) { kid.parentNode = this; this.children.push(kid); }
    return this;
  }
  removeChild(kid: FakeNode) {
    this.children.splice(this.children.indexOf(kid), 1);
    kid.parentNode = null;
    return kid;
  }
}

const n = (name: string, ...kids: FakeNode[]) => new FakeNode(name).append(...kids);
const asNode = (x: FakeNode) => x as unknown as Node;

/** A screen like the map: a header, a world with two cards, each card with a picture and words. */
function screen() {
  const card = (i: number) => n(`card${i}`, n(`svg${i}`, n(`path${i}`)), n(`words${i}`));
  return n('screen', n('header', n('title')), n('world', card(1), card(2)));
}

describe('takeApart', () => {
  it('leaves every node of the tree without a parent and without children', () => {
    const top = screen();
    const all: FakeNode[] = [];
    const walk = (x: FakeNode) => { all.push(x); x.children.forEach(walk); };
    walk(top);
    expect(all).toHaveLength(12);
    takeApart(asNode(top));
    for (const x of all) {
      expect(x.children).toHaveLength(0);
      if (x !== top) expect(x.parentNode).toBeNull();
    }
  });

  it('leaves a held card alone, without the screen around it', () => {
    const top = screen();
    const held = top.children[1].children[0];
    takeApart(asNode(top));
    expect(held.parentNode).toBeNull();
    expect(held.children).toHaveLength(0);
  });
});

describe('freeLeftScreens', () => {
  let fire: ((records: { removedNodes: FakeNode[] }[]) => void) | undefined;
  const watched: FakeNode[] = [];
  class FakeObserver {
    constructor(callback: typeof fire) { fire = callback; }
    observe(target: FakeNode, options: MutationObserverInit) {
      expect(options).toEqual({ childList: true });
      watched.push(target);
    }
    disconnect() { fire = undefined; }
  }

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    fire = undefined;
    watched.length = 0;
  });

  function start() {
    vi.useFakeTimers();
    vi.stubGlobal('MutationObserver', FakeObserver);
    const root = n('root');
    root.inPage = true;
    const stop = freeLeftScreens(asNode(root));
    expect(watched).toEqual([root]);
    return { root, stop };
  }

  it('takes a screen apart a moment after it leaves the page', () => {
    const { root } = start();
    const map = screen();
    root.append(map);
    root.removeChild(map);
    fire!([{ removedNodes: [map] }]);
    vi.advanceTimersByTime(LEFT_SCREEN_WAIT_MS - 1);
    expect(map.children).toHaveLength(2);
    vi.advanceTimersByTime(1);
    expect(map.children).toHaveLength(0);
  });

  it('leaves whole a screen that is back in the page, or put somewhere else, by then', () => {
    const { root } = start();
    const back = screen();
    const moved = screen();
    root.append(back, moved);
    root.removeChild(back);
    root.removeChild(moved);
    fire!([{ removedNodes: [back, moved] }]);
    root.append(back);
    n('elsewhere', moved);
    vi.advanceTimersByTime(LEFT_SCREEN_WAIT_MS);
    expect(back.children).toHaveLength(2);
    expect(moved.children).toHaveLength(2);
  });

  it('takes nothing apart once it has stopped', () => {
    const { root, stop } = start();
    const map = screen();
    root.append(map);
    root.removeChild(map);
    fire!([{ removedNodes: [map] }]);
    stop();
    vi.advanceTimersByTime(LEFT_SCREEN_WAIT_MS * 2);
    expect(map.children).toHaveLength(2);
    expect(fire).toBeUndefined();
  });

  it('does nothing where there is no MutationObserver', () => {
    vi.stubGlobal('MutationObserver', undefined);
    expect(() => freeLeftScreens(asNode(n('root')))()).not.toThrow();
  });
});
