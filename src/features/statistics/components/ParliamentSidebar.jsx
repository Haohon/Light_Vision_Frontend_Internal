/* eslint-disable react/prop-types */
import { RotateCcw } from 'lucide-react';
import MapSidePanel, { SidebarSearchInput } from '../../../components/map/MapSidePanel';
import ParliamentListRow from '../../../components/map/ParliamentListRow';
import { PanelEmptyState } from '../../../components/map/MapPanelPrimitives';
import { MAP_PANEL_WIDTH } from '../../../components/map/mapPanelLayout';
import { PANEL_BODY, PANEL_BUTTON, PANEL_STRIP } from '../../../components/map/mapPanelStyles';

const normalizeName = (value = '') =>
  String(value || '')
    .trim()
    .toUpperCase()
    .replace(/^P\.?\s*\d+\s*/i, '')
    .replace(/^PARLIMEN\s+/i, '')
    .trim();

// Width of the column a hidden panel leaves: its corner tab.
const HIDDEN_WIDTH = 44;
// The Live Map panel's width and solid surface (user, 1 Dec 2026: "align
// with the live map in terms of width and color").
const PANEL_WIDTH = MAP_PANEL_WIDTH;

/*
 * The area list, in the Live Map's own side panel (MapSidePanel): docked to the
 * menu bar, the left edge and the bottom of the window, the same header,
 * search box and equal-height rows. The page beside it scrolls; the panel does
 * not. Each row names its lanterns and issues only -- no On · Off · Fault
 * counts beside it (user, 3 Nov).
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
  return (
    <aside
      className="relative hidden h-full shrink-0 transition-[width] duration-500 ease-[cubic-bezier(0.16,1,0.3,1)] xl:block"
      style={{ width: showSidebar ? PANEL_WIDTH : HIDDEN_WIDTH }}
    >
      <MapSidePanel
        side="left"
        width={PANEL_WIDTH}
        isOpen={showSidebar}
        onOpen={() => setShowSidebar(true)}
        onClose={() => setShowSidebar(false)}
        title="Coverage Navigator"
        subtitle={`${filteredParliamentOptions.length} areas · ${selectedParliament || 'All Kuala Lumpur'}`}
        openLabel="Show Coverage Navigator"
        closeLabel="Hide Coverage Navigator"
      >
        <div className={`${PANEL_STRIP} border-b p-3`}>
          <SidebarSearchInput
            value={searchQuery}
            onChange={setSearchQuery}
            placeholder="Search area..."
          />
        </div>

        <div className={`${PANEL_BODY} flex flex-col gap-1 p-2`}>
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
                  fill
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
      </MapSidePanel>
    </aside>
  );
}
