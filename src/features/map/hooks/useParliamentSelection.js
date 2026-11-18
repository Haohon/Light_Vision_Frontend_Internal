import {
  AREA_FOCUS_HISTORICAL_ZOOM,
  AREA_FOCUS_ZOOM,
  CAMERA_IDLE_FALLBACK_MS,
  EMPTY_ARRAY,
  getFullMapCameraOptions,
  MAP_DEFER_LANTERNS_UNTIL_CAMERA_SETTLES,
  PARLIAMENT_CAMERA_COMMIT_FALLBACK_MS,
  PARLIAMENT_CAMERA_DURATION_MS,
  PARLIAMENT_LANTERN_REVEAL_LEAD_MS,
  RESET_CAMERA_DURATION_MS,
  smoothCameraEasing,
} from '../mapViewSettings';
import {
  MAP_DETAIL_OVERVIEW_GC_MS,
  MAP_SCOPED_DETAIL_STALE_MS,
  buildMapDetailOverviewQueryKey,
  fetchMapDetailOverview,
  prefetchMapDetailOverview,
} from '../liveMapOverviewQuery';
import { MAP_LEVEL, getLevelOrientation } from '../mapCameraFraming';
import { getLanternPosition } from '../geometry/index.js';
import { isCancelledError } from '@tanstack/react-query';
import { isFaultIssueState } from '../lanternStateInfo';
import { isPointInsideFeature, normalizeName } from '../lanternAreas';
import { issueCellParliamentKey } from '../issueCellParliament';
import { normalizeLanternOverview } from '../mapData';
import { holdIdleWorkFor } from '../mapIdleWork';
import { startTransition, useCallback, useEffect, useMemo, useRef } from 'react';

// Idle-time background work (session writes, area warm-ups) waits out a camera
// flight plus this much, so it lands after the map has settled rather than on
// the last frames of the zoom. See mapIdleWork.js.
const IDLE_WORK_AFTER_FLIGHT_MS = 400;
const FLY_TO_AREA_DURATION_MS = 900;

