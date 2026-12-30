import { useCursor } from '@react-three/drei';
import type { ThreeEvent } from '@react-three/fiber';
import { useState, type ReactNode } from 'react';
import { useHeldTap } from './heldTaps';
import { clickGuard, LiftPress, liftTapped, PRESS_SLOP } from './pressOnLift';
import { sceneTap, type SceneTap } from './seatTaps';

/** Lifts that a Clickable has already taken: one inside another doesn't take the same lift again. */
const taken = new WeakSet<Event>();

/**
 * Wraps a 3D object so it shows a hand cursor and a hover lift, and reports taps.
 *
 * A tap counts when the finger lifts, if it went down on this object and moved no more than a few pixels
 * (see pressOnLift.ts): iOS sends no click for a press held a little long. The click that follows on the
 * scene is then held off, however late a busy device hands it over, so it acts once; a click elsewhere on
 * the page, or one that no pointer made, is never held off. Two fingers on
 * the screen are a camera gesture and no tap, however still. A click with no lift seen here (another object
 * held the pointer) still counts, as before.
 *
 * `onClick` is told when and where the finger made the tap (seatTaps.ts): a tap held for later, or handed over
 * late by a busy phone, still carries the moment it was made.
 */
export function Clickable({
  onClick,
  disabled,
  children,
  hoverScale = 1.06,
  passThrough = false,
}: {
  onClick: (tap: SceneTap) => void;
  disabled?: boolean;
  children: ReactNode;
  hoverScale?: number;
  /**
   * For now, no tap target at all: a touch goes on to whatever is behind it, as if this were not there
   * (level 10's cog while it flies between pillars). Unlike `disabled`, a tap here is not held for later.
   */
  passThrough?: boolean;
}) {
  const [hover, setHover] = useState(false);
  const [press] = useState(() => new LiftPress());
  // A tap while it is disabled and a move is still animating is held, and taken when the move is over (heldTaps.tsx).
  const tap = useHeldTap(onClick, !!disabled);
  useCursor(hover && !disabled && !passThrough);
  return (
    <group
      scale={hover && !disabled && !passThrough ? hoverScale : 1}
      onPointerOver={(e: ThreeEvent<PointerEvent>) => {
        if (passThrough) return;
        e.stopPropagation();
        setHover(true);
      }}
      onPointerOut={() => setHover(false)}
      onPointerDown={(e: ThreeEvent<PointerEvent>) => {
        if (passThrough) return;
        press.press(e.nativeEvent);
        clickGuard().watch(press);
      }}
      onPointerUp={(e: ThreeEvent<PointerEvent>) => {
        const lift = e.nativeEvent;
        if (passThrough || taken.has(lift)) return;
        const was = press.lift(lift);
        if (was === 'none') return;
        taken.add(lift);
        // A drag that began here turned the camera: its click is no tap either.
        clickGuard().holdOffClick(lift);
        if (was !== 'tap') return;
        liftTapped();
        tap(sceneTap(lift));
      }}
      onClick={(e: ThreeEvent<MouseEvent>) => {
        if (passThrough) return;
        e.stopPropagation();
        if (e.delta <= PRESS_SLOP) tap(sceneTap(e.nativeEvent));
      }}
    >
      {children}
    </group>
  );
}
