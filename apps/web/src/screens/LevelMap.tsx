import type { Progress } from '@riddle/engine';
import { WORLDS, sfx, useSettings } from '@riddle/fx';
import { AnimatePresence, motion } from 'motion/react';
import { useCallback, useEffect, useId, useRef, useState, type ComponentProps, type Ref } from 'react';
import { hasTestFlag } from '../appShell';
import { Stars } from '../components/Stars';
import { LockIcon, PlayIcon, SoundIcon } from '../components/Icons';
import { lockedLine, upNext } from '../journey';
import { ENDLESS_TAGLINE, ENDLESS_TITLE } from '../endless/card';
import { preloadEndless, preloadLevel } from '../levelPreload';
import { LEVELS, WORLD_ORDER, type LevelEntry } from '../levels';
import { GearIcon } from './AboutScreen';
import { SHOWN_NAME } from '../about/shown';
import { levelCardName, starTotal } from '../spoken';
import { useTextGrown } from '../textSize';
import { firstFocusable, placeFocus } from '../focusReturn';

/** A built level is open when every built level before it is solved. `?all` opens everything (website only). */
function isUnlocked(entry: LevelEntry, progress: Progress) {
  if (hasTestFlag('all') || import.meta.env.DEV) return true;
  return LEVELS.filter((l) => l.level && l.number < entry.number).every((l) => (progress.stars[l.id] ?? 0) > 0);
}

/** Same test as the `short` style variant: a phone held sideways. */
const SHORT = '(max-height: 500px)';
function useShortScreen() {
  const [short, setShort] = useState(() => window.matchMedia(SHORT).matches);
  useEffect(() => {
    const mq = window.matchMedia(SHORT);
    const on = () => setShort(mq.matches);
    on();
    mq.addEventListener('change', on);
    return () => mq.removeEventListener('change', on);
  }, []);
  return short;
}

/**
 * Backings that keep the map's text readable (docs/text-contrast.md, guarded by e2e/tests/contrast.spec.ts).
 * Small labels over the drifting lights sit on a pill of the panels' deep blue; on a card, the words sit on
 * a shade of the card's own colour, so every world keeps its look.
 */
const LABEL_PILL = 'rounded-full bg-[rgb(15_34_54/0.8)] ring-1 ring-white/15 contrast-more:bg-[rgb(15_34_54/0.95)] contrast-more:ring-white/50';
const CARD_SHADE = 'before:pointer-events-none before:absolute before:-z-10 before:bg-[linear-gradient(to_top,rgb(0_0_0/0.5),rgb(0_0_0/0.45)_calc(100%-2.5rem),transparent)]';

const MAP_BACKGROUND = 'radial-gradient(1200px 700px at 20% -10%, #3b82c4 0%, #1b3b5f 45%, #0f2236 100%)';

/** The map's About button. */
const ABOUT_BUTTON = 'button[aria-label="About and settings"]';

/**
 * `backFrom`: the screen the player comes back from, if any: a level's id, 'endless' or 'about'. VoiceOver goes on
 * from that level's card, Endless Jugs' card or About's button, not from the top of the map. It is the focus only:
 * the map scrolls as before, and a tap shows no ring (focusReturn.ts). `backAt` counts the screens opened: the map
 * that comes back is a new one, or, after a quick tap back, the one still fading out, brought back.
 */
export function LevelMap({ backFrom, backAt, ...props }: { progress: Progress; onPlay: (id: string) => void; onAbout: () => void; onEndless: () => void; backFrom?: string | null; backAt?: number }) {
  const root = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!backFrom) return;
    const to = firstFocusable(root.current, [backFrom === 'about' ? ABOUT_BUTTON : `[data-map-card="${CSS.escape(backFrom)}"]`]);
    if (to) placeFocus(to);
    // Once each time the map comes back: a later turn of the phone keeps the focus where the player has moved it.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [backAt]);
  return useShortScreen() ? <SidewaysMap {...props} root={root} /> : <TallMap {...props} root={root} />;
}

