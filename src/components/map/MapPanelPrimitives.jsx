/* eslint-disable react/prop-types */
import { memo, useContext } from 'react';
import { ChevronDown, ChevronRight } from 'lucide-react';
import {
  PANEL_HEADING_BAND,
  CARD,
  CARD_INTERACTIVE,
  CARD_SELECTED,
  MAP_PANEL_SURFACE,
  PANEL_HEADING,
  ROW_INTERACTIVE,
  ROW_SELECTED,
  SEGMENT_GROUP,
  SEGMENT_ITEM,
  SEGMENT_ITEM_OFF,
  SEGMENT_ITEM_ON,
  TEXT_MUTED,
  TEXT_STRONG,
  TONE,
} from './mapPanelStyles';
import { MAP_PANEL_DOCK, MAP_PANEL_WIDTH } from './mapPanelLayout';
import { PanelHintsContext, hintTitle } from './panelHintsContext';

/*
|--------------------------------------------------------------------------
| Map Panel Primitives
|--------------------------------------------------------------------------
| The pieces every map sidebar is built from. Live, historical and incidents
| render the *same* components here, so the three tabs cannot drift apart:
| a summary tile, a legend-as-filter row, a navigable list row, a collapsible
| section, a segmented control, and the empty/hint states.
|--------------------------------------------------------------------------
*/

// Dot equivalents of the TONE text colours, for legends.
const TONE_DOT = Object.freeze({
  on: 'bg-[#eab308]',
  off: 'bg-blue-500',
  affected: 'bg-rose-500',
  recovered: 'bg-emerald-500',
  repeated: 'bg-violet-500',
  muted: 'bg-slate-400',
  neutral: 'bg-slate-500',
  info: 'bg-sky-400',
});

/** Tiny wide-tracked label above a group. `action` sits on the right. */
export const PanelHeading = memo(function PanelHeading({ children, action, className = '' }) {
  return (
    <div
      className={`flex items-center justify-between gap-2 border-b border-slate-200 pb-1.5 dark:border-white/[0.07] ${className}`}
    >
      <h3 className={PANEL_HEADING}>{children}</h3>
      {action}
    </div>
  );
});

/** Big number + caption. Used for every "how many" readout. */
export const SummaryTile = memo(function SummaryTile({
  label,
  value,
  tone = 'neutral',
  isActive = false,
  onClick,
  title,
}) {
  const body = (
    <>
      <strong
        className={`block text-lg font-black leading-none tabular-nums ${TONE[tone] || TONE.neutral}`}
      >
        {value}
      </strong>
      <span className={`mt-1 block text-[10px] font-bold uppercase tracking-wide ${TEXT_MUTED}`}>
        {label}
      </span>
    </>
  );

  if (!onClick) {
    return <div className={`${CARD} px-2.5 py-2`}>{body}</div>;
  }

  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={isActive}
      title={title}
      className={`${isActive ? CARD_SELECTED : CARD_INTERACTIVE} px-2.5 py-2 text-left active:scale-[0.98]`}
    >
      {body}
    </button>
  );
});

/**
 * A legend row that is also the filter. The swatch explains a map symbol, the
 * count says how much of it there is, and clicking narrows the map — one row
 * doing all three is what keeps the right-hand panels short.
 */
const formatCount = (count) => (typeof count === 'number' ? count.toLocaleString() : count);

function FilterRowContent({ swatch, label, hint: rowHint, count, countTone }) {
  const hint = useContext(PanelHintsContext) === true ? rowHint : null;
  return (
    <>
      {swatch}
      <span className="min-w-0 flex-1">
        {/* Wrapped, never cut short: the hint is the row's explanation. */}
        <span className={`block break-words text-[12px] font-bold leading-snug ${TEXT_STRONG}`}>
          {label}
        </span>
        {hint && (
          <span className={`block break-words text-[10px] leading-snug ${TEXT_MUTED}`}>{hint}</span>
        )}
      </span>
      {count !== null && count !== undefined && (
        <span
          className={`shrink-0 text-[13px] font-black tabular-nums ${TONE[countTone] || TONE.muted}`}
        >
          {formatCount(count)}
        </span>
      )}
    </>
  );
}

