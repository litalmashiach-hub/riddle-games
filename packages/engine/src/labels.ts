/** The names a board paints for `n` places in a line, counted from 1: ['1', '2', …]. See RiddleLevel.drawnLabels. */
export const countTo = (n: number): string[] => Array.from({ length: n }, (_, i) => String(i + 1));

/** The letters a board paints for `n` columns, from the left: ['A', 'B', …]. */
export const lettersTo = (n: number): string[] => Array.from({ length: n }, (_, i) => String.fromCharCode(65 + i));