/**
 * Phone held sideways: a level select that fills the screen. A slim header, then one row of level
 * cards that swipes sideways, grouped by world, opening on the level the player is up to.
 */
function SidewaysMap({ progress, onPlay, onAbout, onEndless, root }: { progress: Progress; onPlay: (id: string) => void; onAbout: () => void; onEndless: () => void; root: Ref<HTMLDivElement> }) {
  const totalStars = Object.values(progress.stars).reduce((a, b) => a + b, 0);
  const { sound, toggleSound } = useSettings();
  // The level the player is up to: the first open one without a star. With every level solved there is none:
  // the game is finished, and the map opens on Endless Jugs instead, ringed, as what there is still to play.
  const current = upNext(LEVELS, progress, (l) => isUnlocked(l, progress));
  const locked = useLockedNote(progress);
  const currentCard = useRef<HTMLDivElement>(null);
  useEffect(() => {
    currentCard.current?.scrollIntoView({ inline: 'center', block: 'nearest' });
  }, []);
  return (
    <div ref={root} className="relative flex h-full flex-col overflow-hidden" style={{ background: MAP_BACKGROUND }}>
      <Backdrop />
      {/* In a resized iPad window (the `windowed:` styles, index.css) the title starts right of the window's own controls,
          and gets smaller when the window is too narrow for it beside the star count (5.8 is about its width in letters' sizes).
          The "legendary puzzles" pill leaves when there is no room for it to say anything.
          On a page as low as this but narrow (a small phone held upright in a browser), where the name in its standard size
          (12.25rem) has no room beside the star count and the buttons, those go to a row of their own below it, and the pill
          leaves. Grown words get smaller first, down to that size (6.2 is a little more than the wider name's width). */}
      <header className="relative flex shrink-0 flex-wrap items-center justify-between gap-x-4 gap-y-1.5 pb-1 pl-[max(1.25rem,env(safe-area-inset-left))] pr-[max(1.25rem,env(safe-area-inset-right))] pt-[max(0.625rem,env(safe-area-inset-top))] windowed:flex-nowrap windowed:pl-[max(1.25rem,env(safe-area-inset-left),var(--window-controls-left,0px))]">
        <div className="@container flex min-w-0 flex-1 basis-[12.25rem] items-baseline gap-3 windowed:basis-0">
          <h1 className="title-shadow shrink-0 font-display text-map-title font-bold leading-none grown:text-[length:min(calc(2rem*var(--text-grow-title)),calc(100cqw/6.2))] windowed:text-[length:min(calc(2rem*var(--text-grow-title)),calc(100cqw/5.8))]">
            <span className="bg-linear-to-b from-white via-amber-100 to-amber-200 bg-clip-text text-transparent contrast-more:via-white contrast-more:to-amber-100">{SHOWN_NAME}</span>
          </h1>
          <p className={`truncate px-2 py-1 max-[30rem]:hidden grown:hidden windowed:@max-[16rem]:hidden font-display text-2xs font-semibold uppercase leading-none tracking-[0.22em] text-amber-200 ${LABEL_PILL}`}>{`${LEVELS.length} legendary puzzles`}</p>
        </div>
        <div className="ml-auto flex shrink-0 items-center gap-2">
          <div className="glass-readout inline-flex items-center gap-2 rounded-full px-3.5 py-1.5" role="img" aria-label={starTotal(totalStars, LEVELS.length * 3)}>
            <Stars count={1} size={16} single />
            <span className="font-display font-semibold tabular-nums">{totalStars} / {LEVELS.length * 3}</span>
          </div>
          <button className="glass btn-3d touch-44 inline-flex items-center justify-center rounded-full p-2.5" onClick={() => { sfx.click(); onAbout(); }} aria-label="About and settings">
            <GearIcon />
          </button>
          <button className="glass btn-3d touch-44 inline-flex items-center justify-center rounded-full p-2.5" onClick={toggleSound} aria-label="Sound" aria-pressed={sound}>
            <SoundIcon on={sound} />
          </button>
        </div>
      </header>
      <div className="no-scrollbar relative flex min-h-0 flex-1 gap-6 overflow-x-auto overflow-y-hidden overscroll-x-contain pb-[max(0.875rem,env(safe-area-inset-bottom))] pl-[max(1.25rem,env(safe-area-inset-left))] pr-[max(1.25rem,env(safe-area-inset-right))] pt-1">
        {WORLD_ORDER.map((w, wi) => {
          const look = WORLDS[w];
          return (
            <section key={w} className="flex shrink-0 flex-col" aria-label={look.name}>
              <div className="sticky left-0 flex h-7 shrink-0 items-start whitespace-nowrap grown:h-auto grown:pb-1">
                <div className={`flex h-6 items-baseline gap-2 px-2.5 grown:h-auto grown:py-0.5 ${LABEL_PILL}`}>
                  <span className="font-display text-2xs font-semibold uppercase tracking-widest" style={{ color: look.accent }}>{`World ${wi + 1}`}</span>
                  <h2 className="text-outline font-display text-lg font-semibold leading-6 grown:leading-tight">{look.name}</h2>
                </div>
              </div>
              <div className="flex min-h-0 flex-1 gap-3">
                {LEVELS.filter((l) => l.world === w).map((entry) => (
                  <div key={entry.id} ref={entry.id === current?.id ? currentCard : undefined} className="h-full w-[10.5rem] shrink-0 grown:w-[calc(10.5rem*var(--text-grow))]">
                    <LevelCard entry={entry} stars={progress.stars[entry.id] ?? 0} unlocked={isUnlocked(entry, progress)} current={entry.id === current?.id} onPlay={onPlay} onLocked={locked.show} compact />
                  </div>
                ))}
              </div>
            </section>
          );
        })}
        <EndlessSection compact onPlay={onEndless} current={!current} anchor={current ? undefined : currentCard} />
      </div>
      <LockedNote note={locked.note} />
    </div>
  );
}