// Moved verbatim out of MapView.jsx. Every argument is the MapView value of
// the same name; everything returned is used by MapView under that name.
export default function useParliamentSelection({
  applyOverviewSnapshot,
  bootstrapOverview,
  cameraPaddingRef,
  cancelCameraSettle,
  cancelPendingGroupSelectionCommit,
  cancelPendingLanternNavigation,
  clearIssueAreaHover,
  commitOverviewSnapshotForScope,
  fitParliamentBounds,
  getMapLanternIssueState,
  isHistoricalMode,
  lanterns,
  mapMovingRef,
  mapRef,
  mapShellRef,
  mapVisibleLanterns,
  parliamentLanternRevealTimerRef,
  parliamentSelectionFrameRef,
  parliamentTransitionLanternsRef,
  parliaments,
  pendingOverviewRef,
  pendingParliamentCameraFallbackRef,
  pendingParliamentSelectionRef,
  queryClient,
  selectedParliament,
  selectionFetchInFlightRef,
  setFocusedIssueArea,
  setIsFullMapLanternZoom,
  setIsLanternDetailExpanded,
  setMapType,
  setParliamentFlightActive,
  setParliamentVisualTarget,
  setSelectedAffectedRoad,
  setSelectedAffectedStatus,
  setSelectedGroup,
  setSelectedNode,
  setSelectedParliament,
  usesHistoricalSnapshot,
  zoomModeRef,
}) {
  // Holds a parliament camera flight that must not begin until the lantern
  // commit it belongs to has actually painted. Committing thousands of points
  // and flying the camera in the same frame makes the two fight for the main
  // thread, which is what turns the zoom into a stutter.
  const pendingParliamentCameraRef = useRef(null);

  const parliamentLabelsGeoJson = useMemo(() => {
    if (!parliaments.length) return null;
    return {
      type: 'FeatureCollection',
      features: parliaments.map((p) => {
        const centerLng = (p.bbox[0][0] + p.bbox[1][0]) / 2;
        const centerLat = (p.bbox[0][1] + p.bbox[1][1]) / 2;
        return {
          type: 'Feature',
          geometry: { type: 'Point', coordinates: [centerLng, centerLat] },
          properties: {
            key: p.key,
            label: p.name,
          },
        };
      }),
    };
  }, [parliaments]);

  const prefetchParliament = useCallback(
    (parliamentKey) => {
      if (!parliamentKey) return;
      void prefetchMapDetailOverview(queryClient, parliamentKey);
    },
    [queryClient],
  );

  const selectParliament = useCallback(
    (parliament) => {
      cancelCameraSettle();
      cancelPendingGroupSelectionCommit();
      const isDeselecting = !parliament || !parliament.key || selectedParliament === parliament.key;
      // Covers the commit before the flight as well; startCamera extends it
      // from the moment the camera actually starts.
      holdIdleWorkFor(
        PARLIAMENT_CAMERA_COMMIT_FALLBACK_MS +
          Math.max(PARLIAMENT_CAMERA_DURATION_MS, RESET_CAMERA_DURATION_MS) +
          CAMERA_IDLE_FALLBACK_MS +
          IDLE_WORK_AFTER_FLIGHT_MS,
      );

      zoomModeRef.current = false;
      mapMovingRef.current = true;
      mapShellRef.current?.classList.add('map-camera-moving');
      if (parliamentSelectionFrameRef.current) {
        window.clearTimeout(parliamentSelectionFrameRef.current);
        parliamentSelectionFrameRef.current = 0;
      }
      pendingParliamentSelectionRef.current = null;
      setParliamentFlightActive(false);
      if (parliamentLanternRevealTimerRef.current) {
        window.clearTimeout(parliamentLanternRevealTimerRef.current);
        parliamentLanternRevealTimerRef.current = 0;
      }
      if (pendingParliamentCameraFallbackRef.current) {
        window.clearTimeout(pendingParliamentCameraFallbackRef.current);
        pendingParliamentCameraFallbackRef.current = 0;
      }
      pendingParliamentCameraRef.current = null;
      setParliamentVisualTarget(null);

      const scheduleCameraMovingCleanup = (duration) => {
        const finishCamera = () => {
          if (mapRef.current?.isMoving?.()) {
            parliamentSelectionFrameRef.current = window.setTimeout(
              finishCamera,
              CAMERA_IDLE_FALLBACK_MS,
            );
            return;
          }
          mapMovingRef.current = false;
          mapShellRef.current?.classList.remove('map-camera-moving');
          setParliamentFlightActive(false);
          parliamentSelectionFrameRef.current = 0;
          // Fallback path when Mapbox never emits `moveend`/`idle`: the deferred
          // selection commit must still run or the click would appear ignored.
          const pendingSelection = pendingParliamentSelectionRef.current;
          if (pendingSelection) {
            pendingParliamentSelectionRef.current = null;
            pendingSelection.apply();
          }
          const pendingOverview = pendingOverviewRef.current;
          if (pendingOverview) {
            pendingOverviewRef.current = null;
            commitOverviewSnapshotForScope(pendingOverview);
          }
        };
        parliamentSelectionFrameRef.current = window.setTimeout(
          finishCamera,
          duration + CAMERA_IDLE_FALLBACK_MS,
        );
      };

      if (isDeselecting) {
        // Deselecting: Zoom back out to the full map
        const duration = RESET_CAMERA_DURATION_MS;
        zoomModeRef.current = false;
        startTransition(() => {
          if (!usesHistoricalSnapshot && bootstrapOverview) {
            applyOverviewSnapshot(bootstrapOverview);
          }
          setIsFullMapLanternZoom(false);
          setSelectedParliament(null);
          setSelectedGroup(null);
          setSelectedAffectedRoad(null);
          setSelectedAffectedStatus(null);
          setSelectedNode(null);
          setFocusedIssueArea(null);
          setIsLanternDetailExpanded(false);
        });
        mapRef.current?.easeTo({
          ...getFullMapCameraOptions(mapRef.current, cameraPaddingRef.current),
          duration,
          easing: smoothCameraEasing,
          essential: true,
        });
        scheduleCameraMovingCleanup(duration);
      } else {
        // Selecting: Zoom into the specific parliament bounding box.
        //
        // Everything expensive about a selection — parsing the scoped snapshot
        // and re-rendering thousands of lantern points — is deferred until the
        // camera has stopped. Doing it here would land a multi-thousand-point
        // React commit in the middle of the zoom animation, which is exactly
        // what makes the flight stutter. Only the cheap visual scope switch
        // happens now, so Mapbox owns the main thread for the whole flight.
        const duration = PARLIAMENT_CAMERA_DURATION_MS;

        let cachedDetail = null;
        if (!usesHistoricalSnapshot) {
          cachedDetail = queryClient.getQueryData(buildMapDetailOverviewQueryKey(parliament.key));
          if (!cachedDetail) {
            const fullDetail = queryClient.getQueryData(buildMapDetailOverviewQueryKey());
            if (fullDetail) cachedDetail = fullDetail;
          }
          /*
           * Name the destination on EVERY selection, cached snapshot or not.
           *
           * `parliamentVisualTarget` is what `visibleLanterns` reads to decide
           * which area the map is currently showing. Skipping it for a cached
           * snapshot assumed "the committed snapshot and selectedParliament move
           * together inside one transition, so there is no wrong-parliament
           * frame to mask" -- but `applySelection` runs inside startTransition,
           * and a transition carrying a multi-thousand-point commit is
           * interruptible and low priority. For as long as React defers it,
           * `selectedParliament` still holds the PREVIOUS area and this target
           * is null, so `visualSelectedParliament` resolves to the old area,
           * `isCurrentSelection` is true for it, and the map keeps painting the
           * area the operator just navigated away from. Under load that window
           * is long enough to see, which is exactly the "it still shows the old
           * parliament, and it is laggy" report.
           *
           * The frame this was avoiding is covered now: the position index
           * repaints the destination's own network immediately. It could not do
           * that before -- it was storing an operational status derived from the
           * display state, which is OFF for every stale fault, so the index held
           * no faults at all and a provisional paint really was worse than
           * leaving the old points up. See getPositionIndexAxes.
           */
          setParliamentVisualTarget(parliament.key);
          parliamentTransitionLanternsRef.current = lanterns;
          if (!cachedDetail) {
            /*
             * NOT cancelling the background sweep's in-flight fetches here.
             *
             * A previous revision did, to free a connection for this click on
             * an HTTP/1.1 origin (~6 per origin, no h2 without TLS). The
             * premise did not survive checking: the API access log showed a
             * steady ~30s cadence with no burst, i.e. no saturation to relieve,
             * while the risk was real -- `query.cancel({ silent: true })` on a
             * query that a mounted observer still depends on aborts its fetch
             * AND, being silent, records no error state. The scoped detail
             * query then sits with `data === undefined` forever, `useMapData`
             * falls back to the city-wide issue-only bootstrap, and the map
             * shows a parliament's ~400 faults on bare ground with no way to
             * tell anything failed. If connection pressure ever needs solving,
             * lower SWEEP_CONCURRENCY or delay the sweep's start -- do not
             * cancel a query something is observing.
             */
            // Join whatever the hover prefetch already started instead of
            // issuing a second identical request: fetchQuery reuses an in-flight
            // promise and writes the exact cache entry the detail query mounted
            // by this selection reads, so the snapshot is downloaded, parsed and
            // applied to the map once.
            // Held for the length of this request so the background sweep stops
            // issuing its own. A browser allows ~6 connections per origin and a
            // sweep lane can be carrying several MB; without this the area the
            // operator is waiting on can sit behind them.
            selectionFetchInFlightRef.current += 1;
            void queryClient
              .fetchQuery({
                queryKey: buildMapDetailOverviewQueryKey(parliament.key),
                queryFn: ({ signal }) => fetchMapDetailOverview(parliament.key, { signal }),
                staleTime: MAP_SCOPED_DETAIL_STALE_MS,
                gcTime: MAP_DETAIL_OVERVIEW_GC_MS,
              })
              .finally(() => {
                selectionFetchInFlightRef.current = Math.max(
                  0,
                  selectionFetchInFlightRef.current - 1,
                );
              })
              .then((res) => {
                if (!res) return;
                if (MAP_DEFER_LANTERNS_UNTIL_CAMERA_SETTLES && mapMovingRef.current) {
                  // Still flying: hand it to the camera-settle path instead of
                  // committing mid-animation.
                  pendingOverviewRef.current = normalizeLanternOverview(res);
                  return;
                }
                // Clicking a parliament on the map itself only starts the prefetch
                // on pointerdown, so the snapshot usually lands mid-flight rather
                // than before the press. Releasing the deferred selection here
                // means the lanterns appear the moment their data exists instead
                // of waiting out the rest of the camera animation -- and it clears
                // parliamentVisualTarget, which is what unhides them.
                const pendingSelection = pendingParliamentSelectionRef.current;
                if (pendingSelection) {
                  pendingParliamentSelectionRef.current = null;
                  pendingSelection.apply();
                }
                /*
                 * Deliberately NOT commitOverviewSnapshot (startTransition) here.
                 *
                 * This is the FIRST time the newly-clicked area's real network
                 * exists to paint, and it now has to compete with the live map's
                 * own OTHER startTransition: `mapHeartbeats` commits via
                 * queueHeartbeatSnapshot as often as every
                 * MAP_HEARTBEAT_DETAIL_COMMIT_DELAY_MS (1.5s) the moment a
                 * parliament is selected (usesDetailedHeartbeatRate). React 18
                 * treats every transition as interruptible and LOW priority --
                 * a newer one is free to abandon an older one mid-render. For a
                 * large parliament, rebuilding and committing thousands of
                 * lantern features can itself take close to that same 1.5s, so
                 * this transition and the next heartbeat tick's transition can
                 * end up racing indefinitely: whichever one is still rendering
                 * gets pre-empted by the next, and the very network the operator
                 * just asked to see never finishes committing at all -- reported
                 * as "only the fault icons show, the rest doesn't appear for a
                 * while", for as long as it takes a gap in live heartbeat traffic
                 * to let ONE commit finish uncontested.
                 *
                 * Calling applyOverviewSnapshot directly (no startTransition) is
                 * a normal-priority update: React cannot drop it in favour of a
                 * lower-priority heartbeat transition, so the first paint of a
                 * newly selected area is guaranteed to land. Every REFRESH after
                 * that (the `overview`-watching effect below, and the periodic
                 * poll) stays on commitOverviewSnapshot deliberately -- once
                 * something is already on screen, deferring an incremental
                 * refresh under load is the right trade, and is not what was
                 * reported here.
                 */
                applyOverviewSnapshot(normalizeLanternOverview(res));
              })
              .catch((error) => {
                // A scoped request is cancelled when the operator changes areas
                // before it finishes: its observer is removed and TanStack aborts
                // the old request. That is expected navigation, not a failed
                // fetch, and must not produce a console error or refetch the area
                // the operator just left. The newly selected query owns the next
                // request and remains mounted.
                if (isCancelledError(error)) return;

                /*
                 * Never swallow this silently, and never leave the map on the
                 * fallback for good.
                 *
                 * The mounted detail query normally owns retries, but this
                 * selection-side fetch can reject before that observer has mounted
                 * or after the current query has changed. Refetching the exact
                 * scoped key lets the active observer recover without confusing a
                 * real request failure with normal navigation cancellation above.
                 *
                 * The log makes the next occurrence diagnosable instead of
                 * invisible.
                 */
                console.error(
                  `[map] scoped lantern fetch for ${parliament.key} did not complete; ` +
                    'the map is showing the issue-only fallback until a refetch lands.',
                  error,
                );
                void queryClient.refetchQueries({
                  queryKey: buildMapDetailOverviewQueryKey(parliament.key),
                  exact: true,
                });
              });
          }
        }

        const applySelection = () => {
          /*
           * The cached snapshot is committed at NORMAL priority, outside the
           * transition below -- for exactly the reason spelled out beside the
           * fetch path's applyOverviewSnapshot call, which this branch is the
           * mirror image of.
           *
           * That note fixed the case where the click had to issue its own
           * request. This is the other one, and it is now the COMMON one: the
           * background sweep prefetches all 11 areas within a few seconds of
           * load, so by the time an operator clicks anything `cachedDetail` is
           * populated and the fetch branch is skipped entirely. Committing
           * thousands of points inside startTransition makes the reveal a low
           * priority, interruptible render that has to compete with the
           * heartbeat's own transition every
           * MAP_HEARTBEAT_DETAIL_COMMIT_DELAY_MS (1.5s) -- so the area the
           * operator just asked for loses to a background refresh, repeatedly.
           *
           * Measured on BUKIT BINTANG (6,690 lanterns), warm cache, no request
           * on the click at all: the real network's geojson loadData did not
           * reach the map source until +1,661ms, with the main thread 77% IDLE
           * throughout. The delay was pure scheduling, not work.
           *
           * The selection bookkeeping below commits in the SAME render as the
           * snapshot (user, 13 Nov: "lag feeling, not smooth" on a parliament
           * click). It used to be a separate transition, on the reasoning that
           * it was cheap and deferring it kept the click responsive. Measured,
           * it was neither: the camera effect below is keyed on
           * selectedParliament, so the flight waited for the transition anyway,
           * and that second render rebuilt the area's whole lantern pipeline a
           * second time -- `visibleLanternScope` switches from filtering
           * `lanterns` by area to `selectedParliamentData.nodes`, a different
           * array -- and re-sent every lantern to the map just as the camera
           * started. Bukit Bintang (6,724 lanterns): two full passes and two
           * setData calls per click; now one of each. React batches these
           * setters with the snapshot's own, in the click handler and in the
           * fetch callback alike.
           */
          if (cachedDetail) applyOverviewSnapshot(normalizeLanternOverview(cachedDetail));
          zoomModeRef.current = false;
          setIsFullMapLanternZoom(false);
          setSelectedParliament(parliament.key);
          setSelectedGroup(null);
          setSelectedAffectedRoad(null);
          setSelectedAffectedStatus(null);
          setSelectedNode(null);
          setFocusedIssueArea(null);
          setIsLanternDetailExpanded(false);
        };
        if (cachedDetail) {
          // The snapshot is already in the cache (the row's pointerenter/focus
          // prefetch, or a recent visit), so there is nothing to wait for: the
          // lanterns are painted at press time and the camera flies in over an
          // already-correct map. Deferring this to camera settle cost a flat
          // PARLIAMENT_CAMERA_DURATION_MS + CAMERA_IDLE_FALLBACK_MS of dead time
          // on the common path -- the selection was ready the whole time.
          //
          // The commit is not overlapped with the flight either: the camera is
          // handed to the post-commit effect below, so the points land first and
          // the animation then runs against a settled tree. Set
          // MAP_DEFER_LANTERNS_UNTIL_CAMERA_SETTLES to true to restore the old
          // wait-for-camera-settle behaviour.
          if (MAP_DEFER_LANTERNS_UNTIL_CAMERA_SETTLES) {
            pendingParliamentSelectionRef.current = { apply: applySelection };
          } else {
            applySelection();
          }
        } else {
          pendingParliamentSelectionRef.current = { apply: applySelection };
        }

        if (cachedDetail && !MAP_DEFER_LANTERNS_UNTIL_CAMERA_SETTLES) {
          // Paint first, then fly. The commit above and the camera animation are
          // both main-thread work; overlapping them drops frames for the whole
          // flight, which is what makes the zoom feel like it stutters. Handing
          // the flight to the post-commit effect below costs a frame or two
          // before the camera starts and leaves the animation itself clean.
          const startCamera = () => {
            if (pendingParliamentCameraFallbackRef.current) {
              window.clearTimeout(pendingParliamentCameraFallbackRef.current);
              pendingParliamentCameraFallbackRef.current = 0;
            }
            pendingParliamentCameraRef.current = null;
            holdIdleWorkFor(duration + CAMERA_IDLE_FALLBACK_MS + IDLE_WORK_AFTER_FLIGHT_MS);
            setParliamentFlightActive(true);
            if (parliamentLanternRevealTimerRef.current) {
              window.clearTimeout(parliamentLanternRevealTimerRef.current);
            }
            parliamentLanternRevealTimerRef.current = window.setTimeout(
              () => {
                parliamentLanternRevealTimerRef.current = 0;
                setParliamentFlightActive(false);
              },
              Math.max(0, duration - PARLIAMENT_LANTERN_REVEAL_LEAD_MS),
            );
            fitParliamentBounds(parliament, duration);
            scheduleCameraMovingCleanup(duration);
          };
          pendingParliamentCameraRef.current = { key: parliament.key, start: startCamera };
          // Safety net: if that commit is interrupted and the effect never sees
          // this selection, the flight must still happen rather than leaving the
          // camera parked on the previous parliament.
          pendingParliamentCameraFallbackRef.current = window.setTimeout(
            startCamera,
            PARLIAMENT_CAMERA_COMMIT_FALLBACK_MS,
          );
        } else {
          // No cached snapshot to paint before flying (the common case for a
          // cold click): parliamentFlightActive still needs to be true for the
          // flight's duration so the lantern layer suppresses for exactly that
          // window -- see suppressLanternsDuringParliamentTransition below.
          // scheduleCameraMovingCleanup's finishCamera clears it once the
          // camera actually settles.
          setParliamentFlightActive(true);
          fitParliamentBounds(parliament, duration);
          scheduleCameraMovingCleanup(duration);
        }
      }
    },
    [
      applyOverviewSnapshot,
      bootstrapOverview,
      cameraPaddingRef,
      cancelCameraSettle,
      cancelPendingGroupSelectionCommit,
      commitOverviewSnapshotForScope,
      fitParliamentBounds,
      lanterns,
      queryClient,
      selectedParliament,
      usesHistoricalSnapshot,
      mapMovingRef,
      mapRef,
      mapShellRef,
      parliamentLanternRevealTimerRef,
      parliamentSelectionFrameRef,
      parliamentTransitionLanternsRef,
      pendingOverviewRef,
      pendingParliamentCameraFallbackRef,
      pendingParliamentSelectionRef,
      selectionFetchInFlightRef,
      setFocusedIssueArea,
      setIsFullMapLanternZoom,
      setIsLanternDetailExpanded,
      setParliamentFlightActive,
      setParliamentVisualTarget,
      setSelectedAffectedRoad,
      setSelectedAffectedStatus,
      setSelectedGroup,
      setSelectedNode,
      setSelectedParliament,
      zoomModeRef,
    ],
  );

  // Starts the parliament flight only once the lantern commit that triggered
  // it has been painted. useEffect runs after the browser has had the chance
  // to paint that commit, and the extra rAF guarantees the camera does not
  // begin inside the same frame as the paint. Keyed on selectedParliament so
  // a rapid second selection replaces the first rather than flying twice.
  useEffect(() => {
    const pendingCamera = pendingParliamentCameraRef.current;
    if (!pendingCamera || pendingCamera.key !== selectedParliament) return undefined;
    const frame = window.requestAnimationFrame(() => pendingCamera.start());
    return () => window.cancelAnimationFrame(frame);
  }, [selectedParliament, lanterns]);

  // What the live columns are built from, read only when one is clicked. A
  // ref, so the click handler does not change with every refresh.
  const liveColumnLanternsRef = useRef(EMPTY_ARRAY);
  useEffect(() => {
    liveColumnLanternsRef.current = mapVisibleLanterns;
  }, [mapVisibleLanterns]);

  const selectIssueArea = useCallback(
    (issueArea) => {
      const lng = Number(issueArea?.centerLng ?? issueArea?.lon ?? issueArea?.lng);
      const lat = Number(issueArea?.centerLat ?? issueArea?.lat);
      if (!Number.isFinite(lng) || !Number.isFinite(lat)) return;

      cancelPendingLanternNavigation();
      cancelPendingGroupSelectionCommit();
      // A live column opens the area its lanterns are FILED under, as the live
      // map files them (issueCellParliament.js). Opened by the boundary holding
      // the column instead, a column of Seputeh lanterns standing in Lembah
      // Pantai opened Lembah Pantai and came up empty. The historical map keeps
      // the boundary: it fetches the selected area's bounding box, and once a
      // column is focused it draws every lantern in it, whatever its area.
      const cellParliamentKey = isHistoricalMode
        ? null
        : issueCellParliamentKey({
            centerLng: lng,
            centerLat: lat,
            radius: Number(issueArea?.radius) || 45,
            lanterns: liveColumnLanternsRef.current,
            positionOf: getLanternPosition,
            parliamentKeyOf: (device) => {
              const key = normalizeName(
                device.parlimen || device.parliament || device.region || '',
              );
              return key && key !== 'UNKNOWN' ? key : null;
            },
            isIssue: (device) => isFaultIssueState(getMapLanternIssueState(device)),
          });
      const parliament =
        (cellParliamentKey && parliaments.find((item) => item.key === cellParliamentKey)) ||
        parliaments.find((item) => isPointInsideFeature([lng, lat], item.feature));
      clearIssueAreaHover();
      // The camera always pitches into a 3D angle below, but the detailed
      // lantern pole geometry only builds when mapType is '3d'/'sat'. Without
      // this, a hex bar clicked while in 2D mode flies to a tilted camera that
      // never actually renders the pole model, leaving just the flat highlight.
      setMapType('3d');
      holdIdleWorkFor(
        FLY_TO_AREA_DURATION_MS + CAMERA_IDLE_FALLBACK_MS + IDLE_WORK_AFTER_FLIGHT_MS,
      );
      mapRef.current?.flyTo({
        center: [lng, lat],
        // Live hex bars are an overview of individual lanterns. Enter the live
        // 3D threshold directly so the selected cell resolves to pole models
        // without requiring a second manual zoom from the operator. This is a
        // fixed level: an area is a working view, so it always opens at the same
        // depth instead of varying with the cell's extent.
        zoom: isHistoricalMode ? AREA_FOCUS_HISTORICAL_ZOOM : AREA_FOCUS_ZOOM,
        // An area keeps its tilt: the 2D default is Parliament's alone. Read
        // from getLevelOrientation so that rule has one source, with the
        // historical review's slightly steeper angle as the only override.
        ...getLevelOrientation(MAP_LEVEL.AREA),
        ...(isHistoricalMode ? { pitch: 62 } : {}),
        duration: FLY_TO_AREA_DURATION_MS,
        easing: smoothCameraEasing,
        essential: true,
      });
      startTransition(() => {
        setParliamentVisualTarget(null);
        if (parliament) setSelectedParliament(parliament.key);
        setSelectedGroup(null);
        setSelectedAffectedRoad(null);
        setSelectedAffectedStatus(null);
        setSelectedNode(null);
        setFocusedIssueArea(issueArea);
        setIsLanternDetailExpanded(false);
      });
    },
    [
      cancelPendingGroupSelectionCommit,
      cancelPendingLanternNavigation,
      clearIssueAreaHover,
      getMapLanternIssueState,
      isHistoricalMode,
      parliaments,
      mapRef,
      setFocusedIssueArea,
      setIsLanternDetailExpanded,
      setMapType,
      setParliamentVisualTarget,
      setSelectedAffectedRoad,
      setSelectedAffectedStatus,
      setSelectedGroup,
      setSelectedNode,
      setSelectedParliament,
    ],
  );

  // Dive straight to working depth on a single click, on the exact spot that
  // was clicked. Same static camera selectIssueArea uses for a hex cell — the
  // point of both is "put me among the poles here" — including its mapType
  // switch: the detailed pole geometry only builds for '3d'/'sat', so a fly-to
  // without it lands on a tilted camera that still shows flat dots.
  const flyToLanternLevel = useCallback(
    (lng, lat) => {
      const longitude = Number(lng);
      const latitude = Number(lat);
      if (!Number.isFinite(longitude) || !Number.isFinite(latitude)) return;

      cancelPendingLanternNavigation();
      setMapType('3d');
      holdIdleWorkFor(
        FLY_TO_AREA_DURATION_MS + CAMERA_IDLE_FALLBACK_MS + IDLE_WORK_AFTER_FLIGHT_MS,
      );
      mapRef.current?.flyTo({
        center: [longitude, latitude],
        zoom: isHistoricalMode ? AREA_FOCUS_HISTORICAL_ZOOM : AREA_FOCUS_ZOOM,
        // An area keeps its tilt: the 2D default is Parliament's alone. Read
        // from getLevelOrientation so that rule has one source, with the
        // historical review's slightly steeper angle as the only override.
        ...getLevelOrientation(MAP_LEVEL.AREA),
        ...(isHistoricalMode ? { pitch: 62 } : {}),
        duration: FLY_TO_AREA_DURATION_MS,
        easing: smoothCameraEasing,
        essential: true,
      });
    },
    [cancelPendingLanternNavigation, isHistoricalMode, mapRef, setMapType],
  );

  return {
    flyToLanternLevel,
    parliamentLabelsGeoJson,
    prefetchParliament,
    selectIssueArea,
    selectParliament,
  };
}
