import { useEffect, useMemo } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { getHistoricalAreaState } from '../../../api/analytics';
import { buildLanternPointsGeoJson } from '../mapGeoJson';
import { describeDefaultProfile } from '../controlProfile';
import {
  HISTORICAL_HOURS,
  buildHistoricalTimeSteps,
  historicalWindowParams,
  resolveHistoricalCalendarDate,
  resolveHistoricalRequestDate,
} from '../historicalNight';
import {
  countHistoricalRecords,
  decodeHistoricalPoints,
  historicalIssueStateOf,
  historicalPresentationFor,
  historicalStateInfoOf,
  matchesHistoricalFilter,
} from '../historicalStateDimensions';

const EMPTY = { type: 'FeatureCollection', features: [] };
const STALE_MS = 5 * 60 * 1000;
const GC_MS = 30 * 60 * 1000;
const positionOf = (record) =>
  Number.isFinite(Number(record.lng)) && Number.isFinite(Number(record.lat))
    ? [Number(record.lng), Number(record.lat)]
    : null;

/*
 * The Historical right panel's data (user spec 2026-10-20): the API's
 * classification of the reviewed hour -- the city's counts, or an area's
 * lanterns -- and, in the lantern view, the same lantern GeoJSON the live map
 * draws, built by the live builder from those lanterns.
 *
 * `requestDate` is the calendar date the hour falls on, as the issue map is
 * asked (resolveHistoricalRequestDate). Stepping the hour inside an area keeps
 * the previous hour's lanterns drawn until the next arrives; the counts read
 * as loading meanwhile, never as the wrong hour's.
 */