function TallMap({ progress, onPlay, onAbout, onEndless, root }: { progress: Progress; onPlay: (id: string) => void; onAbout: () => void; onEndless: () => void; root: Ref<HTMLDivElement> }) {
  const totalStars = Object.values(progress.stars).reduce((a, b) => a + b, 0);
  const { sound, toggleSound } = useSettings();
  const locked = useLockedNote(progress);
  return (
    <div ref={root} className="relative h-full overflow-y-auto overflow-x-hidden" style={{ background: MAP_BACKGROUND }}>
      <Backdrop />
      <div className="relative mx-auto max-w-5xl pl-[max(1rem,env(safe-area-inset-left))] pr-[max(1rem,env(safe-area-inset-right))] pb-[max(6rem,env(safe-area-inset-bottom))] pt-[max(4.25rem,calc(env(safe-area-inset-top)+3.25rem))] sm:pt-16">
        <div className="absolute right-[max(1rem,env(safe-area-inset-right))] top-[max(1rem,env(safe-area-inset-top))] flex gap-2">
          <button className="glass btn-3d touch-44 inline-flex items-center justify-center rounded-full p-2.5" onClick={() => { sfx.click(); onAbout(); }} aria-label="About and settings">
            <GearIcon />
          </button>
          <button className="glass btn-3d touch-44 inline-flex items-center justify-center rounded-full p-2.5" onClick={toggleSound} aria-label="Sound" aria-pressed={sound}>
            <SoundIcon on={sound} />
          </button>
        </div>
        <motion.header initial={{ y: -30, opacity: 0 }} animate={{ y: 0, opacity: 1 }} transition={{ type: 'spring', stiffness: 120, damping: 14 }} className="text-center">
          <p className="font-display text-sm font-semibold uppercase tracking-[0.35em] text-amber-200/90 contrast-more:text-amber-100">{`${LEVELS.length} legendary puzzles`}</p>
          <h1 className="title-shadow mt-2 font-display text-5xl font-bold leading-none sm:text-7xl">
            <span className="bg-linear-to-b from-white via-amber-100 to-amber-300 bg-clip-text text-transparent contrast-more:via-white contrast-more:to-amber-100">{SHOWN_NAME}</span>
          </h1>
          <p className="mx-auto mt-4 max-w-md text-base text-sky-100/85 contrast-more:text-sky-50 sm:text-lg">Cross rivers, measure potions and outsmart the scales. Every level is harder than the last.</p>
          <div className="glass mx-auto mt-5 inline-flex items-center gap-2 rounded-full px-4 py-1.5" role="img" aria-label={starTotal(totalStars, LEVELS.length * 3)}>
            <Stars count={1} size={16} single />
            <span className="font-display font-semibold">{totalStars} / {LEVELS.length * 3}</span>
          </div>
        </motion.header>

        {WORLD_ORDER.map((w, wi) => {
          const look = WORLDS[w];
          const levels = LEVELS.filter((l) => l.world === w);
          return (
            <motion.section key={w} initial={{ y: 40, opacity: 0 }} whileInView={{ y: 0, opacity: 1 }} viewport={{ once: true, margin: '-60px' }} transition={{ delay: 0.05 * wi, type: 'spring', stiffness: 90, damping: 16 }} className="mt-12">
              <div className="mb-4 flex items-baseline gap-3">
                <span className={`px-2.5 py-0.5 font-display text-sm font-semibold uppercase tracking-widest ${LABEL_PILL}`} style={{ color: look.accent }}>{`World ${wi + 1}`}</span>
                <h2 className="text-outline font-display text-2xl font-semibold sm:text-3xl">{look.name}</h2>
              </div>
              <div className="grid gap-4 sm:grid-cols-3">
                {levels.map((entry) => (
                  <LevelCard key={entry.id} entry={entry} stars={progress.stars[entry.id] ?? 0} unlocked={isUnlocked(entry, progress)} onPlay={onPlay} onLocked={locked.show} />
                ))}
              </div>
            </motion.section>
          );
        })}
        <EndlessSection onPlay={onEndless} />
      </div>
      <LockedNote note={locked.note} />
    </div>
  );
}

