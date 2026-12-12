import { Html } from '@react-three/drei';
import { useFrame, useThree } from '@react-three/fiber';
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import * as THREE from 'three';
import { reducedMotion } from './reducedMotion';
import { finishGlide, glideBack, heldView, holdView, isZooming, zoomEnded, zoomStarted } from './focusView';
import { useTextGrowth } from './textGrow';

/*
 * Cartoon "fail scene" kit. Kid-friendly slapstick, never scary:
 * a fight cloud with limbs and stars poking out, comic words, dizzy stars,
 * a screen shake and a dramatic camera zoom. Mix them in a level's lose moment.
 *
 * With Reduce Motion on: the cloud stands still (no spin, jitter or boiling, every limb out), the stars
 * stop circling (the scene's clock is held), the shake and the zoom do nothing, and a comic word pops in
 * without its endless wobble (index.css).
 */

type V3 = [number, number, number];

let starGeo: THREE.ExtrudeGeometry | null = null;
/** A chunky 5-point star, shared. */
export function starGeometry() {
  if (starGeo) return starGeo;
  const s = new THREE.Shape();
  for (let i = 0; i < 10; i++) {
    const r = i % 2 === 0 ? 1 : 0.45;
    const a = (i / 10) * Math.PI * 2 + Math.PI / 2;
    const x = Math.cos(a) * r, y = Math.sin(a) * r;
    if (i === 0) s.moveTo(x, y);
    else s.lineTo(x, y);
  }
  s.closePath();
  starGeo = new THREE.ExtrudeGeometry(s, { depth: 0.35, bevelEnabled: true, bevelSize: 0.08, bevelThickness: 0.08, bevelSegments: 1 });
  starGeo.center();
  return starGeo;
}

const starMat = () => new THREE.MeshStandardMaterial({ color: '#ffd23f', emissive: '#ffb800', emissiveIntensity: 1.6, roughness: 0.4, flatShading: true });

/**
 * The classic cartoon scuffle: a boiling ball of dust with stars, and arms/legs/tails popping out.
 * Put it where two characters collide and hide the characters while `active`.
 */
