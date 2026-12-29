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