/**
 * The button of a card on the map, a level's or Endless Jugs'. Its face, all that shows, lifts under a mouse and
 * shrinks a little while it is pressed; the button itself stays as it is. The browser aims a tap's click at what is
 * under the finger as it lifts, so when the whole button shrank, a tap on its very edge clicked the gap beside it
 * and opened nothing. The face lies behind the button's own layer (`isolate`, `-z-10`), or it would cover the ring
 * that the browser draws on the button for a keyboard. `still`: a card that can't be played yet, whose face doesn't move.
 */
function CardButton({ look, compact, ringed, still, children, ...button }: { look: string; compact?: boolean; ringed?: boolean; still?: boolean } & ComponentProps<typeof motion.button>) {
  const round = compact ? 'rounded-[1.4rem]' : 'rounded-3xl';
  return (
    <motion.button
      whileHover={still ? undefined : 'lifted'}
      whileTap={still ? undefined : 'pressed'}
      className={`group isolate text-left ${round} ${compact ? 'h-full w-full' : 'h-36 sm:h-44 grown:h-auto grown:min-h-44'} ${still ? 'cursor-default' : 'cursor-pointer'}`}
      {...button}
    >
      <motion.div
        variants={{ lifted: { y: compact ? -3 : -6, rotate: -0.6 }, pressed: { scale: 0.97 } }}
        className={`relative -z-10 h-full overflow-hidden ${round} ${compact ? 'shadow-[0_10px_24px_rgb(0_0_0/0.35)]' : 'shadow-[0_18px_40px_rgb(0_0_0/0.35)] grown:min-h-44'} ${ringed && compact ? 'ring-[3px] ring-amber-200' : ''}`}
        style={{ background: look }}
      >
        {children}
      </motion.div>
    </motion.button>
  );
}

