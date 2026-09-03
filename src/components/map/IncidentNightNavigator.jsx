/* eslint-disable react/prop-types */
import { memo, useMemo, useState } from 'react';
import {
  ChevronDown,
  ChevronRight,
  ChevronLeft,
  HelpCircle,
  Landmark,
  PanelLeftClose,
  PanelLeftOpen,
  Search,
} from 'lucide-react';
import {
  INCIDENT_NIGHT_TYPES,
  INCIDENT_NIGHT_TYPE_ORDER,
  incidentNightType,
} from '../../features/incidents/incidentNightMap';
import IncidentNightGlyph from './IncidentNightGlyph';

const STATE_OPTIONS = [
  ['all', 'All states'],
  ['affected', 'Still affected'],
  ['recovered', 'Recovered'],
  ['repeated', 'Repeated (3x+)'],
];

const CountTriplet = memo(function CountTriplet({ affected, recovered, repeated, compact = false }) {
  return (
    <div className={`flex items-center gap-3 ${compact ? 'text-[11px]' : 'text-xs'}`}>
      <span className="font-black text-rose-400">{affected}</span>
      <span className="font-black text-emerald-400">{recovered}</span>
      <span className="font-black text-violet-400">{repeated}</span>
    </div>
  );
});

const GroupTypeRow = memo(function GroupTypeRow({ type, isActive, onSelect }) {
  const meta = incidentNightType(type.type);
  return (
    <button
      type="button"
      onClick={() => onSelect(isActive ? 'all' : type.type)}
      className={`flex w-full items-center gap-3 rounded-xl border px-3 py-2.5 text-left transition-colors ${isActive
        ? 'border-sky-400/60 bg-sky-400/10'
        : 'border-transparent bg-white/[0.02] hover:border-white/10 hover:bg-white/[0.05]'
        }`}
    >
      <span
        className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg"
        style={{ backgroundColor: `${meta.color}22`, border: `1px solid ${meta.color}66` }}
      >
        <IncidentNightGlyph glyph={meta.glyph} className="h-4 w-4" style={{ color: meta.color }} />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block truncate text-[11px] font-bold text-slate-100">{type.label}</span>
        <span className="block truncate text-[10px] text-slate-500">{type.hint}</span>
      </span>
      <span className="shrink-0 text-sm font-black text-rose-400">{type.still_affected}</span>
    </button>
  );
});

const GroupRow = memo(function GroupRow({ group, isSelected, onSelect }) {
  return (
    <button
      type="button"
      onClick={() => onSelect(isSelected ? null : group.group_id)}
      className={`flex w-full items-center gap-3 rounded-xl border px-3 py-3 text-left transition-colors ${isSelected
        ? 'border-sky-400/50 bg-sky-400/[0.08]'
        : 'border-white/10 bg-white/[0.02] hover:border-white/20 hover:bg-white/[0.05]'
        }`}
    >
      <span className={`h-2 w-2 shrink-0 rounded-full ${group.still_affected ? 'bg-rose-500' : 'bg-emerald-500'}`} />
      <span className="min-w-0 flex-1 truncate text-xs font-black tracking-wide text-slate-100">
        {group.group_id}
      </span>
      <CountTriplet
        affected={group.still_affected}
        recovered={group.recovered}
        repeated={group.repeated}
        compact
      />
      <ChevronRight className={`h-4 w-4 shrink-0 transition-transform ${isSelected ? 'rotate-90 text-sky-300' : 'text-slate-600'}`} />
    </button>
  );
});