export function FightCloud({
  position,
  active,
  scale = 1,
  color = '#f7f4ee',
  limbColors = ['#6f7480', '#3b2f2b', '#f6f1e6'],
}: {
  position: V3;
  active: boolean;
  scale?: number;
  color?: string;
  /** Colors of the arms, legs and tails that poke out (use the fighters' colors). */
  limbColors?: string[];
}) {
  const root = useRef<THREE.Group>(null);
  const puffs = useRef<THREE.Group>(null);
  const extras = useRef<THREE.Group>(null);
  const grow = useRef(0);
  const puffMat = useMemo(() => new THREE.MeshStandardMaterial({ color, roughness: 1, flatShading: true, emissive: color, emissiveIntensity: 0.15 }), [color]);
  const shadeMat = useMemo(() => new THREE.MeshStandardMaterial({ color: '#cfc8ba', roughness: 1, flatShading: true }), []);
  const limbMats = useMemo(() => limbColors.map((c) => new THREE.MeshStandardMaterial({ color: c, roughness: 0.8, flatShading: true })), [limbColors]);
  const sMat = useMemo(starMat, []);
  const layout = useMemo(
    () =>
      Array.from({ length: 13 }, (_, i) => {
        const a = (i / 13) * Math.PI * 2;
        const ring = i % 3 === 0 ? 0.25 : 0.55;
        return { x: Math.cos(a) * ring, y: 0.45 + Math.sin(i * 1.7) * 0.3, z: Math.sin(a) * ring, r: 0.32 + (i % 4) * 0.07, ph: i * 1.3 };
      }),
    [],
  );

  useFrame(({ clock }, dt) => {
    const g = root.current;
    if (!g) return;
    grow.current = reducedMotion() ? (active ? 1 : 0) : THREE.MathUtils.damp(grow.current, active ? 1 : 0, active ? 14 : 8, dt);
    const s = grow.current * scale;
    g.visible = s > 0.01;
    g.scale.setScalar(s);
    if (reducedMotion()) {
      g.rotation.y = 0;
      g.position.set(...position);
      puffs.current?.children.forEach((c, i) => {
        const l = layout[i];
        c.position.set(l.x, l.y, l.z);
        c.scale.setScalar(l.r);
      });
      extras.current?.children.forEach((c) => {
        c.scale.setScalar((c.userData.base ??= c.scale.x) as number);
        c.rotation.z = 0;
      });
      return;
    }
    const t = clock.elapsedTime;
    g.rotation.y = t * 3;
    g.position.set(position[0] + Math.sin(t * 23) * 0.08, position[1] + Math.abs(Math.sin(t * 17)) * 0.1, position[2] + Math.cos(t * 19) * 0.08);
    puffs.current?.children.forEach((c, i) => {
      const l = layout[i];
      const k = 1 + Math.sin(t * 18 + l.ph) * 0.18;
      c.position.set(l.x * (1 + Math.sin(t * 9 + l.ph) * 0.15), l.y + Math.sin(t * 13 + l.ph) * 0.08, l.z);
      c.scale.setScalar(l.r * k);
    });
    // Limbs and stars pop in and out on their own rhythm.
    extras.current?.children.forEach((c, i) => {
      const on = Math.sin(t * (7 + i) + i * 2.1) > 0.15;
      const base = (c.userData.base ??= c.scale.x) as number;
      c.scale.setScalar(THREE.MathUtils.damp(c.scale.x, on ? base : base * 0.001, 20, dt));
      c.rotation.z = Math.sin(t * 20 + i) * 0.5;
    });
  });

  return (
    <group ref={root} visible={false}>
      <group ref={puffs}>
        {layout.map((_, i) => (
          <mesh key={i} material={i % 4 === 3 ? shadeMat : puffMat} castShadow>
            <icosahedronGeometry args={[1, 1]} />
          </mesh>
        ))}
      </group>
      <group ref={extras}>
        {[0, 1, 2, 3, 4, 5].map((i) => {
          const a = (i / 6) * Math.PI * 2 + 0.4;
          return (
            <group key={`l${i}`} position={[Math.cos(a) * 0.75, 0.35 + (i % 3) * 0.2, Math.sin(a) * 0.75]} rotation={[0, -a, Math.PI / 2]}>
              <mesh position-y={0.18} material={limbMats[i % limbMats.length]}>
                <capsuleGeometry args={[0.07, 0.32, 3, 6]} />
              </mesh>
            </group>
          );
        })}
        {[0, 1, 2, 3].map((i) => {
          const a = (i / 4) * Math.PI * 2;
          return (
            <mesh key={`s${i}`} geometry={starGeometry()} material={sMat} position={[Math.cos(a) * 0.65, 1.0 + (i % 2) * 0.25, Math.sin(a) * 0.65]} scale={0.18} />
          );
        })}
      </group>
    </group>
  );
}

/** Stars circling above a dazed character's head. Place it at head height. */
export function DizzyStars({ position, radius = 0.32, count = 5, visible = true }: { position: V3; radius?: number; count?: number; visible?: boolean }) {
  const g = useRef<THREE.Group>(null);
  const mat = useMemo(starMat, []);
  useFrame(({ clock }) => {
    if (!g.current) return;
    g.current.rotation.y = clock.elapsedTime * 3.5;
    g.current.children.forEach((c, i) => (c.rotation.y = -clock.elapsedTime * 3.5 + i));
  });
  if (!visible) return null;
  return (
    <group ref={g} position={position}>
      {Array.from({ length: count }, (_, i) => {
        const a = (i / count) * Math.PI * 2;
        return <mesh key={i} geometry={starGeometry()} material={mat} position={[Math.cos(a) * radius, Math.sin(a * 2) * 0.04, Math.sin(a) * radius]} scale={0.07} />;
      })}
    </group>
  );
}

const wordAt = new THREE.Vector3();

/** How much a comic word grows at the top of its wobble (`riddle-wobble` below). */
const WOBBLE = 1.08;
/** Space kept between a word kept whole (`keepOnScreen`) and the screen's side and bottom edges, in CSS pixels. */
const WORD_EDGE = 6;

/**
 * How far a comic word reaches from its middle, across and up or down, in CSS pixels: its laid-out box (`w` by
 * `h`, before its own turning and swelling), turned by its tilt and grown by the wobble, with the ink round it.
 * The wobble turns it between `tilt` and -0.6 `tilt`, so the full tilt reaches furthest.
 */
export function comicWordReach(w: number, h: number, tilt: number, ink: number): { x: number; y: number } {
  const a = (Math.abs(tilt) * Math.PI) / 180;
  return {
    x: ((w * Math.cos(a) + h * Math.sin(a)) / 2) * WOBBLE + ink,
    y: ((w * Math.sin(a) + h * Math.cos(a)) / 2) * WOBBLE + ink,
  };
}