function LevelCard({ entry, stars, unlocked, onPlay, onLocked, compact, current }: { entry: LevelEntry; stars: number; unlocked: boolean; onPlay: (id: string) => void; onLocked?: (entry: LevelEntry) => void; compact?: boolean; current?: boolean }) {
  const look = WORLDS[entry.world];
  const grown = useTextGrown();
  const playable = !!entry.level && unlocked;
  // The card's one-line pitch, under its title: VoiceOver says it after the card's name, as the button's hint
  // ("Level 13: Leapfrog Lagoon, not solved yet", then "Three green frogs, …"), since the name replaces the words inside.
  const pitchId = useId();
  // The lock sits on a dark disc: white on the card's pale corner would not show.
  const lock = <span className="grid h-6 w-6 place-items-center rounded-full bg-black/45 contrast-more:bg-black/65 [&>svg]:h-4 [&>svg]:w-4"><LockIcon /></span>;
  const badge = entry.level ? (unlocked ? <Stars count={stars} size={18} /> : lock) : <span className="rounded-full bg-white/25 contrast-more:bg-black/55 px-2.5 py-0.5 text-xs font-bold">Coming soon</span>;
  return (
    <CardButton
      look={look.uiGradient}
      compact={compact}
      ringed={current}
      still={!playable}
      onClick={(e) => {
        if (playable) return onPlay(entry.id);
        sfx.denied();
        // A built level that is still locked also answers on the screen: a shake, and a note that says what opens it.
        if (entry.level && !unlocked) {
          shake(e.currentTarget);
          onLocked?.(entry);
        }
      }}
      // A finger down on an open card, or the focus on it, is most likely a tap to come: its level is fetched already.
      onPointerDown={playable ? () => preloadLevel(entry) : undefined}
      onFocus={playable ? () => preloadLevel(entry) : undefined}
      aria-label={levelCardName(entry, stars, unlocked)}
      aria-describedby={entry.tagline ? pitchId : undefined}
      data-map-card={entry.id}
    >
      <div className="absolute inset-0 bg-[radial-gradient(120%_80%_at_100%_0%,rgb(255_255_255/0.35),transparent_60%)]" />
      {/* A card that can't be played yet is dimmed and greyed by a veil over its colours. Its words stay white, so they stay readable. */}
      {!playable && <div className="absolute inset-0 bg-slate-800/55 contrast-more:bg-slate-900/70" />}
      {compact && grown ? (
        // Grown words leave no room for the medallion: the number moves to the top row, beside the stars, and the words take the card.
        <div className="relative isolate flex h-full flex-col p-3 text-left">
          <div className="flex items-center justify-between gap-2">
            <span className="rounded-full bg-black/35 contrast-more:bg-black/60 px-2.5 font-display text-xl font-bold leading-snug [text-shadow:0_2px_0_rgb(0_0_0/0.25)]">{entry.number}</span>
            {badge}
          </div>
          <div className={`relative mt-auto w-full before:-inset-x-3 before:-bottom-3 before:-top-6 ${CARD_SHADE}`}>
            <h3 className="text-outline font-display text-card-title font-semibold leading-tight">{entry.title}</h3>
            <p id={pitchId} className="mt-1 text-xs leading-snug text-white/90 contrast-more:text-white">{entry.tagline}</p>
          </div>
        </div>
      ) : compact ? (
        // The number is the card's picture: big, centred, like a stamped medallion.
        <div className="relative isolate flex h-full flex-col items-center p-3 text-center">
          <div className="flex h-6 items-center">{badge}</div>
          <div className="grid min-h-0 flex-1 place-items-center">
            <div className="grid h-[4.5rem] w-[4.5rem] place-items-center rounded-full bg-black/30 contrast-more:bg-black/55 font-display text-[2.6rem] font-bold leading-none shadow-[inset_0_2px_0_rgb(255_255_255/0.45),0_6px_14px_rgb(0_0_0/0.25)] [text-shadow:0_2px_0_rgb(0_0_0/0.25)]">{entry.number}</div>
          </div>
          <div className={`relative w-full before:-inset-x-3 before:-bottom-3 before:-top-10 ${CARD_SHADE}`}>
            <h3 className="text-outline font-display text-card-title font-semibold leading-tight">{entry.title}</h3>
            {/* The whole teaser: cut to two lines, 14 of the 35 ended in "…" ("Five owls on twenty-five stumps, and not one ma…").
                The longest takes five lines, and the medallion above gives up the room: the card's height is the screen's. */}
            <p id={pitchId} className="mt-1 min-h-[2.1rem] text-xs leading-snug text-white/90 contrast-more:text-white">{entry.tagline}</p>
          </div>
        </div>
      ) : (
        <>
          <div aria-hidden className="absolute -bottom-10 -right-6 font-display text-[9rem] font-bold leading-none text-white/15 transition-transform duration-500 group-hover:scale-110">{entry.number}</div>
          <div className="relative isolate flex h-full flex-col p-5 grown:min-h-44">
            <div className="flex items-center justify-between">
              <span className="rounded-full bg-black/50 contrast-more:bg-black/70 px-2.5 py-0.5 font-display text-xs font-semibold tracking-wider">LEVEL {entry.number}</span>
              {badge}
            </div>
            <div className={`relative mt-auto before:-inset-x-5 before:-bottom-5 before:-top-10 ${CARD_SHADE}`}>
              <h3 className="text-outline font-display text-xl font-semibold leading-tight">{entry.title}</h3>
              <p id={pitchId} className="mt-1 text-sm text-white/90 contrast-more:text-white">{entry.tagline}</p>
            </div>
          </div>
          {playable && (
            <div className="absolute bottom-4 right-4 grid h-11 w-11 place-items-center rounded-full bg-white text-slate-900 opacity-0 shadow-lg transition-all duration-300 group-hover:opacity-100">
              <PlayIcon />
            </div>
          )}
        </>
      )}
    </CardButton>
  );
}

