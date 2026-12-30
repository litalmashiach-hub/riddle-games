import type { OutputBundle, OutputChunk, Plugin } from 'vite';

/**
 * The game's first script stays the map's (docs/level-loading.md). A build whose first script needs the 3D library,
 * a level, the play screen or the endless mode fails, and names the modules that got in.
 *
 * "Needs" is what the page must fetch before the game runs: the first script and the files it imports outright,
 * as e2e/tests/level-loading.spec.ts reads them from the built files. That test checks these by the files' names,
 * and holds the first script under 650 kB, but it runs only with the play-through suites. This check reads the
 * modules in the files, so it also sees the 3D library folded into the first script, as it was; and it runs with
 * every build, so also in the repository's checks on every pull request.
 *
 * How it goes wrong without a sound: a module of a shared package that the map imports from (such as @riddle/fx)
 * runs a call at its top level, which the bundler can't prove free of side effects, so it keeps that module, and
 * all it imports, in the first script. A top-level `memo(...)` in WorldStage.tsx did that, and the whole 3D
 * library (about 0.95 MB) came along.
 */
export function firstScriptChecks(): Plugin {
  return {
    name: 'riddle-first-script',
    apply: 'build',
    generateBundle: {
      // After freshImports.ts has put its helper in, so that the size given is the file's.
      order: 'post',
      handler(_options, bundle) {
        const start = startFiles(bundle);
        const got = start.flatMap((file) => Object.keys(file.modules).filter((id) => file.modules[id].renderedLength > 0));
        const wrong = got.filter((id) => THREE_D.test(id) || ON_DEMAND.test(id));
        if (wrong.length > 0) {
          this.error(
            `The first script needs ${wrong.length} module(s) that the map must not wait for (the 3D library, a level, the play screen or the endless mode), among them:\n` +
              `${list(wrong.slice(0, 6))}\n` +
              'A module that the map imports keeps them, often by a call at its top level that the bundler must assume has side effects. ' +
              'Mark a pure call `/* @__PURE__ */`, or import that module only from the play screen. See docs/level-loading.md.',
          );
        }
        const bytes = start.reduce((n, file) => n + Buffer.byteLength(file.code), 0);
        this.info(`first script: ${start.length} file(s), ${bytes.toLocaleString('en')} bytes, without the 3D library, the levels and the play screen`);
      },
    },
  };
}

/** Three.js, its React binding and its effects. */
const THREE_D = /\/node_modules\/(three|@react-three\/[^/]+|postprocessing)\//;

/**
 * What the game loads with `import()` when it is wanted: any level's code, the play screen, the endless mode. Not
 * every `import()`: a small one may rightly be folded into the first script (the age check, when it is on).
 */
const ON_DEMAND = /\/levels\/\d\d-[\w-]+\/src\/|\/apps\/web\/src\/(screens\/PlayScreen|endless\/EndlessJugs)\.tsx$/;

/** Module ids as a list, from the package or from the repository's top. */
const list = (ids: string[]) => ids.map((id) => `  - ${id.replace(/^.*\/node_modules\//, '').replace(/^.*?\/((?:apps|packages|levels)\/)/, '$1')}`).join('\n');

/** The page's one script and every file it imports outright: all that runs before the map. */
function startFiles(bundle: OutputBundle): OutputChunk[] {
  const chunks = new Map(Object.values(bundle).flatMap((f) => (f.type === 'chunk' ? [[f.fileName, f] as const] : [])));
  const seen = new Set<string>();
  const todo = [...chunks.values()].filter((c) => c.isEntry).map((c) => c.fileName);
  while (todo.length) {
    const name = todo.pop()!;
    if (seen.has(name) || !chunks.has(name)) continue;
    seen.add(name);
    todo.push(...chunks.get(name)!.imports);
  }
  return [...seen].map((name) => chunks.get(name)!);
}
