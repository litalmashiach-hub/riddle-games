import type { ComponentType } from 'react';

/** Where a riddle currently stands. */
export type RiddleStatus =
  | { kind: 'playing' }
  | { kind: 'won' }
  | { kind: 'lost'; reason: string };

/**
 * The pure logic of one riddle. No React, no Three.js: this is what the
 * solver, the hint button and the tests use.
 *
 * S = a state snapshot (keep it plain data and treat it as immutable).
 * M = one player move (also plain data).
 */
export interface RiddleRules<S, M> {
  initialState: S;
  /**
   * The moves the player is allowed to make from this state: what the solver, the hints and the moves list choose
   * from. Of moves that are alike it may list just one, and it may leave out one that gets nowhere: see `isLegal`.
   */
  legalMoves(state: S): M[];
  /**
   * Must be there where the scene can send a move that `legalMoves` doesn't list as it is sent: a pair tapped in the
   * other order, another of three like explorers, any weighing. True if the player may make this move from this state.
   * A run left unfinished is brought back by it (allowed.ts): a move it turns down loses the whole run. It is asked
   * only about moves that `legalMoves` doesn't list. The move may come from a damaged save, so check all of it.
   */
  isLegal?(state: S, move: M): boolean;
  /** Returns the next state. Must not mutate `state`. */
  apply(state: S, move: M): S;
  /** Won, lost (with a short, player-facing reason) or still playing. */
  status(state: S): RiddleStatus;
  /** A unique string for a state, used by the solver to skip repeats. */
  key(state: S): string;
  /** Short player-facing text for a move, used by hints. e.g. "Row the wolf across". */
  describeMove(move: M, state: S): string;
  /**
   * Optional: the puzzle's state in a few plain words, for the moves list a screen reader plays from
   * (apps/web/src/movesList.ts). It is spoken after every move, so keep it to one or two short sentences:
   * "Near bank: the wolf and a sheep. Far bank: the boat and a sheep." A level that has it gets the list.
   */
  describeState?(state: S): string;
  /**
   * Optional: a move as a button's name in that list, where the hint's words (`describeMove`) would not do as
   * one, e.g. because the scene already has a button of the same name. Falls back to `describeMove`.
   */
  moveLabel?(move: M, state: S): string;
  /**
   * Optional: the whole puzzle in words, one short line per item, for a level whose state line can't hold
   * everything a player needs to plan (level 17's pond: where each flower, crystal and rock lies). The moves
   * list shows it as a list the player reads when they wish; it is not spoken after every move.
   */
  describeMap?(state: S): string[];
  /**
   * Optional: a shorter line in place of `describeState`, said when the state changed from `before` (the one the
   * player last heard) to `after` by a move, an undo or a redo: only what changed, for a level whose whole state
   * is too long to hear after every move (level 16's jars). It is never asked after a restart: the moves list
   * then says the whole line, as at the start. Return undefined to have the whole line said. A level with it should have `describeMap`, so the whole puzzle can still be read when wished.
   */
  describeChange?(before: S, after: S): string | undefined;
  /**
   * Optional: groups for the moves list's buttons, for a level with many at once (level 7's 21 flights). Each move
   * goes in the first group that `has` it; the list shows each group that has moves as a list of its own under a
   * heading of its name, in this order, so a VoiceOver player can jump by heading to the kind of move they want.
   * A move no group has goes in a last group, "Other moves".
   */
  moveGroups?: { name: string; has(move: M, state: S): boolean }[];
}

