import { useEffect, useMemo, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { getHistoricalAreaState } from '../../../api/analytics';
import { buildLanternPointsGeoJson } from '../mapGeoJson';
import { describeDefaultProfile } from '../controlProfile';
import { FILTER_AXIS, filterAxisOf, matchesEveryFilterAxis } from '../stateDimensions';
import {
  HISTORICAL_HOURS,
  buildHistoricalTimeSteps,
  historicalCountsOnlyParams,
  historicalNightPrefetchOrder,
  historicalPlaceholderFits,
  historicalPointMatch,
  historicalResponseDescribesWindow,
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
// The windows warmed around the one on screen, nearest first, and how long
// after it lands (just past the render that draws it).
const AREA_STATE_PREFETCH_OFFSETS = [1, 2, -1, 3];
const AREA_STATE_PREFETCH_DELAY_MS = 150;
// Requests at once when the whole night is warmed (a row picked in the city).
const AREA_STATE_NIGHT_WARM_LANES = 3;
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
  // In the city, only the picked rows' lanterns (historicalPointMatch, 9 Dec 2026).
  const match = wantsPoints ? historicalPointMatch(filters, { parliament, lanternView }) : null;
  const windowParams = historicalWindowParams(stepMinutes, minute);
  const params =
    enabled && requestDate && Number.isFinite(Number(hour))
      ? {
          date: requestDate,
          hour: Number(hour),
          ...windowParams,
          ...(parliament ? { parlimen: parliament } : {}),
          ...(wantsPoints ? { points: 1 } : {}),
          ...(match ? { match } : {}),
        }
      : null;
  const query = useQuery({
    queryKey: ['analytics', 'historical-area-state', params],
    // No abort signal, as the issue map (useHistoricalMode): stepping on
    // before an hour arrived threw its answer away, the server finished it
    // anyway, and stepping back asked for it again (20 Nov 2026, 19:00 twice
    // in 4 s at ~0.6 s each). Finished, it lands in the cache instead.
    queryFn: () => getHistoricalAreaState(params),
    enabled: Boolean(params),
    staleTime: STALE_MS,
    gcTime: GC_MS,
    refetchOnWindowFocus: false,
    structuralSharing: false,
    // Held only while its lanterns include the ones asked for: another row's
    // would draw the wrong bars (historicalPlaceholderFits).
    placeholderData: (previous, previousQuery) =>
      historicalPlaceholderFits(previousQuery?.queryKey?.[2], params) ? previous : undefined,
    // A night not yet built server-side takes minutes the first time (the
    // whole night's readings, hour by hour, on the HDD); one build serves
    // every request, so a timed-out request simply asks again and joins it
    // (user, 11 Nov 2026: "the whole historical map down, not loading").
    retry: (failureCount) => failureCount < 10,
    retryDelay: 2000,
  });
  const data = query.data || null;

  // A step in the city with a row picked waits for every lantern of the city;
  // until they land, the window's counts alone -- judged ahead on the server,
  // a few KB -- fill the panel, so its rows read the new hour at once instead
  // of "—" (user, 27 Nov 2026: "slow and keep loading"). Nothing is asked for
  // when the lanterns are already here (prefetched or cached).
  const lanternsLanded = Boolean(params) && query.isSuccess && !query.isPlaceholderData;
  // The API cut the lanterns to the picked rows (it echoes `match`): the
  // counts are then its own, the lanterns only the rows'. An API from before
  // sends every lantern and no echo, and the panel works as it did.
  const cutToMatch = Boolean(data?.match);
  const countsOnlyParams = historicalCountsOnlyParams(params);
  // Not once the API cuts to the rows: its answer is a few KB and carries the
  // counts, so a second request per hour only doubled the queue on a fast
  // drag (9 Dec 2026, 05:00 waited 1.5 s behind them).
  const countsOnlyQuery = useQuery({
    queryKey: ['analytics', 'historical-area-state', countsOnlyParams],
    queryFn: () => getHistoricalAreaState(countsOnlyParams),
    enabled: Boolean(countsOnlyParams) && !lanternsLanded && !cutToMatch,
    staleTime: STALE_MS,
    gcTime: GC_MS,
    refetchOnWindowFocus: false,
    structuralSharing: false,
    retry: (failureCount) => failureCount < 10,
    retryDelay: 2000,
  });
  const windowCounts =
    !lanternsLanded &&
    countsOnlyParams &&
    historicalResponseDescribesWindow(countsOnlyQuery.data, params)
      ? countsOnlyQuery.data
      : null;

  // Still waiting after 8 s, or already retried: the night is being prepared.
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    if (!query.isFetching) {
      setSlow(false);
      return undefined;
    }
    const timer = globalThis.setTimeout(() => setSlow(true), 8000);
    return () => globalThis.clearTimeout(timer);
  }, [query.isFetching, params?.date, params?.hour]);
  const isPreparing = Boolean(params) && query.isFetching && (slow || query.failureCount > 0);

  // The panel for the windows either side -- hours, or the 15- / 30-minute
  // windows on those steps -- warmed once this one has landed and one at a
  // time, so a step reads its counts from the cache (performance pass,
  // 21 Oct). Windows not yet reached are skipped.
  //
  // Three ahead and one back, starting as soon as this one has landed (user,
  // 20 Nov 2026: "when i click next hour, or minutes the data is slow to
  // present"). With one ahead after a 400 ms pause, a NEXT pressed every
  // second or so overtook it: each step waited the server's 0.1-0.6 s for
  // tonight's hour plus the download. Only windows not already cached cost a
  // request, so walking forward asks for one new window per step.
  //
  // The city with a row picked, its lanterns cut to the row (a few KB an
  // hour): every hour of the night, nearest first, so a drag across the rail
  // reads each from the cache (9 Dec 2026: "scroll fastly ... 18.00 straight
  // away to 05.00 ... no wait"). Hours only: the server keeps just a few
  // 15- / 30-minute windows, so those steps keep the four around.
  const queryClient = useQueryClient();
  const paramsKey = params ? JSON.stringify(params) : null;
  const landed = Boolean(params) && query.isSuccess && !query.isPlaceholderData;
  const warmWholeNight = landed && cutToMatch;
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
    const order =
      warmWholeNight && span === 60
        ? historicalNightPrefetchOrder(positions.length, index)
        : AREA_STATE_PREFETCH_OFFSETS.map((offset) => index + offset);
    // The whole night three at a time (9 Dec 2026: one at a time, each answer
    // a ~1 s round trip on a busy link, so a drag 1.5 s after picking the row
    // found only three hours warm). Three of the browser's six connections to
    // the server stay free for the hour on screen.
    const lanes = warmWholeNight && span === 60 ? AREA_STATE_NIGHT_WARM_LANES : 1;
    let cancelled = false;
    let cursor = 0;
    const warmNext = async () => {
      while (!cancelled && cursor < order.length) {
        const next = positions[order[cursor]];
        cursor += 1;
        if (!next) continue;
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
            queryFn: () => getHistoricalAreaState(nextParams),
            staleTime: STALE_MS,
            gcTime: GC_MS,
          })
          .catch(() => {});
      }
    };
    const timer = globalThis.setTimeout(() => {
      for (let lane = 0; lane < lanes; lane += 1) warmNext();
    }, AREA_STATE_PREFETCH_DELAY_MS);
    return () => {
      cancelled = true;
      globalThis.clearTimeout(timer);
    };
  }, [landed, operationDate, paramsKey, queryClient, warmWholeNight]);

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

  // The response the panel's counts come from: the window's counts-only
  // answer while its lanterns are on their way, else the lanterns' own.
  const countsSource = windowCounts || data;
  const judgedAtMs = Date.parse(countsSource?.judged_at || '');
  const counts = useMemo(() => {
    if (!countsSource) return null;
    // Counted from the very records the filters run on whenever they are
    // here, so a row's number is the set it shows.
    // Not when the API cut the lanterns to the picked rows: they are not all.
    const base =
      !windowCounts && records.length && !cutToMatch
        ? countHistoricalRecords(scoped)
        : countsSource.counts || null;
    if (!base) return null;
    return {
      ...base,
      controlLine:
        Number.isFinite(judgedAtMs) && countsSource.control_profiles
          ? describeDefaultProfile(judgedAtMs, countsSource.control_profiles)
          : null,
    };
  }, [countsSource, cutToMatch, judgedAtMs, records.length, scoped, windowCounts]);

  const presentation = useMemo(() => historicalPresentationFor(filters), [filters]);
  // Stacked rows: the lanterns of the Operating state row, all shown; the
  // ones that also match the other row are `matches`, marked among them.
  const operatingMatches = useMemo(() => {
    if (presentation.filters !== 'operating') return null;
    const operating = filters.filter((token) => filterAxisOf(token) === FILTER_AXIS.OPERATING);
    return scoped.filter((record) =>
      matchesEveryFilterAxis(operating, (token) => matchesHistoricalFilter(record, token)),
    );
  }, [filters, presentation.filters, scoped]);
  const matches = useMemo(
    () =>
      filters.length
        ? scoped.filter((record) =>
            // Stacked rows (OFF + Lantern fault) must all hold, as on the live map.
            matchesEveryFilterAxis(filters, (token) => matchesHistoricalFilter(record, token)),
          )
        : scoped,
    [filters, scoped],
  );

  const lanternsGeoJson = useMemo(() => {
    if (!lanternView || !scoped.length) return EMPTY;
    const shown =
      presentation.filters === 'operating'
        ? operatingMatches
        : presentation.filters
          ? matches
          : scoped;
    return buildLanternPointsGeoJson({
      devices: shown,
      getLanternPosition: positionOf,
      getLanternState: (record) => historicalStateInfoOf(record).state,
      getLanternIssueState: (record) => historicalIssueStateOf(record) || record.operating,
      getLanternOperatingState: (record) => record.operating,
      presentation: presentation.presentation,
      isHighlighted: (record) =>
        matchesEveryFilterAxis(filters, (token) => matchesHistoricalFilter(record, token)),
      highlightFallbackIssueState: presentation.fallbackIssueState || null,
    });
  }, [filters, lanternView, matches, operatingMatches, presentation, scoped]);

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
    // Every lantern of the area whatever group is picked: where a group the
    // operator picks next stands (historicalGroupFocus).
    allRecords: records,
    // The picked rows' lanterns, or null while they are still on their way.
    // Cut to the rows, an hour with none of them landed is none, not pending.
    matches: filters.length && (records.length || (cutToMatch && lanternsLanded)) ? matches : null,
    // Stacked rows in the lantern view: the lanterns shown (the Operating
    // state row's), of which `matches` are the marked ones.
    stackedShown: operatingMatches && records.length ? operatingMatches.length : null,
    lanternsGeoJson,
    recordByIdentity,
    judgedAt: countsSource?.judged_at || null,
    // Loading while the response on hand is another window's. A row picked
    // or cleared in the city only adds or drops the lanterns (`points`); the
    // response held meanwhile is this very window, so its counts stay on the
    // panel instead of every row reading "—" until ~40,000 lanterns have
    // downloaded (user, 20 Nov 2026: "when i click one to filter, it make it
    // keep loading an not showing any data").
    isLoading:
      Boolean(params) &&
      !windowCounts &&
      (query.isPending ||
        (query.isPlaceholderData && !historicalResponseDescribesWindow(data, params))),
    // This window's lanterns are still on their way (a row just picked in the
    // city, or a step): the row's hourly chart waits for them (20 Nov 2026).
    lanternsPending: Boolean(params?.points) && (query.isPending || query.isPlaceholderData),
    // The night is being built for the first time (minutes, not seconds).
    isPreparing,
    isError: Boolean(params) && query.isError && !data,
  };
}
