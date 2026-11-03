/* eslint-disable react/prop-types */
import { PanelLeftClose, PanelLeftOpen, RotateCcw } from 'lucide-react';
import { SidebarSearchInput } from '../../../components/map/MapSidePanel';
import ParliamentListRow from '../../../components/map/ParliamentListRow';
import { PanelEmptyState } from '../../../components/map/MapPanelPrimitives';
import { PANEL_BUTTON, PANEL_STRIP } from '../../../components/map/mapPanelStyles';

const normalizeName = (value = '') =>
  String(value || '')
    .trim()
    .toUpperCase()
    .replace(/^P\.?\s*\d+\s*/i, '')
    .replace(/^PARLIMEN\s+/i, '')
    .trim();

// The Live Map's side-panel surface and header (MapSidePanel), as a static
// column: the Statistics page scrolls, so the panel sticks rather than slides.
const PANEL_SURFACE =
  'flex flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white/95 text-slate-950 shadow-[0_24px_70px_-30px_rgba(2,6,23,0.55)] backdrop-blur-xl dark:border-white/12 dark:bg-slate-950/85 dark:text-slate-100 dark:shadow-[0_24px_70px_-30px_rgba(0,0,0,0.95)]';
const ICON_BUTTON =
  'grid h-8 w-8 shrink-0 place-items-center rounded-lg border border-slate-200 bg-slate-100/70 text-slate-600 transition-all duration-200 hover:bg-slate-200 hover:text-slate-900 active:scale-90 dark:border-white/10 dark:bg-white/[0.04] dark:text-slate-400 dark:hover:bg-white/10 dark:hover:text-white';

/*
 * The area list, drawn like the Live Map's Coverage Navigator: the same row
 * (ParliamentListRow), search box, panel surface and header. Each row names
 * its lanterns and issues only -- no On · Off · Fault counts beside it (user,
 * 3 Nov).
 */
export default function ParliamentSidebar({
  filteredParliamentOptions,
  searchQuery,
  selectedParliament,
  setSearchQuery,
  setSelectedParliament,
  setShowSidebar,
  showSidebar,
}) {
  if (!showSidebar) {
    return (
      <aside className="hidden xl:block">
        <div className="sticky top-0">
          <button
            onClick={() => setShowSidebar(true)}
            className="flex h-11 w-11 items-center justify-center rounded-xl border border-slate-200 bg-white/90 text-slate-800 shadow-xl backdrop-blur-xl transition hover:scale-105 hover:bg-white active:scale-95 dark:border-white/15 dark:bg-slate-950/85 dark:text-slate-200 dark:hover:bg-slate-900"
            title="Show Coverage Navigator"
            aria-label="Show Coverage Navigator"
          >
            <PanelLeftOpen className="h-4.5 w-4.5 text-slate-500 dark:text-slate-300" />
          </button>
        </div>
      </aside>
    );
  }

  return (
    <aside className="hidden xl:block">
      <section
        className={`sticky top-0 max-h-[calc(100vh-8.5rem)] ${PANEL_SURFACE}`}
        aria-label="Coverage Navigator"
      >
        <div className="flex shrink-0 items-center justify-between gap-2.5 border-b border-slate-200 px-4 pb-3 pt-3.5 dark:border-white/10">
          <div className="min-w-0">
            <h2 className="break-words text-[16px] font-black leading-tight text-slate-900 [overflow-wrap:anywhere] dark:text-white">
              Coverage Navigator
            </h2>
            <div className="mt-0.5 break-words text-[10px] font-bold uppercase tracking-[0.16em] text-slate-600 [overflow-wrap:anywhere] dark:text-slate-400">
              {filteredParliamentOptions.length} areas · {selectedParliament || 'All Kuala Lumpur'}
            </div>
          </div>
          <button
            onClick={() => setShowSidebar(false)}
            className={ICON_BUTTON}
            title="Hide Coverage Navigator"
            aria-label="Hide Coverage Navigator"
          >
            <PanelLeftClose className="h-4.5 w-4.5" />
          </button>
        </div>

        <div className={`${PANEL_STRIP} border-b p-3`}>
          <SidebarSearchInput
            value={searchQuery}
            onChange={setSearchQuery}
            placeholder="Search area..."
          />
        </div>

        <div className="custom-scrollbar min-h-0 flex-1 overflow-y-auto bg-slate-50 p-2 dark:bg-transparent">
          {filteredParliamentOptions.length ? (
            filteredParliamentOptions.map((parliament) => {
              const isActive = normalizeName(selectedParliament) === normalizeName(parliament.name);
              return (
                <ParliamentListRow
                  key={parliament.name}
                  parliament={{ name: parliament.name, nodeCount: Number(parliament.total || 0) }}
                  isActive={isActive}
                  issues={Number(parliament.issues || 0)}
                  onSelect={() => setSelectedParliament(isActive ? '' : parliament.name)}
                />
              );
            })
          ) : (
            <PanelEmptyState>No area matches “{searchQuery}”.</PanelEmptyState>
          )}
        </div>

        <div className={`${PANEL_STRIP} border-t p-2.5`}>
          <button
            type="button"
            onClick={() => setSelectedParliament('')}
            disabled={!selectedParliament}
            className={`${PANEL_BUTTON} w-full`}
          >
            <RotateCcw className="h-3.5 w-3.5 text-sky-500 dark:text-sky-400" />
            Show all areas
          </button>
        </div>
      </section>
    </aside>
  );
}
