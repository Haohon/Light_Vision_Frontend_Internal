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
export function useIncidentNightMap({ enabled, date }) {
  const [lens, setLens] = useState('night');
  const [filters, setFilters] = useState({ query: '', type: 'all', state: 'all' });
  const [selection, setSelection] = useState({ parliament: null, groupId: null });
  const [selectedId, setSelectedId] = useState(null);

  const query = useQuery({
    queryKey: ['analytics', 'incident-night-map', date, INCIDENT_NIGHT_WINDOW_DAYS],
    queryFn: ({ signal }) => getIncidentNightMap({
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
    [query.data]
  );

  // The recurring lens keeps only lanterns that faulted repeatedly in the
  // 7-day window, which is the whole point of that tab.
  const lensRecords = useMemo(() => (
    lens === 'recurring' ? night.records.filter((record) => record.repeated) : night.records
  ), [lens, night.records]);

  const filteredRecords = useMemo(() => filterIncidentNightRecords(lensRecords, {
    ...filters,
    parliament: selection.parliament,
    groupId: selection.groupId,
  }), [filters, lensRecords, selection.groupId, selection.parliament]);

  // The hierarchy ignores the parliament/group selection so operators can still
  // see and jump between siblings while one is selected.
  const hierarchyRecords = useMemo(() => filterIncidentNightRecords(lensRecords, filters), [
    filters,
    lensRecords,
  ]);

  const hierarchy = useMemo(
    () => buildIncidentNightHierarchy(hierarchyRecords),
    [hierarchyRecords]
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

  const geoJson = useMemo(
    () => incidentNightGeoJson(filteredRecords, selectedId),
    [filteredRecords, selectedId]
  );

  const selectedIncident = useMemo(
    () => night.records.find((record) => record.id === selectedId) || null,
    [night.records, selectedId]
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
    geoJson,
    boundsFor,
    reset,
    isLoading: query.isPending && Boolean(enabled && date),
    isFetching: query.isFetching,
  };
}

export default useIncidentNightMap;
