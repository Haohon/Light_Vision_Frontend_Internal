/* eslint-disable react/prop-types */
import { memo } from 'react';
import {
  INCIDENT_NIGHT_HISTORY,
  INCIDENT_NIGHT_HISTORY_ORDER,
  INCIDENT_NIGHT_SECTIONS,
  INCIDENT_NIGHT_STATUS,
  INCIDENT_NIGHT_TYPES,
  INCIDENT_NIGHT_TYPE_ORDER,
} from '../../features/incidents/incidentNightMap';
import { areMapDiagnosticsVisible, AUDIENCE_INCIDENT_NIGHT_TYPES } from '../../utils/mapAudience';
import MapSidePanel from './MapSidePanel';
import IncidentNightGlyph from './IncidentNightGlyph';
import { FilterRow, GlyphTile, MarkerSwatch, SummaryTile } from './MapPanelPrimitives';
import { PanelHeading } from './MapPanelPrimitives';
import { PANEL_BODY, TEXT_MUTED, TEXT_STRONG } from './mapPanelStyles';

// No grey line under a row (user, 7 Dec 2026: "can u remove all this sub word
// at incident right side panel"): what a row means is its hover title now.
//
// RIGHT slot = WHAT'S HAPPENING: summary -> legend/filter list -> selection
// hint. The map legend is the filter here, so a symbol is explained and acted
// on in the same row.
//
// Two lists, each adding up to All incidents (user, 3 Dec 2026): how the
// night ended (Still affected / Recovered) and the last 7 nights (New /
// Continuous / Reoccurring). One row of each can be picked; they combine.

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
  // The map draws each lantern as a status light (user, 4 Dec 2026), so these
  // two rows show the light itself.
  {
    key: 'affected',
    label: 'Still affected',
    hint: 'A fault still open at 06:50',
    color: INCIDENT_NIGHT_STATUS.affected.color,
    shape: 'light',
    totalKey: 'affected',
    countTone: 'affected',
  },
  {
    key: 'recovered',
    label: 'Recovered',
    hint: 'Had a fault, nothing open at 06:50',
    color: INCIDENT_NIGHT_STATUS.recovered.color,
    shape: 'light',
    totalKey: 'recovered',
    countTone: 'recovered',
  },
];

const HISTORY_ROWS = [
  {
    key: 'all',
    label: 'All incidents',
    color: '#38bdf8',
    shape: 'disc',
    text: 'A',
    countTone: 'neutral',
  },
  ...INCIDENT_NIGHT_HISTORY_ORDER.map((key) => ({
    ...INCIDENT_NIGHT_HISTORY[key],
    // New and Reoccurring ring the light on the map; Continuous, the usual
    // case, does not.
    shape: key === 'continuous' ? 'disc' : 'ring',
    countTone: key === 'reoccurring' ? 'repeated' : 'neutral',
  })),
];

function IncidentNightSummaryPanel({
  date,
  // The parliament (and group) picked on the left; every figure here is its.
  scopeLabel = null,
  summary,
  typeTotals,
  stateTotals,
  historyTotals,
  filters,
  onFilterChange,
  isFetching,
  isOpen,
  onOpen,
  onClose,
  bottomInset,
}) {
  const renderTypeRow = (key) => {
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
        title={`${meta.label} · ${meta.hint}`}
        count={typeTotals?.[key]}
        countTone="affected"
      />
    );
  };

  return (
    <MapSidePanel
      side="right"
      isOpen={isOpen}
      onOpen={onOpen}
      onClose={onClose}
      bottomInset={bottomInset}
      title="Incident Filters"
      subtitle={`${date || '—'} · ${scopeLabel || 'all areas'}`}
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
          {scopeLabel && (
            <p
              className={`mt-1 truncate text-[11px] font-bold ${TEXT_STRONG}`}
              title={`Figures for ${scopeLabel} only`}
            >
              {scopeLabel} only
            </p>
          )}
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
              label="Reoccurring"
              value={(summary.reoccurring || 0).toLocaleString()}
              tone="repeated"
            />
            <SummaryTile label="Mapped groups" value={summary.mapped_groups.toLocaleString()} />
          </div>
        </section>

        <section>
          <PanelHeading>How the night ended</PanelHeading>
          <div className="mt-2 space-y-1">
            {STATE_ROWS.map((row) => (
              <FilterRow
                key={row.key}
                isActive={(filters.state || 'all') === row.key}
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
                title={row.hint ? `${row.label} · ${row.hint}` : undefined}
                count={stateTotals?.[row.totalKey]}
                countTone={row.countTone}
              />
            ))}
          </div>
        </section>

        <section>
          <PanelHeading>Last 7 nights</PanelHeading>
          <div className="mt-2 space-y-1">
            {HISTORY_ROWS.map((row) => (
              <FilterRow
                key={row.key}
                isActive={(filters.history || 'all') === row.key}
                onSelect={() =>
                  onFilterChange({
                    ...filters,
                    history: filters.history === row.key ? 'all' : row.key,
                  })
                }
                swatch={
                  <MarkerSwatch color={row.color} shape={row.shape}>
                    {row.text}
                  </MarkerSwatch>
                }
                label={row.label}
                title={row.hint ? `${row.label} · ${row.hint}` : undefined}
                count={historyTotals?.[row.key]}
                countTone={row.countTone}
              />
            ))}
          </div>
          {summary.no_signal > 0 && (
            <p className={`mt-2 px-1 text-[11px] font-medium ${TEXT_MUTED}`}>
              {summary.no_signal.toLocaleString()} more lantern
              {summary.no_signal === 1 ? '' : 's'} with an open fault sent nothing this night; they
              are under No signal, not here.
            </p>
          )}
          <p className={`mt-2 px-1 text-[11px] font-medium ${TEXT_MUTED}`}>
            This night and the six before it. A night with no data never counts as a clean night.
          </p>
        </section>

        <section>
          <PanelHeading>Incident type</PanelHeading>
          <div className="mt-2 space-y-1">
            <FilterRow
              isActive={filters.type === 'all'}
              onSelect={() => onFilterChange({ ...filters, type: 'all' })}
              swatch={<MarkerSwatch color="#38bdf8">A</MarkerSwatch>}
              label="All Types"
              count={typeTotals?.all}
            />
            {/* The Historical / live panel's Device faults and Site issues
                rows (user, 30 Nov 2026). The DBKL role is not shown Node
                degraded, a sensor diagnostic, unless a reported one is there;
                Other appears only when the API filed something under it. */}
            {INCIDENT_NIGHT_SECTIONS.map((section) => {
              const keys = INCIDENT_NIGHT_TYPE_ORDER.filter(
                (key) =>
                  INCIDENT_NIGHT_TYPES[key].section === section.key &&
                  (areMapDiagnosticsVisible() ||
                    AUDIENCE_INCIDENT_NIGHT_TYPES.includes(key) ||
                    Number(typeTotals?.[key] || 0) > 0),
              );
              return (
                <div key={section.key} role="group" aria-label={section.label}>
                  <div
                    className={`px-1 pb-1 pt-1.5 text-[10px] font-black uppercase tracking-[0.14em] ${TEXT_MUTED}`}
                  >
                    {section.label}
                  </div>
                  <div className="space-y-1">{keys.map(renderTypeRow)}</div>
                </div>
              );
            })}
            {Number(typeTotals?.other || 0) > 0 && renderTypeRow('other')}
          </div>
        </section>
      </div>
    </MapSidePanel>
  );
}

export default memo(IncidentNightSummaryPanel);
