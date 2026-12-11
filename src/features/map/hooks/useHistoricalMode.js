import {
  HISTORICAL_CACHE_GC_MS,
  HISTORICAL_CACHE_STALE_MS,
  HISTORICAL_PREFETCH_RADIUS_HOURS,
  getInitialHistoricalNightSelection,
  normalizeHistoricalSnapshot,
  quantizeHistoricalViewport,
} from '../historicalMapView';
import {
  HISTORICAL_DEFAULT_STEP_MINUTES,
  HISTORICAL_HOURS,
  HISTORICAL_ISSUE_CACHE_VERSION,
  HISTORICAL_OPERATION_START_HOUR,
  buildHistoricalTimeSteps,
  getHistoricalHourIndex,
  getHistoricalMaxStepIndex,
  historicalWindowParams,
  resolveHistoricalCalendarDate,
  resolveHistoricalRequestDate,
} from '../historicalNight';
import { KL_DEFAULT_BOUNDS } from '../mapViewSettings';
import { createHistoricalScrubber } from '../historicalScrub';
import { calculateBBox, getParliamentName, normalizeName } from '../lanternAreas';
import { getHistoricalIssueMap, getHistoricalLanternSnapshot } from '../../../api/analytics';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { startTransition, useCallback, useEffect, useMemo, useRef, useState } from 'react';

