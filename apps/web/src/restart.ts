/**
 * What Restart does (PlayScreen's bottom bar, and the R key).
 *
 * With a move made, or one undone that Redo could bring back, it starts the level over, and shows it from its
 * starting view. Before the first move there is nothing of the level to start over, but the view may still be
 * turned: in levels 18 and 27 a drag that misses a log turns the whole pond, and a newcomer's first drags often do.
 * Restart then only puts the starting view back. A picked log, a shown hint and the hints counted for the stars
 * stay as they are. With neither a move nor a turned view, Restart has nothing to do and is greyed out.
 */
export type RestartDoes = 'level' | 'view' | null;

export function restartDoes(moveCount: number, redoCount: number, viewTurned: boolean): RestartDoes {
  if (moveCount > 0 || redoCount > 0) return 'level';
  return viewTurned ? 'view' : null;
}
