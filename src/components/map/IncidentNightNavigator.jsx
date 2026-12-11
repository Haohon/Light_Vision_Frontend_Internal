/* eslint-disable react/prop-types */
import { memo, useMemo, useState } from 'react';
import { ChevronDown, Landmark } from 'lucide-react';
import { incidentNightType } from '../../features/incidents/incidentNightMap';
import MapSidePanel, { SidebarSearchInput } from './MapSidePanel';
import IncidentNightGlyph from './IncidentNightGlyph';
import {
  CountLegend,
  CountTriplet,
  FilterRow,
  GlyphTile,
  PanelEmptyState,
  PanelListRow,
  StatusDot,
} from './MapPanelPrimitives';
import { CARD, PANEL_BODY, PANEL_BUTTON, PANEL_STRIP, TEXT_STRONG } from './mapPanelStyles';

// LEFT slot = WHERE. This panel only navigates geography (parliament -> group)
// and reports the counts sitting under each node; the incident type/state
// filters and the legend live in the right-hand panel, matching the live and
// historical dashboards.

const groupsAffected = (count) => `${count} ${count === 1 ? 'group' : 'groups'} affected`;

function IncidentNightNavigator({
  date,
  hierarchy,
  filters,
  onFilterChange,
  selection,
  onSelectParliament,
  onSelectGroup,
  isLoading,
  isOpen,
  onOpen,
  onClose,
  bottomInset,
}) {
  const [groupLimit, setGroupLimit] = useState(8);

  const selectedParliament = useMemo(
    () => hierarchy.find((item) => item.parliament === selection.parliament) || null,
    [hierarchy, selection.parliament],
  );

  const selectedGroup = useMemo(() => {
    if (!selectedParliament || !selection.groupId) return null;
    return selectedParliament.groups.find((group) => group.group_id === selection.groupId) || null;
  }, [selectedParliament, selection.groupId]);

  const visibleGroups = useMemo(() => {
    if (!selectedParliament) return [];
    return selectedParliament.groups.slice(0, groupLimit);
  }, [groupLimit, selectedParliament]);

  return (
    <MapSidePanel
      side="left"
      isOpen={isOpen}
      onOpen={onOpen}
      onClose={onClose}
      bottomInset={bottomInset}
      onBack={selectedParliament ? () => onSelectParliament(null) : null}
      title={selectedParliament ? selectedParliament.parliament : 'Select Area'}
      subtitle={
        selectedParliament
          ? groupsAffected(selectedParliament.groups.length)
          : `${hierarchy.length} areas · ${date || '—'} · Incidents`
      }
      openLabel="Show Areas"
      closeLabel="Hide Areas"
    >
      <div className={`${PANEL_STRIP} border-b p-3`}>
        <SidebarSearchInput
          value={filters.query}
          onChange={(query) => onFilterChange({ ...filters, query })}
          placeholder="Search area, group, or lantern..."
        />

        <CountLegend
          items={[
            ['Affected', 'affected'],
            ['Recovered', 'recovered'],
            ['Reoccurring', 'repeated'],
          ]}
        />
      </div>

      <div className={`${PANEL_BODY} p-2`}>
        {isLoading && <PanelEmptyState>Loading operation night…</PanelEmptyState>}

        {!isLoading && !hierarchy.length && (
          <PanelEmptyState>
            No incidents match the current filters for this operation night.
          </PanelEmptyState>
        )}

        {/* Level 1 — parliaments */}
        {!isLoading &&
          !selectedParliament &&
          hierarchy.map((parliament) => (
            <PanelListRow
              key={parliament.parliament}
              onSelect={() => onSelectParliament(parliament.parliament)}
              label={parliament.parliament}
              hint={`${parliament.parliament} — ${parliament.still_affected} still affected, ${parliament.recovered} recovered, ${parliament.repeated} reoccurring`}
              lead={<Landmark className="h-4 w-4 shrink-0 text-sky-500 dark:text-sky-400" />}
              title={parliament.parliament}
              subtitle={groupsAffected(parliament.groups.length)}
              trailing={
                <CountTriplet
                  values={[parliament.still_affected, parliament.recovered, parliament.repeated]}
                  title="Still affected · Recovered · Reoccurring"
                />
              }
            />
          ))}

        {/* Level 2 — groups inside one parliament, selected group expanded */}
        {!isLoading && selectedParliament && (
          <>
            {!selectedParliament.groups.length && (
              <PanelEmptyState>
                No incidents in {selectedParliament.parliament} match the current filters for this
                operation night.
              </PanelEmptyState>
            )}
            {selectedGroup && (
              <section className={`mb-3 p-3 ${CARD}`}>
                <button
                  type="button"
                  onClick={() => onSelectGroup(null)}
                  className="flex w-full items-center gap-2 text-left"
                >
                  <StatusDot
                    className={selectedGroup.still_affected ? 'bg-rose-500' : 'bg-emerald-500'}
                  />
                  <span
                    className={`flex-1 truncate text-[13px] font-black tracking-wide ${TEXT_STRONG}`}
                  >
                    {selectedGroup.group_id}
                  </span>
                  <ChevronDown className="h-4 w-4 text-slate-400" />
                </button>

                <div className="mt-3 grid grid-cols-3 gap-2 text-center">
                  {[
                    [
                      'Still affected',
                      selectedGroup.still_affected,
                      'text-rose-500 dark:text-rose-400',
                    ],
                    [
                      'Recovered',
                      selectedGroup.recovered,
                      'text-emerald-600 dark:text-emerald-400',
                    ],
                    ['Reoccurring', selectedGroup.repeated, 'text-violet-600 dark:text-violet-400'],
                  ].map(([label, value, tone]) => (
                    <div key={label}>
                      <p className={`text-base font-black leading-none ${tone}`}>{value}</p>
                      <p className="mt-1 text-[10px] font-bold uppercase tracking-wide text-slate-500">
                        {label}
                      </p>
                    </div>
                  ))}
                </div>

                <div className="mt-3 space-y-1">
                  {selectedGroup.types.map((type) => {
                    const meta = incidentNightType(type.type);
                    const isActive = filters.type === type.type;
                    return (
                      <FilterRow
                        key={type.type}
                        isActive={isActive}
                        onSelect={() =>
                          onFilterChange({ ...filters, type: isActive ? 'all' : type.type })
                        }
                        title={`Filter the map to ${type.label}`}
                        swatch={
                          <GlyphTile color={meta.color}>
                            <IncidentNightGlyph
                              glyph={meta.glyph}
                              className="h-3.5 w-3.5"
                              style={{ color: meta.color }}
                            />
                          </GlyphTile>
                        }
                        label={type.label}
                        hint={type.hint}
                        count={type.still_affected}
                        countTone="affected"
                      />
                    );
                  })}
                </div>
              </section>
            )}

            {visibleGroups
              .filter((group) => group.group_id !== selectedGroup?.group_id)
              .map((group) => (
                <PanelListRow
                  key={group.group_id}
                  onSelect={() => onSelectGroup(group.group_id)}
                  label={group.group_id}
                  hint={`${group.group_id} — ${group.still_affected} still affected, ${group.recovered} recovered, ${group.repeated} reoccurring`}
                  lead={
                    <StatusDot
                      className={group.still_affected ? 'bg-rose-500' : 'bg-emerald-500'}
                    />
                  }
                  title={group.group_id}
                  trailing={
                    <CountTriplet
                      values={[group.still_affected, group.recovered, group.repeated]}
                      title="Still affected · Recovered · Reoccurring"
                    />
                  }
                />
              ))}

            {selectedParliament.groups.length > visibleGroups.length && (
              <button
                type="button"
                onClick={() => setGroupLimit((current) => current + 20)}
                className={`mt-1 w-full px-3 py-2.5 text-[11px] font-black uppercase tracking-wider ${PANEL_BUTTON}`}
              >
                View all groups ({selectedParliament.groups.length})
              </button>
            )}
          </>
        )}
      </div>
    </MapSidePanel>
  );
}

export default memo(IncidentNightNavigator);
