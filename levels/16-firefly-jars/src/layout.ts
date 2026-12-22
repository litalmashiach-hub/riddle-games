import type { Vec3 } from '@riddle/fx';
import type { PlaceLabel } from '@riddle/props';
import { CAPACITY, type Color } from './rules';

export const MOVE_MS = 1000;
export const LOSE_MS = 3600;

export const JAR_COUNT = 6;
export const JAR_R = 0.5;
/** Height of one firefly "floor" inside a jar. */
export const SLOT_H = 0.44;
export const JAR_BASE_Y = 0.55; // raft deck height
export const JAR_H = SLOT_H * CAPACITY + 0.32;
export const JAR_TOP = JAR_BASE_Y + JAR_H;
/** Height a picked-up firefly hovers at, and the flight cruise height. */
export const HOVER_Y = JAR_TOP + 0.55;

/** Jars stand in a gentle smile-shaped arc on the raft, facing the camera. */
export const jarRow = (count: number): Vec3[] =>
  Array.from({ length: count }, (_, i) => {
    // A longer row closes up, so its end jars stand where the six-jar row's do.
    const t = (i - (count - 1) / 2) * (count > JAR_COUNT ? (JAR_COUNT - 1) / (count - 1) : 1); // -2.5..2.5
    return [t * 1.36, JAR_BASE_Y, -Math.abs(t) * Math.abs(t) * 0.09 + 0.25] as Vec3;
  });
export const JAR_POS: Vec3[] = jarRow(JAR_COUNT);

/**
 * The jars' numbers, 1 at the left, as the moves list names them for VoiceOver ("Move the pink heart from jar 2 onto
 * jar 1"): each on the deck just in front of its jar, leaning back toward the camera so it reads from this low
 * view. Drawn by the scene (PlaceLabels).
 */
export const jarLabels = (row: Vec3[]): PlaceLabel[] => row.map(([x, y, z], i) => ({ text: String(i + 1), position: [x, y + 0.08, z + 1.0] }));
/** The labels lean back this far from standing upright, toward the camera that looks down at about 19 degrees. */
export const JAR_LABEL_TILT: [number, number, number] = [-1.1, 0, 0];
/** After the jars' glass (2) and their glow (1): the numbers stand in front of the jars, so nothing of a jar is drawn over one. */
export const JAR_LABEL_RENDER_ORDER = 3;

export const slotPos = (jar: number, slot: number, row: Vec3[] = JAR_POS): Vec3 => {
  const [x, , z] = row[jar];
  return [x, JAR_BASE_Y + 0.08 + SLOT_H * (slot + 0.5), z];
};

export const hoverPos = (jar: number, row: Vec3[] = JAR_POS): Vec3 => {
  const [x, , z] = row[jar];
  return [x, HOVER_Y, z];
};

/** Glow colours (linear, brighter than 1 so bloom picks them up) and matching UI colours. */
export const GLOW: Record<Color, string> = {
  gold: '#ffc53d',
  pink: '#ff5fa8',
  mint: '#4dff9a',
  sky: '#46c8ff',
  violet: '#b07cff',
};
export const EMOJI: Record<Color, string> = { gold: '💛', pink: '💗', mint: '💚', sky: '💙', violet: '💜' };