/**
 * After the last world: the one way into Endless Jugs (apps/web/src/endless), riddles made in code, one after
 * another. Always open, and it keeps no stars: its card shows an endless sign where a level's shows its number.
 */
/**
 * The Endless Jugs card, after the last world. `current` rings it as the sideways map rings the level the player
 * is up to: once every level is solved, it is what is left to play. `anchor` marks its place for the map to open on.
 */
function EndlessSection({ compact, onPlay, current, anchor }: { compact?: boolean; onPlay: () => void; current?: boolean; anchor?: Ref<HTMLDivElement> }) {
  const look = WORLDS.meadow;
  const grown = useTextGrown();
  const words = (
    <>
      <h3 className={`text-outline font-display font-semibold leading-tight ${compact ? 'text-card-title' : 'text-xl'}`}>{ENDLESS_TITLE}</h3>
      <p className={`mt-1 text-white/90 contrast-more:text-white ${compact ? 'text-xs leading-snug' : 'text-sm'}`}>{ENDLESS_TAGLINE}</p>
    </>
  );
  const card = (
    <CardButton
      look={look.uiGradient}
      compact={compact}
      ringed={current}
      onClick={onPlay}
      // As a level's card does: a finger down or the focus on it fetches what it opens.
      onPointerDown={preloadEndless}
      onFocus={preloadEndless}
      aria-label={`${ENDLESS_TITLE}: ${ENDLESS_TAGLINE}`}
      data-testid="endless-card"
      data-map-card="endless"
    >
      <div className="absolute inset-0 bg-[radial-gradient(120%_80%_at_100%_0%,rgb(255_255_255/0.35),transparent_60%)]" />
      {compact && grown ? (
        <div className="relative isolate flex h-full flex-col p-3 text-left">
          <span aria-hidden className="self-start rounded-full bg-black/35 contrast-more:bg-black/60 px-2.5 font-display text-xl font-bold leading-snug [text-shadow:0_2px_0_rgb(0_0_0/0.25)]">∞</span>
          <div className={`relative mt-auto w-full before:-inset-x-3 before:-bottom-3 before:-top-6 ${CARD_SHADE}`}>{words}</div>
        </div>
      ) : compact ? (
        <div className="relative isolate flex h-full flex-col items-center p-3 text-center">
          <div className="h-6" />
          <div className="grid min-h-0 flex-1 place-items-center">
            <div aria-hidden className="grid h-[4.5rem] w-[4.5rem] place-items-center rounded-full bg-black/30 contrast-more:bg-black/55 font-display text-[2.6rem] font-bold leading-none shadow-[inset_0_2px_0_rgb(255_255_255/0.45),0_6px_14px_rgb(0_0_0/0.25)] [text-shadow:0_2px_0_rgb(0_0_0/0.25)]">∞</div>
          </div>
          <div className={`relative w-full before:-inset-x-3 before:-bottom-3 before:-top-10 ${CARD_SHADE}`}>{words}</div>
        </div>
      ) : (
        <>
          <div aria-hidden className="absolute -bottom-10 -right-6 font-display text-[9rem] font-bold leading-none text-white/15 transition-transform duration-500 group-hover:scale-110">∞</div>
          <div className="relative isolate flex h-full flex-col p-5 grown:min-h-44">
            <span className="self-start rounded-full bg-black/50 contrast-more:bg-black/70 px-2.5 py-0.5 font-display text-xs font-semibold tracking-wider">NO LAST LEVEL</span>
            <div className={`relative mt-auto before:-inset-x-5 before:-bottom-5 before:-top-10 ${CARD_SHADE}`}>{words}</div>
          </div>
        </>
      )}
    </CardButton>
  );
  if (compact)
    return (
      <section className="flex shrink-0 flex-col" aria-label="Endless">
        <div className="sticky left-0 flex h-7 shrink-0 items-start whitespace-nowrap grown:h-auto grown:pb-1">
          <div className={`flex h-6 items-baseline gap-2 px-2.5 grown:h-auto grown:py-0.5 ${LABEL_PILL}`}>
            <span className="font-display text-2xs font-semibold uppercase tracking-widest" style={{ color: look.accent }}>Extra</span>
            <h2 className="text-outline font-display text-lg font-semibold leading-6 grown:leading-tight">Endless</h2>
          </div>
        </div>
        <div className="flex min-h-0 flex-1 gap-3">
          <div ref={anchor} className="h-full w-[10.5rem] shrink-0 grown:w-[calc(10.5rem*var(--text-grow))]">{card}</div>
        </div>
      </section>
    );
  return (
    <motion.section initial={{ y: 40, opacity: 0 }} whileInView={{ y: 0, opacity: 1 }} viewport={{ once: true, margin: '-60px' }} transition={{ type: 'spring', stiffness: 90, damping: 16 }} className="mt-12" aria-label="Endless">
      <div className="mb-4 flex items-baseline gap-3">
        <span className={`px-2.5 py-0.5 font-display text-sm font-semibold uppercase tracking-widest ${LABEL_PILL}`} style={{ color: look.accent }}>Extra</span>
        <h2 className="text-outline font-display text-2xl font-semibold sm:text-3xl">Endless</h2>
      </div>
      <div className="grid gap-4 sm:grid-cols-3">{card}</div>
    </motion.section>
  );
}

