/**
 * The name of a thing in the scene that the hint's words name but Hint draws no mark on: the flask a pour goes
 * into, the pillar a cog goes to. Or one the words are read by: the plaques that say which flask holds 5 litres.
 * The hint's words keep clear of it as they do of Hint's own marks (apps/web/src/hintNamed.ts).
 */
export const HINT_NAMED = 'hint-named';

/**
 * Says where such a thing is: a box `size` wide, high and deep round `position`, in the space of the group it is
 * put in. It draws nothing and takes no taps. Show it only while the hint that names the thing is up, and put it
 * where the thing rests, large enough for its own bob or lift: a box that holds still keeps the words still.
 */
export function HintNamed({ size, position, rotation }: { size: [number, number, number]; position?: [number, number, number]; rotation?: [number, number, number] }) {
  return <group name={HINT_NAMED} position={position} rotation={rotation} userData={{ size }} />;
}

/**
 * The name of a box round pieces that the hint's words don't name, but that a level asks them to keep off all the
 * same: the whole stack of pancakes in level 22, the board of crickets in level 29. There the pieces fill the middle
 * of the screen down to its bottom edge, where the words sit, and they lay over the bottom pancake and the front row
 * of crickets. The words keep off such a box where a place allows it, and else cover the least of it
 * (apps/web/src/hintPlace.ts, `seatSpare`). While the words are grown, a level that gives none has its board
 * measured in its place (apps/web/src/hintNamed.ts, `boardBoxes`); at the standard size it places its words as before.
 */
export const HINT_SPARE = 'hint-spare';

/**
 * Says where such pieces are: an upright drum `size[0]` across and `size[1]` high, its middle at `position`, in the
 * space of the group it is put in. It draws nothing and takes no taps. Its place on the page is taken from its round
 * top and foot, so it reaches no further out than the round thing it stands for (a box's corners would stand out
 * past it, and keep the words further from the pieces than they need be). Put one round each piece or stack of
 * pieces, large enough for their bob, and keep it still as they move: a place that holds still keeps the words still.
 * `foot`, where it is given, is how far across its foot is, where that is narrower than its top (level 22's stack,
 * whose pancakes are narrower underneath): the near rim of its foot is where it reaches lowest on the screen.
 */
export function HintSpare({ size, foot, position }: { size: [number, number]; foot?: number; position?: [number, number, number] }) {
  return <group name={HINT_SPARE} position={position} userData={{ size: [size[0], size[1], size[0]], round: true, foot }} />;
}
