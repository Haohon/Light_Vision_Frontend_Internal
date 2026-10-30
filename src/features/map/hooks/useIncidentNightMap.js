import { useCallback, useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { getIncidentNightMap } from '../../../api/analytics';
import {
  INCIDENT_NIGHT_WINDOW_DAYS,
  buildIncidentNightHierarchy,
  filterIncidentNightRecords,
  incidentNightBounds,
  incidentNightGeoJson,
  normalizeIncidentNightResponse,
  summarizeIncidentNightRecords,
} from '../../incidents/incidentNightMap';

const EMPTY_NIGHT = Object.freeze({
  date: null,
  window: null,
  recurrenceWindow: null,
  repeatThreshold: 3,
  summary: {
    still_affected: 0,
    recovered: 0,
    repeated: 0,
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
  const [lens, setLens] = useState('night');
  const [filters, setFilters] = useState({ query: '', type: 'all', state: 'all' });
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

  // The recurring lens keeps only lanterns that faulted repeatedly in the
  // 7-day window, which is the whole point of that tab.
  const lensRecords = useMemo(
    () =>
      lens === 'recurring' ? night.records.filter((record) => record.repeated) : night.records,
    [lens, night.records],
  );

  const filteredRecords = useMemo(
    () =>
      filterIncidentNightRecords(lensRecords, {
        ...filters,
        parliament: selection.parliament,
        groupId: selection.groupId,
      }),
    [filters, lensRecords, selection.groupId, selection.parliament],
  );

  // The hierarchy ignores the parliament/group selection so operators can still
  // see and jump between siblings while one is selected.
  const hierarchyRecords = useMemo(
    () => filterIncidentNightRecords(lensRecords, filters),
    [filters, lensRecords],
  );

  const hierarchy = useMemo(
    () => buildIncidentNightHierarchy(hierarchyRecords),
    [hierarchyRecords],
  );

  const summary = useMemo(() => {
    const totals = summarizeIncidentNightRecords(hierarchyRecords);
    return {
      still_affected: totals.still_affected,
      recovered: totals.recovered,
      repeated: totals.repeated,
      total_incidents: totals.total,
      mapped_groups: totals.groups.size,
      impacted_groups: night.summary.impacted_groups || totals.groups.size,
    };
  }, [hierarchyRecords, night.summary.impacted_groups]);

  // Facet counts for the right-hand summary panel's legend-as-filter rows. Each
  // facet ignores its own filter so a row never zeroes itself out once picked.
  const typeTotals = useMemo(() => {
    const scoped = filterIncidentNightRecords(lensRecords, { ...filters, type: 'all' });
    return scoped.reduce(
      (totals, record) => {
        const key = record.incident_type || 'other';
        totals[key] = (totals[key] || 0) + 1;
        totals.all += 1;
        return totals;
      },
      { all: 0 },
    );
  }, [filters, lensRecords]);

  const stateTotals = useMemo(() => {
    const scoped = filterIncidentNightRecords(lensRecords, { ...filters, state: 'all' });
    return scoped.reduce(
      (totals, record) => {
        totals.all += 1;
        if (record.status === 'affected') totals.affected += 1;
        else totals.recovered += 1;
        if (record.repeated) totals.repeated += 1;
        return totals;
      },
      { all: 0, affected: 0, recovered: 0, repeated: 0 },
    );
  }, [filters, lensRecords]);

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

  const changeLens = useCallback((nextLens) => {
    setLens(nextLens);
    setSelectedId(null);
  }, []);

  const reset = useCallback(() => {
    setSelection({ parliament: null, groupId: null });
    setSelectedId(null);
    setFilters({ query: '', type: 'all', state: 'all' });
  }, []);

  const boundsFor = useCallback((records) => incidentNightBounds(records), []);

  return {
    query,
    night,
    lens,
    changeLens,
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
    geoJson,
    boundsFor,
    reset,
    isLoading: query.isPending && Boolean(enabled && date),
    isFetching: query.isFetching,
  };
}

export default useIncidentNightMap;
