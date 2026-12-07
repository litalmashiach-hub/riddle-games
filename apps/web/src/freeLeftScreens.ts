/**
 * A screen the player has left is taken apart once it is out of the page, so that whatever still holds one of its
 * elements keeps that element alone, not the whole screen.
 *
 * Safari on iPhone kept nearly every map screen the player had left: about 3,000 divs after ten levels in the
 * simulator, and a memory warning gave none back. The app's web view, on the same engine, freed them. The holder
 * is Safari's own: after each change of address (the game moves by `#/…`), Safari checks whether the page could
 * be shown in Reader, and the script that checks keeps every element it measured in a list that it never empties.
 * Apple's leaks tool traced kept divs back to Safari's Reader check, and the page's heap snapshot showed that
 * list holding about 1,100 of the left screens' elements. WebKit keeps a node that a script holds together with
 * its whole tree, so one measured card kept its whole map, with its blobs, pictures and words.
 *
 * The game can't reach Safari's list, but it can make what the list holds small: every node of a left screen is
 * taken out of its parent, so each one stands alone, and what nothing holds goes. Nothing is changed on screen:
 * React and motion are done with a screen when they take it out, and the screen is only taken apart a moment
 * later, when its last effects have run.
 */

/** How long a screen that left the page waits before it is taken apart. What runs as it goes has finished by then. */
export const LEFT_SCREEN_WAIT_MS = 2000;

/** Takes a tree apart: every node in it leaves its parent, from the top down. */
export function takeApart(top: Node) {
  const stack: Node[] = [top];
  for (let node = stack.pop(); node; node = stack.pop()) {
    for (let child = node.firstChild; child; child = child.nextSibling) stack.push(child);
    while (node.lastChild) node.removeChild(node.lastChild);
  }
}

/**
 * Takes a screen apart once it has left the page: called by each screen as it leaves (`Screen` in App.tsx), so
 * it holds wherever the screens sit in the page. It used to watch the page's root for screens leaving it, and the
 * layer that the screens were later put in, one level down, hid every one of them from it. If the screen is back
 * in the page by then, or put anywhere else, it is still in use and is left whole.
 */
export function freeWhenLeft(screen: Node, waitMs = LEFT_SCREEN_WAIT_MS) {
  setTimeout(() => {
    if (!screen.isConnected && !screen.parentNode) takeApart(screen);
  }, waitMs);
}