/** What the engine hands to a level's 3D scene. */
export interface SceneProps<S, M> {
  state: S;
  /** The state before the last move (null at the start). Handy for animations. */
  previous: S | null;
  lastMove: M | null;
  status: RiddleStatus;
  /** Make a move. Ignored while `busy` or when the game is over. */
  play(move: M): void;
  /** True while the last move is still animating. */
  busy: boolean;
  /** A move the hint button suggested, so the scene can highlight it. */
  hint: M | null;
  /** Counts up each time the level is restarted, so scenes can reset local UI state. */
  resetCount: number;
  /**
   * Number of moves made so far. When it goes up, animate the new move.
   * When it goes down (undo) or resets, snap or quickly move back.
   */
  moveCount: number;
  /**
   * When the last move, Undo, Redo or Restart was made (`performance.now()`), read by the session as it changed:
   * the moment the lock for a move (`busy`) starts. An animation of that change that counts from here ends when the
   * lock does, however late the scene draws the change: a move started from a held tap or a timer is drawn a task
   * later than one started by a touch, and a slow frame or task in between would otherwise make it start that much
   * later. See useChangedAt in @riddle/fx. Left out by a preview or test that has no session.
   */
  movedAt?: number;
  /**
   * Tell the shell what the player has picked but not yet played (an animal put in the boat), or null when
   * nothing is. Optional: only a level with a first-play `guide` needs it, to move the guide on a step.
   */
  onPick?(id: string | null): void;
}

/** What a first-play guide shows: a calm ring over one thing in the scene, and a few words. */
export interface GuideStep {
  /** The point to ring, in scene coordinates. */
  at: [number, number, number];
  /** Rough size of the thing, in scene units: the ring's radius. */
  radius: number;
  /** A few words, e.g. "Tap the wolf". */
  say: string;
  /**
   * What VoiceOver says in place of `say`, where `say` asks for a touch that a VoiceOver player makes another way:
   * "Take the wolf across", the moves list's button, for "Tap the wolf". Left out, VoiceOver reads `say`.
   */
  spoken?: string;
}

/**
 * A light first-play guide: on the level's very first play, the shell rings the next thing to tap and says it in
 * a few words. It is a screen overlay that takes no taps (bar its Skip button). It follows what the player does:
 * the level says what to show for the position on screen and what the player has picked, and the guide stays
 * with the player, through a loss and an Undo or a Restart, until they have made the move it teaches. Skip, that
 * move, or leaving the level ends it, and it never shows again on that device.
 */
export interface FirstPlayGuide<S = any, M = any> {
  /**
   * What to show at `state`, with `picked` put in the boat or held (see `SceneProps.onPick`), or null for nothing
   * here. The shell asks only while no move is animating and no card is up.
   */
  stepFor(state: S, picked: string | null): GuideStep | null;
  /** True for the move the guide teaches, played from `before`: once it is made, the guide is done. */
  learned(move: M, before: S): boolean;
}

/** True once one of the moves made so far is the one the guide teaches (`history[i]` is the position before `moves[i]`). */
export function guideLearned<S, M>(guide: FirstPlayGuide<S, M>, moves: readonly M[], history: readonly S[]): boolean {
  return moves.some((m, i) => history[i] !== undefined && guide.learned(m, history[i]));
}

export type WorldId = 'meadow' | 'temple' | 'sky' | 'citadel' | 'lagoon' | 'hollow';

/**
 * Everything the game shell needs to show one level.
 * Each `levels/NN-name` package default-exports one of these.
 */
/** The words a level puts before a place's number or letter ("row 3", "pad 5"): see RiddleLevel.drawnLabels. */
export const PLACE_WORDS = ['row', 'column', 'pad', 'jar', 'place', 'burrow', 'stump', 'coin', 'tile', 'lantern'] as const;
export type PlaceWord = (typeof PLACE_WORDS)[number];