/** How long the note on a locked level stays up, in ms. */
export const LOCKED_NOTE_MS = 3200;

/** The note a tap on a locked level brings up: its words, and a count, so a second tap keeps it up afresh. */
function useLockedNote(progress: Progress) {
  const [note, setNote] = useState<{ text: string; n: number } | null>(null);
  useEffect(() => {
    if (!note) return;
    const t = setTimeout(() => setNote(null), LOCKED_NOTE_MS);
    return () => clearTimeout(t);
  }, [note]);
  const show = useCallback(
    (entry: LevelEntry) => {
      const upTo = upNext(LEVELS, progress, (l) => isUnlocked(l, progress));
      setNote((was) => ({ text: lockedLine(LEVELS, entry, upTo), n: (was?.n ?? 0) + 1 }));
    },
    [progress],
  );
  return { note, show };
}

/** A small side-to-side shake of a locked card, as a "no". Left out under Reduce Motion, as the map's other moves are. */
function shake(el: HTMLElement) {
  if (window.matchMedia('(prefers-reduced-motion: reduce)').matches || typeof el.animate !== 'function') return;
  el.animate([{ translate: '0' }, { translate: '-6px' }, { translate: '6px' }, { translate: '-4px' }, { translate: '3px' }, { translate: '0' }], { duration: 360, easing: 'ease-out' });
}