/**
 * Where a comic word's middle goes on the screen, for a word that is kept whole (`keepOnScreen`): where its point
 * in the scene is drawn, moved down just as far as it takes for the word to clear the top edge, with its wobble,
 * its ink and its tilt. `reach` is how far the word reaches up from its middle, in CSS pixels.
 *
 * Once the word's size is known (`whole`: the screen's size and how far the word reaches across and down), it is
 * also kept off the sides and the bottom: drawn in, by just as much as it takes, where its point is near an edge or
 * beyond it (level 18's ducklings' "hee hee!", whose bank is off the right of an iPad's screen as the camera draws
 * in). A word that already lies whole on the screen is not moved. The top comes first: on a screen too small for the
 * whole word it is the bottom or a side that cuts it.
 */
export function comicWordPlace(
  drawn: [number, number],
  reach: number,
  whole?: { width: number; height: number; x: number; down: number },
): [number, number] {
  let [x, y] = drawn;
  if (whole) {
    const lo = whole.x + WORD_EDGE;
    const hi = whole.width - whole.x - WORD_EDGE;
    x = lo > hi ? whole.width / 2 : Math.min(Math.max(x, lo), hi);
    y = Math.min(y, whole.height - whole.down - WORD_EDGE);
  }
  return [x, Math.max(y, reach)];
}

/** Space kept between a word kept beside a card (`besideCard`) and the card, in CSS pixels. */
const CARD_GAP = 8;
/** The least a word kept beside a card is drawn at, against its own size, before it is taken over or under the card. */
const CARD_SHRINK = 0.7;

