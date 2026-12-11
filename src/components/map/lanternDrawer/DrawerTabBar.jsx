/* eslint-disable react/prop-types */
import { DetailPanelHeader } from './drawerParts';

/*
 * The right-hand column's top row: its tabs and the close button, or only a
 * "Field Report" heading when the report is all the column shows. Moved
 * verbatim out of LanternDetailsDrawer.jsx (10 Dec 2026, john: "Split the
 * giant files bit by bit"); every value it reads is a prop of the same name,
 * and closeButton is the drawer's close button, or false in the compact
 * layout where it is pinned to the drawer's corner instead.
 */
export default function DrawerTabBar({
  activeDetailTab,
  closeButton,
  detailPanelDomId,
  detailTabDomId,
  detailTabs,
  fieldReportOnly,
  onDetailTabKeyDown,
  setActiveDetailTab,
  tabStopId,
}) {
  return fieldReportOnly ? (
    <div className="mb-2 flex min-w-0 items-start gap-2">
      <div className="min-w-0 flex-1">
        <DetailPanelHeader title="Field Report" subtitle="Problems the field team found on site" />
      </div>
      {closeButton}
    </div>
  ) : (
    <div className="mb-2 flex min-w-0 items-center gap-2">
      <div
        role="tablist"
        aria-label="Lantern detail views"
        className={`grid min-w-0 flex-1 gap-1 ${
          detailTabs.length > 3
            ? 'grid-cols-[minmax(0,1.35fr)_minmax(0,1fr)_minmax(0,1fr)_minmax(0,1fr)]'
            : 'grid-cols-[minmax(0,1.35fr)_minmax(0,1fr)_minmax(0,1fr)]'
        }`}
      >
        {detailTabs.map((tab) => {
          const selected = activeDetailTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              role="tab"
              id={detailTabDomId(tab.id)}
              aria-selected={selected}
              aria-controls={detailPanelDomId(tab.id)}
              tabIndex={tab.id === tabStopId ? 0 : -1}
              onClick={() => setActiveDetailTab(tab.id)}
              onKeyDown={onDetailTabKeyDown}
              className={`min-w-0 truncate rounded-lg border px-2 py-1.5 text-[10px] sm:text-[11px] font-black uppercase tracking-[0.08em] transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-400/70 active:scale-[0.98] ${
                selected
                  ? 'border-sky-500 bg-sky-600 text-white shadow-[0_0_16px_-4px_rgba(56,189,248,0.85)] dark:border-sky-300/70 dark:bg-sky-500 dark:text-slate-950'
                  : 'cursor-pointer border-slate-200/80 bg-white/70 text-slate-600 hover:bg-slate-100 hover:text-slate-900 dark:border-slate-700/70 dark:bg-slate-900/70 dark:text-slate-300 dark:hover:bg-slate-800 dark:hover:text-white'
              }`}
            >
              {tab.label}
            </button>
          );
        })}
      </div>
      {closeButton}
    </div>
  );
}
