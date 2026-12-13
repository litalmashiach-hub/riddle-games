import type { RiddleRules, RiddleStatus } from '@riddle/engine';
import { useEffect, useRef } from 'react';
import { moveChoices, moveGroups, spokenState, type MoveChoice } from '../movesList';

interface Props {
  rules: RiddleRules<any, any>;
  state: unknown;
  status: RiddleStatus;
  moveCount: number;
  resetCount: number;
  moveNoun: string;
  /** False while a card (rules, win, loss) is up: the card has the buttons then. The live region stays. */
  open: boolean;
  /** True while the last move still plays out, or the scene isn't drawn yet: a press then does nothing, as a tap would. */
  busy: boolean;
  play(move: unknown): void;
}

/**
 * The moves you can make now, as real buttons, and a live region that says the puzzle's state after each move
 * (movesList.ts). It is kept for VoiceOver alone: the panel and each of its parts are `sr-only`, a 1 by 1 box each, so a touch player sees no change and no button lies under a finger. A keyboard user who
 * tabs into it sees it, as a small panel, so the focus never goes where nobody can see it.
 *
 * The panel is never taller than the screen below the top bar: a long list (level 7 has up to 21 moves) scrolls
 * inside it. Left to grow, it ran past the bottom of an iPhone held sideways, and the focus on a button down there
 * scrolled the whole play screen up instead (it clips what overflows, and such a box still scrolls to the focus).
 * The top bar went off the screen, and the first touch on Undo was lost: the touch takes the focus out of the list,
 * the panel folds away, the screen falls back, and the finger's lift lands where the button no longer is.
 */
export function MovesList({ rules, state, status, moveCount, resetCount, moveNoun, open, busy, play }: Props) {
  const choices = status.kind === 'playing' ? moveChoices(rules, state) : [];
  const map = status.kind === 'playing' ? rules.describeMap?.(state) : undefined;
  // The line is worked out once for each state, against the state the player heard before it, so that a level that
  // says only what changed (describeChange) says it once, and the line holds until the next move, undo or redo.
  // A restart is a fresh start: it has no state before it, so the whole line is said again, as at the start.
  const heard = useRef<{ rules: RiddleRules<any, any>; state: unknown; status: RiddleStatus['kind']; resetCount: number; line: string } | null>(null);
  const last = heard.current;
  if (!last || last.rules !== rules || last.state !== state || last.status !== status.kind || last.resetCount !== resetCount) {
    const before = last && last.rules === rules && last.resetCount === resetCount ? last.state : undefined;
    heard.current = { rules, state, status: status.kind, resetCount, line: spokenState(rules, state, status, moveCount, moveNoun, before) };
  }
  const line = heard.current!.line;
  const list = useRef<HTMLUListElement>(null);
  // A press changes the list. If the pressed button is gone, the focus (and VoiceOver) goes on from the first one,
  // not from the top of the page.
  const pressed = useRef(false);
  useEffect(() => {
    if (!pressed.current) return;
    pressed.current = false;
    const ul = list.current;
    if (ul && !ul.contains(document.activeElement)) ul.querySelector('button')?.focus({ preventScroll: true });
  }, [moveCount, resetCount]);

  const button = (c: MoveChoice<unknown>) => (
    <button
      type="button"
      aria-disabled={busy || undefined}
      className="sr-only text-sm font-semibold group-focus-within:not-sr-only group-focus-within:rounded-xl group-focus-within:bg-white/15 group-focus-within:px-3 group-focus-within:py-2 aria-disabled:opacity-60 contrast-more:aria-disabled:opacity-85"
      onClick={() => {
        if (busy) return;
        pressed.current = true;
        play(c.move);
      }}
    >
      {c.label}
    </button>
  );

  return (
    <section
      aria-label="Moves"
      data-testid="moves-list"
      className="group sr-only left-0 top-0 focus-within:not-sr-only focus-within:!absolute focus-within:left-1/2 focus-within:top-[calc(env(safe-area-inset-top)+4rem)] focus-within:z-30 focus-within:max-h-[calc(100%-env(safe-area-inset-top)-4rem-max(0.5rem,env(safe-area-inset-bottom)))] focus-within:-translate-x-1/2 focus-within:overflow-y-auto focus-within:overscroll-contain focus-within:rounded-2xl focus-within:bg-slate-900/90 focus-within:p-3 focus-within:text-white focus-within:shadow-xl"
    >
      <p role="status" aria-live="polite" data-testid="moves-state" className="sr-only max-w-sm text-sm group-focus-within:not-sr-only">
        {line}
      </p>
      {/* The whole puzzle in words, where a level has it (level 17's pond): read when the player wishes, not after each
          move. It stays sr-only even when a keyboard user tabs into the panel: a sighted player sees the scene, and
          nine long lines would cover it on a phone. */}
      {open && choices.length > 0 && map && (
        <ul aria-label="Map" data-testid="moves-map" className="sr-only">
          {map.map((row, i) => (
            <li key={i} className="sr-only">
              {row}
            </li>
          ))}
        </ul>
      )}
      {open && choices.length > 0 && (
        <ul ref={list} aria-label="Moves you can make" className="group-focus-within:mt-2 group-focus-within:flex group-focus-within:flex-wrap group-focus-within:gap-2">
          {choices[0].group === undefined
            ? choices.map((c, i) => (
                // Keyed by place, so the button that was pressed stays where it is (and keeps the focus) with its new words.
                <li key={i}>{button(c)}</li>
              ))
            : // A level that groups its moves (level 7's flights): each group a list of its own under a heading, which
              // VoiceOver's rotor can jump to. The headings stay sr-only for a keyboard user, who sees the buttons.
              moveGroups(choices).map((g, gi) => (
                <li key={gi} className="group-focus-within:w-full">
                  <h3 className="sr-only">{g.name}</h3>
                  <ul className="group-focus-within:flex group-focus-within:flex-wrap group-focus-within:gap-2">
                    {g.choices.map((c, i) => (
                      <li key={i}>{button(c)}</li>
                    ))}
                  </ul>
                </li>
              ))}
        </ul>
      )}
    </section>
  );
}
