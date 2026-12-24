import { afterEach, describe, expect, it, vi } from 'vitest';
import { freeWhenLeft, LEFT_SCREEN_WAIT_MS, takeApart } from './freeLeftScreens';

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

describe('freeWhenLeft', () => {
  afterEach(() => vi.useRealTimers());

  /** The page: its root, and the layer the screens sit in, one level down, as in App.tsx. */
  function page() {
    vi.useFakeTimers();
    const root = n('root');
    root.inPage = true;
    const stage = n('stage');
    root.append(stage);
    return stage;
  }

  it('takes a screen apart a moment after it leaves the page', () => {
    const stage = page();
    const map = screen();
    stage.append(map);
    stage.removeChild(map);
    freeWhenLeft(asNode(map));
    vi.advanceTimersByTime(LEFT_SCREEN_WAIT_MS - 1);
    expect(map.children).toHaveLength(2);
    vi.advanceTimersByTime(1);
    expect(map.children).toHaveLength(0);
  });

  it('leaves whole a screen that is back in the page, or put somewhere else, by then', () => {
    const stage = page();
    const back = screen();
    const moved = screen();
    stage.append(back, moved);
    stage.removeChild(back);
    stage.removeChild(moved);
    freeWhenLeft(asNode(back));
    freeWhenLeft(asNode(moved));
    stage.append(back);
    n('elsewhere', moved);
    vi.advanceTimersByTime(LEFT_SCREEN_WAIT_MS);
    expect(back.children).toHaveLength(2);
    expect(moved.children).toHaveLength(2);
  });

  it('leaves whole a screen that never left the page, as when StrictMode runs a cleanup once at the start', () => {
    const stage = page();
    const level = screen();
    stage.append(level);
    freeWhenLeft(asNode(level));
    vi.advanceTimersByTime(LEFT_SCREEN_WAIT_MS * 2);
    expect(level.children).toHaveLength(2);
    expect(level.parentNode).toBe(stage);
  });
});