export default function useHistoricalAreaState({
  enabled = false,
  requestDate = null,
  operationDate = null,
  hour = null,
  // The window inside the hour on 15- and 30-minute steps (user, 23 Oct).
  minute = 0,
  stepMinutes = 60,
  parliament = null,
  group = null,
  lanternView = false,
  filters = [],
}) {
  // Each lantern comes with the hour inside an area, and in the city once a
  // row is picked (its hex bars are built from that row's lanterns); the city
  // with no row picked needs only the counts.
  const wantsPoints = Boolean(parliament) || filters.length > 0;
  const windowParams = historicalWindowParams(stepMinutes, minute);
  const params =
    enabled && requestDate && Number.isFinite(Number(hour))
      ? {
          date: requestDate,
          hour: Number(hour),
          ...windowParams,
          ...(parliament ? { parlimen: parliament } : {}),
          ...(wantsPoints ? { points: 1 } : {}),
        }
      : null;
  const query = useQuery({
    queryKey: ['analytics', 'historical-area-state', params],
    queryFn: ({ signal }) => getHistoricalAreaState({ ...params, signal }),
    enabled: Boolean(params),
    staleTime: STALE_MS,
    gcTime: GC_MS,
    refetchOnWindowFocus: false,
    structuralSharing: false,
    placeholderData: (previous, previousQuery) =>
      previousQuery?.queryKey?.[2]?.parlimen === params?.parlimen ? previous : undefined,
  });
  const data = query.data || null;

  // The panel for the windows either side -- hours, or the 15- / 30-minute
  // windows on those steps -- warmed once this one has landed and one at a
  // time, so a step reads its counts from the cache (performance pass,
  // 21 Oct). Windows not yet reached are skipped.
  const queryClient = useQueryClient();
  const paramsKey = params ? JSON.stringify(params) : null;
  const landed = Boolean(params) && query.isSuccess && !query.isPlaceholderData;
  useEffect(() => {
    if (!landed || !operationDate) return undefined;
    const base = JSON.parse(paramsKey);
    const span = Number(base.span) || 60;
    // Positions on the rail at this step: each an hour and a minute.
    const positions =
      span < 60
        ? buildHistoricalTimeSteps(operationDate, span).map((step) => ({
            hour: step.hour,
            minute: step.minute,
          }))
        : HISTORICAL_HOURS.map((hour) => ({ hour, minute: 0 }));
    const index = positions.findIndex(
      (position) =>
        position.hour === Number(base.hour) && position.minute === (Number(base.minute) || 0),
    );
    let cancelled = false;
    const timer = globalThis.setTimeout(async () => {
      for (const offset of [1, -1, 2]) {
        const next = positions[index + offset];
        if (cancelled || !next) continue;
        const startsAt = Date.parse(
          `${resolveHistoricalCalendarDate(operationDate, next.hour)}T${String(next.hour).padStart(2, '0')}:${String(next.minute).padStart(2, '0')}:00+08:00`,
        );
        if (!Number.isFinite(startsAt) || startsAt > Date.now()) continue;
        const nextParams = {
          ...base,
          date: resolveHistoricalRequestDate(operationDate, next.hour),
          hour: next.hour,
          ...historicalWindowParams(span, next.minute),
        };
        await queryClient
          .prefetchQuery({
            queryKey: ['analytics', 'historical-area-state', nextParams],
            queryFn: ({ signal }) => getHistoricalAreaState({ ...nextParams, signal }),
            staleTime: STALE_MS,
            gcTime: GC_MS,
          })
          .catch(() => {});
      }
    }, 400);
    return () => {
      cancelled = true;
      globalThis.clearTimeout(timer);
    };
  }, [landed, operationDate, paramsKey, queryClient]);

  const records = useMemo(() => decodeHistoricalPoints(data?.point_fields, data?.points), [data]);
  const scoped = useMemo(() => {
    if (!group) return records;
    const wanted = String(group).trim().toUpperCase();
    return records.filter(
      (record) =>
        String(record.group_id || '')
          .trim()
          .toUpperCase() === wanted,
    );
  }, [group, records]);

  const judgedAtMs = Date.parse(data?.judged_at || '');
  const counts = useMemo(() => {
    if (!data) return null;
    // Counted from the very records the filters run on whenever they are
    // here, so a row's number is the set it shows.
    const base = records.length ? countHistoricalRecords(scoped) : data.counts || null;
    if (!base) return null;
    return {
      ...base,
      controlLine:
        Number.isFinite(judgedAtMs) && data.control_profiles
          ? describeDefaultProfile(judgedAtMs, data.control_profiles)
          : null,
    };
  }, [data, judgedAtMs, records.length, scoped]);

  const presentation = useMemo(() => historicalPresentationFor(filters), [filters]);
  const matches = useMemo(
    () =>
      filters.length
        ? scoped.filter((record) => filters.some((token) => matchesHistoricalFilter(record, token)))
        : scoped,
    [filters, scoped],
  );

  const lanternsGeoJson = useMemo(() => {
    if (!lanternView || !scoped.length) return EMPTY;
    const shown = presentation.filters ? matches : scoped;
    return buildLanternPointsGeoJson({
      devices: shown,
      getLanternPosition: positionOf,
      getLanternState: (record) => historicalStateInfoOf(record).state,
      getLanternIssueState: (record) => historicalIssueStateOf(record) || record.operating,
      getLanternOperatingState: (record) => record.operating,
      presentation: presentation.presentation,
      isHighlighted: (record) => filters.some((token) => matchesHistoricalFilter(record, token)),
      highlightFallbackIssueState: presentation.fallbackIssueState || null,
    });
  }, [filters, lanternView, matches, presentation, scoped]);

  const recordByIdentity = useMemo(() => {
    const index = new globalThis.Map();
    for (const record of scoped) {
      for (const key of [record.identity_key, record.lantern_id, record.node_id, record.eui64]) {
        const identity = String(key ?? '').trim();
        if (identity && !index.has(identity)) index.set(identity, record);
      }
    }
    return index;
  }, [scoped]);

  return {
    counts,
    records: scoped,
    // The picked rows' lanterns, or null while they are still on their way.
    matches: filters.length && records.length ? matches : null,
    listRows: filters.length ? matches : [],
    lanternsGeoJson,
    recordByIdentity,
    judgedAt: data?.judged_at || null,
    isLoading: Boolean(params) && (query.isPending || query.isPlaceholderData),
    isError: Boolean(params) && query.isError && !data,
  };
}
