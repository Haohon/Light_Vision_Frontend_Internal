import { LIVE_WARMUP_MAX_WAIT_MS } from '../mapViewSettings';
import { prefetchHistoricalTrend } from './useHistoricalTrend';
import { prefetchIncidentNightMap } from './useIncidentNightMap';
import { useCallback, useEffect, useRef } from 'react';

// Moved verbatim out of MapView.jsx. Every argument is the MapView value of
// the same name; everything returned is used by MapView under that name.
export default function useTimelineWarmup({
  detailStatus,
  historicalDate,
  historicalHour,
  incidentDate,
  isLiveOverviewPending,
  mapTimelineMode,
  prefetchHistoricalHours,
  queryClient,
  selectedParliamentData,
}) {
  // Switching tab used to mean waiting on a code-split chunk AND a first
  // request before either sidebar could render -- the Suspense boundaries had
  // nothing to show, so the operator got a bare map. Warming both on intent
  // (hover/focus of the mode tab, and once after the live map settles) moves
  // that work off the click.
  const warmedTimelineModesRef = useRef(new Set());
  // `sequential` is the background (idle) warm-up: one request at a time, so
  // it never holds more than one of the browser's connections. Intent (hover,
  // focus) stays parallel -- the operator is about to open that tab.
  const warmTimelineMode = useCallback(
    (mode, { sequential = false } = {}) => {
      if (mode === 'history') {
        import('../../../components/map/HistoricalCoverageNavigator');
        import('../../../components/map/HistoricalTrendChart');
        // The trend lives inside the panel, so without this it cannot start
        // until that panel's chunk has mounted -- two ~1.5s requests serialised
        // behind a download.
        const warmTrend = () =>
          prefetchHistoricalTrend(queryClient, {
            date: historicalDate,
            parliamentName: selectedParliamentData?.name || null,
            sequential,
          });
        // Only Live hands its area over to Historical (liveHistoricalCarry.js);
        // from Incidents the tab opens on the city, so an area's hours and
        // trend warmed there are keys it will never ask for.
        if (selectedParliamentData && mapTimelineMode !== 'live') return Promise.resolve();
        // Only the hour the tab opens on and its neighbour: the tab warms its own
        // twelve either side once open. From Live the whole radius was 13 night
        // hours of ~400 KB JSON each, parsed while the operator worked the map.
        if (sequential) return prefetchHistoricalHours(historicalHour, 1).then(warmTrend);
        prefetchHistoricalHours(historicalHour, 1);
        warmTrend();
        return Promise.resolve();
      }
      if (mode === 'incidents') {
        import('../../../components/map/IncidentNightNavigator');
        import('../../../components/map/IncidentNightDetailsPanel');
        const incidents = prefetchIncidentNightMap(queryClient, incidentDate);
        return sequential ? incidents : Promise.resolve();
      }
      return Promise.resolve();
    },
    [
      historicalDate,
      historicalHour,
      incidentDate,
      mapTimelineMode,
      prefetchHistoricalHours,
      queryClient,
      selectedParliamentData,
    ],
  );

  const warmTimelineModeOnce = useCallback(
    (mode, options) => {
      if (warmedTimelineModesRef.current.has(mode)) return Promise.resolve();
      warmedTimelineModesRef.current.add(mode);
      return warmTimelineMode(mode, options);
    },
    [warmTimelineMode],
  );

  // A cold click with no hover (touch, keyboard) should still be fast, so warm
  // both other modes once the browser is idle rather than only on intent.
  //
  // But not before the live map has its own data. The warm-up is ~10
  // historical and incident requests that each cost the API seconds on a cold
  // cache; started on first idle they ran beside the live bootstrap and the
  // area request, and the operator watched "scoped request in flight" for 20s+
  // (2026-09-23). The ceiling keeps a live fetch that never resolves from
  // suppressing the warm-up for good.
  const isLiveMapReadyForWarmup =
    !isLiveOverviewPending &&
    (!detailStatus?.isEnabled || detailStatus.hasData || Boolean(detailStatus.error));
  const warmupWaitStartedAtRef = useRef(null);
  const idleWarmupStartedRef = useRef(false);
  useEffect(() => {
    if (mapTimelineMode !== 'live') return undefined;
    if (warmupWaitStartedAtRef.current === null) warmupWaitStartedAtRef.current = Date.now();
    const warm = () => {
      // The effect re-runs as its deps change; a second pass must not start
      // incidents beside a history chain that is still running.
      if (idleWarmupStartedRef.current) return;
      idleWarmupStartedRef.current = true;
      warmTimelineModeOnce('history', { sequential: true }).then(() =>
        warmTimelineModeOnce('incidents', { sequential: true }),
      );
    };
    const waitMs = isLiveMapReadyForWarmup
      ? 0
      : Math.max(0, warmupWaitStartedAtRef.current + LIVE_WARMUP_MAX_WAIT_MS - Date.now());
    let idleHandle = null;
    let idleTimer = null;
    const gateTimer = window.setTimeout(() => {
      if (typeof window.requestIdleCallback === 'function') {
        idleHandle = window.requestIdleCallback(warm, { timeout: 4000 });
      } else {
        idleTimer = window.setTimeout(warm, 2500);
      }
    }, waitMs);
    return () => {
      window.clearTimeout(gateTimer);
      if (idleHandle !== null) window.cancelIdleCallback(idleHandle);
      if (idleTimer !== null) window.clearTimeout(idleTimer);
    };
  }, [isLiveMapReadyForWarmup, mapTimelineMode, warmTimelineModeOnce]);

  return {
    warmTimelineMode,
  };
}
