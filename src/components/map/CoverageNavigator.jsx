/* eslint-disable react/prop-types */
import { memo, useEffect, useMemo, useRef, useState } from 'react';
import { RotateCcw, Settings } from 'lucide-react';
import MapSidePanel, { SidebarSearchInput } from './MapSidePanel';
import ParliamentListRow from './ParliamentListRow';
import {
  PanelEmptyState,
  PanelHeading,
  PanelListRow,
  SegmentedControl,
  StatusDot,
} from './MapPanelPrimitives';
import {
  PANEL_BODY,
  PANEL_BUTTON,
  PANEL_HEADING,
  PANEL_STRIP,
  TEXT_MUTED,
  TEXT_STRONG,
  TONE,
  WELL,
} from './mapPanelStyles';
import { ISSUE_DENSITY_BANDS } from '../../features/map/mapConstants';

// WHERE only: this panel navigates geography. Live status and issue filtering
// live in the right-hand panel, next to the counts they act on.

// An area's lanterns that are on, as a whole percent. A share that rounds to
// an end it has not reached reads "<1%" / ">99%", never a false 0% or 100%.
const formatOnShare = (on, total) => {
  if (!total) return '—';
  const share = (on / total) * 100;
  if (share > 0 && share < 1) return '<1%';
  if (share > 99 && share < 100) return '>99%';
  return `${Math.round(share)}%`;
};