/** A card's box on the screen, in CSS pixels from the screen's top left. */
export interface CardBox {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

/**
 * The open card's box (a dialog over the play screen, such as the "Oh no!" card), on `canvas`'s own ground: as it
 * stands once it has sprung in, without the turn and swell it springs in with. Null with no card open.
 */
function openCard(canvas: HTMLCanvasElement): CardBox | null {
  const card = document.querySelector<HTMLElement>('[role="dialog"][aria-modal="true"]');
  const under = card?.offsetParent;
  if (!card || !under || card.offsetWidth < 1) return null;
  const u = under.getBoundingClientRect();
  const c = canvas.getBoundingClientRect();
  const left = u.left + card.offsetLeft - c.left;
  const top = u.top + card.offsetTop - c.top;
  return { left, top, right: left + card.offsetWidth, bottom: top + card.offsetHeight };
}

/**
 * Where a comic word kept beside a card (`besideCard`) goes, and how large, where an open card (the "Oh no!" card)
 * would lie over it: `at` is its middle as `comicWordPlace` keeps it (whole on the screen), `reach` how far it reaches
 * across and up or down from there at its full size (`comicWordReach`), `top` how far down its middle must stay for
 * its top to show, and `screen` the screen's size. A word that already lies clear of the card, by `CARD_GAP`, is not
 * moved, nor is one with no card open.
 *
 * 1. Beside the card, on the side its middle is on, at its own height, at full size where that side has the room.
 * 2. There, drawn smaller, just as much as it takes, down to `CARD_SHRINK` of its size (level 18's ducklings'
 *    "hee hee!" on a small iPhone: the card leaves 110 pixels at its right, and the word reaches 132 across).
 * 3. Over the card or under it, at full size, where the screen has that room.
 * 4. Beside the card on its own side again, as small as that side's room makes it. Where even that leaves under half
 *    of its size, it is left where it is.
 */
export function comicWordBeside(
  at: [number, number],
  reach: { x: number; y: number },
  card: CardBox | null,
  screen: { width: number; height: number },
  top: number,
): { at: [number, number]; scale: number } {
  const [x, y] = at;
  const stay = { at, scale: 1 };
  if (!card || card.right <= card.left || card.bottom <= card.top) return stay;
  const meets = x + reach.x > card.left - CARD_GAP && x - reach.x < card.right + CARD_GAP && y + reach.y > card.top - CARD_GAP && y - reach.y < card.bottom + CARD_GAP;
  if (!meets) return stay;
  const right = x >= (card.left + card.right) / 2;
  // The room on the word's own side of the card, from the card's gap to the screen's edge gap.
  const room = right ? screen.width - WORD_EDGE - (card.right + CARD_GAP) : card.left - CARD_GAP - WORD_EDGE;
  const beside = (scale: number) => ({ at: [right ? card.right + CARD_GAP + reach.x * scale : card.left - CARD_GAP - reach.x * scale, y] as [number, number], scale });
  const fits = room / (2 * reach.x);
  if (fits >= 1) return beside(1);
  if (fits >= CARD_SHRINK) return beside(fits);
  const over = card.top - CARD_GAP - reach.y;
  const under = card.bottom + CARD_GAP + reach.y;
  const ways = [over >= top ? over : null, under + reach.y <= screen.height - WORD_EDGE ? under : null].filter((v): v is number => v != null);
  if (ways.length) return { at: [x, ways.reduce((a, b) => (Math.abs(b - y) < Math.abs(a - y) ? b : a))], scale: 1 };
  return fits >= 0.5 ? beside(fits) : stay;
}

/**
 * A big bouncy comic-book word ("CHOMP!", "MUNCH!", "SPLASH!") floating in the scene.
 * `keepOnScreen`: where the point is too near an edge of the screen for the whole word (a phone held sideways, or
 * an iPad, with the camera drawn in on a fail scene), the word is drawn further in, whole, and not cut by the edge.
 * `besideCard`, with `keepOnScreen`: where the open card (the "Oh no!" card) would lie over the word, it is drawn
 * beside the card, smaller where it must be, or over or under it (`comicWordBeside`). The card's place is taken as it
 * stands once it has sprung in, so the word does not follow its spring.
 */
export function ComicWord({
  position,
  text,
  color = '#ffd23f',
  ink = '#3b1d0e',
  size: standardSize = 46,
  tilt = -8,
  keepOnScreen = false,
  besideCard = false,
}: {
  position: V3;
  text: string;
  color?: string;
  ink?: string;
  size?: number;
  tilt?: number;
  keepOnScreen?: boolean;
  besideCard?: boolean;
}) {
  const word = useRef<HTMLDivElement>(null);
  const holder = useRef<HTMLDivElement>(null);
  const canvas = useThree((s) => s.gl.domElement);
  // Grows with the player's text size setting as a title does, by half as much as the reading words (docs/larger-text.md):
  // a word of 28 to 60 points is drawn at title sizes already.
  const size = standardSize * (1 + (useTextGrowth() - 1) / 2);
  const stroke = Math.max(3, size / 12);
  return (
    <Html
      position={position}
      center
      zIndexRange={[6, 0]}
      style={{ pointerEvents: 'none' }}
      calculatePosition={
        keepOnScreen
          ? (el, camera, view) => {
              wordAt.setFromMatrixPosition(el.matrixWorld).project(camera);
              const drawn: [number, number] = [(wordAt.x * view.width) / 2 + view.width / 2, -(wordAt.y * view.height) / 2 + view.height / 2];
              // The word's own laid-out size (its turning and swelling are left out, and added by comicWordReach).
              const box = word.current;
              const r = box && box.offsetWidth > 0 ? comicWordReach(box.offsetWidth, box.offsetHeight, tilt, stroke) : null;
              // Half the line, grown by the wobble (1.08), with the ink round it, the tilt of a wide word and a small gap.
              const top = size * 0.54 + stroke + size * 0.2 + 6;
              const place = comicWordPlace(drawn, top, r ? { width: view.width, height: view.height, x: r.x, down: r.y } : undefined);
              if (!besideCard || !r) return place;
              const beside = comicWordBeside(place, r, openCard(canvas), view, top);
              const scale = beside.scale === 1 ? '' : `scale(${beside.scale.toFixed(3)})`;
              if (holder.current && holder.current.style.transform !== scale) holder.current.style.transform = scale;
              return beside.at;
            }
          : undefined
      }
    >
      <div ref={holder}>
      <div
        ref={word}
        style={{
          fontFamily: 'Fredoka, system-ui, sans-serif',
          fontWeight: 700,
          fontSize: size,
          lineHeight: 1,
          color,
          WebkitTextStroke: `${stroke}px ${ink}`,
          paintOrder: 'stroke fill',
          textShadow: `0 ${size / 10}px 0 ${ink}, 0 ${size / 5}px ${size / 3}px rgba(0,0,0,.35)`,
          whiteSpace: 'nowrap',
          letterSpacing: 1,
          animation: 'riddle-comic .55s cubic-bezier(.34,1.8,.64,1) both, riddle-wobble .9s ease-in-out .55s infinite',
          ['--tilt' as string]: `${tilt}deg`,
        }}
      >
        {text}
      </div>
      </div>
      <style>{`
        @keyframes riddle-comic{0%{transform:scale(0) rotate(calc(var(--tilt) - 40deg))}100%{transform:scale(1) rotate(var(--tilt))}}
        @keyframes riddle-wobble{0%,100%{transform:scale(1) rotate(var(--tilt))}50%{transform:scale(1.08) rotate(calc(var(--tilt) * -0.6))}}
      `}</style>
    </Html>
  );
}

/** Shakes everything inside it for a moment whenever `trigger` changes (and is non-zero). */
export function Shake({ trigger, intensity = 0.12, durationMs = 500, children }: { trigger: number; intensity?: number; durationMs?: number; children: ReactNode }) {
  const g = useRef<THREE.Group>(null);
  const start = useRef(-1);
  useEffect(() => {
    if (trigger) start.current = performance.now();
  }, [trigger]);
  useFrame(() => {
    const o = g.current;
    if (!o) return;
    const e = start.current < 0 || reducedMotion() ? 1 : (performance.now() - start.current) / durationMs;
    if (e >= 1) {
      o.position.set(0, 0, 0);
      return;
    }
    const k = intensity * (1 - e) * (1 - e);
    o.position.set((Math.random() - 0.5) * k, (Math.random() - 0.5) * k, (Math.random() - 0.5) * k);
  });
  return <group ref={g}>{children}</group>;
}

/**
 * Dramatic zoom: while `active`, glide the camera in toward `target` (keeps the viewing angle,
 * `closer` = fraction of the distance kept). When it turns off (undo/restart), glide back.
 * A level may also mount it only while there is a loss to show: when it leaves the scene zoomed in,
 * the glide back is finished without it (see focusView.ts).
 * Needs the shell's OrbitControls (they are `makeDefault`).
 */
export function FocusCam({ target, active, closer = 0.55, speed = 3 }: { target: V3; active: boolean; closer?: number; speed?: number }) {
  const controls = useThree((s) => s.controls) as unknown as { target: THREE.Vector3; enabled: boolean } | null;
  const camera = useThree((s) => s.camera);
  const focus = useMemo(() => new THREE.Vector3(...target), [target[0], target[1], target[2]]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!controls || !active || reducedMotion()) return;
    holdView(controls, camera);
    zoomStarted(controls);
    return () => zoomEnded(controls);
  }, [active, controls, camera]);

  // Leaving the scene (the level drops its fail scene on undo or restart) must not leave the camera zoomed in.
  useEffect(() => {
    if (!controls) return;
    return () => {
      if (heldView(controls)) finishGlide(controls, camera, speed * 1.5);
    };
  }, [controls, camera, speed]);

  useFrame((_, dt) => {
    const home = controls && heldView(controls);
    if (!controls || !home) return;
    const k = 1 - Math.exp(-speed * dt);
    if (active) {
      const offset = home.pos.clone().sub(home.target).multiplyScalar(closer);
      controls.target.lerp(focus, k);
      camera.position.lerp(focus.clone().add(offset), k);
    } else if (!isZooming(controls)) glideBack(controls, camera, Math.min(1, k * 1.5));
  });
  return null;
}

/**
 * Plays a timed sequence of phases, e.g. ['windup', 'fight', 'aftermath'], starting when `start` turns true.
 * Returns the current phase name, or null before it starts / after `start` turns false.
 *
 * Null from the very drawing in which `start` turns false (an Undo, a Restart), not one drawing later: a scene's
 * effects on the phase end with it, and cancel what they planned, such as a sad trombone still to come. Waiting
 * for the phase to be set back, on a slow device, let such a sound be heard a second after the undo.
 */
export function usePhases<P extends string>(start: boolean, phases: [P, number][], delayMs = 0): P | null {
  const [phase, setPhase] = useState<P | null>(null);
  useEffect(() => {
    if (!start) {
      setPhase(null);
      return;
    }
    const timers: ReturnType<typeof setTimeout>[] = [];
    let at = delayMs;
    for (const [name, dur] of phases) {
      timers.push(setTimeout(() => setPhase(name), at));
      at += dur;
    }
    return () => timers.forEach(clearTimeout);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [start]);
  return start ? phase : null;
}