export interface RiddleLevel<S = any, M = any> {
  /** Kebab-case id, e.g. "wolf-two-sheep". */
  id: string;
  /** 1-based order in the game. */
  number: number;
  title: string;
  world: WorldId;
  /**
   * Where the level is played, when its scene is another world's (level 30 plays level 4's temple in the
   * lagoon's night): the rules card and the top bar name this place in place of the world's own name. The map
   * still lists the level under its world.
   */
  placeName?: string;
  /** One-line pitch shown on the level card. */
  tagline: string;
  /** Rules shown before and during play, one short sentence each. */
  instructions: string[];
  /** How to play (controls), one short sentence each. */
  controls: string[];
  /**
   * How to play by keys, one short sentence each. The rules card shows these after `controls`, and only where a
   * keyboard is likely (a fine pointer, or a key already pressed): on an iPhone they would speak of keys the player
   * doesn't have. Keep every word about keys here, never in `controls` (apps/web/src/keyboard.test.ts checks).
   */
  keyControls?: string[];
  rules: RiddleRules<S, M>;
  /** Optimal number of moves; the 3-star target. */
  bestMoves: number;
  /** Label for a move in the HUD, e.g. "crossings", "pours". */
  moveNoun: string;
  /**
   * The rules card's line on how to earn three stars, when "Solve it in {bestMoves} {moveNoun}, with no hint, for three stars."
   * would point at the wrong goal (in level 5 every win takes the same number of crossings).
   */
  starLine?: string;
  /** How long a move animates, in ms. Input is locked for this long, unless `moveMsFor` says otherwise. */
  moveDurationMs: number;
  /**
   * Where moves take different times: how long this move animates, in ms, from the position before it to the one
   * after. Input is locked for this long, so a short move gives the scene back as soon as it is over (level 5: Pip's
   * 1-minute crossing is over 1.5 s before Grandpa Mo's). Kept to at most `moveDurationMs`, which stays the longest
   * any move takes. Left out, every move takes `moveDurationMs`.
   */
  moveMsFor?: (move: M, before: S, after: S) => number;
  /** Extra delay before the win/lose screen, so a fail animation can play. */
  endDelayMs?: number;
  /** Starting camera. The player can orbit a little around `target`. */
  /**
   * `fitAspect`: the narrowest screen shape (width / height) that still shows the whole scene at this framing.
   * On narrower screens, like phones held upright, the shell pulls the camera back to keep that width. Default 1.7.
   * `maxPolar`: how low the camera may go, as its angle from straight overhead (radians). Default 1.25, about 19 degrees
   * down onto the target. A level that is meant to be seen nearly from the side sets it at or above its own camera's angle.
   * `tallPull`: how much further back the camera stands on a wide screen taller than a phone held sideways (an
   * iPad held sideways, a desktop window), where the move counter sits at the top middle and not beside the home
   * button. Default 1. For a scene that reaches the top middle of the picture, like level 22's stack.
   */
  camera?: { position: [number, number, number]; target: [number, number, number]; fov?: number; fitAspect?: number; maxPolar?: number; tallPull?: number };
  /**
   * On a loss that one Undo can't save (no win from the position before the last move), the loss card makes
   * Restart its main button. Opt-in, as it asks the solver once per loss. Every level where that can happen
   * must ask for it: packages/engine/src/levels.test.ts finds them.
   */
  restartWhenStuck?: boolean;
  /**
   * The names the scene paints on the board for its places, by the word that goes before them in the level's
   * words: `{ row: ['1', …], column: ['1', …] }` for a grid with numbered edges, `{ burrow: ['1', …, '15'] }`.
   * Every hint, moves-list line, rules card and loss line that names a place by number or letter ("row 5",
   * "burrow 4", "D1") must use one of these, so the words name what the player can see
   * (apps/web/src/placeNames.test.ts). The scene draws them from this same list (PlaceLabels in @riddle/props).
   * A level whose places are things with names of their own (the left pillar, the lantern islet) needs none.
   */
  drawnLabels?: Partial<Record<PlaceWord, readonly string[]>>;
  /** A first-play guide, shown on the level's very first play only. Level 1 has one. */
  guide?: FirstPlayGuide<S, M>;
  /** The 3D scene. Rendered in the play screen's SceneCanvas: a root of its own on the sitting's one kept canvas. */
  Scene: ComponentType<SceneProps<S, M>>;
}
