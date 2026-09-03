/* eslint-disable react/prop-types */
import { memo } from 'react';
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

const SIDE_STYLE = {
  left: {
    container: 'left-3',
    reopenAnchor: 'left-0',
    reopenHidden: '-translate-x-5',
    origin: 'origin-left',
    shadow: 'dark:shadow-[12px_0_32px_rgba(2,6,23,0.52)]',
    closedTransform: '-translate-x-[105%]',
    OpenIcon: PanelLeftOpen,
    CloseIcon: PanelLeftClose,
  },
  right: {
    container: 'right-3',
    reopenAnchor: 'right-0',
    reopenHidden: 'translate-x-5',
    origin: 'origin-right',
    shadow: 'dark:shadow-[-12px_0_32px_rgba(2,6,23,0.52)]',
    closedTransform: 'translate-x-[105%]',
    OpenIcon: PanelRightOpen,
    CloseIcon: PanelRightClose,
  },
};

function MapSidePanel({
  side = 'left',
  width = 280,
  isOpen,
  onOpen,
  onClose,
  title,
  subtitle,
  onBack,
  openLabel,
  closeLabel,
  surfaceClassName = 'dark:bg-black',
  children,
}) {
  const style = SIDE_STYLE[side] || SIDE_STYLE.left;
  const { OpenIcon, CloseIcon } = style;
  // The close control sits inside the header on the left panel and beside the
  // title on the right one, matching how each side reads.
  const closeButton = (
    <button
      onClick={onClose}
      className="grid h-8 w-8 shrink-0 place-items-center rounded-lg border border-slate-200/50 bg-slate-100/60 text-slate-600 transition-all duration-200 hover:bg-slate-200 hover:text-slate-900 active:scale-90 dark:border-slate-500/35 dark:bg-[#243044] dark:text-slate-300 dark:hover:bg-[#2b384d] dark:hover:text-white"
      title={closeLabel}
      aria-label={closeLabel}
      aria-expanded={isOpen}
    >
      <CloseIcon className="h-4.5 w-4.5" />
    </button>
  );

  return (
    <div
      className={`absolute ${style.container} top-3 bottom-[56px] z-20 hidden max-w-[calc(100vw-1.5rem)] pointer-events-none lg:block`}
      style={{ width }}
    >
      <button
        onClick={onOpen}
        className={`absolute ${style.reopenAnchor} top-0 pointer-events-auto flex h-12 w-12 items-center justify-center rounded-xl border border-slate-300/50 bg-white/90 text-slate-800 shadow-xl backdrop-blur-md transition-[transform,opacity,background-color] duration-500 ease-[cubic-bezier(0.16,1,0.3,1)] hover:scale-105 hover:bg-white active:scale-95 dark:border-slate-500/40 dark:bg-[#1e293b] dark:text-slate-200 dark:hover:bg-[#243044]
          ${isOpen ? `${style.reopenHidden} scale-75 opacity-0 pointer-events-none` : 'translate-x-0 scale-100 opacity-100 delay-150'}`}
        title={openLabel}
        aria-label={openLabel}
        aria-expanded={isOpen}
      >
        <OpenIcon className="h-5 w-5 text-slate-500 dark:text-slate-300" />
      </button>

      <section
        className={`absolute inset-0 pointer-events-auto flex ${style.origin} flex-col overflow-hidden rounded-xl border border-slate-300 bg-slate-50 text-slate-950 shadow-2xl shadow-slate-950/35 transition-[transform,opacity,filter] duration-500 ease-[cubic-bezier(0.16,1,0.3,1)] dark:border-slate-500/50 ${surfaceClassName} dark:text-slate-100 ${style.shadow} dark:ring-1 dark:ring-white/[0.06]
          ${isOpen ? 'translate-x-0 scale-x-100 opacity-100 blur-0' : `${style.closedTransform} scale-x-95 opacity-0 blur-[2px] pointer-events-none`}`}
        aria-label={title}
        aria-hidden={!isOpen}
      >
        <div className="flex shrink-0 items-center justify-between gap-2.5 border-b border-slate-300 bg-white px-3 py-2 dark:border-slate-500/40 dark:bg-[#080b10]">
          {side === 'right' && closeButton}
          <div className="flex min-w-0 flex-1 items-center gap-2.5">
            {onBack && (
              <button
                onClick={onBack}
                className="grid h-8 w-8 shrink-0 place-items-center rounded-lg bg-slate-100/70 text-slate-600 transition-all duration-200 hover:-translate-x-0.5 hover:bg-slate-200 active:scale-90 dark:bg-[#243044] dark:text-slate-300 dark:hover:bg-[#2b384d]"
                title="Back to all areas"
                aria-label="Back to all areas"
              >
                <ArrowLeft className="h-4 w-4" />
              </button>
            )}
            <div className="min-w-0">
              <h2 className="break-words text-[15px] font-semibold leading-tight text-slate-900 [overflow-wrap:anywhere] dark:text-white">
                {title}
              </h2>
              <div className="break-words text-[9px] font-medium uppercase tracking-[0.16em] text-slate-500 [overflow-wrap:anywhere] dark:text-slate-400">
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
        className="h-8 w-full rounded-lg border border-slate-300 bg-white pl-8 pr-2.5 text-xs font-medium text-slate-900 shadow-sm outline-none transition-colors placeholder:text-slate-500 focus:border-cyan-500 focus:ring-2 focus:ring-cyan-500/15 dark:border-slate-500/40 dark:bg-[#111a2b] dark:text-slate-100"
      />
    </div>
  );
});

export default memo(MapSidePanel);