export const FilterRow = memo(function FilterRow({
  swatch,
  label,
  hint,
  count,
  countTone = 'muted',
  isActive = false,
  onSelect,
  title,
}) {
  const hintMode = useContext(PanelHintsContext);
  return (
    <button
      type="button"
      onClick={onSelect}
      aria-pressed={isActive}
      title={hintTitle(hintMode, title, hint)}
      className={`flex w-full items-center gap-2.5 px-2 py-1.5 text-left active:scale-[0.99] ${isActive ? ROW_SELECTED : ROW_INTERACTIVE}`}
    >
      <FilterRowContent
        swatch={swatch}
        label={label}
        hint={hint}
        count={count}
        countTone={countTone}
      />
    </button>
  );
});

/**
 * A FilterRow with a breakdown folded under it. The row still filters when
 * pressed; the chevron is its own button, so opening the breakdown never
 * changes what the map shows. The children are FilterSubRows, hung off a
 * guide line that starts under the row's swatch.
 */
export const ExpandableFilterRow = memo(function ExpandableFilterRow({
  swatch,
  label,
  hint,
  count,
  countTone = 'muted',
  isActive = false,
  onSelect,
  title,
  isExpanded = false,
  onToggleExpanded,
  expandTitle,
  children,
}) {
  const hintMode = useContext(PanelHintsContext);
  return (
    <div>
      <div
        className={`flex items-stretch overflow-hidden transition-colors ${
          isActive ? CARD_SELECTED : `${CARD} hover:border-slate-300 dark:hover:border-white/25`
        }`}
      >
        <button
          type="button"
          onClick={onSelect}
          aria-pressed={isActive}
          title={hintTitle(hintMode, title, hint)}
          className="flex min-w-0 flex-1 items-center gap-2.5 px-2.5 py-2 text-left transition-colors hover:bg-black/[0.03] dark:hover:bg-white/[0.06]"
        >
          <FilterRowContent
            swatch={swatch}
            label={label}
            hint={hint}
            count={count}
            countTone={countTone}
          />
        </button>
        <button
          type="button"
          onClick={onToggleExpanded}
          aria-expanded={isExpanded}
          aria-label={expandTitle}
          title={expandTitle}
          className="flex w-9 shrink-0 items-center justify-center border-l border-slate-200 transition-colors hover:bg-black/[0.03] dark:border-white/10 dark:hover:bg-white/[0.06]"
        >
          <ChevronDown
            className={`h-4 w-4 text-slate-500 transition-transform duration-300 dark:text-slate-300 ${isExpanded ? 'rotate-180' : ''}`}
          />
        </button>
      </div>
      <div
        className={`grid transition-all duration-300 ease-in-out ${isExpanded ? 'grid-rows-[1fr] opacity-100' : 'grid-rows-[0fr] opacity-0'}`}
      >
        <div className="overflow-hidden">
          <div className="ml-[14px] mt-1.5 space-y-0.5 border-l border-slate-200 pl-2 dark:border-white/10">
            {children}
          </div>
        </div>
      </div>
    </div>
  );
});

/**
 * One line of an ExpandableFilterRow's breakdown. Lighter than a FilterRow --
 * no card of its own -- so it reads as part of the row above it. Without
 * `onSelect` it is a plain readout: used for rows that explain but cannot
 * filter, such as categories nothing records yet.
 */
export const FilterSubRow = memo(function FilterSubRow({
  label,
  hint: rowHint,
  badge,
  count,
  countTone = 'muted',
  isActive = false,
  onSelect,
  title,
}) {
  const hintMode = useContext(PanelHintsContext);
  const hint = hintMode === true ? rowHint : null;
  const rowTitle = hintTitle(hintMode, title, rowHint);
  const content = (
    <>
      <span className="min-w-0 flex-1">
        <span className="flex min-w-0 items-center gap-1.5">
          <span
            className={`min-w-0 break-words text-[11.5px] font-bold leading-snug ${onSelect ? TEXT_STRONG : TEXT_MUTED}`}
          >
            {label}
          </span>
          {badge && (
            <span className="shrink-0 rounded-full border border-slate-300 px-1.5 text-[9px] font-black uppercase leading-[14px] tracking-wide text-slate-500 dark:border-white/15 dark:text-slate-400">
              {badge}
            </span>
          )}
        </span>
        {hint && <span className={`block text-[10px] leading-snug ${TEXT_MUTED}`}>{hint}</span>}
      </span>
      {count !== null && count !== undefined && (
        <span
          className={`shrink-0 text-[12px] font-black tabular-nums ${TONE[countTone] || TONE.muted}`}
        >
          {formatCount(count)}
        </span>
      )}
    </>
  );
  const layout = 'flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left';

  if (!onSelect)
    return (
      <div className={layout} title={rowTitle}>
        {content}
      </div>
    );

  return (
    <button
      type="button"
      onClick={onSelect}
      aria-pressed={isActive}
      title={rowTitle}
      className={`${layout} ${isActive ? ROW_SELECTED : ROW_INTERACTIVE}`}
    >
      {content}
    </button>
  );
});

