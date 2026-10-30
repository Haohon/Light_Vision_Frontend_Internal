/* eslint-disable react/prop-types */
import { memo } from 'react';
import { CalendarDays, MousePointerClick } from 'lucide-react';
import {
  INCIDENT_NIGHT_TYPES,
  INCIDENT_NIGHT_TYPE_ORDER,
} from '../../features/incidents/incidentNightMap';
import { areMapDiagnosticsVisible, AUDIENCE_INCIDENT_NIGHT_TYPES } from '../../utils/mapAudience';
import MapSidePanel from './MapSidePanel';
import IncidentNightGlyph from './IncidentNightGlyph';
import {
  FilterRow,
  GlyphTile,
  MarkerSwatch,
  PanelFooterHint,
  SummaryTile,
} from './MapPanelPrimitives';
import { PanelHeading, SegmentedControl } from './MapPanelPrimitives';
import { PANEL_BODY, TEXT_MUTED, TEXT_STRONG, WELL } from './mapPanelStyles';

// RIGHT slot = WHAT'S HAPPENING: summary -> legend/filter list -> selection
// hint. The map legend is the filter here, so a symbol is explained and acted
// on in the same row.

const STATE_ROWS = [
  {
    key: 'all',
    label: 'All Incidents',
    color: '#38bdf8',
    shape: 'disc',
    text: 'A',
    totalKey: 'all',
    countTone: 'neutral',
  },
  {
    key: 'affected',
    label: 'Still Affected',
    color: '#e11d48',
    shape: 'pin',
    totalKey: 'affected',
    countTone: 'affected',
  },
  {
    key: 'recovered',
    label: 'Recovered',
    color: '#16a34a',
    shape: 'disc',
    glyph: 'check',
    totalKey: 'recovered',
    countTone: 'recovered',
  },
  {
    key: 'repeated',
    label: 'Repeated (3x+)',
    color: '#7c3aed',
    shape: 'disc',
    text: '3+',
    totalKey: 'repeated',
    countTone: 'repeated',
  },
];