/** How long the spoken copy of the locked note stays empty before its words come back, in ms. */
const LOCKED_SAY_GAP_MS = 100;

/**
 * The words that VoiceOver reads for the note on a locked level. Each tap empties them, then puts them back
 * a moment later, so that a second tap on the same card, while its note is still up, is read out again:
 * left as it was, the text would not change, and a live region is only read when its text changes. Safari
 * may weigh what a live region says against what it said before, so the words are taken out for a moment
 * rather than swapped in the same frame. The gap is long enough for the screen reader to see the empty
 * region, and too short to be heard.
 */
function useSpokenNote(note: { text: string; n: number } | null) {
  const [said, setSaid] = useState('');
  useEffect(() => {
    setSaid('');
    if (!note) return;
    const t = setTimeout(() => setSaid(note.text), LOCKED_SAY_GAP_MS);
    return () => clearTimeout(t);
  }, [note]);
  return said;
}

/**
 * The note on a locked level, low over the map and clear of its header. It takes no taps. It is fixed to the
 * screen, so the tall map's scrolling doesn't carry it off. VoiceOver reads it from a hidden copy of its words
 * in the live region (useSpokenNote), so that every tap on a locked card is heard; the note that shows is
 * hidden from VoiceOver, so it is not read twice. A sighted player sees the same note as before.
 */
function LockedNote({ note }: { note: { text: string; n: number } | null }) {
  const said = useSpokenNote(note);
  return (
    <div role="status" aria-live="polite" className="pointer-events-none fixed inset-x-0 bottom-[max(1.25rem,env(safe-area-inset-bottom))] z-20 flex justify-center px-6">
      <span className="sr-only" data-testid="locked-note-said">{said}</span>
      <AnimatePresence>
        {note && (
          // One note at a time: a second tap changes its words in place and keeps it up longer, never stacks a second.
          <motion.div
            key="note"
            initial={{ y: 12, opacity: 0 }}
            animate={{ y: 0, opacity: 1 }}
            exit={{ opacity: 0 }}
            aria-hidden
            data-testid="locked-note"
            className="flex max-w-lg items-center gap-2 rounded-2xl bg-[rgb(15_34_54/0.94)] px-4 py-2 text-center font-display text-base font-semibold text-white shadow-xl ring-1 ring-white/25 contrast-more:ring-white/60"
          >
            <span className="shrink-0 [&>svg]:h-4 [&>svg]:w-4"><LockIcon /></span>
            <span>{note.text}</span>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

/** Slow drifting light blobs behind the map. */
function Backdrop() {
  const blobs = [
    { c: '#ffd166', x: '10%', y: '12%', s: 380, d: 18 },
    { c: '#06d6a0', x: '75%', y: '30%', s: 460, d: 24 },
    { c: '#ef476f', x: '30%', y: '70%', s: 420, d: 21 },
    { c: '#818cf8', x: '85%', y: '85%', s: 360, d: 27 },
  ];
  return (
    <div className="pointer-events-none fixed inset-0 overflow-hidden">
      {blobs.map((b, i) => (
        <motion.div
          key={i}
          className="absolute rounded-full opacity-25 blur-3xl contrast-more:opacity-10"
          style={{ left: b.x, top: b.y, width: b.s, height: b.s, background: b.c, translateX: '-50%', translateY: '-50%' }}
          animate={{ x: [0, 60, -40, 0], y: [0, -50, 40, 0], scale: [1, 1.15, 0.9, 1] }}
          transition={{ duration: b.d, repeat: Infinity, ease: 'easeInOut' }}
        />
      ))}
    </div>
  );
}