/** Round or pin-shaped map-marker swatch, matching what the map draws. */
export const MarkerSwatch = memo(function MarkerSwatch({ color, shape = 'disc', children }) {
  // A light: the incident map's status light, a dot with its glow.
  if (shape === 'light')
    return (
      <span
        className="relative flex h-6 w-6 shrink-0 items-center justify-center"
        aria-hidden="true"
      >
        <span
          className="absolute inset-[3px] rounded-full opacity-40 blur-[3px]"
          style={{ backgroundColor: color }}
        />
        <span
          className="relative h-2.5 w-2.5 rounded-full ring-1 ring-white/70"
          style={{ backgroundColor: color }}
        />
      </span>
    );
  // A ring: the incident map's history marks (New, Reoccurring) circle the
  // marker rather than fill it.
  if (shape === 'ring')
    return (
      <span
        className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full border-[2.5px] text-[9.5px] font-black"
        style={{ borderColor: color, color }}
      >
        {children}
      </span>
    );
  return (
    <span
      className={`flex h-6 w-6 shrink-0 items-center justify-center border-2 border-white/85 text-[10px] font-black text-white ${shape === 'pin' ? 'rounded-full rounded-bl-[3px] rotate-45' : 'rounded-full'}`}
      style={{ backgroundColor: color }}
    >
      <span className={shape === 'pin' ? '-rotate-45' : ''}>{children}</span>
    </span>
  );
});

/** Square tinted tile behind a fault-type or incident-type glyph. */
export const GlyphTile = memo(function GlyphTile({ color, children, size = 'h-6 w-6' }) {
  return (
    <span
      className={`flex ${size} shrink-0 items-center justify-center rounded-lg`}
      style={{ backgroundColor: `${color}22`, border: `1px solid ${color}66` }}
    >
      {children}
    </span>
  );
});

/** Coloured dot used where a full swatch would be too heavy. */
export const StatusDot = memo(function StatusDot({ className = '', color }) {
  return (
    <span
      aria-hidden="true"
      className={`h-2 w-2 shrink-0 rounded-full ${className}`}
      style={color ? { backgroundColor: color } : undefined}
    />
  );
});

/**
 * One navigable row in a WHERE list: leading mark, title, sub-line, trailing
 * counts, chevron. Identical in all three left-hand panels.
 *
 * The sub-line runs the full width under the title and the counts (user, 27
 * Oct: it was cut short with "..."); beside the three count columns it had
 * room for about 15 characters and wrapped over three lines.
 *
 * `fill`: one fixed height for every row, whatever its text, with a larger
 * title -- for a short list of equal rows. (Rows that shared the panel's
 * height came out ~87 px each on a tall screen: too big, user 2 Nov.)
 */