function IncidentNightNavigator({
  date,
  summary,
  hierarchy,
  filters,
  onFilterChange,
  selection,
  onSelectParliament,
  onSelectGroup,
  lens,
  onLensChange,
  isLoading,
  isFetching,
  showLegend,
  onToggleLegend,
  collapsed,
  onToggleCollapsed,
  totalGroups,
}) {
  const [groupLimit, setGroupLimit] = useState(8);

  const selectedParliament = useMemo(
    () => hierarchy.find((item) => item.parliament === selection.parliament) || null,
    [hierarchy, selection.parliament]
  );

  const selectedGroup = useMemo(() => {
    if (!selectedParliament || !selection.groupId) return null;
    return selectedParliament.groups.find((group) => group.group_id === selection.groupId) || null;
  }, [selectedParliament, selection.groupId]);

  const visibleGroups = useMemo(() => {
    if (!selectedParliament) return [];
    return selectedParliament.groups.slice(0, groupLimit);
  }, [groupLimit, selectedParliament]);

  if (collapsed) {
    return (
      <button
        type="button"
        onClick={onToggleCollapsed}
        title="Show incident hierarchy"
        className="pointer-events-auto absolute left-3 top-3 z-20 rounded-xl border border-white/15 bg-slate-950/85 p-2.5 text-slate-200 shadow-xl backdrop-blur-xl hover:bg-slate-900"
      >
        <PanelLeftOpen className="h-4 w-4" />
      </button>
    );
  }

  return (
    <aside className="pointer-events-auto absolute bottom-3 left-3 top-3 z-20 flex w-[330px] flex-col overflow-hidden rounded-2xl border border-white/12 bg-slate-950/85 text-slate-200 shadow-[0_24px_70px_-30px_rgba(0,0,0,0.95)] backdrop-blur-xl">
      <header className="shrink-0 border-b border-white/10 px-4 pb-3 pt-4">
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <h2 className="text-[11px] font-black uppercase tracking-[0.18em] text-slate-100">
              Incident hierarchy
            </h2>
            <p className="mt-1 truncate text-[10px] font-semibold uppercase tracking-wider text-slate-500">
              {date || '—'} · whole operation night
            </p>
          </div>
          <button
            type="button"
            onClick={onToggleCollapsed}
            title="Hide panel"
            className="rounded-lg border border-white/10 p-1.5 text-slate-400 hover:bg-white/10 hover:text-white"
          >
            <PanelLeftClose className="h-3.5 w-3.5" />
          </button>
        </div>

        <div className="mt-3 flex rounded-xl border border-white/10 bg-white/[0.03] p-1">
          {[['night', 'Selected night'], ['recurring', 'Recurring 7d']].map(([key, label]) => (
            <button
              key={key}
              type="button"
              onClick={() => onLensChange(key)}
              className={`flex-1 rounded-lg px-2 py-1.5 text-[10px] font-black uppercase tracking-wide transition-colors ${lens === key
                ? 'bg-sky-400/20 text-sky-200 shadow-[inset_0_0_0_1px_rgba(56,189,248,0.45)]'
                : 'text-slate-400 hover:text-slate-100'
                }`}
            >
              {label}
            </button>
          ))}
        </div>

        <label className="mt-3 flex items-center gap-2 rounded-xl border border-white/10 bg-black/30 px-3 py-2">
          <Search className="h-3.5 w-3.5 shrink-0 text-slate-500" />
          <input
            value={filters.query}
            onChange={(event) => onFilterChange({ ...filters, query: event.target.value })}
            placeholder="Search group, type, or lantern"
            className="w-full bg-transparent text-[11px] text-slate-100 placeholder:text-slate-600 focus:outline-none"
          />
        </label>

        <div className="mt-2 grid grid-cols-2 gap-2">
          <select
            value={filters.type}
            onChange={(event) => onFilterChange({ ...filters, type: event.target.value })}
            className="rounded-xl border border-white/10 bg-black/30 px-2 py-2 text-[10px] font-bold text-slate-200 focus:outline-none"
          >
            <option value="all">All incident types</option>
            {INCIDENT_NIGHT_TYPE_ORDER.map((key) => (
              <option key={key} value={key}>{INCIDENT_NIGHT_TYPES[key].label}</option>
            ))}
          </select>
          <select
            value={filters.state}
            onChange={(event) => onFilterChange({ ...filters, state: event.target.value })}
            className="rounded-xl border border-white/10 bg-black/30 px-2 py-2 text-[10px] font-bold text-slate-200 focus:outline-none"
          >
            {STATE_OPTIONS.map(([key, label]) => (
              <option key={key} value={key}>{label}</option>
            ))}
          </select>
        </div>

        <button
          type="button"
          onClick={onToggleLegend}
          className="mt-2 flex w-full items-center justify-between rounded-xl border border-white/10 bg-white/[0.03] px-3 py-2 text-[10px] font-bold text-slate-300 hover:bg-white/[0.07]"
        >
          <span className="flex items-center gap-2">
            <HelpCircle className="h-3.5 w-3.5 text-sky-400" />
            What do the map symbols mean?
          </span>
          <ChevronRight className={`h-3.5 w-3.5 transition-transform ${showLegend ? 'rotate-90' : ''}`} />
        </button>
      </header>

      <div className="min-h-0 flex-1 overflow-y-auto px-3 py-3">
        {isLoading && (
          <p className="rounded-xl border border-dashed border-white/10 p-4 text-center text-[11px] text-slate-500">
            Loading operation night…
          </p>
        )}

        {!isLoading && !hierarchy.length && (
          <p className="rounded-xl border border-dashed border-white/10 p-4 text-center text-[11px] text-slate-500">
            No incidents match the current filters for this operation night.
          </p>
        )}

        {/* Level 1 — parliaments */}
        {!isLoading && !selectedParliament && hierarchy.map((parliament) => (
          <button
            key={parliament.parliament}
            type="button"
            onClick={() => onSelectParliament(parliament.parliament)}
            className="mb-2 flex w-full items-center gap-3 rounded-xl border border-white/10 bg-white/[0.02] px-3 py-3 text-left transition-colors hover:border-white/25 hover:bg-white/[0.06]"
          >
            <Landmark className="h-4 w-4 shrink-0 text-sky-400" />
            <span className="min-w-0 flex-1">
              <span className="block truncate text-xs font-black text-slate-100">{parliament.parliament}</span>
              <span className="block text-[10px] text-slate-500">{parliament.groups.length} groups affected</span>
            </span>
            <CountTriplet
              affected={parliament.still_affected}
              recovered={parliament.recovered}
              repeated={parliament.repeated}
              compact
            />
            <ChevronRight className="h-4 w-4 shrink-0 text-slate-600" />
          </button>
        ))}

        {/* Level 2 — groups inside one parliament, selected group expanded */}
        {!isLoading && selectedParliament && (
          <>
            <button
              type="button"
              onClick={() => onSelectParliament(null)}
              className="mb-3 flex w-full items-center gap-2 rounded-xl border border-white/10 bg-white/[0.03] px-3 py-2 text-[10px] font-black uppercase tracking-wider text-slate-300 hover:bg-white/[0.08]"
            >
              <ChevronLeft className="h-3.5 w-3.5" />
              All parliaments
              <span className="ml-auto truncate text-sky-300">{selectedParliament.parliament}</span>
            </button>

            {selectedGroup && (
              <section className="mb-3 rounded-2xl border border-white/12 bg-white/[0.04] p-3">
                <button
                  type="button"
                  onClick={() => onSelectGroup(null)}
                  className="flex w-full items-center gap-2 text-left"
                >
                  <span className={`h-2 w-2 rounded-full ${selectedGroup.still_affected ? 'bg-rose-500' : 'bg-emerald-500'}`} />
                  <span className="flex-1 truncate text-xs font-black tracking-wide text-slate-50">
                    {selectedGroup.group_id}
                  </span>
                  <ChevronDown className="h-4 w-4 text-slate-400" />
                </button>

                <div className="mt-3 grid grid-cols-3 gap-2 text-center">
                  {[
                    ['Still affected', selectedGroup.still_affected, 'text-rose-400'],
                    ['Recovered', selectedGroup.recovered, 'text-emerald-400'],
                    ['Repeated', selectedGroup.repeated, 'text-violet-400'],
                  ].map(([label, value, tone]) => (
                    <div key={label}>
                      <p className={`text-base font-black leading-none ${tone}`}>{value}</p>
                      <p className="mt-1 text-[9px] font-bold uppercase tracking-wide text-slate-500">{label}</p>
                    </div>
                  ))}
                </div>

                <div className="mt-3 space-y-1.5">
                  {selectedGroup.types.map((type) => (
                    <GroupTypeRow
                      key={type.type}
                      type={type}
                      isActive={filters.type === type.type}
                      onSelect={(nextType) => onFilterChange({ ...filters, type: nextType })}
                    />
                  ))}
                </div>
              </section>
            )}

            <div className="space-y-2">
              {visibleGroups
                .filter((group) => group.group_id !== selectedGroup?.group_id)
                .map((group) => (
                  <GroupRow
                    key={group.group_id}
                    group={group}
                    isSelected={false}
                    onSelect={onSelectGroup}
                  />
                ))}
            </div>

            {selectedParliament.groups.length > visibleGroups.length && (
              <button
                type="button"
                onClick={() => setGroupLimit((current) => current + 20)}
                className="mt-3 w-full rounded-xl border border-white/10 bg-white/[0.03] px-3 py-2.5 text-[10px] font-black uppercase tracking-wider text-slate-300 hover:bg-white/[0.08]"
              >
                View all groups ({selectedParliament.groups.length})
              </button>
            )}
          </>
        )}
      </div>

      <footer className="shrink-0 border-t border-white/10 px-4 py-2.5 text-[9px] font-bold uppercase tracking-wider text-slate-500">
        {isFetching ? 'Refreshing…' : `${summary.total_incidents || 0} incidents · ${totalGroups} groups`}
      </footer>
    </aside>
  );
}

export default memo(IncidentNightNavigator);