// Moved verbatim out of MapView.jsx. Every argument is the MapView value of
// the same name; everything returned is used by MapView under that name.
export default function useHistoricalMode({
  geoJsonData,
  historicalDate,
  historicalHour,
  historicalMinute,
  historicalStepMinutes,
  historicalViewport,
  isHistoricalLanternZoom,
  isHistoricalMode,
  queryClient,
  selectedParliament,
  setHistoricalDate,
  setHistoricalHour,
  setHistoricalMinute,
  setHistoricalStepMinutes,
}) {
  // Bounds of the selected area, read straight off its boundary geometry.
  //
  // This deliberately does not go through `selectedParliamentData`: that memo
  // is declared several hundred lines further down, so reading it here threw
  // "Cannot access 'F' before initialization" at render time and took the whole
  // page down with it. The bbox is a property of the boundary polygon anyway,
  // not of the live-overview aggregate, so it does not need to wait on it.
  const historicalAreaBounds = useMemo(() => {
    if (!selectedParliament || !geoJsonData?.features) return null;
    const feature = geoJsonData.features.find(
      (candidate) => normalizeName(getParliamentName(candidate)) === selectedParliament,
    );
    if (!feature) return null;
    const bbox = feature._bbox || calculateBBox(feature);
    feature._bbox = bbox;
    return bbox;
  }, [geoJsonData, selectedParliament]);

  const historicalMapBaseParams = useMemo(() => {
    // The reviewed hour's scope is the SELECTION, never the camera.
    //
    // This request used to carry the live viewport, so the same hour returned a
    // different dataset at every zoom level -- measured 2,056 features across
    // KL, 320 zoomed to a district, 7 zoomed to a street. Every pan refetched,
    // and `keepPreviousData` meant resetting the view kept showing the
    // zoomed-in numbers until a new request landed, so the hex bars and the
    // "faults active at this hour" total changed just from moving the camera.
    //
    // Scoping to the selected area (or to the whole city when nothing is
    // selected) makes the hour one stable dataset: zoom and pan never refetch
    // and never change a count. Pole geometry is still limited to what is on
    // screen, further down, so a city-wide dataset does not mean city-wide
    // 3D geometry.
    const source = historicalAreaBounds
      ? {
          west: historicalAreaBounds[0][0],
          south: historicalAreaBounds[0][1],
          east: historicalAreaBounds[1][0],
          north: historicalAreaBounds[1][1],
        }
      : KL_DEFAULT_BOUNDS;
    const queryViewport = quantizeHistoricalViewport(source);
    if (!queryViewport) return null;
    return {
      date: historicalDate,
      north: queryViewport.north,
      south: queryViewport.south,
      east: queryViewport.east,
      west: queryViewport.west,
      zoom: queryViewport.zoom,
      // Only a lantern with a heartbeat in this hour can contribute an issue.
      // This excludes silent lanterns carrying an older latched fault.
      // Historical faults must come from the persisted V2 rule-engine replay.
      // Do not request the legacy telemetry snapshot: it can infer CRITICAL
      // from raw voltage/status fields without a V2 rule activation.
      aggregate: false,
      issues_only: true,
    };
  }, [historicalAreaBounds, historicalDate]);
  // The window the step reviews: the whole hour, or a 15- / 30-minute window
  // inside it (user, 23 Oct). Every Historical request carries it.
  const historicalWindow = useMemo(
    () => historicalWindowParams(historicalStepMinutes, historicalMinute),
    [historicalMinute, historicalStepMinutes],
  );
  const historicalMapParams = useMemo(() => {
    if (!historicalMapBaseParams) return null;
    return {
      ...historicalMapBaseParams,
      // Not always the selected date: the rail's 07:00-18:00 tail is the
      // following calendar day, and the API does not roll those hours forward
      // on its own (see resolveHistoricalRequestDate).
      date: resolveHistoricalRequestDate(historicalDate, historicalHour),
      hour: historicalHour,
      ...historicalWindow,
    };
  }, [historicalDate, historicalHour, historicalMapBaseParams, historicalWindow]);

  // Per-lantern state + last heartbeat for the reviewed hour. Only worth
  // fetching once the camera is close enough to draw the 3D lanterns.
  //
  // This one stays scoped to the live camera rather than to the selected area.
  // It is pure telemetry enrichment for the lanterns currently on screen, and
  // it is by far the heavier of the two responses -- an area-wide snapshot
  // measured ~3 MB against ~600 KB for the same area's issue map -- so pinning
  // it to the area would trade a small repeat cost for a large one-off.
  const historicalLanternParams = useMemo(() => {
    if (!isHistoricalMode || !isHistoricalLanternZoom) return null;
    const queryViewport = quantizeHistoricalViewport(historicalViewport);
    if (!queryViewport) return null;
    const { north, south, east, west } = queryViewport;
    return {
      date: resolveHistoricalRequestDate(historicalDate, historicalHour),
      hour: historicalHour,
      ...historicalWindow,
      north,
      south,
      east,
      west,
    };
  }, [
    historicalDate,
    historicalHour,
    historicalViewport,
    historicalWindow,
    isHistoricalLanternZoom,
    isHistoricalMode,
  ]);

  const historicalLanternQuery = useQuery({
    queryKey: ['analytics', 'historical-lantern-snapshot', historicalLanternParams],
    enabled: Boolean(historicalLanternParams),
    queryFn: ({ signal }) => getHistoricalLanternSnapshot({ ...historicalLanternParams, signal }),
    staleTime: HISTORICAL_CACHE_STALE_MS,
    gcTime: HISTORICAL_CACHE_GC_MS,
    placeholderData: keepPreviousData,
    refetchOnWindowFocus: false,
    structuralSharing: false,
  });

  const historicalMapQuery = useQuery({
    queryKey: [
      'analytics',
      'historical-issue-map',
      HISTORICAL_ISSUE_CACHE_VERSION,
      historicalMapParams,
    ],
    enabled: isHistoricalMode && Boolean(historicalMapParams),
    // No abort signal. Moving off an hour used to abort its request, the
    // server finished it anyway, and the next step or prefetch asked for the
    // same finished hour again -- on 2026-09-25 four hours were requested 24
    // times in one hour. Completed, it lands in the cache instead.
    queryFn: () => getHistoricalIssueMap(historicalMapParams),
    select: normalizeHistoricalSnapshot,
    staleTime: HISTORICAL_CACHE_STALE_MS,
    gcTime: HISTORICAL_CACHE_GC_MS,
    // Keep the last rendered map while a new viewport/hour is loading. Clearing
    // this source during a drag causes the historical bars to blink out and
    // back in once the request completes.
    placeholderData: keepPreviousData,
    refetchOnWindowFocus: false,
    // GeoJSON responses are large and change completely between hours.
    // Deep structural comparison costs more than replacing the response.
    structuralSharing: false,
  });

  /*
   * The tab opens on the hour under way (getInitialHistoricalNightSelection).
   * MapView reads that once, when the page opens, so a map opened at 18:05
   * and left on Live would still open Historical on 18:00 at 21:15. Until the
   * operator picks a time or a date themselves, the selection follows the
   * clock while another tab is showing, and once more as the tab is entered.
   * After a pick it is theirs and stays put.
   */
  const historicalTimePickedRef = useRef(false);
  const alignHistoricalTimeToNow = useCallback(() => {
    if (historicalTimePickedRef.current) return;
    const next = getInitialHistoricalNightSelection();
    if (next.operationDate !== historicalDate) setHistoricalDate(next.operationDate);
    if (next.hour !== historicalHour) setHistoricalHour(next.hour);
    if (next.minute !== historicalMinute) setHistoricalMinute(next.minute);
  }, [
    historicalDate,
    historicalHour,
    historicalMinute,
    setHistoricalDate,
    setHistoricalHour,
    setHistoricalMinute,
  ]);
  useEffect(() => {
    if (isHistoricalMode) return undefined;
    alignHistoricalTimeToNow();
    const timer = window.setInterval(alignHistoricalTimeToNow, 60_000);
    return () => window.clearInterval(timer);
  }, [alignHistoricalTimeToNow, isHistoricalMode]);

  // Live scrubbing (historicalScrub.js): the map follows the rail while the
  // pointer is held down. The scrubber is made once; it reaches the current
  // commit and cache check through a ref, so a pending position survives the
  // re-renders the scrub itself causes.
  const scrubDepsRef = useRef({ commit: () => {}, isCached: () => false });
  const [scrubber] = useState(() =>
    createHistoricalScrubber({
      commit: (hour, minute) => scrubDepsRef.current.commit(hour, minute),
      isCached: (hour, minute) => scrubDepsRef.current.isCached(hour, minute),
    }),
  );

  // The single entry point for moving the historical cursor. Everything --
  // the rail, prev/next, a trend-chart click -- goes through here, so the map,
  // the panels and the stamp can never describe different instants.
  const commitHistoricalPosition = useCallback(
    (hour, minute = 0) => {
      // A release, an arrow key or a step button replaces any scrub position
      // still waiting to be shown.
      scrubber.cancel();
      const nextHour = Number(hour);
      if (!HISTORICAL_HOURS.includes(nextHour)) return;
      const nextMinute = Math.max(0, Math.min(59, Number(minute) || 0));

      // A position that has not happened yet has no snapshot to show.
      const calendarDate = resolveHistoricalCalendarDate(historicalDate, nextHour);
      const startsAt = new Date(
        `${calendarDate}T${String(nextHour).padStart(2, '0')}:${String(nextMinute).padStart(2, '0')}:00.000+08:00`,
      );
      if (startsAt > new Date()) return;

      historicalTimePickedRef.current = true;
      startTransition(() => {
        setHistoricalHour(nextHour);
        setHistoricalMinute(nextMinute);
      });
    },
    [historicalDate, scrubber, setHistoricalHour, setHistoricalMinute],
  );

  // Whether a position's issue map is already in the cache, under exactly the
  // key historicalMapQuery would ask for it with.
  const isHistoricalPositionCached = useCallback(
    (hour, minute = 0) => {
      if (!historicalMapBaseParams) return false;
      const params = {
        ...historicalMapBaseParams,
        date: resolveHistoricalRequestDate(historicalDate, hour),
        hour,
        ...historicalWindowParams(historicalStepMinutes, minute),
      };
      return (
        queryClient.getQueryData([
          'analytics',
          'historical-issue-map',
          HISTORICAL_ISSUE_CACHE_VERSION,
          params,
        ]) !== undefined
      );
    },
    [historicalDate, historicalMapBaseParams, historicalStepMinutes, queryClient],
  );

  useEffect(() => {
    scrubDepsRef.current = {
      commit: commitHistoricalPosition,
      isCached: isHistoricalPositionCached,
    };
  }, [commitHistoricalPosition, isHistoricalPositionCached]);

  // Nothing scrubbed is shown after leaving the tab.
  useEffect(() => {
    if (!isHistoricalMode) scrubber.cancel();
    return () => scrubber.cancel();
  }, [isHistoricalMode, scrubber]);

  // Kept for callers that only know an hour, such as a trend-chart click.
  const commitHistoricalHour = useCallback(
    (hour) => commitHistoricalPosition(hour, 0),
    [commitHistoricalPosition],
  );

  // Selecting a date restarts the review at the beginning of that operational
  // day, on hourly steps -- the requirement's default, and the only position
  // guaranteed to exist on every rail.
  const selectHistoricalDate = useCallback(
    (nextDate) => {
      if (!nextDate) return;
      historicalTimePickedRef.current = true;
      startTransition(() => {
        setHistoricalDate(nextDate);
        setHistoricalHour(HISTORICAL_OPERATION_START_HOUR);
        setHistoricalMinute(0);
        setHistoricalStepMinutes(HISTORICAL_DEFAULT_STEP_MINUTES);
      });
    },
    [setHistoricalDate, setHistoricalHour, setHistoricalMinute, setHistoricalStepMinutes],
  );

  // Deliberately not gated on the current mode: this is also used to warm the
  // Historical tab from Live, before the operator has switched.
  //
  // One hour at a time, nearest first, and a newer call supersedes an older
  // chain between requests. The site is served over HTTP/1.1: seven parallel
  // hours took every browser connection to the API, and since these requests
  // are no longer aborted, a scrub that started a parallel burst on every step
  // would stack them. A superseded chain only finishes the hour already in
  // flight.
  const historicalPrefetchGenerationRef = useRef(0);
  const prefetchHistoricalHours = useCallback(
    (centerHour = historicalHour, radius = HISTORICAL_PREFETCH_RADIUS_HOURS) => {
      if (!historicalMapBaseParams) return Promise.resolve();
      const now = new Date();

      const centerIndex = getHistoricalHourIndex(centerHour);
      const hours = HISTORICAL_HOURS.filter((hour, index) => {
        const hDate = resolveHistoricalCalendarDate(historicalDate, hour);
        const hStart = new Date(`${hDate}T${String(hour).padStart(2, '0')}:00:00.000+08:00`);
        return hStart <= now && Math.abs(index - centerIndex) <= radius;
      }).sort(
        (hourA, hourB) =>
          Math.abs(getHistoricalHourIndex(hourA) - centerIndex) -
          Math.abs(getHistoricalHourIndex(hourB) - centerIndex),
      );

      const prefetchHour = (hour) => {
        const params = {
          ...historicalMapBaseParams,
          date: resolveHistoricalRequestDate(historicalDate, hour),
          hour,
        };
        return queryClient.prefetchQuery({
          queryKey: ['analytics', 'historical-issue-map', HISTORICAL_ISSUE_CACHE_VERSION, params],
          queryFn: () => getHistoricalIssueMap(params),
          staleTime: HISTORICAL_CACHE_STALE_MS,
          gcTime: HISTORICAL_CACHE_GC_MS,
          structuralSharing: false,
        });
      };

      const generation = historicalPrefetchGenerationRef.current + 1;
      historicalPrefetchGenerationRef.current = generation;
      return hours.reduce(
        (chain, hour) =>
          chain.then(() =>
            generation === historicalPrefetchGenerationRef.current ? prefetchHour(hour) : undefined,
          ),
        Promise.resolve(),
      );
    },
    [historicalDate, historicalHour, historicalMapBaseParams, queryClient],
  );

  // On 15- and 30-minute steps, the three windows ahead of the one on screen
  // and the one before, once it has landed and one at a time, so a step
  // finds the next one ready. The API cuts them from the night in memory
  // since 2 Nov (about 10 ms each; it was a 1-4 s query apiece). The same
  // offsets and start as the panel's windows (useHistoricalAreaState, 20 Nov).
  const historicalMapLanded = historicalMapQuery.isSuccess && !historicalMapQuery.isPlaceholderData;
  useEffect(() => {
    if (
      !isHistoricalMode ||
      !historicalMapBaseParams ||
      !historicalWindow.span ||
      !historicalMapLanded
    )
      return undefined;
    const steps = buildHistoricalTimeSteps(historicalDate, historicalStepMinutes);
    const index = steps.findIndex(
      (step) => step.hour === historicalHour && step.minute === historicalWindow.minute,
    );
    if (index < 0) return undefined;
    let cancelled = false;
    const timer = window.setTimeout(async () => {
      for (const offset of [1, 2, -1, 3]) {
        const step = steps[index + offset];
        if (cancelled || !step) continue;
        const startsAt = Date.parse(
          `${resolveHistoricalCalendarDate(historicalDate, step.hour)}T${String(step.hour).padStart(2, '0')}:${String(step.minute).padStart(2, '0')}:00+08:00`,
        );
        if (!Number.isFinite(startsAt) || startsAt > Date.now()) continue;
        const params = {
          ...historicalMapBaseParams,
          date: resolveHistoricalRequestDate(historicalDate, step.hour),
          hour: step.hour,
          ...historicalWindowParams(historicalStepMinutes, step.minute),
        };
        await queryClient
          .prefetchQuery({
            queryKey: ['analytics', 'historical-issue-map', HISTORICAL_ISSUE_CACHE_VERSION, params],
            queryFn: () => getHistoricalIssueMap(params),
            staleTime: HISTORICAL_CACHE_STALE_MS,
            gcTime: HISTORICAL_CACHE_GC_MS,
            structuralSharing: false,
          })
          .catch(() => {});
      }
    }, 150);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [
    historicalDate,
    historicalHour,
    historicalMapBaseParams,
    historicalMapLanded,
    historicalStepMinutes,
    historicalWindow,
    isHistoricalMode,
    queryClient,
  ]);

  // A rail can extend past "now" -- tonight's does, and so does any date whose
  // 24 hours have not fully elapsed. Pull the cursor back to the latest
  // position that actually has a snapshot rather than leaving it in the future.
  useEffect(() => {
    const now = new Date();
    const calendarDate = resolveHistoricalCalendarDate(historicalDate, historicalHour);
    const cursorStart = new Date(
      `${calendarDate}T${String(historicalHour).padStart(2, '0')}:${String(historicalMinute).padStart(2, '0')}:00.000+08:00`,
    );
    if (cursorStart <= now) return;

    const steps = buildHistoricalTimeSteps(historicalDate, historicalStepMinutes);
    const latest = steps[getHistoricalMaxStepIndex(steps, now)];
    if (!latest) return;
    startTransition(() => {
      setHistoricalHour(latest.snapshotHour);
      setHistoricalMinute(latest.minute);
    });
  }, [
    historicalDate,
    historicalHour,
    historicalMinute,
    historicalStepMinutes,
    setHistoricalHour,
    setHistoricalMinute,
  ]);

  /*
   * Warm the neighbouring hours as soon as the cursor lands.
   *
   * This used to wait for the current hour's request to settle
   * (`historicalMapQuery.isFetching` in the guard) and for `data` to exist, so
   * the ~4s fetch and the prefetch ran strictly one after the other: stepping
   * again during that window always paid full price. The requests are
   * independent, so they overlap now. The short delay is still there to let a
   * fast multi-step scrub settle on an hour before spending requests on its
   * neighbours.
   */
  // Whole hours only on the hourly step: on 15- and 30-minute steps nothing
  // draws them, and each hour change started up to 25 hourly maps (~400 KB
  // each) on the connections the windows on screen were waiting for (2 Nov).
  useEffect(() => {
    if (!isHistoricalMode || Number(historicalStepMinutes) < 60) return undefined;
    const prefetchTimer = window.setTimeout(() => {
      prefetchHistoricalHours(historicalHour);
    }, 120);
    return () => window.clearTimeout(prefetchTimer);
  }, [historicalHour, historicalStepMinutes, isHistoricalMode, prefetchHistoricalHours]);

  return {
    alignHistoricalTimeToNow,
    commitHistoricalHour,
    commitHistoricalPosition,
    historicalLanternQuery,
    historicalMapBaseParams,
    historicalMapQuery,
    historicalWindow,
    prefetchHistoricalHours,
    scrubHistoricalPosition: scrubber.scrub,
    selectHistoricalDate,
  };
}