export const PanelListRow = memo(function PanelListRow({
  lead,
  title,
  subtitle,
  trailing,
  isActive = false,
  onSelect,
  onPrefetch,
  label,
  hint,
  fill = false,
}) {
  return (
    <button
      type="button"
      onPointerEnter={onPrefetch}
      onFocus={onPrefetch}
      onClick={onSelect}
      aria-pressed={isActive}
      aria-label={label}
      title={hint}
      className={`grid w-full grid-cols-[auto_minmax(0,1fr)_auto_auto] items-center gap-x-2.5 gap-y-0.5 text-left active:scale-[0.99] ${fill ? 'h-12 shrink-0 content-center px-3.5' : 'mb-1 px-3 py-2.5'} ${isActive ? ROW_SELECTED : ROW_INTERACTIVE}`}
    >
      <span className={`col-start-1 row-start-1 flex items-center ${subtitle ? 'row-span-2' : ''}`}>
        {lead}
      </span>
      <span
        className={`col-start-2 row-start-1 min-w-0 break-words font-black leading-snug ${fill ? 'text-[15px]' : 'text-[13px]'} ${TEXT_STRONG}`}
      >
        {title}
      </span>
      <span className="col-start-3 row-start-1 flex items-center">{trailing}</span>
      <ChevronRight
        className={`col-start-4 row-start-1 h-4 w-4 shrink-0 ${subtitle ? 'row-span-2' : ''} ${isActive ? 'text-sky-500 dark:text-sky-300' : 'text-slate-400 dark:text-slate-600'}`}
      />
      {subtitle && (
        <span
          className={`col-start-2 col-end-4 row-start-2 min-w-0 break-words text-[11px] leading-snug ${TEXT_MUTED}`}
        >
          {subtitle}
        </span>
      )}
    </button>
  );
});

/** The affected / recovered / repeated triplet, colour-coded not labelled. */
export const CountTriplet = memo(function CountTriplet({
  values,
  tones = ['affected', 'recovered', 'repeated'],
  title,
}) {
  return (
    <span
      className="flex shrink-0 items-center gap-1.5 text-[12px] leading-none tabular-nums"
      title={title}
    >
      {values.map((value, index) => (
        <span
          key={index}
          className={`w-[4ch] shrink-0 text-right font-black ${TONE[tones[index]] || TONE.muted}`}
        >
          {value}
        </span>
      ))}
    </span>
  );
});

/**
 * Names the colours a CountTriplet uses. The triplet stays unlabelled so a row
 * keeps its height; this single line under the search box is what makes it
 * readable at a glance.
 */
export const CountLegend = memo(function CountLegend({ items }) {
  return (
    <div className="mt-2 flex items-center justify-end gap-3">
      {items.map(([label, tone]) => (
        <span key={label} className="flex items-center gap-1">
          <StatusDot className={TONE_DOT[tone] || TONE_DOT.muted} />
          <span className={`text-[10px] font-bold uppercase tracking-wider ${TEXT_MUTED}`}>
            {label}
          </span>
        </span>
      ))}
    </div>
  );
});

/** Collapsible section, replacing each mode's own accordion. */
// `icon` (a lucide component) stands in for the accent dot, coloured by
// `iconClassName` -- a literal text- class, so Tailwind generates it.
export const PanelSection = memo(function PanelSection({
  label,
  count = null,
  isOpen,
  onToggle,
  accentClass = 'bg-slate-400',
  icon: Icon = null,
  iconClassName = 'text-slate-400',
  children,
}) {
  return (
    <section className="border-b border-slate-200 dark:border-white/[0.07]">
      <button
        type="button"
        onClick={onToggle}
        aria-expanded={isOpen}
        className={`group flex w-full items-center justify-between gap-2 border-b border-slate-200 px-3 py-3 text-left transition-colors hover:brightness-110 dark:border-white/[0.07] ${PANEL_HEADING_BAND}`}
      >
        <span className="flex min-w-0 items-center gap-2.5">
          {Icon ? (
            <Icon className={`h-4 w-4 shrink-0 ${iconClassName}`} aria-hidden="true" />
          ) : (
            <StatusDot className={`${accentClass} h-2.5 w-2.5`} />
          )}
          <span className={PANEL_HEADING}>{label}</span>
        </span>
        <span className="flex shrink-0 items-center gap-2">
          {count !== null && (
            <span
              className={`rounded-full border px-2 py-0.5 text-[11px] font-black leading-none tabular-nums ${
                count > 0
                  ? 'border-rose-400/40 bg-rose-500/10 text-rose-600 dark:text-rose-300'
                  : 'border-slate-300/40 bg-slate-500/10 text-slate-600 dark:border-white/15 dark:text-slate-300'
              }`}
            >
              {count}
            </span>
          )}
          <ChevronDown
            className={`h-4 w-4 transition-transform duration-300 ${isOpen ? 'rotate-180' : ''} text-slate-500 dark:text-slate-300`}
          />
        </span>
      </button>
      <div
        className={`grid transition-all duration-300 ease-in-out ${isOpen ? 'grid-rows-[1fr] opacity-100' : 'grid-rows-[0fr] opacity-0'}`}
      >
        <div className="overflow-hidden">
          <div className="space-y-2 px-3 pb-3">{children}</div>
        </div>
      </div>
    </section>
  );
});