function CoverageNavigator({
  bottomInset,
  filteredParliaments,
  getGroupName,
  getLanternDisplayId,
  getLanternStateInfo,
  getStateBadgeClass,
  onBackToAreas,
  onOpenLanternDetails,
  parliaments,
  prefetchParliament,
  isLiveDataLoading,
  isLiveDataRefreshing,
  isLiveDataUnavailable = false,
  liveSnapshotAt,
  searchQuery,
  searchResults,
  selectedGroup,
  selectedParliament,
  selectedParliamentData,
  selectedParliamentGroups,
  selectGroup,
  selectParliament,
  setSearchQuery,
  setShowZonesPanel,
  showZonesPanel,
  // Map controls that used to live in the right-click quick tab.
  activeIssueColorFilter,
  setActiveIssueColorFilter,
  mapType,
  changeMapType,
  resetSelection,
  fullMapLanternDisplayMode,
  onFullMapLanternModeToggle,
  fullMapLanternModeVisible,
}) {
  const listScrollRef = useRef(null);
  // Until the live data is in, an area's counts are unknown, never 0.
  const countsUnknown = isLiveDataUnavailable
    ? 'Lantern count unavailable'
    : isLiveDataLoading
      ? 'Loading lantern count…'
      : false;
  const [showMapSettings, setShowMapSettings] = useState(false);
  // The shares cover the picked group, or the whole area when none is picked.
  const areaGroupTotals = useMemo(() => {
    const groups = selectedParliamentData?.groups || [];
    const picked = selectedGroup ? groups.filter((group) => group.name === selectedGroup) : [];
    return (picked.length ? picked : groups).reduce(
      (sum, group) => ({
        ...sum,
        total: sum.total + (group.total || 0),
        on: sum.on + (group.on || 0),
        off: sum.off + (group.off || 0),
        // Lantern fault + Node fault only (user, 10 Nov).
        fault: sum.fault + (group.deviceFaults ?? 0),
      }),
      {
        scope: picked.length ? selectedGroup : 'Whole area',
        total: 0,
        on: 0,
        off: 0,
        fault: 0,
      },
    );
  }, [selectedParliamentData, selectedGroup]);

  useEffect(() => {
    if (listScrollRef.current) {
      listScrollRef.current.scrollTop = 0;
    }
  }, [selectedParliament]);
  const snapshotTime =
    liveSnapshotAt && !Number.isNaN(new Date(liveSnapshotAt).getTime())
      ? new Intl.DateTimeFormat('en-GB', {
          timeZone: 'Asia/Kuala_Lumpur',
          hour: '2-digit',
          minute: '2-digit',
          second: '2-digit',
          hour12: false,
        }).format(new Date(liveSnapshotAt))
      : null;

  return (
    <MapSidePanel
      side="left"
      isOpen={showZonesPanel}
      onOpen={() => setShowZonesPanel(true)}
      onClose={() => setShowZonesPanel(false)}
      bottomInset={bottomInset}
      onBack={selectedParliamentData ? onBackToAreas : null}
      title={selectedParliamentData ? selectedParliamentData.name : 'Coverage Navigator'}
      subtitle={
        isLiveDataUnavailable
          ? 'Live data unavailable · retrying'
          : isLiveDataLoading
            ? 'Loading trusted live snapshot…'
            : `${parliaments.length} areas · Live ${snapshotTime || 'snapshot'}${isLiveDataRefreshing ? ' · updating' : ''}`
      }
      openLabel="Show Coverage Navigator"
      closeLabel="Hide Coverage Navigator"
    >
      <div className={`${PANEL_STRIP} border-b p-3`}>
        <SidebarSearchInput
          value={searchQuery}
          onChange={setSearchQuery}
          placeholder="Search area, group, or lantern..."
        />

        {searchQuery.trim() && (
          <div className={`custom-scrollbar mt-2 max-h-[220px] overflow-y-auto p-1.5 ${WELL}`}>
            {[
              ['Areas', searchResults.areas],
              ['Groups', searchResults.groups],
              ['Lanterns', searchResults.lanterns],
            ].map(([label, rows]) => (
              <div key={label} className="mb-2 last:mb-0">
                <div className={`mb-1 px-1 ${PANEL_HEADING}`}>{label}</div>
                {rows.length ? (
                  rows.map((row) => {
                    if (label === 'Areas') {
                      return (
                        <button
                          key={row.key}
                          onPointerEnter={() => prefetchParliament?.(row.key)}
                          onFocus={() => prefetchParliament?.(row.key)}
                          onClick={() => selectParliament(row)}
                          className={`mb-1 flex w-full items-center justify-between gap-2 rounded-lg px-2 py-1.5 text-left text-[12px] font-bold transition hover:bg-slate-100 dark:hover:bg-white/[0.06] ${TEXT_STRONG}`}
                        >
                          <span className="break-words [overflow-wrap:anywhere]">{row.name}</span>
                          <span className={`shrink-0 tabular-nums ${TEXT_MUTED}`}>
                            {row.nodeCount}
                          </span>
                        </button>
                      );
                    }
                    if (label === 'Groups') {
                      return (
                        <button
                          key={`${row.parliamentName}-${row.name}`}
                          onClick={() => selectGroup(row)}
                          className={`mb-1 grid w-full grid-cols-[1fr_auto] gap-2 rounded-lg px-2 py-1.5 text-left text-[12px] font-bold transition hover:bg-slate-100 dark:hover:bg-white/[0.06] ${TEXT_STRONG}`}
                        >
                          <span className="min-w-0">
                            <span className="block break-words [overflow-wrap:anywhere]">
                              {row.name}
                            </span>
                            <span
                              className={`block break-words text-[10px] font-medium [overflow-wrap:anywhere] ${TEXT_MUTED}`}
                            >
                              {row.parliamentName}
                            </span>
                          </span>
                          <span className="self-center tabular-nums font-black text-rose-600 dark:text-rose-400">
                            {row.issues}
                          </span>
                        </button>
                      );
                    }

                    const stateInfo = getLanternStateInfo(row);
                    return (
                      <button
                        key={getLanternDisplayId(row)}
                        onClick={() => onOpenLanternDetails(row)}
                        className={`mb-1 grid w-full grid-cols-[1fr_auto] gap-2 rounded-lg px-2 py-1.5 text-left text-[12px] font-bold transition hover:bg-slate-100 dark:hover:bg-white/[0.06] ${TEXT_STRONG}`}
                      >
                        <span className="min-w-0">
                          <span className="block break-words [overflow-wrap:anywhere]">
                            {getLanternDisplayId(row)}
                          </span>
                          <span
                            className={`block break-words text-[10px] font-medium [overflow-wrap:anywhere] ${TEXT_MUTED}`}
                          >
                            {getGroupName(row)}
                          </span>
                        </span>
                        <span
                          className={`self-center rounded px-1.5 py-0.5 text-[10px] font-normal uppercase ${getStateBadgeClass(stateInfo.state)}`}
                        >
                          {stateInfo.displayLabel}
                        </span>
                      </button>
                    );
                  })
                ) : (
                  <div className={`px-2 py-1.5 text-[12px] ${TEXT_MUTED}`}>No matches</div>
                )}
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Eleven area rows of one equal height (user, 2 Nov). */}
      <div
        ref={listScrollRef}
        className={`${PANEL_BODY} p-2 ${selectedParliamentData ? '' : 'flex flex-col gap-1'}`}
      >
        {!selectedParliamentData &&
          filteredParliaments.map((parliament) => (
            <ParliamentListRow
              key={parliament.key}
              parliament={parliament}
              isActive={selectedParliament === parliament.key}
              issues={parliament.issues}
              onSelect={() => selectParliament(parliament)}
              onPrefetch={() => prefetchParliament?.(parliament.key)}
              countsUnavailable={countsUnknown}
              // Just the name and how much of the area is lit (user, 2 Nov):
              // the On/Off/Fault counts and the lantern/issue line are gone.
              showCountLine={false}
              fill
              meta={
                <span
                  className={`text-[15px] font-black tabular-nums ${TONE.on}`}
                  title="Lanterns switched on"
                >
                  {countsUnknown
                    ? '—'
                    : formatOnShare(
                        parliament.online ?? parliament.operationalStats?.on ?? 0,
                        parliament.nodeCount || parliament.operationalStats?.total || 0,
                      )}
                </span>
              }
            />
          ))}

        {/* The area's On / Off / Fault shares sit once above its groups, and
            follow the group picked in the list; the rows themselves carry no
            counts (user, 5 Nov). */}
        {selectedParliamentData && areaGroupTotals.total > 0 && (
          <div
            // Stays at the top while the group list scrolls under it (user,
            // 10 Nov). -top-2 cancels the list's own padding, so no row shows
            // above it; the panel colour behind makes it opaque.
            className="sticky -top-2 z-10 -mx-2 -mt-2 mb-2 bg-white px-2 pb-1 pt-2 shadow-[0_6px_10px_-8px_rgba(15,23,42,0.35)] dark:bg-[#0b1220]"
          >
            <div
              className={`px-2 py-2 text-center ${WELL}`}
              title={`${areaGroupTotals.scope}: ${areaGroupTotals.on} on · ${areaGroupTotals.off} off · ${areaGroupTotals.fault} with a lantern or node fault, of ${areaGroupTotals.total} lanterns`}
            >
              <div
                className={`mb-1 truncate text-[10px] font-bold uppercase tracking-wider ${TEXT_MUTED}`}
              >
                {areaGroupTotals.scope} · {areaGroupTotals.total.toLocaleString()} lanterns
              </div>
              <div className="grid grid-cols-3 gap-1">
                {[
                  ['On', areaGroupTotals.on, TONE.on],
                  ['Off', areaGroupTotals.off, TONE.off],
                  ['Fault', areaGroupTotals.fault, TONE.affected],
                ].map(([label, value, tone]) => (
                  <div key={label}>
                    <div className={`text-[15px] font-black tabular-nums ${tone}`}>
                      {countsUnknown ? '—' : formatOnShare(value, areaGroupTotals.total)}
                    </div>
                    <div className={`text-[10px] font-bold uppercase tracking-wider ${TEXT_MUTED}`}>
                      {label}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}

        {selectedParliamentData &&
          selectedParliamentGroups.map((group) => {
            const isActive = selectedGroup === group.name;
            const health = group.total ? Math.round((group.on / group.total) * 100) : 0;
            return (
              <PanelListRow
                key={group.name}
                isActive={isActive}
                onSelect={() => selectGroup(group)}
                label={`${group.name}${isActive ? ', selected' : ''}`}
                hint={`${group.name} — ${group.total} lanterns, ${health}% active, ${group.on} on, ${group.off} off, ${group.issues} ${group.issues === 1 ? 'issue' : 'issues'}`}
                // The group's dominant status, in the map's three colours.
                lead={
                  <StatusDot
                    className={
                      group.issues > 0
                        ? 'bg-rose-500'
                        : group.on > 0
                          ? 'bg-[#eab308]'
                          : 'bg-blue-500'
                    }
                  />
                }
                title={group.name}
                subtitle={`${group.total} lanterns · ${health}% active`}
              />
            );
          })}

        {selectedParliamentData && !selectedParliamentGroups.length && (
          <PanelEmptyState>No groups found in this area.</PanelEmptyState>
        )}
      </div>

      {/* Map controls, moved here when the right-click quick tab was removed.
          Reset stays on the surface because it is the way out of any view; the
          rest sits behind the settings toggle so the list keeps its height. */}
      <div className={`${PANEL_STRIP} border-t p-2.5`}>
        <div className="grid grid-cols-2 gap-2">
          <button type="button" onClick={() => resetSelection?.()} className={PANEL_BUTTON}>
            <RotateCcw className="h-3.5 w-3.5 text-sky-500 dark:text-sky-400" />
            Reset view
          </button>
          <button
            type="button"
            onClick={() => setShowMapSettings((current) => !current)}
            aria-expanded={showMapSettings}
            className={`${PANEL_BUTTON} ${showMapSettings ? 'border-sky-400/60 bg-sky-50 text-sky-700 dark:bg-sky-400/10 dark:text-sky-200' : ''}`}
          >
            <Settings className="h-3.5 w-3.5" />
            Map settings
          </button>
        </div>

        {showMapSettings && (
          <div className={`mt-2 space-y-2.5 p-2.5 ${WELL}`}>
            <div>
              <PanelHeading>Base map</PanelHeading>
              <SegmentedControl
                className="mt-1.5"
                ariaLabel="Base map"
                value={mapType}
                onChange={(next) => changeMapType?.(next)}
                options={[
                  { value: '2d', label: '2D' },
                  { value: 'sat', label: 'Sat' },
                  { value: '3d', label: '3D' },
                ]}
              />
            </div>

            {fullMapLanternModeVisible && (
              <div>
                <PanelHeading>Lantern display</PanelHeading>
                <SegmentedControl
                  className="mt-1.5"
                  ariaLabel="Lantern display"
                  value={fullMapLanternDisplayMode === 'all' ? 'all' : 'issues'}
                  onChange={(next) => {
                    if (next !== (fullMapLanternDisplayMode === 'all' ? 'all' : 'issues')) {
                      onFullMapLanternModeToggle?.();
                    }
                  }}
                  options={[
                    { value: 'issues', label: 'Issues only', title: 'Show issue lanterns only' },
                    { value: 'all', label: 'Show all', title: 'Show every lantern status' },
                  ]}
                />
              </div>
            )}

            <div>
              <PanelHeading>Issue density</PanelHeading>
              <div className="mt-1.5 flex items-end gap-1">
                {ISSUE_DENSITY_BANDS.map((band) => {
                  const isActive = activeIssueColorFilter === band.color;
                  const isFaded = activeIssueColorFilter && !isActive;
                  return (
                    <div
                      key={band.color}
                      className="flex flex-1 flex-col items-center justify-end gap-1"
                    >
                      <button
                        type="button"
                        onClick={() => setActiveIssueColorFilter?.(isActive ? null : band.color)}
                        aria-pressed={isActive}
                        title={`Filter issue areas at ${band.label} density`}
                        className={`w-full rounded transition-all duration-300 hover:brightness-110 ${
                          isFaded ? 'opacity-30 grayscale-[50%]' : 'opacity-100'
                        } ${isActive ? 'ring-2 ring-sky-400' : ''}`}
                        style={{
                          backgroundColor: band.color,
                          height: `${Math.round(band.legendHeight * 0.7)}px`,
                        }}
                      />
                      <span
                        className={`text-[9px] font-bold tracking-wide ${isActive ? TEXT_STRONG : TEXT_MUTED}`}
                      >
                        {band.label}
                      </span>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        )}
      </div>
    </MapSidePanel>
  );
}

export default memo(CoverageNavigator);
