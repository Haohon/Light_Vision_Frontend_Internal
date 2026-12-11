import { useCallback, useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { getIncidentNightMap } from '../../../api/analytics';
import {
  INCIDENT_NIGHT_WINDOW_DAYS,
  buildIncidentNightHierarchy,
  incidentNightAreaList,
  filterIncidentNightRecords,
  incidentNightBounds,
  incidentNightGeoJson,
  normalizeIncidentNightResponse,
  summarizeIncidentNightRecords,
} from '../../incidents/incidentNightMap';

// The Incidents tab opens on Lantern fault (user, 3 Dec 2026); "All types"
// is one click away. Changing the night resets to this too.
const EMPTY_FILTERS = Object.freeze({
  query: '',
  type: 'lantern_fault',
  state: 'all',
  history: 'all',
});

const EMPTY_NIGHT = Object.freeze({
  date: null,
  window: null,
  recurrenceWindow: null,
  repeatThreshold: 3,
  summary: {
    still_affected: 0,
    recovered: 0,
    repeated: 0,
    new: 0,
    continuous: 0,
    reoccurring: 0,
    no_signal: 0,
    total_incidents: 0,
    mapped_groups: 0,
    impacted_groups: 0,
  },
  hierarchy: [],
  records: [],
});

/**
 * Owns everything the historical incident map needs: the operation-night
 * query, the navigator filters/selection, and the derived marker + hierarchy
 * views. Filtering stays client-side so switching a group or incident type is
 * instant on an already-loaded night.
 */
const incidentNightQueryKey = (date) => [
  'analytics',
  'incident-night-map',
  date,
  INCIDENT_NIGHT_WINDOW_DAYS,
];

/**
 * Warm the operation night before the Incidents tab is opened. The tab cannot
 * populate its panels until this lands, so starting it on intent (hover/focus
 * of the mode tab) takes the request off the click path.
 */
export const prefetchIncidentNightMap = (queryClient, date) => {
  if (!queryClient || !date) return Promise.resolve();
  return queryClient.prefetchQuery({
    queryKey: incidentNightQueryKey(date),
    queryFn: ({ signal }) =>
      getIncidentNightMap({
        date,
        window_days: INCIDENT_NIGHT_WINDOW_DAYS,
        signal,
      }),
    staleTime: 10 * 60_000,
    gcTime: 30 * 60_000,
    structuralSharing: false,
  });
};

export function useIncidentNightMap({ enabled, date }) {
  const [filters, setFilters] = useState(EMPTY_FILTERS);
  const [selection, setSelection] = useState({ parliament: null, groupId: null });
  const [selectedId, setSelectedId] = useState(null);

  const query = useQuery({
    queryKey: incidentNightQueryKey(date),
    queryFn: ({ signal }) =>
      getIncidentNightMap({
        date,
        window_days: INCIDENT_NIGHT_WINDOW_DAYS,
        signal,
      }),
    enabled: Boolean(enabled && date),
    staleTime: 10 * 60_000,
    gcTime: 30 * 60_000,
    refetchOnWindowFocus: false,
    // A 5k-feature night payload is replaced wholesale; deep structural
    // sharing costs more than it saves here.
    structuralSharing: false,
  });

  const night = useMemo(
    () => (query.data ? normalizeIncidentNightResponse(query.data) : EMPTY_NIGHT),
    [query.data],
  );

  // The "Recurring 7d" window is gone (user, 3 Dec 2026): the Last 7 nights
  // filter (New / Continuous / Reoccurring) does that job on any night.
  const nightRecords = night.records;

  const filteredRecords = useMemo(
    () =>
      filterIncidentNightRecords(nightRecords, {
        ...filters,
        parliament: selection.parliament,
        groupId: selection.groupId,
      }),
    [filters, nightRecords, selection.groupId, selection.parliament],
  );

  // The hierarchy ignores the parliament/group selection so operators can still
  // see and jump between siblings while one is selected.
  const hierarchyRecords = useMemo(
    () => filterIncidentNightRecords(nightRecords, filters),
    [filters, nightRecords],
  );

  // All eleven parliaments, 0 where nothing happened, no "Unknown" row
  // (user, 1 Dec 2026).
  const hierarchy = useMemo(
    () => incidentNightAreaList(buildIncidentNightHierarchy(hierarchyRecords), filters.query),
    [filters.query, hierarchyRecords],
  );

  // The right-hand panel's figures are the selected parliament's -- and
  // group's, when one is picked -- as the map's markers are (user, 30 Nov
  // 2026); with nothing selected, the whole city's.
  const summary = useMemo(() => {
    const totals = summarizeIncidentNightRecords(filteredRecords);
    const isScoped = Boolean(selection.parliament || selection.groupId);
    return {
      still_affected: totals.still_affected,
      recovered: totals.recovered,
      repeated: totals.repeated,
      new: totals.new,
      continuous: totals.continuous,
      reoccurring: totals.reoccurring,
      no_signal: night.summary.no_signal || 0,
      total_incidents: totals.total,
      mapped_groups: totals.groups.size,
      impacted_groups: isScoped
        ? totals.groups.size
        : night.summary.impacted_groups || totals.groups.size,
    };
  }, [
    filteredRecords,
    night.summary.impacted_groups,
    night.summary.no_signal,
    selection.groupId,
    selection.parliament,
  ]);

  // Facet counts for the right-hand summary panel's legend-as-filter rows. Each
  // facet ignores its own filter so a row never zeroes itself out once picked;
  // the selected parliament / group narrows them as it narrows the summary.
  const typeTotals = useMemo(() => {
    const scoped = filterIncidentNightRecords(nightRecords, {
      ...filters,
      type: 'all',
      parliament: selection.parliament,
      groupId: selection.groupId,
    });
    return scoped.reduce(
      (totals, record) => {
        const key = record.incident_type || 'other';
        totals[key] = (totals[key] || 0) + 1;
        totals.all += 1;
        return totals;
      },
      { all: 0 },
    );
  }, [filters, nightRecords, selection.groupId, selection.parliament]);

  const stateTotals = useMemo(() => {
    const scoped = filterIncidentNightRecords(nightRecords, {
      ...filters,
      state: 'all',
      parliament: selection.parliament,
      groupId: selection.groupId,
    });
    return scoped.reduce(
      (totals, record) => {
        totals.all += 1;
        if (record.status === 'affected') totals.affected += 1;
        else totals.recovered += 1;
        return totals;
      },
      { all: 0, affected: 0, recovered: 0 },
    );
  }, [filters, nightRecords, selection.groupId, selection.parliament]);

  // The Last 7 nights rows, which ignore their own filter as the others do.
  const historyTotals = useMemo(() => {
    const scoped = filterIncidentNightRecords(nightRecords, {
      ...filters,
      history: 'all',
      parliament: selection.parliament,
      groupId: selection.groupId,
    });
    return scoped.reduce(
      (totals, record) => {
        totals.all += 1;
        totals[record.history] = (totals[record.history] || 0) + 1;
        return totals;
      },
      { all: 0, new: 0, continuous: 0, reoccurring: 0 },
    );
  }, [filters, nightRecords, selection.groupId, selection.parliament]);

  const geoJson = useMemo(
    () => incidentNightGeoJson(filteredRecords, selectedId),
    [filteredRecords, selectedId],
  );

  const selectedIncident = useMemo(
    () => night.records.find((record) => record.id === selectedId) || null,
    [night.records, selectedId],
  );

  const selectParliament = useCallback((parliament) => {
    setSelection({ parliament, groupId: null });
    setSelectedId(null);
  }, []);

  const selectGroup = useCallback((groupId) => {
    setSelection((current) => ({ ...current, groupId }));
    setSelectedId(null);
  }, []);

  const reset = useCallback(() => {
    setSelection({ parliament: null, groupId: null });
    setSelectedId(null);
    setFilters(EMPTY_FILTERS);
  }, []);

  const boundsFor = useCallback((records) => incidentNightBounds(records), []);

  return {
    query,
    night,
    filters,
    setFilters,
    selection,
    selectParliament,
    selectGroup,
    selectedId,
    setSelectedId,
    selectedIncident,
    filteredRecords,
    hierarchy,
    summary,
    typeTotals,
    stateTotals,
    historyTotals,
    geoJson,
    boundsFor,
    reset,
    isLoading: query.isPending && Boolean(enabled && date),
    isFetching: query.isFetching,
  };
}

export default useIncidentNightMap;
