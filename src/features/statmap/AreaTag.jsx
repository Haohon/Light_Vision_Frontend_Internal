/* eslint-disable react/prop-types */
/*
 * An area's name on the Analytic map, with the picked figure's count for it
 * in a bubble (user, 4 Dec 2026: the modern map design). An issue figure with
 * none there shows a tick. Pressing the tag picks the area, as a click on the
 * area does.
 */
import { tint } from './statMapData';

const count = (value) => Number(value || 0).toLocaleString('en-US');

export default function AreaTag({
  name,
  value,
  color,
  clearWhenZero = false,
  dimmed = false,
  active = false,
  onSelect,
}) {
  const zero = !Number(value);
  const clear = zero && clearWhenZero;
  return (
    <button
      type="button"
      data-area-tag=""
      // The picked area's tag first, then the bigger count (useTagDeclutter).
      data-priority={active ? Number.MAX_SAFE_INTEGER : Number(value) || 0}
      onClick={onSelect}
      title={`${name} · ${count(value)}${active ? ' · press again to show all areas' : ''}`}
      className={`flex items-center gap-1.5 whitespace-nowrap transition-opacity ${
        dimmed ? 'opacity-45 hover:opacity-90' : ''
      }`}
    >
      <span
        data-tag-name=""
        className={`text-[10px] font-extrabold uppercase tracking-[0.16em] text-slate-800 [text-shadow:0_0_3px_#fff,0_0_6px_#fff] dark:text-white/90 dark:[text-shadow:0_1px_3px_#000,0_0_10px_rgba(0,0,0,0.85)] ${
          active ? 'text-[11px]' : ''
        }`}
      >
        {name}
      </span>
      <span
        data-tag-bubble=""
        className={`rounded-full border px-1.5 py-px text-[10px] font-black tabular-nums ${
          clear
            ? 'border-teal-500/60 bg-white/90 text-teal-700 dark:border-teal-400/40 dark:bg-[#03080f]/85 dark:text-teal-300'
            : zero
              ? 'border-slate-300 bg-white/90 text-slate-500 dark:border-slate-500/40 dark:bg-[#03080f]/85 dark:text-slate-400'
              : 'bg-white/95 text-slate-900 dark:bg-[#03080f]/85 dark:text-[color:var(--tag)]'
        }`}
        style={
          zero
            ? undefined
            : { '--tag': color, borderColor: color, boxShadow: `0 0 12px ${tint(color, 0.35)}` }
        }
      >
        {clear ? '✓' : count(value)}
      </span>
    </button>
  );
}
