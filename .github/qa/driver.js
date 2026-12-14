// TEST ONLY (task 8Z2ug, from SkFQX's driver). In-page driver for the language and region test. Evaluated as one expression in the game's page; defines window.__qa.
// Plays the way a VoiceOver player does: real buttons of the game (moves list, cards, switches), clicked.
// No game internals are reached into.
(() => {
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const nameOf = (el) => (el.getAttribute('aria-label') || el.textContent || '').trim();
  const all = (sel, root = document) => [...root.querySelectorAll(sel)];
  async function waitFor(fn, what, ms = 60000) {
    const end = Date.now() + ms;
    for (;;) {
      let v;
      try { v = fn(); } catch { v = null; }
      if (v) return v;
      if (Date.now() > end) throw new Error('timed out waiting for ' + what);
      await sleep(150);
    }
  }
  const button = (name, root = document) => all('button,[role="switch"],[role="button"]', root).find((b) => nameOf(b) === name);
  const enabled = (b) => b && b.getAttribute('aria-disabled') !== 'true' && !b.disabled;
  async function press(name, root, ms) {
    const b = await waitFor(() => { const x = button(name, typeof root === 'function' ? root() : root || document); return enabled(x) && x; }, 'button ' + name, ms);
    b.click();
    await sleep(250);
    return b;
  }
  const movesList = () => document.querySelector('[aria-label="Moves you can make"]');
  const read = () => ({
    progress: localStorage.getItem('riddle-games:progress:v1'),
    settings: localStorage.getItem('riddle-games:settings:v1'),
    level: localStorage.getItem('riddle-games:level:v1'),
  });
  const imgs = () => all('[role="img"]').map((e) => e.getAttribute('aria-label')).filter(Boolean);
  const headings = () => all('h1,h2,h3,[role="heading"]').map((e) => e.textContent.trim()).filter(Boolean);
  const switches = () => Object.fromEntries(all('[role="switch"]').map((e) => [nameOf(e), e.getAttribute('aria-checked')]));
  const pressed = () => Object.fromEntries(all('button[aria-pressed]').map((e) => [nameOf(e), e.getAttribute('aria-pressed')]));
  const look = () => ({ hash: location.hash, headings: headings(), imgs: imgs().slice(0, 60), switches: switches(), pressed: pressed(), moves: movesList() ? all('button', movesList()).map(nameOf) : null, buttons: all('button').map(nameOf).filter(Boolean).slice(0, 40) });
  const go = async (hash) => { location.hash = hash; await sleep(800); };

  async function openLevel(id) {
    await go('#/level/' + id);
    await press("Let's go!", document, 90000);
    await waitFor(() => movesList() && all('button', movesList()).length > 0, 'moves list of ' + id, 60000);
  }
  async function move(name) {
    await press(name, movesList, 60000);
  }

  window.__qa = {
    read, look,
    // Settings a player would change: music off, HD graphics off (About and settings), sound off (map's top bar).
    async settings() {
      await go('#/');
      await press('About and settings');
      await waitFor(() => button('Music'), 'Music switch');
      if (button('Music').getAttribute('aria-checked') === 'true') await press('Music');
      if (button('HD graphics') && button('HD graphics').getAttribute('aria-checked') === 'true') await press('HD graphics');
      await go('#/');
      await waitFor(() => button('Sound'), 'Sound button');
      if (button('Sound').getAttribute('aria-pressed') === 'true') await press('Sound');
      await sleep(500);
      return { look: look(), stored: read() };
    },
    // Level 1 won in 7 crossings (3 stars), with the moves list.
    async winLevel1() {
      await openLevel('wolf-two-sheep');
      for (const name of ['Take the wolf across', 'Cross back alone', 'Take a sheep across', 'Bring the wolf back', 'Take a sheep across', 'Cross back alone', 'Take the wolf across']) await move(name);
      await waitFor(() => headings().includes('🎉Solved!') || headings().some((h) => h.endsWith('Solved!')), 'Solved card', 60000);
      await sleep(1000);
      return { look: look(), stored: read() };
    },
    // Level 2 started and left half done: two crossings, then the app is closed in the level.
    async halfLevel2() {
      await openLevel('wolf-goat-cabbage');
      const first = look().moves;
      await move('Take the goat across');
      await move('Cross back alone');
      await sleep(1500);
      return { first, look: look(), stored: read() };
    },
    // What the page sees of the device's language, region, calendar, digits and time zone.
    async locale() {
      return {
        language: navigator.language, languages: [...(navigator.languages || [])],
        intl: Intl.DateTimeFormat().resolvedOptions(), numberFmt: Intl.NumberFormat().resolvedOptions(),
        number: (1234567.5).toLocaleString(), date: new Date(Date.UTC(2026, 11, 14, 12)).toLocaleDateString(),
        offsetMinutes: new Date().getTimezoneOffset(), now: String(new Date()),
        dir: getComputedStyle(document.documentElement).direction, lang: document.documentElement.lang,
        bodyDir: getComputedStyle(document.body).direction, viewport: [innerWidth, innerHeight],
        foreignDigits: /[\u0660-\u0669\u06F0-\u06F9\u0966-\u096F\u0E50-\u0E59]/.test(document.body.innerText + JSON.stringify(read())),
      };
    },
    // Every button of the map inside the window, and none hidden off screen.
    async mapFits() {
      await go('#/'); await sleep(1500);
      const off = all('button').filter((b) => { const r = b.getBoundingClientRect(); return r.width > 0 && (r.right > innerWidth + 1 || r.left < -1 || r.bottom > innerHeight + 1 || r.top < -1); }).map(nameOf);
      return { off: off.slice(0, 40), count: all('button').length, look: look() };
    },
    async toMap() { await go('#/'); await sleep(1500); return look(); },
    async toAbout() { await go('#/'); await press('About and settings'); await sleep(800); return look(); },
    // Fast-close steps: the click is the last thing; the step returns at once so the shell can end the app
    // within a second. They report the click's wall-clock time and what localStorage held right after it.
    async fastMove() {
      await press("Let's go!", document, 3000).catch(() => {});
      const b = await waitFor(() => { const x = button('Take the wolf across', movesList() || document); return enabled(x) && x; }, 'button Take the wolf across', 30000);
      const before = read().level;
      b.click();
      const clickedAt = Date.now();
      return { clickedAt, before, afterClick: read().level };
    },
    // Sound and HD graphics off, slowly; then level 1 won elsewhere. Music is left on for fastMusicOff.
    async settingsButMusic() {
      await go('#/');
      await press('About and settings');
      await waitFor(() => button('HD graphics'), 'HD graphics switch');
      if (button('HD graphics').getAttribute('aria-checked') === 'true') await press('HD graphics');
      await go('#/');
      await waitFor(() => button('Sound'), 'Sound button');
      if (button('Sound').getAttribute('aria-pressed') === 'true') await press('Sound');
      await sleep(500);
      return { look: look(), stored: read() };
    },
    async openAbout() { await go('#/'); await press('About and settings'); await waitFor(() => button('Music'), 'Music switch'); await sleep(1500); return { switches: switches(), stored: read() }; },
    async fastMusicOff() {
      const m = await waitFor(() => button('Music'), 'Music switch');
      const before = read().settings, was = m.getAttribute('aria-checked');
      m.click();
      const clickedAt = Date.now();
      return { clickedAt, was, before, afterClick: read().settings };
    },
    async oneMoreMove() { await press("Let's go!", document, 5000).catch(() => {}); await move('Take the wolf across'); await sleep(1500); return { look: look(), stored: read() }; },
  };
  return 'driver ready';
})()
