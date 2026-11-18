/* eslint-disable react/prop-types */
import { memo, useEffect } from 'react';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { getLatestHeartbeats } from '../../../api/devices';
import { getStoredSelmosRawTelemetryBulk } from '../../../api/selmos';
import { queryKeys } from '../../../query/queryKeys';
import { useUiStore } from '../../../store';
import { shareUnchangedRows } from '../../../utils/shareUnchangedRows';

// Keep TanStack Query notifications in a tiny child. Live heartbeat messages
// can arrive many times per second; they should not reconcile the 5k-line map
// tree until the parent explicitly accepts a coalesced snapshot.
export const LatestHeartbeatBridge = memo(function LatestHeartbeatBridge({
  enabled = true,
  onSnapshot,
}) {
  const { data } = useQuery({
    queryKey: queryKeys.devices.latestHeartbeats,
    queryFn: getLatestHeartbeats,
    // Cached rows still reach onSnapshot while this is false -- `enabled` only
    // withholds the network call, so gating it costs the map nothing on the
    // first frame and keeps a 38k-row parse off it. See useDeferredUntilIdle.
    enabled,
    // A safety net only: the socket 'heartbeat' push patches this cache as
    // readings arrive (realtime.js). Each poll is a 38k-row response.
    refetchInterval: 60_000,
    refetchIntervalInBackground: false,
    staleTime: 55_000,
    placeholderData: keepPreviousData,
    // Row by row rather than TanStack's whole-tree walk: a poll returns every
    // row as a new object, and without sharing each one re-merged every
    // lantern that has a heartbeat. See shareUnchangedRows.
    structuralSharing: shareUnchangedRows,
  });

  useEffect(() => {
    if (data) onSnapshot(data);
  }, [data, onSnapshot]);

  return null;
});

// Keeps every SELMOS node's 22-field raw telemetry fresh in the background by
// polling the backend's continuously-synced table (no live SELMOS upstream
// call per request), so opening any lantern's drawer already has real data
// on screen instead of waiting on that lantern's own live fetch.
export const SelmosRawTelemetryBridge = memo(function SelmosRawTelemetryBridge({
  enabled = true,
  onSnapshot,
}) {
  // Needs a sign-in: asked once the server has confirmed the session (403 on
  // an expired remembered session, 13 Nov 2026).
  const accountVerified = useUiStore((state) => state.accountVerified);
  const { data } = useQuery({
    queryKey: queryKeys.selmos.rawTelemetryBulk,
    queryFn: () => getStoredSelmosRawTelemetryBulk(),
    enabled: enabled && accountVerified,
    // The whole 40k-node table per call, and nodes report every ~15 minutes
    // (SELMOS_RAW_REFRESH_MINUTES); an open drawer fetches its own lantern
    // live, so this only has to seed first paint.
    refetchInterval: 5 * 60_000,
    refetchIntervalInBackground: false,
    refetchOnWindowFocus: false,
    staleTime: 5 * 60_000 - 10_000,
    placeholderData: keepPreviousData,
    structuralSharing: false,
  });

  useEffect(() => {
    if (data) onSnapshot(data);
  }, [data, onSnapshot]);

  return null;
});