function IncidentNightSummaryPanel({
  date,
  setDate,
  lens,
  onLensChange,
  maxDate,
  summary,
  typeTotals,
  stateTotals,
  filters,
  onFilterChange,
  isFetching,
  hasSelection,
  isOpen,
  onOpen,
  onClose,
  bottomInset,
}) {
  return (
    <MapSidePanel
      side="right"
      isOpen={isOpen}
      onOpen={onOpen}
      onClose={onClose}
      bottomInset={bottomInset}
      title="Incident Filters"
      subtitle={`${date || '—'} · click to filter map`}
      openLabel="Show Filters"
      closeLabel="Hide Filters"
    >
      <div className={`${PANEL_BODY} space-y-4 p-3`}>
        <section>
          <PanelHeading
            action={
              isFetching ? (
                <span className="flex items-center gap-1.5 rounded-full bg-sky-500/10 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider text-sky-600 dark:text-sky-400">
                  <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-sky-500" />
                  Syncing
                </span>
              ) : null
            }
          >
            Operation night summary
          </PanelHeading>
          <div className="mt-2 grid grid-cols-2 gap-2">
            <SummaryTile
              label="Still affected"
              value={summary.still_affected.toLocaleString()}
              tone="affected"
            />
            <SummaryTile
              label="Recovered"
              value={summary.recovered.toLocaleString()}
              tone="recovered"
            />
            <SummaryTile
              label="Repeated (3x+)"
              value={summary.repeated.toLocaleString()}
              tone="repeated"
            />
            <SummaryTile label="Mapped groups" value={summary.mapped_groups.toLocaleString()} />
          </div>
        </section>

        <section>
          <PanelHeading>Incident status</PanelHeading>
          <div className="mt-2 space-y-1.5">
            {STATE_ROWS.map((row) => (
              <FilterRow
                key={row.key}
                isActive={filters.state === row.key}
                onSelect={() =>
                  onFilterChange({ ...filters, state: filters.state === row.key ? 'all' : row.key })
                }
                swatch={
                  <MarkerSwatch color={row.color} shape={row.shape}>
                    {row.text || (
                      <IncidentNightGlyph glyph={row.glyph || 'lantern'} className="h-3.5 w-3.5" />
                    )}
                  </MarkerSwatch>
                }
                label={row.label}
                count={stateTotals?.[row.totalKey]}
                countTone={row.countTone}
              />
            ))}
          </div>
        </section>

        <section>
          <PanelHeading>Incident type</PanelHeading>
          <div className="mt-2 space-y-1.5">
            <FilterRow
              isActive={filters.type === 'all'}
              onSelect={() => onFilterChange({ ...filters, type: 'all' })}
              swatch={<MarkerSwatch color="#38bdf8">A</MarkerSwatch>}
              label="All Types"
              count={typeTotals?.all}
            />
            {/* The DBKL role is shown only site issues and lantern faults
                (an asset event, filed under Other, still appears if one exists).
                A lamp fault the controller caused, or a stuck relay, is filed
                under Controller Fault (utils/controllerFault.js); the API
                sends DBKL no other controller rule, so that row appears for
                it only when it holds those. */}
            {INCIDENT_NIGHT_TYPE_ORDER.filter(
              (key) =>
                areMapDiagnosticsVisible() ||
                AUDIENCE_INCIDENT_NIGHT_TYPES.includes(key) ||
                ((key === 'other' || key === 'controller_fault') &&
                  Number(typeTotals?.[key] || 0) > 0),
            ).map((key) => {
              const meta = INCIDENT_NIGHT_TYPES[key];
              const isActive = filters.type === key;
              return (
                <FilterRow
                  key={key}
                  isActive={isActive}
                  onSelect={() => onFilterChange({ ...filters, type: isActive ? 'all' : key })}
                  swatch={
                    <GlyphTile color={meta.color}>
                      <IncidentNightGlyph
                        glyph={meta.glyph}
                        className="h-3.5 w-3.5"
                        style={{ color: meta.color }}
                      />
                    </GlyphTile>
                  }
                  label={meta.label}
                  hint={meta.hint}
                  count={typeTotals?.[key]}
                  countTone="affected"
                />
              );
            })}
          </div>
        </section>

        {/* WHEN. Kept here rather than in a bottom bar so the incidents tab
            reads the same way as historical, whose time control also sits under
            its filter list: one panel answers what is being looked at and
            when. */}
        <section
          role="group"
          aria-label="Operation night"
          className="border-t border-slate-200 pt-3 dark:border-white/10"
        >
          <PanelHeading>Operation night</PanelHeading>

          <label className={`relative mt-2 block h-12 px-2.5 pt-[19px] ${WELL}`}>
            <span
              className={`pointer-events-none absolute left-2.5 top-2 flex items-center gap-1 text-[9px] font-black uppercase tracking-[0.16em] ${TEXT_MUTED}`}
            >
              <CalendarDays className="h-2.5 w-2.5" />
              Operation date
            </span>
            <input
              type="date"
              value={date || ''}
              max={maxDate}
              onChange={(event) => {
                const nextDate = event.target.value;
                if (nextDate && (!maxDate || nextDate <= maxDate)) setDate?.(nextDate);
              }}
              className={`h-5 w-full bg-transparent text-[12px] font-black [color-scheme:light] outline-none dark:[color-scheme:dark] ${TEXT_STRONG}`}
            />
          </label>

          <div className="mt-2">
            <PanelHeading>Window</PanelHeading>
            <SegmentedControl
              className="mt-1.5"
              ariaLabel="Incident window"
              value={lens}
              onChange={(next) => onLensChange?.(next)}
              options={[
                {
                  value: 'night',
                  label: 'Selected night',
                  title: 'Incidents from this operation night',
                },
                {
                  value: 'recurring',
                  label: 'Recurring 7d',
                  title: 'Only lanterns that faulted repeatedly in the 7-day window',
                },
              ]}
            />
          </div>

          <p className={`mt-2 text-[11px] font-medium ${TEXT_MUTED}`}>
            {lens === 'recurring'
              ? 'Showing lanterns that faulted repeatedly across the 7-day window.'
              : 'Showing every incident from the selected operation night.'}
          </p>
        </section>
      </div>

      {!hasSelection && (
        <PanelFooterHint icon={MousePointerClick}>
          Click a marker for incident details
        </PanelFooterHint>
      )}
    </MapSidePanel>
  );
}

export default memo(IncidentNightSummaryPanel);