/** Segmented control: two or three mutually exclusive choices. */
export const SegmentedControl = memo(function SegmentedControl({
  options,
  value,
  onChange,
  ariaLabel,
  className = '',
}) {
  return (
    <div role="group" aria-label={ariaLabel} className={`${SEGMENT_GROUP} ${className}`}>
      {options.map((option) => {
        const isOn = value === option.value;
        return (
          <button
            key={option.value}
            type="button"
            onClick={() => onChange(option.value)}
            aria-pressed={isOn}
            title={option.title}
            className={`${SEGMENT_ITEM} ${isOn ? SEGMENT_ITEM_ON : SEGMENT_ITEM_OFF}`}
          >
            {option.label}
          </button>
        );
      })}
    </div>
  );
});

/** Dashed placeholder for "nothing here", used instead of bare text. */
export const PanelEmptyState = memo(function PanelEmptyState({ children }) {
  return (
    <p
      className={`rounded-xl border border-dashed border-slate-300 p-4 text-center text-[12px] ${TEXT_MUTED} dark:border-white/10`}
    >
      {children}
    </p>
  );
});

/**
 * Stand-in for a side panel whose code is still arriving. The lazy mode panels
 * used `Suspense fallback={null}`, so switching tab collapsed the layout to a
 * bare map for as long as the chunk took. Holding the panel's shape instead
 * keeps the switch feeling immediate.
 */
export const MapPanelSkeleton = memo(function MapPanelSkeleton({
  side = 'left',
  title = 'Loading…',
  bottomInset = 0,
  rows = 6,
}) {
  const dock = MAP_PANEL_DOCK[side] || MAP_PANEL_DOCK.left;
  return (
    <div
      className={`absolute ${dock.edge} top-0 z-20 hidden max-w-full pointer-events-none lg:block`}
      style={{ width: MAP_PANEL_WIDTH, bottom: bottomInset }}
      aria-hidden="true"
    >
      <section
        className={`flex h-full flex-col overflow-hidden bg-white/95 ${dock.shadow} backdrop-blur-xl ${MAP_PANEL_SURFACE}`}
      >
        <div className="shrink-0 border-b border-slate-200 px-4 pb-3 pt-3.5 dark:border-white/10">
          <div className={PANEL_HEADING}>{title}</div>
          <div className="mt-2 h-2 w-24 animate-pulse rounded bg-slate-200 dark:bg-white/10" />
        </div>
        <div className="space-y-2 p-3">
          {Array.from({ length: rows }, (_, index) => (
            <div
              key={index}
              className="h-12 animate-pulse rounded-xl bg-slate-100 dark:bg-white/[0.04]"
              style={{ animationDelay: `${index * 90}ms` }}
            />
          ))}
        </div>
      </section>
    </div>
  );
});

/** Footer nudge, e.g. "click a marker for details". */
export const PanelFooterHint = memo(function PanelFooterHint({ icon: Icon, children }) {
  return (
    <footer
      className={`flex shrink-0 items-center gap-2 border-t border-slate-200 bg-white px-3 py-2.5 text-[10px] font-bold uppercase tracking-wider ${TEXT_MUTED} dark:border-white/10`}
    >
      {Icon && <Icon className="h-3 w-3 shrink-0" />}
      {children}
    </footer>
  );
});

export default {
  PanelHeading,
  MapPanelSkeleton,
  CountLegend,
  SummaryTile,
  FilterRow,
  ExpandableFilterRow,
  FilterSubRow,
  MarkerSwatch,
  GlyphTile,
  StatusDot,
  PanelListRow,
  CountTriplet,
  PanelSection,
  SegmentedControl,
  PanelEmptyState,
  PanelFooterHint,
};
