/* eslint-disable react/prop-types */
import { memo } from 'react';
import { MAP_PANEL_DOCK, MAP_PANEL_WIDTH } from './mapPanelLayout';
import { MAP_PANEL_SURFACE, MAP_PANEL_TAB_SURFACE } from './mapPanelStyles';
import {
  ArrowLeft,
  PanelLeftClose,
  PanelLeftOpen,
  PanelRightClose,
  PanelRightOpen,
  Search,
} from 'lucide-react';

// The live and historical navigators are different tools over the same map, so
// they share one shell: the collapsed reopen affordance, the slide-in section,
// and the header with its optional back button. Only the body differs.
//
// The panels dock against the menu bar, their screen edge and the bottom of the
// window (MAP_PANEL_DOCK). A hidden panel leaves a tab in its top corner.

const SIDE_STYLE = {
  left: {
    ...MAP_PANEL_DOCK.left,
    reopenAnchor: 'left-0',
    reopenHidden: '-translate-x-5',
    tabCorners: 'rounded-r-xl',
    origin: 'origin-left',
    closedTransform: '-translate-x-[105%]',
    OpenIcon: PanelLeftOpen,
    CloseIcon: PanelLeftClose,
  },
  right: {
    ...MAP_PANEL_DOCK.right,
    reopenAnchor: 'right-0',
    reopenHidden: 'translate-x-5',
    tabCorners: 'rounded-l-xl',
    origin: 'origin-right',
    closedTransform: 'translate-x-[105%]',
    OpenIcon: PanelRightOpen,
    CloseIcon: PanelRightClose,
  },
};

function MapSidePanel({
  side = 'left',
  width = MAP_PANEL_WIDTH,
  bottomInset = 0,
  isOpen,
  onOpen,
  onClose,
  title,
  subtitle,
  onBack,
  openLabel,
  closeLabel,
  // One solid colour over the dark and light basemaps alike (mapPanelStyles).
  surfaceClassName = MAP_PANEL_SURFACE,
  // The reopen tab's, matching the panel.
  tabSurfaceClassName = MAP_PANEL_TAB_SURFACE,
  children,
}) {
  const style = SIDE_STYLE[side] || SIDE_STYLE.left;
  const { OpenIcon, CloseIcon } = style;
  // The close control sits inside the header on the left panel and beside the
  // title on the right one, matching how each side reads.
  const closeButton = (
    <button
      onClick={onClose}
      className="grid h-8 w-8 shrink-0 place-items-center rounded-lg border border-slate-200 bg-slate-100/70 text-slate-600 transition-all duration-200 hover:bg-slate-200 hover:text-slate-900 active:scale-90 dark:border-white/10 dark:bg-white/[0.04] dark:text-slate-400 dark:hover:bg-white/10 dark:hover:text-white"
      title={closeLabel}
      aria-label={closeLabel}
      aria-expanded={isOpen}
    >
      <CloseIcon className="h-4.5 w-4.5" />
    </button>
  );

  return (
    <div
      className={`absolute ${style.edge} top-0 z-20 hidden max-w-full pointer-events-none lg:block`}
      style={{ width, bottom: bottomInset }}
    >
      <button
        onClick={onOpen}
        className={`absolute ${style.reopenAnchor} top-0 pointer-events-auto flex h-11 w-11 items-center justify-center ${style.tabCorners} bg-white/90 text-slate-800 shadow-xl backdrop-blur-xl transition-[transform,opacity,background-color] duration-500 ease-[cubic-bezier(0.16,1,0.3,1)] hover:bg-white active:scale-95 ${tabSurfaceClassName} dark:text-slate-200
          ${isOpen ? `${style.reopenHidden} scale-75 opacity-0 pointer-events-none` : 'translate-x-0 scale-100 opacity-100 delay-150'}`}
        title={openLabel}
        aria-label={openLabel}
        aria-expanded={isOpen}
      >
        <OpenIcon className="h-4.5 w-4.5 text-slate-500 dark:text-slate-300" />
      </button>

      <section
        className={`absolute inset-0 pointer-events-auto flex ${style.origin} flex-col overflow-hidden bg-white/95 text-slate-950 ${style.shadow} backdrop-blur-xl transition-[transform,opacity,filter] duration-500 ease-[cubic-bezier(0.16,1,0.3,1)] ${surfaceClassName} dark:text-slate-100
          ${isOpen ? 'translate-x-0 scale-x-100 opacity-100 blur-0' : `${style.closedTransform} scale-x-95 opacity-0 blur-[2px] pointer-events-none`}`}
        aria-label={title}
        aria-hidden={!isOpen}
      >
        <div className="flex shrink-0 items-center justify-between gap-2.5 border-b border-slate-200 px-4 pb-3 pt-3.5 dark:border-white/10">
          {side === 'right' && closeButton}
          <div className="flex min-w-0 flex-1 items-center gap-2.5">
            {onBack && (
              <button
                onClick={onBack}
                className="grid h-8 w-8 shrink-0 place-items-center rounded-lg border border-slate-200 bg-slate-100/70 text-slate-600 transition-all duration-200 hover:-translate-x-0.5 hover:bg-slate-200 active:scale-90 dark:border-white/10 dark:bg-white/[0.04] dark:text-slate-400 dark:hover:bg-white/10 dark:hover:text-white"
                title="Back to all areas"
                aria-label="Back to all areas"
              >
                <ArrowLeft className="h-4 w-4" />
              </button>
            )}
            <div className="min-w-0">
              <h2 className="break-words text-[16px] font-black leading-tight text-slate-900 [overflow-wrap:anywhere] dark:text-white">
                {title}
              </h2>
              <div className="mt-0.5 break-words text-[10px] font-bold uppercase tracking-[0.16em] text-slate-600 [overflow-wrap:anywhere] dark:text-slate-400">
                {subtitle}
              </div>
            </div>
          </div>
          {side === 'left' && closeButton}
        </div>

        {children}
      </section>
    </div>
  );
}

export const SidebarSearchInput = memo(function SidebarSearchInput({
  value,
  onChange,
  placeholder,
}) {
  return (
    <div className="relative">
      <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-500 dark:text-slate-400" />
      <input
        value={value}
        onChange={(event) => onChange(event.target.value)}
        placeholder={placeholder}
        className="h-9 w-full rounded-xl border border-slate-200 bg-white pl-8 pr-2.5 text-[12px] font-medium text-slate-900 outline-none transition-colors placeholder:text-slate-500 focus:border-sky-400 focus:ring-2 focus:ring-sky-400/15 dark:border-white/10 dark:bg-black/30 dark:text-slate-100 dark:placeholder:text-slate-600"
      />
    </div>
  );
});

export default memo(MapSidePanel);
