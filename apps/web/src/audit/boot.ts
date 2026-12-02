/**
 * TEST ONLY, branch test/ios-accessibility-audit, never for merging.
 * Imported first by main.tsx in the app build, before the game reads its saved data. It saves stars for every
 * level, so all 30 are open (level 1's first-play guide is left unseen, as a new player meets it), then starts the
 * audit director once the game is up. Graphics and sound are left to the game's own first-run choice.
 */
import { APP_SHELL } from '../appShell';
import { LEVELS } from '../levels';

if (APP_SHELL) {
  const stars: Record<string, number> = {};
  for (const l of LEVELS) if (l.level) stars[l.id] = 3;
  try {
    localStorage.setItem('riddle-games:progress:v1', JSON.stringify({ stars }));
  } catch {
    /* ignore */
  }
  // Holds the first scene back, as a slow iPhone would: every shader is "still compiling" until the director lets go
  // (window.__auditCompiled). The game's own wait for a first drawing (30 s) is untouched.
  const STATUS = 0x91b1; // COMPLETION_STATUS_KHR
  for (const GL of [WebGLRenderingContext, WebGL2RenderingContext]) {
    const getExtension: (this: WebGLRenderingContextBase, name: string) => unknown = GL.prototype.getExtension;
    GL.prototype.getExtension = function (this: any, name: string) {
      const real = getExtension.call(this, name);
      return name === 'KHR_parallel_shader_compile' ? (real ?? { COMPLETION_STATUS_KHR: STATUS }) : real;
    } as any;
    const getProgramParameter = GL.prototype.getProgramParameter;
    GL.prototype.getProgramParameter = function (this: any, program: WebGLProgram, pname: number) {
      if (pname === STATUS) return (window as any).__auditCompiled === true;
      return getProgramParameter.call(this, program, pname);
    };
  }
  setTimeout(() => {
    void import('./director').then((d) => d.runAudit());
  }, 4000);
}
