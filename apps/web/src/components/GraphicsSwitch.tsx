import { useSettings } from '@riddle/fx';
import { GRAPHICS_SWITCH, TOP_BAR_SWITCH as S, graphicsOn, nextQuality } from '../graphicsSwitch';
import { Button } from './Button';

/**
 * The play screen's graphics switch, in the top bar beside Sound: the word HD and a small switch, drawn like
 * the About screen's "HD graphics" switch (gold when on, grey when off), so that a newcomer reads "HD, off"
 * where the bar once showed two bare letters. It is a switch to VoiceOver too, with the About screen's name.
 *
 * The box is as tall as the round buttons beside it and keeps its width at every text size; only the word
 * grows. It wears the same tinted glass and the same unseen 44 by 44 pad (`touch-44`, from the readout tone).
 */
export function GraphicsSwitch() {
  const { quality, setQuality } = useSettings();
  const on = graphicsOn(quality);
  return (
    <Button
      role="switch"
      aria-checked={on}
      aria-label={GRAPHICS_SWITCH.label}
      onClick={() => setQuality(nextQuality(quality))}
      tone="readout"
      className="!p-0 text-xs leading-none"
      style={{ width: S.width, height: S.height, gap: S.gap }}
    >
      <span aria-hidden className="font-bold tracking-wide">{GRAPHICS_SWITCH.shown}</span>
      <span
        aria-hidden
        data-graphics-track
        className={`relative shrink-0 rounded-full transition-colors duration-150 ${on ? 'bg-gradient-to-b from-amber-200 to-amber-500' : 'bg-slate-500/80 ring-1 ring-inset ring-white/50 contrast-more:bg-slate-600 contrast-more:ring-white'}`}
        style={{ width: S.track.width, height: S.track.height }}
      >
        <span
          className="absolute rounded-full bg-white shadow transition-[left] duration-150"
          style={{ width: S.knob, height: S.knob, top: S.inset, left: on ? S.track.width - S.knob - S.inset : S.inset }}
        />
      </span>
    </Button>
  );
}
