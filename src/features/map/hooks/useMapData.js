import { useEffect, useMemo, useRef } from 'react';
import { useQuery } from '@tanstack/react-query';
import { queryKeys } from '../../../query/queryKeys';
import { fetchOptionalJsonAsset, normalizeLanternOverview } from '../mapData';
import {
  buildMapDetailOverviewQueryKey,
  fetchMapDetailOverview,
  fetchLiveMapOverview,
  getMapDetailOverviewRefreshInterval,
  LIVE_MAP_OVERVIEW_PARAMS,
  persistLiveMapOverview,
  persistMapDetailOverview,
  readCachedLiveMapOverview,
  readCachedMapDetailOverview,
  MAP_DETAIL_OVERVIEW_GC_MS,
  MAP_SCOPED_DETAIL_STALE_MS,
  MAP_DETAIL_OVERVIEW_STALE_MS,
} from '../liveMapOverviewQuery';

// The server bumps the overview revision at most once a minute
// (LANTERN_OVERVIEW_INVALIDATE_THROTTLE_MS); polling faster only returns 304s
// that still cost it a full serialize of the snapshot.
const LIVE_REFRESH_INTERVAL_MS = 60_000;

export default function useMapData({
  detailParliament = null,
  // True while the camera flies to an area (parliamentFlightActive).
  holdRefresh = false,
  loadDetailPoints = false,
  loadOverview = true,
  loadRoads = false,
} = {}) {
  const overviewQueryKey = buildMapDetailOverviewQueryKey(detailParliament);
  // A cached snapshot is strictly a first-paint fallback for a hard refresh.
  // It is timestamped and queried again immediately when it is no longer
  // within the normal freshness window.
  const cachedBootstrapOverview = useMemo(() => readCachedLiveMapOverview(), []);

  // The first paint only needs current issue points, zones, and summary
  // counters. This response is a fraction of the full 38k-lantern payload.
  const fastOverviewQuery = useQuery({
    queryKey: queryKeys.analytics.overview(LIVE_MAP_OVERVIEW_PARAMS),
    queryFn: fetchLiveMapOverview,
    enabled: loadOverview,
    select: normalizeLanternOverview,
    initialData: cachedBootstrapOverview?.payload,
    initialDataUpdatedAt: cachedBootstrapOverview?.updatedAt,
    // Render the cached snapshot now, but always start a live refresh in the
    // background so this fast path never delays fresh operational data.
    refetchOnMount: 'always',
    refetchInterval: LIVE_REFRESH_INTERVAL_MS,
    refetchIntervalInBackground: false,
    staleTime: LIVE_REFRESH_INTERVAL_MS - 5_000,
    // This response is intentionally small. Preserve equal zones and
    // parliament aggregates so a polling tick cannot retrigger 38k-device
    // grouping work when only evaluated_at changed.
  });

  // HMR or a query that was already in memory can provide a live snapshot
  // without calling fetchLiveMapOverview again. Persist that same compact
  // preview so the next hard refresh can still draw parliament lanterns.
  // Still the session slot (its initialData) until the live response lands:
  // never written back, since re-writing the slot renewed its own age and
  // kept a stale copy standing across reloads (21 Oct).
  const bootstrapIsSlot =
    Boolean(cachedBootstrapOverview) &&
    fastOverviewQuery.dataUpdatedAt === cachedBootstrapOverview.updatedAt;
  useEffect(() => {
    if (bootstrapIsSlot) return;
    if (fastOverviewQuery.data?.points?.length) {
      persistLiveMapOverview(fastOverviewQuery.data);
    }
  }, [bootstrapIsSlot, fastOverviewQuery.data]);

  // The session-scoped snapshot above is only a short first-paint fallback.
  // The live request continues in the background and replaces it as soon as
  // the current backend evaluation arrives.
  const bootstrapOverview = fastOverviewQuery.data || null;

  // A hard refresh empties TanStack's cache, and the bootstrap it falls back to
  // holds only issue points -- so clicking straight back into the area just
  // being viewed had nothing to draw until this request returned. The session
  // slot gives that click its lanterns on the first frame while the live
  // response revalidates behind it.
  const cachedDetailOverview = useMemo(
    () => readCachedMapDetailOverview(detailParliament),
    [detailParliament],
  );

  const detailOverviewQuery = useQuery({
    queryKey: overviewQueryKey,
    queryFn: ({ signal }) => fetchMapDetailOverview(detailParliament, { signal }),
    enabled: loadOverview && loadDetailPoints,
    select: normalizeLanternOverview,
    initialData: cachedDetailOverview?.payload,
    initialDataUpdatedAt: cachedDetailOverview?.updatedAt,
    // The slot is a first-paint fallback only; never let it stand in for the
    // current evaluation.
    refetchOnMount: 'always',
    /*
     * Never refreshed while the camera flies to the area (user, 19 Nov: the
     * Live Map's zoom "cannot be as smooth as the test module"). Switching to
     * an area whose snapshot was over a minute old asked for it again at the
     * click (TanStack refetches a stale query on a key change), and the
     * download's parse and structural compare landed mid-flight: ~130 ms of a
     * revisit flight on the VM, for up to 4.5 MB. While held, the cached
     * snapshot counts as fresh and the minute timer is off; a stale one is
     * asked for as soon as the camera has landed (below).
     */
    refetchInterval: holdRefresh ? false : getMapDetailOverviewRefreshInterval(detailParliament),
    refetchIntervalInBackground: false,
    staleTime: holdRefresh
      ? Infinity
      : detailParliament
        ? MAP_SCOPED_DETAIL_STALE_MS
        : MAP_DETAIL_OVERVIEW_STALE_MS,
    gcTime: MAP_DETAIL_OVERVIEW_GC_MS,
    // Focus refetches only once the snapshot is stale; 'always' re-sent the
    // (up to 4.5MB) area snapshot on every alt-tab.
    refetchOnWindowFocus: true,
  });
  // A stale area snapshot held back during the flight is asked for as soon as
  // the camera has landed: once, when the hold ends. cancelRefetch: false
  // joins a request already on its way instead of aborting it.
  const detailIsStale = detailOverviewQuery.isStale;
  const refetchDetail = detailOverviewQuery.refetch;
  const wasHoldingRef = useRef(holdRefresh);
  useEffect(() => {
    const holdJustEnded = wasHoldingRef.current && !holdRefresh;
    wasHoldingRef.current = holdRefresh;
    if (!holdJustEnded || !loadOverview || !loadDetailPoints || !detailIsStale) return;
    void refetchDetail({ cancelRefetch: false });
  }, [holdRefresh, loadOverview, loadDetailPoints, detailIsStale, refetchDetail]);
  const detailOverview = loadDetailPoints ? detailOverviewQuery.data : null;
  // The area's data is still its session slot, not the live response.
  const detailIsSlot =
    Boolean(detailOverview) &&
    Boolean(cachedDetailOverview) &&
    detailOverviewQuery.dataUpdatedAt === cachedDetailOverview.updatedAt;

  // Keep the slot on the area currently being viewed, so a refresh resumes
  // where the operator left off rather than on whichever area they saw first.
  // Only from a live response: the slot is never written from itself.
  useEffect(() => {
    if (!detailParliament || !detailOverview?.points?.length || detailIsSlot) return;
    persistMapDetailOverview(detailParliament, detailOverview);
  }, [detailIsSlot, detailParliament, detailOverview]);
  const overview = useMemo(() => {
    // A scoped detail response contains the telemetry rows and the summary
    // produced in the same backend evaluation. Keep them together so the
    // parliament header, group cards and lantern map cannot display counters
    // from different polling instants.
    const metadata = detailOverview || bootstrapOverview;
    if (!metadata) return null;
    return {
      summary: metadata.summary || {},
      zones: metadata.zones || [],
      incidents: metadata.incidents || [],
      density: metadata.density || detailOverview?.density || null,
      // Detailed points are deliberately scoped/on-demand. The default map
      // uses the issue-only bootstrap and packed density bins, so ordinary
      // camera gestures never hydrate all 38k lanterns.
      points: detailOverview?.points || metadata.points || [],
    };
  }, [bootstrapOverview, detailOverview]);

  const boundariesQuery = useQuery({
    queryKey: queryKeys.staticAssets.parliamentBoundaries,
    queryFn: () =>
      fetchOptionalJsonAsset([
        '/data/kuala-lumpur-parlimen.geojson',
        '/data/Kuala_Lumpur_parlimen.geojson',
      ]),
    staleTime: Infinity,
  });

  const roadsQuery = useQuery({
    queryKey: queryKeys.staticAssets.roadNetwork,
    queryFn: () => fetchOptionalJsonAsset(['/data/kl-roads.geojson']),
    enabled: loadRoads,
    staleTime: Infinity,
  });

  const error =
    (!overview && (fastOverviewQuery.error || detailOverviewQuery.error)) ||
    boundariesQuery.error ||
    roadsQuery.error;

  /*
   * Whether the live numbers can be trusted, for the map's own notice (user,
   * 20 Oct QA: a failed load drew "0 lanterns" everywhere, read as an empty
   * fleet). `unavailable`: nothing has loaded, so every count is unknown.
   * `refreshFailed`: an earlier answer is still shown, but the latest refresh
   * failed, so it is as old as `shownAt`. Both clear on the next good poll.
   */
  const overviewError =
    fastOverviewQuery.error ||
    (loadOverview && loadDetailPoints ? detailOverviewQuery.error : null);
  const liveDataStatus = {
    unavailable: Boolean(loadOverview && !overview && fastOverviewQuery.isError),
    refreshFailed: Boolean(
      overview &&
        overviewError &&
        !fastOverviewQuery.isFetching &&
        !(loadDetailPoints && detailOverviewQuery.isFetching),
    ),
    shownAt:
      Math.max(
        Number(fastOverviewQuery.dataUpdatedAt || 0),
        loadDetailPoints ? Number(detailOverviewQuery.dataUpdatedAt || 0) : 0,
      ) || null,
    detail: overviewError?.message || null,
  };

  return {
    bootstrapOverview,
    liveDataStatus,
    dataError: error?.message || null,
    // The area outlines or road names alone (decoration, not lantern data).
    layerError: (boundariesQuery.error || roadsQuery.error)?.message || null,
    /*
     * The scoped query's own state, reported separately from `dataError`.
     *
     * `dataError` is suppressed whenever `overview` is non-null -- and it is
     * ALWAYS non-null once the city bootstrap lands -- so a scoped request
     * that timed out, errored or was cancelled was invisible to the UI. The
     * map then drew this area's faults on bare ground with nothing anywhere
     * saying why, which is what made the same-looking failure so hard to tell
     * apart from the several other causes of it.
     */
    detailStatus: {
      hasData: Boolean(detailOverviewQuery.data),
      pointCount: detailOverviewQuery.data?.points?.length || 0,
      isFetching: detailOverviewQuery.isFetching,
      isEnabled: Boolean(loadOverview && loadDetailPoints),
      error: detailOverviewQuery.error?.message || null,
    },
    geoJsonData: boundariesQuery.data || null,
    hasDetailOverview: Boolean(detailOverview),
    // The area's lanterns on screen are its session slot, not yet live: the
    // map must not spend the area's first reveal on them (MapView).
    isDetailFromSessionSlot: detailIsSlot,
    isFetching:
      fastOverviewQuery.isFetching || (loadDetailPoints && detailOverviewQuery.isFetching),
    isPending:
      (!overview && loadOverview && fastOverviewQuery.isPending) || boundariesQuery.isPending,
    overview,
    refetchOverview: async () => {
      await fastOverviewQuery.refetch();
      if (loadDetailPoints) await detailOverviewQuery.refetch();
    },
    roadsGeoJson: roadsQuery.data || null,
  };
}
