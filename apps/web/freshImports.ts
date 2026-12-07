import type { OutputChunk, Plugin } from 'vite';

/**
 * A level's file that failed once is asked for under a new address the next time (docs/level-loading.md, "A
 * level that can't be fetched").
 *
 * Why: Safari's engine (WebKit, so every browser on iPhone and the iPhone and iPad app) keeps a module script that
 * failed to load for the life of the page. Asking again for the same address gives the same failure at once,
 * without even reading the file, so "Try again" and the map's card could never open that level again, even
 * once the file can be read; only a new page could. Chromium asks again, which is why its tests never saw it.
 *
 * How: in the built game, each `import("./level-…js")` (and Endless Jugs' own) becomes a call to a small helper
 * that imports the same file by its full address. The first try is the very address that the bundler gave it,
 * so nothing changes while all goes well: one file, one copy, as before. Once a try has failed, the next one
 * asks for `…js?retry=1`, then `?retry=2`, and so on: a new address, which the engine has never seen and so
 * really fetches. It is still the game's own file, from beside the asking file: the app's bundle ignores the
 * query, as do static hosts, and the website's offline worker finds the file in its cache whatever the query.
 *
 * Only a level's own file and Endless Jugs' get this. The play screen's file, and the pieces that several levels
 * share, are never asked for twice under two addresses, since two copies of them would be two games in one page;
 * if one of those failed once, a fresh page is the way (freshPage.ts).
 *
 * Build only: the dev server asks again by itself.
 */
export function freshLevelImports(): Plugin {
  return {
    name: 'riddle-fresh-level-imports',
    apply: 'build',
    // The helper is put in after the files are named, so it goes into the names here: a file that holds it is
    // never named like one from before it, which a browser may still keep.
    augmentChunkHash: (chunk) => (chunk.dynamicImports.length > 0 ? HELPER_CODE : undefined),
    generateBundle: {
      // After Vite's own pass, which reads these imports to know what to fetch ahead with each level.
      order: 'post',
      handler(_options, bundle) {
        const targets = new Set(
          Object.values(bundle)
            .filter((f): f is OutputChunk => f.type === 'chunk' && f.isDynamicEntry && TARGET.test(f.fileName))
            .map((f) => f.fileName),
        );
        let made = 0;
        for (const chunk of Object.values(bundle)) {
          if (chunk.type !== 'chunk') continue;
          const wanted = chunk.dynamicImports.filter((d) => targets.has(d));
          if (wanted.length === 0) continue;
          if (dirOf(chunk.fileName) !== 'assets') this.error(`${chunk.fileName}: expected beside the levels' files, in assets/`);
          if (chunk.code.includes(HELPER)) this.error(`${chunk.fileName} already names ${HELPER}`);
          let code = chunk.code;
          for (const file of wanted) {
            const spec = `./${file.slice('assets/'.length)}`;
            const re = new RegExp(`\\bimport\\((["'\`])${spec.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\1\\)`, 'g');
            const before = code;
            code = code.replace(re, `${HELPER}("${spec}")`);
            // A bundler that writes its imports otherwise must fail the build, never quietly drop the fix.
            if (code === before) this.error(`${chunk.fileName}: no import("${spec}") found to make fresh on a new try`);
            made++;
          }
          chunk.code = HELPER_CODE + code;
        }
        if (made === 0) this.error('no level is imported on demand: freshLevelImports has nothing to do');
      },
    },
  };
}

/** The files that are asked for afresh: a level's own, and Endless Jugs'. */
const TARGET = /^assets\/(level-\d\d-[\w-]+|EndlessJugs-[\w-]+)\.js$/;
const HELPER = '__riddleFresh';
/**
 * The helper, at the top of the asking file. `s` is the bundler's path beside this file; `u` its full address,
 * the same one that the bundler's own `import(s)` would load; the count of failed tries is kept on the helper,
 * by address. Written short by hand: it is put in after the code was made small.
 */
const HELPER_CODE = `const ${HELPER}=(s,u=new URL(s,import.meta.url).href,n=${HELPER}[u]|0)=>import(n?u+"?retry="+n:u).catch(e=>{${HELPER}[u]=n+1;throw e});\n`;

const dirOf = (file: string) => file.slice(0, file.lastIndexOf('/'));
