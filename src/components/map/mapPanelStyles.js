/*
|--------------------------------------------------------------------------
| Map Panel Styles
|--------------------------------------------------------------------------
| One visual language for the live, historical and incident sidebars, taken
| from the incident dashboard: a translucent near-black surface, hairline
| white borders, rounded-xl cards, tiny wide-tracked uppercase section labels,
| and colour reserved for meaning (status, fault type, selection).
|
| Every panel imports these tokens instead of writing its own colours, so a
| change here lands in all three modes at once. Light-theme values are kept
| alongside so the app's theme toggle keeps working.
|--------------------------------------------------------------------------
*/

// The map's side panels' surface (user, 1 Dec 2026). The map page's chrome is
// always dark; the panels were slate-950 at 85 % over the basemap, so they
// read near-black (#050818) over the dark map and navy (#212434) over the
// light one. Now one solid colour in both, a shade lighter than that navy.
export const MAP_PANEL_SURFACE = 'dark:bg-[#282b3c]';
// The collapsed panel's reopen tab, on the same surface.
export const MAP_PANEL_TAB_SURFACE = 'dark:bg-[#282b3c] dark:hover:bg-[#32364a]';

// The title of a field or section. It has to win against the rows underneath it
// at a glance, so it is the brightest text in the panel and a step larger than
// the row labels. Tracking is eased back from 0.16em: at 11px the wider setting
// spread these across the whole column and started wrapping. Contrast is ~19:1
// on the dark surface, against ~12.9:1 for the row text below it.
export const PANEL_HEADING =
  'text-[11px] font-black uppercase tracking-[0.13em] text-slate-900 dark:text-white';

// Band behind a title row, so a title reads as a divider between blocks rather
// than as another row in the list.
export const PANEL_HEADING_BAND = 'bg-slate-100/70 dark:bg-white/[0.04]';

// Scrolling body of a panel.
export const PANEL_BODY =
  'custom-scrollbar min-h-0 flex-1 overflow-y-auto bg-slate-50 dark:bg-transparent';

// Fixed strip at the top or bottom of a panel body.
export const PANEL_STRIP =
  'shrink-0 border-slate-200 bg-white dark:border-white/10 dark:bg-transparent';

// A resting card: list rows, tiles, filter rows, inner containers.
export const CARD =
  'rounded-xl border border-slate-200 bg-white dark:border-white/10 dark:bg-white/[0.02]';

// Interactive version of CARD.
export const CARD_INTERACTIVE = `${CARD} transition-colors hover:border-slate-300 hover:bg-slate-50 dark:hover:border-white/25 dark:hover:bg-white/[0.06]`;

// Selected state, shared by every selectable row in every mode.
export const CARD_SELECTED =
  'rounded-xl border border-sky-400/60 bg-sky-50 ring-1 ring-sky-400/20 dark:bg-sky-400/10 dark:ring-0';

// A row in a panel list -- an area, a group, an Operating state or issue row
// (user, 1 Dec 2026): no card of its own, so a list reads as one block with
// no boxes or gaps between its rows, as Site issues did. The box shows on
// hover, and stays on the selected row.
export const ROW_INTERACTIVE =
  'rounded-lg transition-colors hover:bg-slate-100 dark:hover:bg-white/[0.05]';
export const ROW_SELECTED = 'rounded-lg bg-sky-50 ring-1 ring-sky-400/60 dark:bg-sky-400/10';

// Muted inset container (evidence blocks, chart wells, control groups).
export const WELL =
  'rounded-xl border border-slate-200 bg-slate-50 dark:border-white/10 dark:bg-black/25';

// Primary and secondary text inside a card. TEXT_MUTED carries row hints and
// captions, so it stays a step below a heading but still clears 4.5:1.
export const TEXT_STRONG = 'text-slate-900 dark:text-slate-100';
export const TEXT_MUTED = 'text-slate-500 dark:text-slate-400';

// Semantic number colours, used identically across the three modes.
export const TONE = Object.freeze({
  // A lit lantern, dimmed or at full output -- DIM is not counted separately.
  // Amber rather than green so it matches the 3D lantern, which paints the
  // merged state with DIM's colours (see LANTERN_ON_COLORS in lanternPaint.js).
  on: 'text-[#8f6608] dark:text-[#f0c552]',
  // An unlit lantern at its last reading. A lantern that is not reporting is
  // NOT forced in here -- it keeps whichever state it last held -- so this is
  // only the genuinely-unlit population, painted the same blue as the map
  // (LANTERN_OFF_COLORS in lanternPaint.js).
  off: 'text-blue-600 dark:text-blue-400',
  affected: 'text-rose-600 dark:text-rose-400',
  recovered: 'text-emerald-600 dark:text-emerald-400',
  repeated: 'text-violet-600 dark:text-violet-400',
  neutral: 'text-slate-900 dark:text-white',
  muted: 'text-slate-500 dark:text-slate-400',
  info: 'text-sky-600 dark:text-sky-300',
  // A warning is not a fault -- the lantern is lit and doing its job -- so it
  // is never rose. Amber reads as "worth knowing" without joining the dispatch
  // colours.
  warn: 'text-amber-600 dark:text-amber-300',
});

// Segmented control (lens, step gap, map type).
export const SEGMENT_GROUP =
  'flex rounded-xl border border-slate-200 bg-slate-100 p-1 dark:border-white/10 dark:bg-white/[0.03]';
export const SEGMENT_ITEM =
  'flex-1 rounded-lg px-2 py-1.5 text-[11px] font-black uppercase tracking-wide transition-colors';
export const SEGMENT_ITEM_ON =
  'bg-sky-500 text-white shadow-[inset_0_0_0_1px_rgba(56,189,248,0.45)] dark:bg-sky-400/20 dark:text-sky-200';
export const SEGMENT_ITEM_OFF =
  'text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100';

// Small action button inside a panel.
export const PANEL_BUTTON =
  'flex items-center justify-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-2 text-[11px] font-black text-slate-700 transition hover:bg-slate-50 active:scale-95 disabled:opacity-40 dark:border-white/10 dark:bg-white/[0.03] dark:text-slate-200 dark:hover:bg-white/[0.08]';
export const PANEL_BUTTON_PRIMARY =
  'flex items-center justify-center gap-2 rounded-xl bg-sky-500 px-3 py-2 text-[12px] font-black text-slate-950 transition hover:bg-sky-400 active:scale-95 disabled:opacity-60';

export default {
  PANEL_HEADING,
  PANEL_BODY,
  PANEL_STRIP,
  CARD,
  CARD_INTERACTIVE,
  CARD_SELECTED,
  WELL,
  TONE,
};
