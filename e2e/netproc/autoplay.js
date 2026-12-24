/* TEST ONLY. First script of the app's page: presses the page's own buttons by script and says on the console what a player would see.
   Lines go: page console -> Capacitor's own log -> stdout of `simctl launch --console-pty`. No network is used for it. */
(function () {
  const WHEN = 'solved'; // sim.sh changes this in the built app: 'map', 'level' (after three moves) or 'solved'
  const MODE = 'control'; // sim.sh changes this too: 'control', 'kill', 'bgkill' or 'bg'
  const T0 = Date.now();
  const say = (s) => console.log('QANP ' + ((Date.now() - T0) / 1000).toFixed(1) + 's ' + s);
  const N = (window.__chan = { post: 0, got: 0 });
  const MC = window.MessageChannel;
  window.MessageChannel = function () {
    const c = new MC(), p = c.port2.postMessage.bind(c.port2), d = Object.getOwnPropertyDescriptor(MessagePort.prototype, 'onmessage');
    c.port2.postMessage = (...a) => { N.post++; p(...a); };
    Object.defineProperty(c.port1, 'onmessage', { configurable: true, set(f) { d.set.call(c.port1, (e) => { N.got++; f(e); }); }, get() { return d.get.call(c.port1); } });
    return c;
  };
  // The simulator draws in software, and at full speed the Mac runner falls over: about 8 pictures a second instead of 60.
  const raf = window.requestAnimationFrame.bind(window), caf = window.cancelAnimationFrame.bind(window), held = new Map(); let nr = 1;
  window.requestAnimationFrame = (f) => { const id = nr++; held.set(id, [setTimeout(() => { held.set(id, [0, raf((t) => { held.delete(id); f(t); })]); }, 110), 0]); return id; };
  window.cancelAnimationFrame = (id) => { const h = held.get(id); if (h) { clearTimeout(h[0]); if (h[1]) caf(h[1]); held.delete(id); } };
  addEventListener('error', (e) => say('PAGE ERROR ' + e.message));
  document.addEventListener('visibilitychange', () => say('page is now ' + document.visibilityState));
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const btn = (t) => [...document.querySelectorAll('button')].filter((b) => !b.closest('[inert]') && getComputedStyle(b).visibility !== 'hidden').find((b) => ((b.getAttribute('aria-label') || '') + '|' + b.textContent).includes(t));
  const press = (t) => { const b = btn(t); if (!b) return say('no button ' + t); b.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, pointerId: 1, isPrimary: true })); setTimeout(() => b.click(), 80); say('pressed ' + t); };
  const seen = () => { const out = []; for (const e of document.querySelectorAll('button,h1,h2')) { if (e.closest('[inert]') || getComputedStyle(e).visibility === 'hidden') continue; let o = 1; for (let x = e; x; x = x.parentElement) o *= +getComputedStyle(x).opacity; if (o > 0.5) out.push((e.getAttribute('aria-label') || e.textContent).trim().slice(0, 24)); } return out.length ? out.slice(0, 6).join(' / ') : 'NOTHING TO SEE OR PRESS'; };
  const st = () => say('sees: ' + seen() + ' | channel sent ' + N.post + ' arrived ' + N.got);
  const until = async (what, f, s) => { const t = Date.now(); while (Date.now() - t < s * 1000) { let ok = false; try { ok = f(); } catch {} if (ok) { say('OK ' + what + ' after ' + ((Date.now() - t) / 1000).toFixed(1) + 's'); return true; } await sleep(200); } say('NEVER ' + what + ' in ' + s + 's'); st(); return false; };
  const R = () => window.__riddle && window.__riddle.getState();
  const go = async (id, n) => { const ok = await until('level ' + n + ' with its rules card', () => R().level.id === id && !!btn("Let's go!"), 60); if (!ok) return false; await until('level ' + n + ' 3D scene drawn', () => document.querySelector('[data-testid=rules-loading]').getAttribute('aria-hidden') === 'true', 60); press("Let's go!"); await until('level ' + n + ' play', () => !!btn('Rules'), 20); await sleep(1500); return true; };
  const W1 = ['wolf', null, 'sheepA', 'wolf', 'sheepB', null, 'wolf'].map((passenger) => ({ passenger }));
  (async () => {
    say('START ' + navigator.userAgent);
    await until('the map', () => /\d+ \/ 105/.test(document.body.innerText), 60);
    say('stars on the map: ' + (document.body.innerText.match(/\d+ \/ 105/) || [])[0]);
    await sleep(5000);
    if (localStorage.getItem('qanp')) { // the app was closed and opened again
      press('Level 2:'); if (await go('wolf-goat-cabbage', 2)) say('AFTER REOPENING: level 2 plays'); st(); say('SHOT reopened'); await sleep(4000); return say('END'); }
    localStorage.setItem('qanp', '1');
    const host = async () => {
      // The host ends the networking process here, or sends the app home first, or does nothing. The page can't be told when that is
      // done, so it asks a channel of its own four times a second, and goes on only once that one has stopped answering.
      const probe = new MC(); let got = 0, asked = 0, missed = 0, away = false; probe.port1.onmessage = () => { got = asked; };
      say('HOST-NOW ' + WHEN + ' at ' + new Date().toISOString());
      const t = Date.now(), open = () => document.visibilityState === 'visible';
      while (MODE === 'control' ? Date.now() - t < 9000 : MODE === 'bg' ? (!away || !open()) && Date.now() - t < 240000 : (missed < 6 || !open() || (MODE === 'bgkill' && !away)) && Date.now() - t < 120000) {
        asked++; probe.port2.postMessage(0); await sleep(250); if (!open()) { away = true; missed = 0; } else missed = got === asked ? 0 : missed + 1;
      }
      for (let i = 0; i < 12; i++) { asked++; probe.port2.postMessage(0); await sleep(250); missed = got === asked ? 0 : missed + 1; } say((missed >= 6 ? 'CHANNELS CLOSED' : 'CHANNELS STILL OPEN') + (away ? ', the app was away and is back' : ', the app was never away') + ', at ' + new Date().toISOString()); st();
    };
    if (WHEN === 'map') await host();
    press('Level 1:'); if (!(await go('wolf-two-sheep', 1))) { say('SHOT next-level'); await sleep(4000); say('RESULT STUCK: level 1 never came'); return say('END'); }
    for (let i = 0; i < W1.length; i++) { if (i === 3 && WHEN === 'level') await host(); R().play(W1[i]); await until('move ' + (i + 1), () => R().moves.length === i + 1 && (!R().busy || R().status.kind !== 'playing'), 40); }
    await until('the Solved card', () => !!btn('Next level'), 60); await sleep(3000); st();
    if (WHEN === 'solved') await host();
    press('Next level');
    if (await go('wolf-goat-cabbage', 2)) { st(); say('SHOT next-level'); await sleep(4000); say('RESULT next level opened'); return say('END'); }
    say('SHOT next-level'); await sleep(4000);
    for (const [x, y] of [[0.5, 0.5], [0.05, 0.1], [0.9, 0.9]]) { const e = document.elementFromPoint(innerWidth * x, innerHeight * y); for (const n of ['pointerdown', 'pointerup', 'click']) e.dispatchEvent(new (n === 'click' ? MouseEvent : PointerEvent)(n, { bubbles: true, clientX: innerWidth * x, clientY: innerHeight * y })); await sleep(1500); }
    say('after three taps on the page:'); st(); say('RESULT STUCK: the next level never came'); say('END');
  })();
})();
