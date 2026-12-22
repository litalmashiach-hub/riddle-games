import { useMemo, useState } from 'react';
import { APP_SHELL } from '../appShell';
import { PlayScreen } from '../screens/PlayScreen';
import { jugLevel, riddleRun, runLine } from './jugRiddles';

/**
 * The seed of a new run. On the website `?seed=7` fixes it, so a test (or a bug report) can replay a run;
 * the app ignores it, like the other testing switches (appShell.ts).
 */
function runSeed(): number {
  const asked = APP_SHELL ? null : new URLSearchParams(location.search).get('seed');
  if (asked != null && /^\d{1,9}$/.test(asked)) return Number(asked);
  return (Date.now() ^ Math.floor(Math.random() * 0x100000000)) >>> 0;
}

/**
 * Endless Jugs: one generated two-jug riddle after another, each in the play screen every level uses, so the
 * moves list, Larger Text, Reduce Motion, sound, music and touch response are the levels' own.
 * The run (its seed, the riddle the player is on, the stars so far) is held here, in memory. Nothing is saved:
 * leaving the mode, or the game, ends the run, and the next visit starts a new one.
 */
export function EndlessJugs({ onExit }: { onExit(): void }) {
  const run = useMemo(() => riddleRun(runSeed()), []);
  const [index, setIndex] = useState(0);
  /** The best stars of each riddle solved in this run, by its place in the run. */
  const [stars, setStars] = useState<number[]>([]);
  const level = useMemo(() => jugLevel(run.at(index), index + 1), [run, index]);
  const solved = stars.filter((n) => n > 0).length;
  const total = stars.reduce((a, b) => a + (b ?? 0), 0);
  return (
    <PlayScreen
      // A new riddle is a new screen: its rules card says the new jugs and the new amount.
      key={index}
      level={level}
      noun="Riddle"
      nextLabel="Next riddle"
      keepsNothing
      onExit={onExit}
      onNext={() => setIndex((i) => i + 1)}
      onSolved={(n) =>
        setStars((old) => {
          const now = Array.from({ length: Math.max(old.length, index + 1) }, (_, i) => old[i] ?? 0);
          now[index] = Math.max(now[index], n);
          return now;
        })
      }
      finale={(stars[index] ?? 0) > 0 ? runLine(solved, total) : undefined}
    />
  );
}
