/* eslint-disable react/prop-types */
import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  CalendarDays,
  ChevronRight,
  CircleHelp,
  ClipboardList,
  Clock3,
  LightbulbOff,
  OctagonAlert,
  RadioTower,
  ShieldCheck,
  Siren,
  TriangleAlert,
  X,
  Zap,
} from 'lucide-react';
import { getLatestHeartbeats } from '../../api/devices';
import { getLanternHeartbeatHistory, getLanternRuleTimeline } from '../../api/analytics';
import { LIGHT_VISION_OFFLINE_THRESHOLD_MS } from '../../utils/lanternStatus';
import { isLitByPower } from '../../utils/engineLampBand';
import { getControlPathFaultRule } from '../../utils/controlPathEvidence';
import { getLanternCountedState, isFaultIssueState } from '../../features/map/lanternStateInfo';
import {
  getLanternLifecycle,
  getLatePowerOnMinutes,
  getOperatingState,
  LIFECYCLE_ACCIDENT,
  LIFECYCLE_DECOMMISSIONED,
  LIFECYCLE_PROJECT,
  hasUsableReading,
  isOperatingStateInferred,
} from '../../features/map/stateDimensions';
import {
  DEVICE_HEALTH,
  SEVERITY_CRITICAL,
  summarizeLanternCard,
  fieldReportIncidentOf,
} from '../../features/map/lanternCardSummary';
import { toOperationalStatus } from '../../features/map/mapConstants';
import { parseHistoryTimestamp } from '../../features/map/timetableNightClock';
import { buildTelemetryTableRows } from '../../features/map/lanternTelemetryTable';
import { asArray } from '../../api/client';
import { listLanternFieldReports } from '../../api/fieldReports';
import { getAssetLifecycleSettings } from '../../api/settings';
import { queryKeys } from '../../query/queryKeys';
import { useUiStore } from '../../store';
import { hasPermission } from '../../features/account/accountPermissions';
import FieldReportPanel from '../../features/map/components/FieldReportPanel';
import useLanternKafkaHeartbeat from '../../features/map/hooks/useLanternKafkaHeartbeat';
import HistoricalStatusTimeline from './HistoricalStatusTimeline';
import { TIMELINE_CARRY_MS } from '../../features/map/historicalStatusTimeline';
import GlowingBadge from '../common/GlowingBadge';
import { MAP_BOTTOM_GUTTER, mapPanelInsetClass } from './mapPanelLayout';
import {
  getRuleStatePresentation,
  getStreetlightRuleLabelFor,
  getStreetlightRulePresentation,
  getStreetlightRuleWarning,
  hasExplicitStreetlightV2Authority,
} from '../../utils/streetlightRulePresentation';
import {
  canonicalHistoryRowToTelemetry,
  flattenRawTelemetry,
  formatNightWindowLabel,
  getActualBrightnessValue,
  getLatestTelemetryRow,
  getNodeKey,
  getRowTimestamp,
  getTelemetryValue,
  historicalTelemetryReading,
  KAFKA_HEARTBEAT_SOURCE,
  NO_ROWS,
  parsePercentValue,
  parseTimeMinutes,
  selectDocumentedSelmosTelemetry,
} from './lanternDrawer/drawerTelemetry';
import {
  CARD_DETAILS_STORAGE_KEY,
  CardFact,
  DETAIL_TAB_FIELD_REPORT,
  DETAIL_TAB_HISTORY,
  DETAIL_TAB_PRIMARY,
  DETAIL_TAB_TELEMETRY,
  DetailPanelHeader,
  DrawerErrorBoundary,
  HEALTH_TONE_CLASS,
  OPERATING_FAULT_CLASS,
  OPERATING_ICON,
  OPERATING_VALUE_CLASS,
  SEVERITY_TONE_CLASS,
  TelemetryTableRow,
} from './lanternDrawer/drawerParts';
import {
  describeFaultFreshness,
  describeStoredOperatingState,
  isLightingUnverified,
  withoutFieldReport,
} from './lanternDrawer/drawerOperatingState';
import { normalizeElectricalHistoryRows } from './lanternDrawer/electricalHistory';
import { ElectricalHistoryChart } from './lanternDrawer/ElectricalHistoryChart';
import { TimetableChart } from './lanternDrawer/TimetableChart';

export default function LanternDetailsDrawer({
  selectedNode,
  selectedNodeProfile,
  selectedNodeProfileError,
  selectedNodeHistory = [],
  selectedNodeHistoryLoading = false,
  selectedNodeHistoryError = null,
  isSelmosNode = false,
  // Set when the drawer is showing a past hour instead of live state. It
  // carries everything the live path would otherwise derive from "now":
  // the classification for that hour, the reviewed window, and the telemetry
  // label. Its presence also suppresses the live latest-heartbeat fetch.
  historyContext = null,
  isExpanded,
  leftPanelOpen,
  rightPanelOpen,
  bottomOffset = MAP_BOTTOM_GUTTER,
  onClose,
  helpers,
}) {
  const drawerRef = useRef(null);
  const [measuredDrawerWidth, setMeasuredDrawerWidth] = useState(0);
  const [latestHeartbeat, setLatestHeartbeat] = useState(null);
  const [latestHeartbeatLoading, setLatestHeartbeatLoading] = useState(false);
  const [latestHeartbeatError, setLatestHeartbeatError] = useState(null);
  // Which view the right-hand column shows. The Lantern Details card on the
  // left is the same whichever one is selected.
  const [activeDetailTab, setActiveDetailTab] = useState(DETAIL_TAB_PRIMARY);
  const detailTabIdPrefix = useId();
  // The card's secondary details, behind the "Lantern Details" chevron. Kept
  // per browser; closed when nothing was kept.
  const [cardDetailsOpen, setCardDetailsOpen] = useState(() => {
    try {
      return window.localStorage.getItem(CARD_DETAILS_STORAGE_KEY) === '1';
    } catch {
      return false;
    }
  });
  const toggleCardDetails = () => {
    const next = !cardDetailsOpen;
    setCardDetailsOpen(next);
    try {
      window.localStorage.setItem(CARD_DETAILS_STORAGE_KEY, next ? '1' : '0');
    } catch {
      // Not kept; the card still opens.
    }
  };
  const showHeartbeatHistory = activeDetailTab === DETAIL_TAB_HISTORY;
  const [heartbeatHistoryDate, setHeartbeatHistoryDate] = useState('');

  const {
    formatDetailValue,
    formatLanternLastSeen,
    formatMaybeNumber,
    formatProfileStageBrightness,
    formatProfileStageTime,
    getExpectedNow,
    getGroupName,
    getLanternDossierTitle,
    getLanternLastSeenRaw,
    getLanternStateInfo,
    getNodeZone,
    getProfileId,
    getProfilePayload,
    getProfileStage,
    getStateDotClass,
    isProfileStageEnabled,
    TIMETABLE_KEYS,
  } = helpers;

  const isOpen = Boolean(selectedNode && isExpanded);
  const selectedNodeKey = getNodeKey(selectedNode);
  const selmosRawTelemetry = useMemo(() => {
    const fromHistory = getLatestTelemetryRow(selectedNodeHistory);
    if (fromHistory) return fromHistory;
    return isSelmosNode && selectedNode ? selectedNode : null;
  }, [isSelmosNode, selectedNode, selectedNodeHistory]);

  /*
   * The lantern's own aliases, as a stable comma-joined identity key.
   *
   * This is the query key AND the request param: canonical_node_observations
   * keys on identity_key, and a lantern can be known by more than one of
   * node_id / eui64 / lantern_id depending on which stream last reported it.
   * Passing every alias the drawer already has is free on the backend (one
   * indexed `IN (...)` match instead of an equality check) and means this
   * never has to guess which single field is the "right" one for a given
   * node class.
   */
  const heartbeatHistoryIdentities = useMemo(() => {
    if (!selectedNode) return '';
    const candidates = [selectedNode.node_id, selectedNode.eui64, selectedNode.lantern_id]
      .map((value) => String(value ?? '').trim())
      .filter(Boolean);
    return [...new Set(candidates.map((value) => value.toUpperCase()))].join(',');
  }, [selectedNode]);

  /*
   * Fetched ONLY while the history panel is open, via `enabled` -- selecting
   * a lantern never triggers this, and closing the panel does not refetch it
   * on reopen within staleTime. This is the deliberate opposite of the
   * drawer's existing telemetry fetches above, which run unconditionally on
   * every selection; see the note on lanternHeartbeatHistory in
   * analyticsController.js for why that pattern is expensive and this one
   * is not. A one-minute staleTime is generous for a historical record that
   * does not change once written, and there is no refetchInterval -- nothing
   * here should ever poll while the panel sits open.
   */
  /*
   * Two widths, one query. The panel wants a month to page through; the Active
   * Timetable only needs the night on screen, and it is always visible -- so
   * the narrow window runs on selection and the wide one only when the panel
   * is open. Both are the same identity-indexed lookup (~5ms warm), which is
   * what makes running it on selection affordable at all; the thing that was
   * never affordable is the full-city scan the timetable used to depend on.
   */
  /*
   * A THIRD width, for the Historical page: the reviewed 24-hour window, asked
   * for by absolute bounds rather than as a lookback from now.
   *
   * `days` cannot express it. A night three weeks back is inside days=30, but
   * the endpoint answers newest-first under a row cap, so a 500-row reply
   * never reaches it -- the timeline would draw an empty night and call it No
   * Data. The window opens TIMELINE_CARRY_MS early on purpose: the reading
   * that tells the panel what state 18:00 opened in is the last one BEFORE
   * 18:00, and without it every review starts with a gap that did not happen.
   */
  const historicalWindow = useMemo(() => {
    const start = Number(historyContext?.windowStartMs);
    const end = Number(historyContext?.windowEndMs);
    if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start) return null;
    return {
      startMs: start,
      endMs: end,
      from: new Date(start - TIMELINE_CARRY_MS).toISOString(),
      to: new Date(end).toISOString(),
    };
  }, [historyContext?.windowStartMs, historyContext?.windowEndMs]);

  const heartbeatHistoryWindow = historicalWindow
    ? { from: historicalWindow.from, to: historicalWindow.to, limit: 500 }
    : showHeartbeatHistory
      ? { days: 30, limit: 2000 }
      : { days: 2, limit: 300 };
  const heartbeatHistoryQuery = useQuery({
    queryKey: [
      'lantern-heartbeat-history',
      heartbeatHistoryIdentities,
      heartbeatHistoryWindow.days || null,
      heartbeatHistoryWindow.from || null,
      heartbeatHistoryWindow.to || null,
      heartbeatHistoryWindow.limit,
    ],
    queryFn: ({ signal }) =>
      getLanternHeartbeatHistory({
        identities: heartbeatHistoryIdentities,
        ...(heartbeatHistoryWindow.from
          ? { from: heartbeatHistoryWindow.from, to: heartbeatHistoryWindow.to }
          : { days: heartbeatHistoryWindow.days }),
        // Keep enough rows for a useful day-by-day view when the endpoint allows
        // it; the UI still respects the server's truncated response metadata.
        limit: heartbeatHistoryWindow.limit,
        signal,
      }),
    enabled: Boolean(heartbeatHistoryIdentities),
    staleTime: 60_000,
    gcTime: 5 * 60_000,
    retry: 1,
    // Opening History asks for 30 days instead of 2. A lantern nobody opened
    // lately takes 2.6-10.5 s to read from disk (19 Oct), and the tab sat on
    // "Loading" while the 2 days it already had -- which hold the night it
    // shows first -- were thrown away. Keep them up meanwhile, for this same
    // lantern only (key[1] is its identities), never in a Historical review.
    placeholderData: (previousData, previousQuery) =>
      !historicalWindow && previousQuery?.queryKey?.[1] === heartbeatHistoryIdentities
        ? previousData
        : undefined,
  });
  /*
   * The newest gateway (Kafka) heartbeat, however old (user rule 2026-10-12).
   *
   * A lantern the gateway feed carries is a Kafka lantern, whichever side of
   * the overview merge it is on, and everything its drawer shows comes from
   * that feed: the Telemetry tab lists this reading in the 22 documented
   * fields a SELMOS lantern uses, the card's readings and Last Seen are this
   * reading's, and the History tab draws only gateway heartbeats. Nothing is
   * taken from the frozen SELMOS feed (stopped 29 Sep), even where its row
   * looks newer.
   *
   * The two-day history above usually holds this reading already; this covers
   * a lantern whose gateway has been down longer (s3-gw-65, from 8 Oct). The
   * API answers a lantern Kafka never carried from memory, without reading
   * its SELMOS rows.
   */
  const kafkaHeartbeatQuery = useQuery({
    queryKey: ['lantern-kafka-heartbeat', heartbeatHistoryIdentities],
    queryFn: ({ signal }) =>
      getLanternHeartbeatHistory({
        identities: heartbeatHistoryIdentities,
        days: 90,
        limit: 1,
        source: KAFKA_HEARTBEAT_SOURCE,
        signal,
      }),
    enabled: Boolean(heartbeatHistoryIdentities) && !historyContext,
    staleTime: 30_000,
    // The gateway reports every 15-25 minutes at night; an open drawer keeps
    // up without a refresh.
    refetchInterval: isOpen ? 60_000 : false,
    gcTime: 5 * 60_000,
    retry: 1,
  });
  const kafkaReading = useMemo(() => {
    if (historyContext) return null;
    let newest = null;
    let newestMs = -Infinity;
    [
      ...asArray(kafkaHeartbeatQuery.data?.rows),
      ...asArray(heartbeatHistoryQuery.data?.rows),
    ].forEach((row) => {
      if (row?.source !== KAFKA_HEARTBEAT_SOURCE) return;
      const readingMs = parseHistoryTimestamp(row.received_at || row.timestamp);
      if (Number.isFinite(readingMs) && readingMs > newestMs) {
        newest = row;
        newestMs = readingMs;
      }
    });
    return newest ? { row: newest, readingMs: newestMs } : null;
  }, [heartbeatHistoryQuery.data, historyContext, kafkaHeartbeatQuery.data]);
  const kafkaTelemetry = useMemo(
    () => (kafkaReading ? canonicalHistoryRowToTelemetry(kafkaReading.row, selectedNode) : null),
    [kafkaReading, selectedNode],
  );
  const isKafkaLantern = Boolean(kafkaTelemetry);
  const kafkaGatewayId = isKafkaLantern
    ? kafkaReading.row.gateway_id || String(selectedNode?.otbr_id || '').trim() || null
    : null;
  // Until the lookup answers, any lantern may still turn out to be a Kafka
  // one: SELMOS's row and the fleet-wide heartbeat download wait for it, so
  // neither flashes up before the gateway reading replaces it.
  const kafkaLookupSettled =
    Boolean(historyContext) ||
    !heartbeatHistoryIdentities ||
    kafkaHeartbeatQuery.isFetched ||
    kafkaHeartbeatQuery.isError;

  /*
   * A Historical review's reading: the newest heartbeat by the end of the
   * reviewed window, out of the window the status timeline already loaded.
   * The Telemetry tab lists it in the same 22 documented fields as the live
   * tab, and the card's Last Heartbeat and readings are this reading's --
   * not the map record's own fields (labels, colours, list index).
   */
  const historicalReading = useMemo(
    () =>
      historyContext
        ? historicalTelemetryReading(
            asArray(heartbeatHistoryQuery.data?.rows || heartbeatHistoryQuery.data),
            Number(historyContext.cursorEndMs ?? historyContext.windowEndMs),
          )
        : null,
    [heartbeatHistoryQuery.data, historyContext],
  );
  const historicalTelemetry = useMemo(
    () =>
      historicalReading
        ? canonicalHistoryRowToTelemetry(historicalReading.row, selectedNode)
        : null,
    [historicalReading, selectedNode],
  );
  const isKafkaReading = isKafkaLantern || historicalReading?.row.source === KAFKA_HEARTBEAT_SOURCE;

  const rawTelemetry = isKafkaLantern
    ? kafkaTelemetry
    : historyContext
      ? historicalTelemetry
      : isSelmosNode
        ? kafkaLookupSettled
          ? selmosRawTelemetry
          : null
        : latestHeartbeat || selectedNode;
  const rawTelemetryFields =
    isSelmosNode || isKafkaLantern || historyContext
      ? selectDocumentedSelmosTelemetry(rawTelemetry)
      : rawTelemetry;
  const rawTelemetryEntries = useMemo(
    () => flattenRawTelemetry(rawTelemetryFields),
    [rawTelemetryFields],
  );
  const rawTelemetryLoading = isKafkaLantern
    ? false
    : historyContext
      ? heartbeatHistoryQuery.isLoading
      : !kafkaLookupSettled || (isSelmosNode ? selectedNodeHistoryLoading : latestHeartbeatLoading);
  const rawTelemetryError = isKafkaLantern
    ? null
    : historyContext
      ? heartbeatHistoryQuery.isError
        ? 'The heartbeats for this night could not be loaded.'
        : null
      : isSelmosNode
        ? selectedNodeHistoryError
        : latestHeartbeatError;
  /*
   * The rule engine's own fault intervals for the reviewed window.
   *
   * Historical mode only, and the FAULT authority for the band beside the
   * heartbeats: raw telemetry can only re-derive the workbook rows its
   * registers reach, so a lantern the Historical map drew BECAUSE it was
   * faulted was re-derived as a calm OFF. Same identity list and same window
   * as the heartbeat query above, so the two halves of the band can never
   * describe different spans.
   */
  const ruleTimelineQuery = useQuery({
    queryKey: [
      'lantern-rule-timeline',
      heartbeatHistoryIdentities,
      historicalWindow?.from || null,
      historicalWindow?.to || null,
    ],
    queryFn: ({ signal }) =>
      getLanternRuleTimeline({
        identities: heartbeatHistoryIdentities,
        from: historicalWindow.from,
        to: historicalWindow.to,
        signal,
      }),
    enabled: Boolean(heartbeatHistoryIdentities && historicalWindow),
    staleTime: 60_000,
    gcTime: 5 * 60_000,
    retry: 1,
  });
  // `null` until the engine has actually answered. An empty array is a
  // verdict ("no fault in this window"); null is the absence of one, and the
  // panel says so rather than drawing a clean night it cannot vouch for.
  const ruleTimelineIntervals = ruleTimelineQuery.data
    ? asArray(ruleTimelineQuery.data.intervals)
    : null;

  // A Kafka lantern's history is its gateway heartbeats only: the same
  // feed, and the same register meanings, as everything else on its drawer.
  const heartbeatHistoryRows = useMemo(() => {
    const rows = asArray(heartbeatHistoryQuery.data?.rows || heartbeatHistoryQuery.data);
    return isKafkaLantern ? rows.filter((row) => row?.source === KAFKA_HEARTBEAT_SOURCE) : rows;
  }, [heartbeatHistoryQuery.data, isKafkaLantern]);
  // MapView's one-row live snapshot is SELMOS's status history for a lantern
  // on the SELMOS side of the merge; a Kafka lantern there leaves it out. An
  // adopted lantern's snapshot is the heartbeat the consumer stored from
  // Kafka, and stays.
  const liveSnapshotRows = isKafkaLantern && isSelmosNode ? NO_ROWS : selectedNodeHistory;
  const electricalHistoryRows = useMemo(() => {
    // The history endpoint may return a compact row, while the existing
    // device history can carry the richer electrical fields. Join both on
    // heartbeat time so a compact API row never turns available current or
    // power-factor values into `--` in the chart tooltip.
    const byTimestamp = new Map();
    [
      ...normalizeElectricalHistoryRows(heartbeatHistoryRows),
      ...normalizeElectricalHistoryRows(liveSnapshotRows),
    ].forEach((row) => {
      const previous = byTimestamp.get(row.timestampMs);
      byTimestamp.set(row.timestampMs, {
        ...(previous || {}),
        ...row,
        voltage: row.voltage ?? previous?.voltage ?? null,
        current: row.current ?? previous?.current ?? null,
        power: row.power ?? previous?.power ?? null,
        powerFactor: row.powerFactor ?? previous?.powerFactor ?? null,
      });
    });
    return Array.from(byTimestamp.values()).sort((a, b) => a.timestampMs - b.timestampMs);
  }, [heartbeatHistoryRows, liveSnapshotRows]);
  // These are night-window START dates (18:00 on the day named), newest first.
  const heartbeatHistoryDates = useMemo(
    () => [...new Set(electricalHistoryRows.map((row) => row.nightKey))].sort().reverse(),
    [electricalHistoryRows],
  );

  useEffect(() => {
    if (!heartbeatHistoryDate && heartbeatHistoryDates.length) {
      setHeartbeatHistoryDate(heartbeatHistoryDates[0]);
    }
  }, [heartbeatHistoryDate, heartbeatHistoryDates]);

  useEffect(() => {
    let cancelled = false;

    const loadLatestHeartbeat = async () => {
      if (!selectedNode) {
        setLatestHeartbeat(null);
        setLatestHeartbeatLoading(false);
        setLatestHeartbeatError(null);
        return;
      }

      // A SELMOS node carries its telemetry inline, and a historical review is
      // pinned to a past hour — neither should pull the live heartbeat feed.
      // Nor should a Kafka lantern, whose own newest gateway reading the
      // drawer already holds: this download is every lantern's row.
      if (isSelmosNode || historyContext || isKafkaLantern) {
        setLatestHeartbeat(null);
        setLatestHeartbeatLoading(false);
        setLatestHeartbeatError(null);
        return;
      }
      if (!kafkaLookupSettled) {
        setLatestHeartbeat(null);
        setLatestHeartbeatLoading(true);
        setLatestHeartbeatError(null);
        return;
      }

      setLatestHeartbeatLoading(true);
      setLatestHeartbeatError(null);
      try {
        const heartbeatPayload = await getLatestHeartbeats();
        if (cancelled) return;

        const selectedKey = String(getNodeKey(selectedNode) || '').toLowerCase();
        const selectedEui64 = String(selectedNode.eui64 || '').toLowerCase();
        const heartbeatRows = asArray(heartbeatPayload);
        const matchedHeartbeat = heartbeatRows.find((row) => {
          const rowKey = String(getNodeKey(row) || '').toLowerCase();
          const rowEui64 = String(row.eui64 || '').toLowerCase();
          return (
            (selectedKey && rowKey === selectedKey) || (selectedEui64 && rowEui64 === selectedEui64)
          );
        });

        setLatestHeartbeat(matchedHeartbeat || null);
      } catch (error) {
        if (!cancelled) {
          setLatestHeartbeat(null);
          setLatestHeartbeatError(error?.message || 'Latest heartbeat is unavailable.');
        }
      } finally {
        if (!cancelled) setLatestHeartbeatLoading(false);
      }
    };

    loadLatestHeartbeat();

    return () => {
      cancelled = true;
    };
  }, [historyContext, isKafkaLantern, isSelmosNode, kafkaLookupSettled, selectedNode]);

  // A newly selected lantern opens on the default view, as it did when History
  // and Telemetry were overlays that closed on selection.
  useEffect(() => {
    setActiveDetailTab(DETAIL_TAB_PRIMARY);
    setHeartbeatHistoryDate('');
  }, [selectedNodeKey]);
  useEffect(() => {
    if (!drawerRef.current) return undefined;
    const observer = new ResizeObserver(([entry]) => {
      setMeasuredDrawerWidth(entry.contentRect.width);
    });
    observer.observe(drawerRef.current);
    return () => observer.disconnect();
  }, [isOpen]);
  const activeDrawerWidth = measuredDrawerWidth;
  const isNarrowDrawer = activeDrawerWidth > 0 && activeDrawerWidth < 620;
  const isCompactDrawer = activeDrawerWidth > 0 && activeDrawerWidth < 780;
  const primaryGridClass = isCompactDrawer
    ? 'grid-cols-1 auto-rows-auto'
    : 'grid-cols-[minmax(320px,0.92fr)_minmax(380px,1.18fr)]';
  // The Historical column carries a 24-hour band, its transition callouts and
  // a summary row, which do not fit the live drawer's height. Every cap also
  // carries the right column's tab bar on top of what that column held before.
  const drawerHeightClass = isCompactDrawer
    ? 'h-auto max-h-[min(85vh,600px)] min-h-[220px]'
    : historyContext
      ? 'h-auto max-h-[min(85vh,480px)] min-h-[260px]'
      : 'h-auto max-h-[min(85vh,380px)] min-h-[220px]';

  // Field reports: a problem the field team found on site, marking the
  // lantern out of service (the Field report tab). The map learns of a new or
  // closed report on its next overview refresh; this query is how the card
  // shows it at once. Live only -- a past hour is not changed by a report.
  const fieldReportNodeId = String(selectedNode?.node_id || selectedNode?.eui64 || '').trim();
  const fieldReportsQuery = useQuery({
    queryKey: queryKeys.fieldReports.lantern(fieldReportNodeId),
    queryFn: ({ signal }) => listLanternFieldReports(fieldReportNodeId, { signal }),
    enabled: isOpen && Boolean(fieldReportNodeId) && !historyContext,
    staleTime: 30_000,
    gcTime: 5 * 60_000,
    retry: 1,
  });
  const accountUser = useUiStore((state) => state.accountUser);
  const queryClient = useQueryClient();
  // The Newly Installed highlight period set under Settings › Asset
  // lifecycle, for when a lantern's highlight ends. Asked only for a lantern
  // that has one; above the early return below, like every hook here.
  const lifecycleSettingsQuery = useQuery({
    queryKey: queryKeys.settings.assetLifecycle,
    queryFn: ({ signal }) => getAssetLifecycleSettings({ signal }),
    enabled: isOpen && !historyContext && selectedNode?.newly_installed === true,
    staleTime: 5 * 60_000,
    retry: 1,
  });

  /*
   * Real time for a Kafka lantern (user rule 2026-10-12). The moment the
   * gateway delivers this lantern's next reading the API says so
   * ('lantern:kafka-heartbeat'), and everything the drawer shows from it is
   * fetched again: the Kafka reading behind the card and the Telemetry tab,
   * the heartbeat history behind the History tab and the timetable, and the
   * engine's rule state. The card's state follows the map's point, which the
   * socket's 'heartbeat' keeps current. The 60 s poll on the Kafka reading
   * stays as the fallback for a dropped socket.
   */
  const refreshFromKafkaHeartbeat = useCallback(() => {
    queryClient.invalidateQueries({
      queryKey: ['lantern-kafka-heartbeat', heartbeatHistoryIdentities],
    });
    queryClient.invalidateQueries({
      queryKey: ['lantern-heartbeat-history', heartbeatHistoryIdentities],
    });
    // Only the open lantern's rule state is an active query.
    queryClient.invalidateQueries({ queryKey: ['streetlight-health-state'] });
  }, [heartbeatHistoryIdentities, queryClient]);
  useLanternKafkaHeartbeat(heartbeatHistoryIdentities, refreshFromKafkaHeartbeat, {
    enabled: isOpen && !historyContext,
  });

  // "2m ago" and Online / Offline are measured against now, so a live drawer
  // re-renders twice a minute: between readings they would otherwise freeze
  // at whatever they said when the last one arrived.
  const [, setClockTick] = useState(0);
  useEffect(() => {
    if (!isOpen || historyContext) return undefined;
    const timer = window.setInterval(() => setClockTick((tick) => tick + 1), 30_000);
    return () => window.clearInterval(timer);
  }, [historyContext, isOpen]);

  if (!selectedNode) {
    return (
      <section
        className={`pointer-events-none absolute z-30 mx-auto w-auto max-w-[1480px] translate-y-[120%] opacity-0 ${mapPanelInsetClass(leftPanelOpen, rightPanelOpen)}`}
        style={{ bottom: bottomOffset }}
        role="dialog"
        aria-label="Selected lantern details"
      />
    );
  }

  // The overview can be a few minutes behind the direct SELMOS status-history
  // request. When that request supplies a newer reading, use its electrical
  // fields for this drawer's status as well as the telemetry inspector. This
  // prevents an old R02/ON snapshot from contradicting the values on screen.
  const rawTelemetryTimestamp = getRowTimestamp(selmosRawTelemetry);
  const selectedNodeTimestamp = getRowTimestamp(selectedNode);
  const rawTelemetryTime = parseHistoryTimestamp(rawTelemetryTimestamp);
  const selectedNodeTime = parseHistoryTimestamp(selectedNodeTimestamp);
  // Never for a Kafka lantern, and not before the lookup has said whether
  // this is one (see kafkaReading).
  const hasNewerSelmosTelemetry =
    isSelmosNode &&
    !isKafkaLantern &&
    kafkaLookupSettled &&
    selmosRawTelemetry &&
    Number.isFinite(rawTelemetryTime) &&
    (!Number.isFinite(selectedNodeTime) || rawTelemetryTime >= selectedNodeTime);
  const effectiveNode = hasNewerSelmosTelemetry
    ? { ...selectedNode, ...selmosRawTelemetry }
    : selectedNode || {};

  // Newly Installed: when its highlight ends (lifecycleSettingsQuery).
  const isNewlyInstalledNode =
    !historyContext &&
    effectiveNode?.newly_installed === true &&
    Boolean(effectiveNode?.installed_at);
  const highlightDays = Number(lifecycleSettingsQuery.data?.newly_installed?.days);
  const installedAtMs = Date.parse(effectiveNode?.installed_at || '');
  const highlightEndsLabel =
    isNewlyInstalledNode && Number.isFinite(highlightDays) && Number.isFinite(installedAtMs)
      ? new Date(installedAtMs + highlightDays * 86400000).toLocaleDateString('en-GB', {
          day: '2-digit',
          month: 'short',
          year: 'numeric',
        })
      : null;

  const fieldReports = asArray(fieldReportsQuery.data?.rows);
  const openFieldReport = fieldReports.find((report) => report.status === 'open') || null;
  // Its project / construction / accident period has ended (user, 2026-10-15):
  // the operator is asked, on the report tab, to extend it or decommission.
  const lifecycleReviewDue =
    !historyContext &&
    (fieldReportsQuery.isSuccess
      ? openFieldReport?.review_due === true
      : selectedNode?.field_report_review_due === true);
  const canManageFieldReports = hasPermission(accountUser, 'incidents.manage');
  const onFieldReportsChanged = () => {
    queryClient.invalidateQueries({ queryKey: queryKeys.fieldReports.all });
    // The API drops its overlay cache on every report write, so the next
    // overview request already carries the change.
    queryClient.invalidateQueries({ queryKey: queryKeys.analytics.overviews });
  };
  // Until the map catches up, the report itself decides whether the card
  // reads OUT OF SERVICE. The cached last-known state was resolved with the
  // old answer, so it is dropped with it.
  const nodeFieldReportId = effectiveNode.field_report_id ?? null;
  const liveFieldReportId =
    !historyContext && fieldReportsQuery.isSuccess
      ? (openFieldReport?.id ?? null)
      : nodeFieldReportId;
  const stateNode =
    liveFieldReportId === nodeFieldReportId
      ? effectiveNode
      : { ...effectiveNode, field_report_id: liveFieldReportId, __mapLastKnownState: undefined };

  // The live classifier resolves against "now", which would report a past hour
  // as simply offline. A historical review supplies the state it held then.
  const projectedStateInfo = historyContext?.stateInfo || getLanternStateInfo(stateNode);
  const kafkaRule = getStreetlightRulePresentation(stateNode);
  const kafkaControlFaultRule =
    !historyContext && isKafkaLantern ? getControlPathFaultRule(kafkaTelemetry) : null;
  const kafkaReadingAgeMs = kafkaReading ? Date.now() - kafkaReading.readingMs : Infinity;
  const kafkaEvidenceIsFresh =
    kafkaReadingAgeMs >= 0 && kafkaReadingAgeMs < LIGHT_VISION_OFFLINE_THRESHOLD_MS;
  // A stale heartbeat cannot create a new live fault. If the engine already
  // says an open fault was carried forward, its retained Kafka registers can
  // identify that fault for the drawer while keeping its stale status visible.
  const carriesOpenFault =
    ['CARRIED_OVER', 'UNVERIFIED'].includes(
      String(effectiveNode.fault_freshness || '').toUpperCase(),
    ) && Boolean(effectiveNode.fault_since);
  const canProjectKafkaControlFault =
    Boolean(kafkaControlFaultRule) &&
    !kafkaRule.isActive &&
    !kafkaRule.isCandidate &&
    (!kafkaRule.ruleId || kafkaRule.isNormal) &&
    (kafkaEvidenceIsFresh || carriesOpenFault);
  const stateInfo = canProjectKafkaControlFault
    ? {
        ...projectedStateInfo,
        state: 'NODE_FAULT',
        displayLabel: 'NODE FAULT',
        ruleId: kafkaControlFaultRule,
        lifecycle: kafkaEvidenceIsFresh ? 'ACTIVE' : 'UNKNOWN',
        isConfirmed: kafkaEvidenceIsFresh,
        isFresh: kafkaEvidenceIsFresh,
        isStale: !kafkaEvidenceIsFresh,
        isTelemetryContradiction: true,
      }
    : projectedStateInfo;
  // The badge follows the map's schedule-aware operating state, so the two
  // agree across daytime and switch-on boundaries. Faults and out of service
  // keep their own badge.
  const storedBadgeState =
    !historyContext && !stateInfo.isOutOfService && toOperationalStatus(stateInfo.state) !== 'FAULT'
      ? getOperatingState(stateNode)
      : null;
  const derivedOperating = ['OFFLINE', 'UNKNOWN'].includes(stateInfo.state)
    ? 'UNKNOWN'
    : toOperationalStatus(stateInfo.state);
  const badgeFollowsStored =
    ['ON', 'OFF', 'UNKNOWN'].includes(storedBadgeState) && storedBadgeState !== derivedOperating;
  const badgeState = badgeFollowsStored ? storedBadgeState : stateInfo.state;
  /*
   * The operating state as the map draws it (stateDimensions.getOperatingState):
   * the API's stored ON / OFF / UNKNOWN whatever the lantern's health, with
   * the fault reported beside it under Device Health and Incident (user,
   * 2026-10-16: "include the operating state, not only the node fault"). A
   * reviewed hour has no stored state: ON / OFF from the state it held, and a
   * fault's from its reading's power, the live map's lit threshold.
   */
  const historicalState = stateInfo.state === 'POWER_CUT' ? 'CRITICAL' : stateInfo.state;
  const historicalOperatingState = () => {
    // The lantern view's own classification of that hour, when it sent one.
    if (['ON', 'OFF', 'UNKNOWN'].includes(historyContext?.operatingState))
      return historyContext.operatingState;
    if (historyContext?.operatingState === 'LIFECYCLE') return 'UNKNOWN';
    if (['ON', 'DIM'].includes(historicalState)) return 'ON';
    if (['OFF', 'CRITICAL', 'BLACKOUT'].includes(historicalState)) return 'OFF';
    if (!isFaultIssueState(historicalState)) return 'UNKNOWN';
    const power = getTelemetryValue(
      effectiveNode?.pwr,
      effectiveNode?.power,
      effectiveNode?.active_power,
    );
    if (typeof power !== 'number') return 'UNKNOWN';
    return isLitByPower(power) ? 'ON' : 'OFF';
  };
  const liveOperatingState =
    historyContext || stateInfo.isOutOfService ? null : getOperatingState(stateNode);
  // Out of service (Accident, Project / Construction): the state it is in
  // underneath, which the API sends beside LIFECYCLE (user mock-ups, 20 Oct:
  // the asset condition is a tag by the title, the four facts stay real).
  const lifecycleOperating = String(stateNode?.lifecycle_operating_state || '').toUpperCase();
  const cardOperatingState = stateInfo.isOutOfService
    ? ['ON', 'OFF', 'UNKNOWN'].includes(lifecycleOperating)
      ? lifecycleOperating
      : 'UNKNOWN'
    : historyContext
      ? historicalOperatingState()
      : // A stored LIFECYCLE that no open report backs any more (closed a
        // moment ago): the reading's own state until the map catches up.
        liveOperatingState === 'LIFECYCLE'
        ? derivedOperating === 'ON'
          ? 'ON'
          : 'OFF'
        : liveOperatingState;
  const rule = getStreetlightRulePresentation(effectiveNode);
  // When the backend has explicitly classified this lantern under V2, its
  // verdict is final. A cleared/NORMAL decision must not be re-presented as an
  // ACTIVE fault merely because the browser-side display state is something
  // other than ON/OFF/DIM (OFFLINE, UNKNOWN, or a legacy raw fault token).
  // Without this the card showed "RULE STATE: ACTIVE" with a rule id while the
  // API projection and streetlight_rule_states both recorded NORMAL.
  // A live reading that contradicts the persisted decision — R18 relay stuck
  // closed, or a supply voltage outside the workbook's 206-260 V band — is
  // named by the telemetry, not by the backend rule row, so it must survive
  // the backendClearedFault test below. Without this the card kept printing
  // "RULE STATE: NORMAL" next to an out-of-band voltage (node 87B2, 22.07 V).
  const telemetryDetectedFault =
    stateInfo?.ruleId === 'R17' ||
    stateInfo?.ruleId === 'R18' ||
    stateInfo?.isTelemetryContradiction === true;
  const backendClearedFault =
    hasExplicitStreetlightV2Authority(effectiveNode) &&
    !rule.isActive &&
    !rule.isCandidate &&
    !telemetryDetectedFault;
  const derivedFaultState = Boolean(
    stateInfo.state && !['OFF', 'ON', 'DIM'].includes(stateInfo.state),
  );
  // A warning is ACTIVE in the engine but is not a fault, so it must not put
  // this card into its fault presentation -- the lantern is lit and doing its
  // job. It gets its own chip beside the state badge instead.
  const warning = getStreetlightRuleWarning(effectiveNode);
  const hasActiveOrPendingFault = Boolean(
    (rule.isCandidate && rule.candidateRuleId) ||
      (rule.isActive && !rule.isNormal && !rule.isWarning && rule.activeRuleId) ||
      (derivedFaultState && !backendClearedFault),
  );

  const operatingNote = describeStoredOperatingState(effectiveNode, formatLanternLastSeen);
  const faultFreshnessNote = describeFaultFreshness(effectiveNode, formatLanternLastSeen);
  const actualDimValue = getActualBrightnessValue(effectiveNode, stateInfo);
  const formattedDim =
    actualDimValue !== null
      ? `${Math.round(actualDimValue)}%`
      : stateInfo.state === 'OFF'
        ? '0%'
        : '—';

  // The same contract the hover popup reads. A lantern the engine can no
  // longer evaluate keeps the rule it last held, and that has to be named
  // here too: printing "Dim / Brightness 100%" and "RULE STATE: NORMAL" next
  // to a retained R18 is what made the popup and this card contradict each
  // other on node 7D13.
  const ruleStatePresentation = getRuleStatePresentation(effectiveNode, stateInfo);
  const showsRetainedRule = !hasActiveOrPendingFault && ruleStatePresentation.isRetained;

  const slot3Label = hasActiveOrPendingFault
    ? telemetryDetectedFault
      ? 'Telemetry Rule'
      : 'Backend Rule'
    : showsRetainedRule
      ? 'Last Known Rule'
      : 'Dim / Brightness';
  const resolvedRuleId = telemetryDetectedFault
    ? stateInfo.ruleId
    : historyContext?.ruleId || rule.ruleId || null;
  const slot3Value = hasActiveOrPendingFault
    ? resolvedRuleId
      ? `${resolvedRuleId} · ${getStreetlightRuleLabelFor(effectiveNode, resolvedRuleId)}`
      : // A reviewed hour may predate rule ids; its own fault label still names
        // what the backend concluded at the time, and a telemetry contradiction
        // the workbook has no row for names the reading that caused it.
        historyContext?.faultLabel || `— · ${stateInfo?.label || rule.label}`
    : showsRetainedRule
      ? `${ruleStatePresentation.ruleId} · ${getStreetlightRuleLabelFor(effectiveNode, ruleStatePresentation.ruleId)}`
      : formattedDim;
  const slot3Class =
    hasActiveOrPendingFault && telemetryDetectedFault && stateInfo?.isStale
      ? 'text-slate-500 dark:text-slate-400'
      : hasActiveOrPendingFault && (telemetryDetectedFault || rule.isActive)
        ? 'text-rose-600 dark:text-rose-300'
        : hasActiveOrPendingFault && rule.isCandidate
          ? 'text-amber-600 dark:text-amber-300'
          : // Muted on purpose: a retained rule is what the engine last held, not a
            // fault it is asserting now.
            showsRetainedRule
            ? 'text-slate-500 dark:text-slate-400'
            : 'text-slate-950 dark:text-white';

  const slot4Label = 'Rule State';
  const slot4Value = hasActiveOrPendingFault
    ? telemetryDetectedFault && stateInfo?.isStale
      ? 'CARRIED OVER'
      : rule.isCandidate
        ? 'PENDING CONFIRMATION'
        : // Telemetry the engine deliberately leaves unclassified (out-of-band
          // Vrms matching no workbook row) is not an ACTIVE rule decision.
          stateInfo?.lifecycle === 'HELD' && !resolvedRuleId
          ? 'UNCLASSIFIED'
          : 'ACTIVE'
    : // Never claim NORMAL for a lantern the engine could not evaluate: report
      // the lifecycle it actually holds (UNKNOWN for a stale record) so this
      // card and the hover popup say the same thing.
      ruleStatePresentation.ruleState;
  const slot4Class =
    hasActiveOrPendingFault && telemetryDetectedFault && stateInfo?.isStale
      ? 'text-slate-500 dark:text-slate-400'
      : hasActiveOrPendingFault && rule.isCandidate
        ? 'text-amber-600 dark:text-amber-300'
        : hasActiveOrPendingFault && rule.isActive
          ? 'text-rose-600 dark:text-rose-300'
          : showsRetainedRule
            ? 'text-slate-500 dark:text-slate-400'
            : 'text-slate-950 dark:text-white';
  // An "ACTIVE" badge alone looks identical whether the fault started 2
  // minutes ago or 3 days ago. The backend already tracks and returns when
  // the fault first latched (fault_active_since); surface it so operators
  // aren't misled into treating a long-open fault as a brand-new event.
  const activeSinceRaw = hasActiveOrPendingFault ? selectedNode?.fault_active_since : null;
  const activeSinceDisplay = activeSinceRaw ? formatLanternLastSeen(activeSinceRaw) : null;
  const profile = getProfilePayload(selectedNodeProfile) || null;
  const profileId = getProfileId(selectedNodeProfile, profile, selectedNode);
  const expectedNow = getExpectedNow(selectedNodeProfile, selectedNode);
  const dossierTitle = getLanternDossierTitle(selectedNodeProfile, selectedNode);
  // SELMOS operational cards must match the map's authoritative parliament
  // bulk-status snapshot. Raw status-history (including provider FAKE
  // placeholders) is intentionally confined to the telemetry inspector.
  // A Kafka lantern's readings and Last Seen are its newest gateway
  // heartbeat's -- unless the map's point already carries a newer one. The
  // control-path matrix is evaluated from that same register row above; the
  // UI never interprets Kafka's dim_ctrl as a brightness percentage.
  const kafkaCardSource =
    isKafkaLantern &&
    (!Number.isFinite(selectedNodeTime) || kafkaReading.readingMs >= selectedNodeTime)
      ? { ...kafkaTelemetry, last_seen: new Date(kafkaReading.readingMs).toISOString() }
      : null;
  const historicalCardSource = historicalReading
    ? {
        ...historicalTelemetry,
        last_seen: new Date(historicalReading.readingMs).toISOString(),
      }
    : null;
  const telemetrySource =
    kafkaCardSource ||
    historicalCardSource ||
    (isSelmosNode || historyContext
      ? effectiveNode
      : latestHeartbeat ||
        selectedNode?.heartbeat ||
        selectedNode?.latestHeartbeat ||
        selectedNode?.live ||
        selectedNode);
  const telemetryTimestamp = getRowTimestamp(telemetrySource);
  const lastSeenRaw =
    telemetryTimestamp || getLanternLastSeenRaw(selectedNodeProfile, selectedNode);
  // The SELMOS row's label only while the card shows the SELMOS row: once a
  // newer gateway reading is on the card, its power factor is that reading's.
  const powerFactorSource =
    isSelmosNode &&
    hasNewerSelmosTelemetry &&
    (selmosRawTelemetry?.power_factor != null || selmosRawTelemetry?.pf != null)
      ? selmosRawTelemetry?.power_factor_source
      : telemetrySource?.power_factor_source ||
        telemetrySource?.pf_source ||
        selectedNode?.power_factor_source;
  // 'derived' (heartbeat history) and 'derived_*' (the API's card policy).
  const isDerivedPowerFactor =
    powerFactorSource === 'derived' || String(powerFactorSource || '').startsWith('derived_');
  const electricalDetails = [
    [
      'Voltage',
      formatMaybeNumber(
        getTelemetryValue(
          telemetrySource?.vrms,
          telemetrySource?.voltage,
          telemetrySource?.line_voltage,
          telemetrySource?.mains_voltage,
        ),
        2,
        'V',
      ),
    ],
    [
      'Current',
      formatMaybeNumber(
        getTelemetryValue(
          telemetrySource?.irms,
          telemetrySource?.current,
          telemetrySource?.current_a,
          telemetrySource?.load_current,
        ),
        3,
        'A',
      ),
    ],
    [
      'Power',
      formatMaybeNumber(
        getTelemetryValue(
          telemetrySource?.pwr,
          telemetrySource?.powerW,
          telemetrySource?.power,
          telemetrySource?.power_consumption,
          telemetrySource?.active_power,
        ),
        2,
        'W',
      ),
    ],
    [
      isDerivedPowerFactor ? 'Power Factor (Derived)' : 'Power Factor',
      formatMaybeNumber(
        getTelemetryValue(
          telemetrySource?.pf,
          telemetrySource?.power_factor,
          telemetrySource?.powerFactor,
        ),
        3,
      ),
    ],
  ];
  const groupName = getGroupName(selectedNode);
  // The card's subtitle: "PARLIAMENT | GROUP X". getNodeZone falls back to the
  // group, which the subtitle already names.
  const cardAreaLabel = (() => {
    const zone = getNodeZone(selectedNode);
    return zone && zone !== 'Unassigned' ? zone : null;
  })();
  const nodeIdentifier = formatDetailValue(selectedNode.node_id || selectedNode.eui64);
  const lastSeenDisplay = formatLanternLastSeen(lastSeenRaw);
  // The Operational Map presents a silent lantern as OFF -- connectivity is not
  // one of its three statuses. This card is where that information was moved
  // to, so it states the radio's actual condition explicitly, next to the
  // timestamp it is derived from. Measured against the same one-hour window
  // the classifier uses, and against the reading actually shown above, so the
  // chip can never contradict the "Last Seen" line beside it.
  const lastSeenTimeMs = parseHistoryTimestamp(lastSeenRaw);
  const isNodeOnline =
    Number.isFinite(lastSeenTimeMs) &&
    Date.now() - lastSeenTimeMs < LIGHT_VISION_OFFLINE_THRESHOLD_MS;
  // A reviewed historical hour is not a statement about the radio now.
  const connectivityLabel = historyContext
    ? null
    : Number.isFinite(lastSeenTimeMs)
      ? isNodeOnline
        ? 'ONLINE'
        : 'OFFLINE'
      : 'NO DATA';
  const connectivityClass = isNodeOnline
    ? 'border-emerald-400/40 bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
    : 'border-slate-400/40 bg-slate-500/15 text-slate-600 dark:text-slate-300';

  /*
   * The card's headline (user spec 2026-10-19): Device Health, Severity and
   * the Incident, judged on the state the live map counts this lantern under
   * (getLanternCountedState) so the card and the right panel's Device faults /
   * Site issues rows cannot disagree. No reading the map can stand on (48 h),
   * or out of service: Unknown, as neither raises a fault there. A reviewed
   * hour is judged on the state it held then.
   */
  const latePowerOnMinutes = getLatePowerOnMinutes(effectiveNode);
  const cardSummary = summarizeLanternCard({
    record: stateNode,
    reviewed: Boolean(historyContext),
    // A lantern out of service is judged as if it were not: its field report
    // is the tag by the title, not a reason to hide its faults.
    state: historyContext
      ? historicalState
      : telemetryDetectedFault
        ? stateInfo.state
        : getLanternCountedState(
            stateInfo.isOutOfService ? withoutFieldReport(stateNode) : stateNode,
          ),
    ruleId: resolvedRuleId,
    judgeable: historyContext
      ? !['UNKNOWN', 'OFFLINE', 'NO_DATA', 'INCOMPLETE_TELEMETRY'].includes(historicalState)
      : hasUsableReading(stateNode) &&
        (telemetryDetectedFault ||
          String(stateNode?.health_state || '').toUpperCase() !== 'UNKNOWN'),
    pending: !historyContext && rule.isCandidate ? rule.candidateRuleId || rule.ruleId : null,
    warningRuleId: warning?.ruleId || null,
    latePowerOnMinutes,
    powerCutAt:
      !historyContext &&
      String(telemetrySource?.ack_code || telemetrySource?.ack_code_label || '')
        .trim()
        .toUpperCase() === 'E2'
        ? formatLanternLastSeen(telemetryTimestamp) || 'the last reading'
        : null,
    latePowerOnDetail:
      latePowerOnMinutes === null
        ? null
        : `The supply reached this lantern ${latePowerOnMinutes} minutes after its timetable switch-on, so it could not light on time. Judged from the node's first power-up of the evening.${Number(effectiveNode.late_power_on_nights) > 1 ? ` Late on ${effectiveNode.late_power_on_nights} of the last 7 nights.` : ''}`,
  });
  const operatingQualifiers = [
    !historyContext &&
      ['ON', 'OFF', 'UNKNOWN'].includes(cardOperatingState) &&
      isOperatingStateInferred(stateNode) && {
        key: 'inferred',
        label: 'Not confirmed',
        title:
          "Set at this lantern's switch-on or switch-off time, not yet by a heartbeat. Its next heartbeat confirms or corrects it; a switch-on not confirmed within 30 minutes is shown OFF.",
      },
    // Node Fault Matrix 7/8: judged UNKNOWN, shown Unverified.
    !historyContext &&
      cardOperatingState === 'UNKNOWN' &&
      isLightingUnverified(stateNode) && {
        key: 'unverified',
        label: 'Unverified',
        title:
          'Its current sensor has not measured a lamp load for 7 days, so whether this lantern lights cannot be checked.',
      },
    cardOperatingState === 'ON' &&
      (historyContext ? historicalState : stateInfo.state) === 'DIM' && {
        key: 'dim',
        label: actualDimValue !== null ? `Dimmed ${formattedDim}` : 'Dimmed',
        title: 'Lit at reduced brightness by its timetable.',
      },
  ].filter(Boolean);
  const cardOperatingLabel = cardOperatingState;
  /*
   * The asset condition, beside the title (user mock-ups, 20 Oct): New
   * Lantern in green; Accident and Project/Construction, which are out of
   * service under a field report, in red; Decommissioned in grey.
   */
  const assetLifecycle = historyContext ? null : getLanternLifecycle(stateNode);
  const assetTag =
    {
      [LIFECYCLE_ACCIDENT]: {
        label: 'Accident',
        className: 'text-rose-600 dark:text-rose-400',
        title: 'Out of service: accident pole, under a field report',
      },
      [LIFECYCLE_PROJECT]: {
        label: 'Project/Construction',
        className: 'text-rose-600 dark:text-rose-400',
        title: 'Out of service for works on site, under a field report',
      },
      [LIFECYCLE_DECOMMISSIONED]: {
        label: 'Decommissioned',
        className: 'text-slate-500 dark:text-slate-400',
        title: 'Retired from service, still on the register',
      },
    }[assetLifecycle] ||
    (isNewlyInstalledNode
      ? {
          label: 'New Lantern',
          className: 'text-emerald-600 dark:text-emerald-400',
          title: `Newly installed ${formatLanternLastSeen(effectiveNode.installed_at)}${highlightEndsLabel ? `; highlighted until ${highlightEndsLabel}` : ''}`,
        }
      : null);
  const healthTitle = {
    [DEVICE_HEALTH.NORMAL]: 'No fault on the node or the lantern.',
    [DEVICE_HEALTH.NODE_DEGRADED]: 'The node has a fault, but the lantern still lights.',
    [DEVICE_HEALTH.NODE_FAULTY]:
      'The node is keeping the lantern from lighting, or can no longer check it.',
    [DEVICE_HEALTH.LANTERN_FAULTY]: 'The lamp or its driver has failed.',
    [DEVICE_HEALTH.MULTIPLE]: 'Both the node and the lantern have a fault.',
    [DEVICE_HEALTH.UNKNOWN]: 'No valid heartbeat to judge it on.',
  }[cardSummary.health];
  const HealthIcon =
    {
      [DEVICE_HEALTH.NORMAL]: ShieldCheck,
      [DEVICE_HEALTH.NODE_DEGRADED]: TriangleAlert,
      [DEVICE_HEALTH.NODE_FAULTY]: RadioTower,
      [DEVICE_HEALTH.LANTERN_FAULTY]: LightbulbOff,
      [DEVICE_HEALTH.MULTIPLE]: OctagonAlert,
      [DEVICE_HEALTH.UNKNOWN]: CircleHelp,
    }[cardSummary.health] || CircleHelp;
  const SeverityIcon = cardSummary.severity === SEVERITY_CRITICAL ? OctagonAlert : Siren;
  const OperatingIcon = OPERATING_ICON[cardOperatingState] || CircleHelp;
  // An OFF lamp caused by an active lantern fault is a failed light, not an
  // ordinary switch-off. Match the incident's red health treatment.
  const operatingToneClass =
    cardOperatingState === 'OFF' &&
    [DEVICE_HEALTH.LANTERN_FAULTY, DEVICE_HEALTH.MULTIPLE].includes(cardSummary.health)
      ? OPERATING_FAULT_CLASS
      : OPERATING_VALUE_CLASS[cardOperatingState];
  // Out of service under a Project / Construction report: its note says why
  // (user, 21 Oct), and any fault it still has moves behind "+N more".
  const fieldReportIncident =
    !historyContext && stateInfo.isOutOfService ? fieldReportIncidentOf(openFieldReport) : null;
  const incidentMore = fieldReportIncident ? cardSummary.incidents : cardSummary.more;
  // Two lines: what it means for the lantern, then the evidence.
  const incidentHeadline =
    fieldReportIncident?.headline ||
    cardSummary.primary?.headline ||
    (cardSummary.pending ? `${cardSummary.pending.headline} (awaiting confirmation)` : null) ||
    (cardSummary.health === DEVICE_HEALTH.UNKNOWN ? 'Cannot be judged' : 'No active incident');
  const incidentDetail =
    fieldReportIncident?.detail ||
    cardSummary.primary?.detail ||
    cardSummary.pending?.detail ||
    (cardSummary.health === DEVICE_HEALTH.UNKNOWN ? 'No valid heartbeat for 48 hours' : null);
  const incidentMoreTitle = incidentMore.map((entry) => entry.text).join('\n');
  const selmosTelemetryMeta = isKafkaLantern ? {} : selmosRawTelemetry?.__telemetryMeta || {};
  const selmosTelemetrySource = String(selmosTelemetryMeta.source || 'unknown');
  // The raw panel's own record can be older than the electrical summary above
  // it (see hasNewerSelmosTelemetry) — surface that gap explicitly so an
  // operator doesn't assume both blocks describe the same moment.
  // A retained fault: the lantern sent nothing in the reviewed window, so the
  // tab shows the last heartbeat before it, and says so.
  const historicalReadingBeforeWindow =
    historicalReading &&
    Number.isFinite(historyContext?.cursorMs) &&
    historicalReading.readingMs < historyContext.cursorMs;
  const rawTelemetryStaleNote = historyContext
    ? historicalReadingBeforeWindow
      ? `No heartbeat in the reviewed window · this one was received ${formatLanternLastSeen(historicalCardSource.last_seen)}`
      : null
    : !isKafkaLantern &&
        kafkaLookupSettled &&
        !hasNewerSelmosTelemetry &&
        rawTelemetryTimestamp &&
        Number.isFinite(rawTelemetryTime)
      ? `Recorded ${formatLanternLastSeen(rawTelemetryTimestamp)}${Number.isFinite(selectedNodeTime) && selectedNodeTime > rawTelemetryTime ? ' — older than the reading shown above' : ''}`
      : null;
  const readingGatewayId = isKafkaLantern
    ? kafkaGatewayId
    : historicalReading?.row.gateway_id || null;
  const rawTelemetrySourceLabel = isKafkaReading
    ? `Kafka gateway heartbeat${readingGatewayId ? ` · ${readingGatewayId}` : ''} · documented 22 fields`
    : historyContext
      ? historicalReading
        ? 'SELMOS heartbeat · documented 22 fields'
        : 'documented 22 fields'
      : isSelmosNode
        ? {
            raw_status_history: 'Live SELMOS status-history · documented 22 fields',
            live_status_fallback: 'Live SELMOS node-status fallback · documented schema',
            stored_raw_fallback: 'Stored SELMOS fallback · documented schema',
            stored_selmos_snapshot: 'Stored SELMOS snapshot · documented schema',
            stored_bulk_snapshot: 'Background-synced SELMOS telemetry · documented 22 fields',
          }[selmosTelemetrySource] || 'SELMOS telemetry · documented 22 fields'
        : 'Native latest heartbeat';
  const isSelmosFallback =
    isSelmosNode &&
    !isKafkaLantern &&
    ['live_status_fallback', 'stored_raw_fallback', 'stored_selmos_snapshot'].includes(
      selmosTelemetrySource,
    );
  const timetableStages = profile
    ? TIMETABLE_KEYS.map(({ key, label, aliases }) => {
        const stage = getProfileStage(profile, key, aliases);
        const enabled = isProfileStageEnabled(key, stage);
        const time = stage ? formatProfileStageTime(stage) : '--';
        const dim = stage ? formatProfileStageBrightness(stage, profile, key, label) : '--';
        const minutes = parseTimeMinutes(time);
        const value = parsePercentValue(dim);
        return { key, label, enabled, time, dim, minutes, value };
      })
    : [];
  /*
   * The heartbeat chart shades the scheduled ON period using the same profile
   * the Active Timetable draws, so the two panels can never disagree about
   * when this lantern was meant to be lit. A stage that is present but
   * disabled is treated as no schedule rather than as midnight.
   */
  const getScheduledStageMinutes = (stageKey) => {
    const stage = timetableStages.find((entry) => entry.key === stageKey);
    return stage && stage.enabled && Number.isFinite(stage.minutes) ? stage.minutes : null;
  };
  const scheduledOnMinutes = getScheduledStageMinutes('t_on');
  const scheduledOffMinutes = getScheduledStageMinutes('t_off');

  /*
   * The right-hand column's tabs. The first one is whatever this column showed
   * before it had tabs -- the Active Timetable live, the 24-hour timeline on
   * the Historical page -- and stays mounted when another tab is on top, so it
   * keeps holding the column's height: switching tabs never resizes the
   * drawer or moves the Lantern Details card.
   */
  const detailTabs = [
    {
      id: DETAIL_TAB_PRIMARY,
      label: historyContext
        ? isNarrowDrawer
          ? 'Timeline'
          : 'Status Timeline'
        : isNarrowDrawer
          ? 'Timetable'
          : 'Active Timetable',
    },
    { id: DETAIL_TAB_HISTORY, label: 'History' },
    { id: DETAIL_TAB_TELEMETRY, label: 'Telemetry' },
  ];
  const detailTabDomId = (tabId) => `${detailTabIdPrefix}-tab-${tabId}`;
  const detailPanelDomId = (tabId) => `${detailTabIdPrefix}-panel-${tabId}`;
  const fieldReportButtonId = `${detailTabIdPrefix}-field-report-button`;
  const cardDetailsId = `${detailTabIdPrefix}-card-details`;
  // Out of service on a field report -- Project / Construction, Accident pole,
  // Decommissioned; Newly Installed is no report -- the report is all that
  // is relevant: the column opens on it and the timetable, history and
  // telemetry tabs are not offered (user, 21 Oct).
  const fieldReportOnly = !historyContext && stateInfo.isOutOfService === true;
  const activeTab = fieldReportOnly ? DETAIL_TAB_FIELD_REPORT : activeDetailTab;
  const isPrimaryTabActive = activeTab === DETAIL_TAB_PRIMARY;
  const isFieldReportOpen = activeTab === DETAIL_TAB_FIELD_REPORT && !historyContext;
  // With the field report open no tab is selected; the first one keeps the
  // tab row reachable from the keyboard.
  const tabStopId = detailTabs.some((tab) => tab.id === activeDetailTab)
    ? activeDetailTab
    : DETAIL_TAB_PRIMARY;
  const onDetailTabKeyDown = (event) => {
    const index = detailTabs.findIndex((tab) => tab.id === activeDetailTab);
    const nextIndex = {
      ArrowRight: (index + 1) % detailTabs.length,
      ArrowLeft: (index - 1 + detailTabs.length) % detailTabs.length,
      Home: 0,
      End: detailTabs.length - 1,
    }[event.key];
    if (nextIndex === undefined) return;
    event.preventDefault();
    const nextTab = detailTabs[nextIndex];
    setActiveDetailTab(nextTab.id);
    document.getElementById(detailTabDomId(nextTab.id))?.focus();
  };
  // Built only while its tab is open: it is the one view that walks every field.
  const telemetryTable =
    activeTab === DETAIL_TAB_TELEMETRY
      ? buildTelemetryTableRows(rawTelemetryEntries, {
          powerFactorSource: rawTelemetry?.power_factor_source ?? rawTelemetry?.pf_source ?? null,
          voltageSensorFailed: hasActiveOrPendingFault && resolvedRuleId === 'R05',
          formatTimestamp: (value) => {
            const timestampMs = parseHistoryTimestamp(value);
            return Number.isFinite(timestampMs) ? formatLanternLastSeen(timestampMs) : null;
          },
        })
      : null;
  const heartbeatHistoryNightLabel = formatNightWindowLabel(heartbeatHistoryDate, {
    compact: true,
  });
  const heartbeatHistorySubtitle = [
    isKafkaLantern
      ? 'Voltage and power from each Kafka gateway heartbeat'
      : 'Voltage and power from each heartbeat',
    heartbeatHistoryNightLabel || '18:00 to 18:00 next day',
    // The two days already loaded stand in until the 30 days arrive.
    heartbeatHistoryQuery.isPlaceholderData ? 'loading older days…' : null,
    heartbeatHistoryQuery.data?.truncated && !heartbeatHistoryQuery.isPlaceholderData
      ? 'older not shown'
      : null,
  ]
    .filter(Boolean)
    .join(' · ');
  // In the wide layout the close button sits at the end of the tab row. In
  // the single-column layout the tabs are below the fold of the card, so it
  // stays pinned to the drawer's top-right corner.
  const renderCloseButton = (positionClass) => (
    <button
      type="button"
      onClick={onClose}
      className={`${positionClass} grid h-8 w-8 shrink-0 place-items-center rounded-full border border-slate-200/60 bg-white/85 text-slate-600 shadow-lg shadow-slate-950/10 transition-all hover:bg-slate-100 active:scale-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400 focus-visible:ring-offset-2 focus-visible:ring-offset-slate-950 dark:border-slate-700/70 dark:bg-slate-900/90 dark:text-slate-300 dark:hover:bg-slate-800`}
      aria-label="Close lantern details"
    >
      <X className="h-4 w-4" />
    </button>
  );

  return (
    <section
      ref={drawerRef}
      className={`pointer-events-auto absolute z-30 mx-auto flex w-auto max-w-[1480px] flex-col ${drawerHeightClass} overflow-hidden rounded-2xl border border-cyan-400/25 bg-white/[0.98] text-slate-900 shadow-[0_24px_80px_-24px_rgba(8,145,178,0.45)] backdrop-blur-xl transition-[transform,opacity,left,right,bottom,height,max-height] duration-300 ease-out dark:border-cyan-400/25 dark:bg-slate-950/[0.98] dark:text-white ${mapPanelInsetClass(leftPanelOpen, rightPanelOpen)}
        ${isOpen ? 'translate-y-0 opacity-100' : 'translate-y-[120%] opacity-0 pointer-events-none'}`}
      style={{ bottom: bottomOffset }}
      role="dialog"
      aria-label="Selected lantern details"
    >
      {isOpen && (
        <>
          <div
            className="absolute left-8 right-8 top-0 z-20 flex h-3 items-start justify-center pt-1"
            aria-hidden="true"
          >
            <span className="h-1 w-16 rounded-full bg-cyan-400/45 shadow-sm shadow-cyan-950/20 dark:bg-cyan-300/45" />
          </div>
          {isCompactDrawer && renderCloseButton('absolute right-3 top-3 z-10')}

          {/* min-h-0 lets this shrink to the drawer's max height and scroll;
              as a plain block it grew past the cap and the bottom was clipped. */}
          <div
            className={`min-h-0 overflow-y-auto custom-scrollbar p-2.5 sm:p-3 ${isCompactDrawer ? 'pr-11 sm:pr-12' : ''}`}
          >
            <DrawerErrorBoundary
              resetKey={selectedNode?.eui64 || selectedNode?.node_id || selectedNode?.id}
            >
              <div className="h-full min-w-0">
                <div
                  className={`grid ${isCompactDrawer ? '' : 'h-full'} min-w-0 gap-2.5 ${primaryGridClass}`}
                >
                  {/* The Lantern Details card (user spec 2026-10-19): four
                      headline facts and the incident. Everything else is
                      behind the "Lantern Details" chevron; the electrical
                      readings are on the Telemetry tab. */}
                  <div className="relative flex min-w-0 flex-col overflow-hidden rounded-xl border border-cyan-400/25 bg-[linear-gradient(135deg,rgba(8,145,178,0.13),rgba(255,255,255,0.82))] p-2.5 shadow-sm shadow-cyan-950/10 dark:border-cyan-400/20 dark:bg-[linear-gradient(135deg,rgba(8,145,178,0.16),rgba(2,6,23,0.72))]">
                    <div className="flex min-w-0 items-center justify-between gap-2">
                      <button
                        type="button"
                        onClick={toggleCardDetails}
                        aria-expanded={cardDetailsOpen}
                        aria-controls={cardDetailsId}
                        title={
                          cardDetailsOpen
                            ? 'Hide the other details'
                            : 'Show the other details: connection, group, node, rule state'
                        }
                        className="group flex min-w-0 items-center gap-2 rounded-md py-0.5 pr-1 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-400/70"
                      >
                        <span
                          className={`h-2.5 w-2.5 shrink-0 rounded-full ${stateInfo.isOutOfService ? 'bg-slate-500' : getStateDotClass(badgeState)}`}
                        />
                        <span className="truncate text-[10px] sm:text-[11px] font-black uppercase tracking-[0.14em] text-cyan-700 group-hover:text-cyan-900 dark:text-cyan-300 dark:group-hover:text-cyan-100">
                          {historyContext?.label || 'Lantern Details'}
                        </span>
                        <ChevronRight
                          className={`h-3.5 w-3.5 shrink-0 text-cyan-700 transition-transform dark:text-cyan-300 ${cardDetailsOpen ? 'rotate-90' : ''}`}
                          aria-hidden="true"
                        />
                      </button>
                      {/* Opens the field report in the right-hand column; a
                          second press goes back to the timetable. */}
                      {!historyContext && (
                        <button
                          type="button"
                          id={fieldReportButtonId}
                          onClick={() => {
                            if (!fieldReportOnly)
                              setActiveDetailTab(
                                isFieldReportOpen ? DETAIL_TAB_PRIMARY : DETAIL_TAB_FIELD_REPORT,
                              );
                          }}
                          aria-pressed={isFieldReportOpen}
                          aria-controls={detailPanelDomId(DETAIL_TAB_FIELD_REPORT)}
                          title={
                            lifecycleReviewDue
                              ? 'The period of this out-of-service report has ended. Open the report to extend it or decommission the lantern.'
                              : openFieldReport
                                ? 'This lantern is out of service on a field report. Open the report.'
                                : 'Problems the field team found on site'
                          }
                          className={`inline-flex shrink-0 items-center gap-1.5 rounded-lg border px-2 py-1 text-[10px] font-black uppercase tracking-[0.08em] transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-400/70 active:scale-[0.98] ${
                            isFieldReportOpen
                              ? 'border-sky-500 bg-sky-600 text-white shadow-[0_0_16px_-4px_rgba(56,189,248,0.85)] dark:border-sky-300/70 dark:bg-sky-500 dark:text-slate-950'
                              : lifecycleReviewDue
                                ? 'border-amber-400/50 bg-amber-500/15 text-amber-700 hover:bg-amber-500/25 dark:text-amber-300'
                                : 'border-slate-200/80 bg-white/70 text-slate-600 hover:bg-slate-100 hover:text-slate-900 dark:border-slate-700/70 dark:bg-slate-900/70 dark:text-slate-300 dark:hover:bg-slate-800 dark:hover:text-white'
                          }`}
                        >
                          <ClipboardList className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                          {isNarrowDrawer ? 'Report' : 'Field Report'}
                          {(lifecycleReviewDue || openFieldReport) && (
                            <span
                              className={`rounded px-1 py-px text-[8.5px] ${lifecycleReviewDue ? 'bg-amber-500/25' : 'bg-slate-500/20'}`}
                            >
                              {lifecycleReviewDue ? 'Review due' : 'Open'}
                            </span>
                          )}
                        </button>
                      )}
                    </div>

                    <div className="mt-1 flex min-w-0 flex-wrap items-center gap-x-2 gap-y-0.5">
                      <div className="min-w-0 text-xl sm:text-2xl font-black leading-tight text-slate-950 [overflow-wrap:anywhere] dark:text-white">
                        {dossierTitle}
                      </div>
                      {assetTag && (
                        <span
                          title={assetTag.title}
                          className={`text-base sm:text-lg font-black leading-tight ${assetTag.className}`}
                        >
                          {assetTag.label}
                        </span>
                      )}
                    </div>
                    <div className="mt-0.5 text-[10px] sm:text-[11px] font-extrabold uppercase tracking-wide text-slate-500 [overflow-wrap:anywhere] dark:text-slate-400">
                      {cardAreaLabel && cardAreaLabel !== groupName && (
                        <>
                          {cardAreaLabel}
                          <span
                            className="mx-1.5 text-slate-400/70 dark:text-slate-600"
                            aria-hidden="true"
                          >
                            |
                          </span>
                        </>
                      )}
                      {groupName === 'Unassigned group' ? 'No group' : `Group ${groupName}`}
                    </div>

                    <div className="mt-2 grid min-w-0 grid-cols-2 gap-1.5">
                      <CardFact
                        label="Operating State"
                        icon={OperatingIcon}
                        iconClass={operatingToneClass}
                        value={cardOperatingLabel}
                        valueClass={operatingToneClass}
                        title={
                          historyContext
                            ? 'Whether it was lit in the reviewed hour.'
                            : 'Whether it is lit, as the map draws it. A fault is reported under Device Health and Incident.'
                        }
                      >
                        {operatingQualifiers.length > 0 && (
                          <div className="mt-0.5 flex flex-wrap gap-1">
                            {operatingQualifiers.map((qualifier) => (
                              <span
                                key={qualifier.key}
                                title={qualifier.title}
                                className="rounded border border-slate-400/40 bg-slate-500/15 px-1 py-px text-[8.5px] font-black uppercase tracking-[0.06em] text-slate-600 dark:text-slate-300"
                              >
                                {qualifier.label}
                              </span>
                            ))}
                          </div>
                        )}
                      </CardFact>
                      <CardFact
                        label={historyContext ? 'Last Heartbeat' : 'Last Update'}
                        labelExtra={
                          connectivityLabel === 'OFFLINE' && (
                            <span className="ml-auto shrink-0 text-[9px] font-black uppercase tracking-[0.08em] text-rose-600 dark:text-rose-400">
                              Offline
                            </span>
                          )
                        }
                        icon={Clock3}
                        value={lastSeenDisplay}
                        compact
                        title="When the newest heartbeat from this lantern was received."
                      />
                      <CardFact
                        label="Device Health"
                        icon={HealthIcon}
                        iconClass={HEALTH_TONE_CLASS[cardSummary.health]}
                        value={cardSummary.health}
                        valueClass={HEALTH_TONE_CLASS[cardSummary.health]}
                        title={healthTitle}
                      />
                      <CardFact
                        label="Severity"
                        icon={SeverityIcon}
                        iconClass={SEVERITY_TONE_CLASS[cardSummary.severity] || 'text-slate-400'}
                        value={cardSummary.severity || '—'}
                        valueClass={
                          SEVERITY_TONE_CLASS[cardSummary.severity] ||
                          'text-slate-500 dark:text-slate-400'
                        }
                        title="The highest of its open incidents. Critical: the lantern is out of service or its supply is lost. Warning: it still lights."
                      />
                    </div>

                    <div
                      className="mt-1.5 min-w-0 rounded-lg border border-cyan-400/20 bg-white/55 px-2 py-1.5 dark:border-cyan-400/15 dark:bg-slate-950/35"
                      title={
                        (fieldReportIncident
                          ? fieldReportIncident.headline
                          : cardSummary.primary?.title) || undefined
                      }
                    >
                      <div className="flex min-w-0 items-center justify-between gap-2">
                        <div className="text-[9px] font-black uppercase tracking-[0.1em] text-cyan-700 dark:text-cyan-300">
                          Incident
                        </div>
                        {incidentMore.length > 0 && (
                          <button
                            type="button"
                            onClick={() => {
                              if (!cardDetailsOpen) toggleCardDetails();
                            }}
                            title={incidentMoreTitle}
                            className="shrink-0 rounded border border-slate-400/40 bg-slate-500/15 px-1.5 py-px text-[9px] font-black uppercase tracking-[0.06em] text-slate-600 transition hover:bg-slate-500/25 dark:text-slate-300"
                          >
                            +{incidentMore.length} more
                          </button>
                        )}
                      </div>
                      <div
                        className={`mt-0.5 text-xs sm:text-[13px] font-black leading-snug [overflow-wrap:anywhere] ${
                          fieldReportIncident
                            ? 'text-slate-950 dark:text-white'
                            : cardSummary.primary
                              ? SEVERITY_TONE_CLASS[cardSummary.primary.severity] ||
                                'text-slate-950 dark:text-white'
                              : cardSummary.pending
                                ? 'text-amber-600 dark:text-amber-300'
                                : 'text-slate-500 dark:text-slate-400'
                        }`}
                      >
                        {incidentHeadline}
                      </div>
                      {incidentDetail && (
                        <div className="mt-0.5 text-[11px] font-semibold leading-snug text-slate-600 [overflow-wrap:anywhere] dark:text-slate-300">
                          {incidentDetail}
                        </div>
                      )}
                      {!fieldReportIncident && cardSummary.primary && activeSinceDisplay && (
                        // "Ongoing since", never "since" alone or "last
                        // confirmed": both were read as the latest contact,
                        // when this is when the fault FIRST started.
                        <div className="mt-0.5 text-[10px] font-semibold leading-tight text-slate-500 dark:text-slate-400">
                          Ongoing since {activeSinceDisplay}
                        </div>
                      )}
                    </div>

                    {historyContext?.windowLabel && (
                      <div className="mt-1.5 flex min-w-0 items-center justify-between gap-2 rounded-lg border border-violet-400/25 bg-violet-400/10 px-2 py-1">
                        <div className="shrink-0 text-[9px] font-black uppercase tracking-[0.1em] text-violet-700 dark:text-violet-300">
                          Reviewed Hour
                        </div>
                        <div className="min-w-0 text-right text-xs font-black text-slate-950 [overflow-wrap:anywhere] dark:text-white">
                          {historyContext.windowLabel}
                        </div>
                      </div>
                    )}

                    <div
                      id={cardDetailsId}
                      hidden={!cardDetailsOpen}
                      className="mt-1.5 min-w-0 space-y-1"
                    >
                      {(connectivityLabel || isKafkaLantern) && (
                        <div className="flex min-w-0 flex-wrap items-center gap-1.5">
                          {connectivityLabel && (
                            <span
                              title={
                                isNodeOnline
                                  ? 'Reporting within the last hour'
                                  : 'No heartbeat in the last hour. The lantern keeps its last known state; only this node/data status is offline.'
                              }
                              className={`rounded border px-1.5 py-0.5 text-[9px] font-black uppercase tracking-[0.08em] ${connectivityClass}`}
                            >
                              {connectivityLabel}
                            </span>
                          )}
                          {isKafkaLantern && (
                            <span
                              title={`Received from this lantern's gateway heartbeat on Kafka${kafkaGatewayId ? ` (${kafkaGatewayId})` : ''}, not from SELMOS`}
                              className="inline-flex items-center gap-1 rounded border border-emerald-400/40 bg-emerald-500/15 px-1.5 py-0.5 text-[9px] font-black uppercase tracking-[0.08em] text-emerald-700 dark:text-emerald-200"
                            >
                              <RadioTower className="h-2.5 w-2.5" aria-hidden="true" />
                              Kafka{kafkaGatewayId ? ` · ${kafkaGatewayId}` : ''}
                            </span>
                          )}
                        </div>
                      )}
                      {cardSummary.incidents.length > (fieldReportIncident ? 0 : 1) && (
                        <ul className="min-w-0 space-y-0.5 rounded-lg border border-cyan-400/20 bg-white/55 px-2 py-1 dark:border-cyan-400/15 dark:bg-slate-950/35">
                          {cardSummary.incidents.map((entry) => (
                            <li
                              key={entry.key}
                              title={entry.title || undefined}
                              className="flex min-w-0 items-start justify-between gap-2 text-[10px] font-semibold leading-snug text-slate-700 dark:text-slate-200"
                            >
                              <span className="min-w-0 [overflow-wrap:anywhere]">{entry.text}</span>
                              <span
                                className={`shrink-0 font-black uppercase ${SEVERITY_TONE_CLASS[entry.severity] || ''}`}
                              >
                                {entry.severity}
                              </span>
                            </li>
                          ))}
                        </ul>
                      )}
                      {/* How the stored operating state was reached
                          (lanternStateService): a heartbeat, or the lantern's
                          own lit cycle starting or ending -- inferred until a
                          heartbeat confirms it. */}
                      {!historyContext && operatingNote && (
                        <div
                          className={`rounded-lg border px-2 py-1 text-[10px] font-semibold leading-snug ${
                            operatingNote.inferred
                              ? 'border-amber-400/30 bg-amber-400/10 text-amber-800 dark:text-amber-200'
                              : 'border-slate-300/50 bg-slate-100/60 text-slate-600 dark:border-white/10 dark:bg-white/[0.04] dark:text-slate-300'
                          }`}
                        >
                          {operatingNote.text}
                        </div>
                      )}
                      {/* Newly Installed (within the highlight period set in
                          Settings): when, where the date comes from, and when
                          the highlight ends. */}
                      {isNewlyInstalledNode && (
                        <div className="rounded-lg border border-emerald-400/40 bg-emerald-500/10 px-2 py-1 text-[10px] font-semibold leading-snug text-emerald-700 dark:text-emerald-200">
                          Newly installed · {formatLanternLastSeen(effectiveNode.installed_at)} ·{' '}
                          {effectiveNode.installed_source === 'asset_register'
                            ? 'recorded in the asset register'
                            : effectiveNode.installed_source === 'replaced'
                              ? 'replaced on site'
                              : 'first heard on the network'}
                          {highlightEndsLabel && ` · highlight ends ${highlightEndsLabel}`}
                        </div>
                      )}
                      {!historyContext && faultFreshnessNote && (
                        <div
                          className={`rounded-lg border px-2 py-1 text-[10px] font-semibold leading-snug ${
                            faultFreshnessNote.stale
                              ? 'border-rose-400/25 bg-rose-400/5 text-rose-700/80 dark:text-rose-200/80'
                              : 'border-rose-400/40 bg-rose-500/10 text-rose-700 dark:text-rose-200'
                          }`}
                        >
                          {faultFreshnessNote.text}
                        </div>
                      )}
                      {/* 19:00 carry-over (s5-api powerUpCarryOverService): the
                          state comes from last night, not from the dark reading
                          (an E1, H1 or H2 before the node's own switch-on),
                          until tonight's first reading. */}
                      {!historyContext &&
                        !operatingNote &&
                        effectiveNode.power_up_carry &&
                        ['ON', 'DIM'].includes(stateInfo?.state) && (
                          <div className="rounded-lg border border-amber-400/30 bg-amber-400/10 px-2 py-1 text-[10px] font-semibold leading-snug text-amber-800 dark:text-amber-200">
                            Shown {stateInfo.state} from last night: its last report before
                            switch-on ({formatLanternLastSeen(effectiveNode.power_up_carry)}) showed
                            the node working with mains OK. Tonight&apos;s first reading has not
                            arrived yet.
                          </div>
                        )}
                      {/* Evening switch-on hold (isBeforeEveningSwitchOn): the
                          reading shows the lamp lit, but nothing is shown ON
                          before 19:00. */}
                      {!historyContext && !operatingNote && stateInfo?.isSwitchOnHold && (
                        <div className="rounded-lg border border-sky-400/30 bg-sky-400/10 px-2 py-1 text-[10px] font-semibold leading-snug text-sky-800 dark:text-sky-200">
                          The lamp is already drawing power, but lanterns are shown ON only from
                          19:00, when they are scheduled to switch on.
                        </div>
                      )}
                      <div className="grid min-w-0 grid-cols-2 gap-x-2.5 gap-y-1.5 pt-0.5">
                        <div className="min-w-0">
                          <div className="text-[9px] font-black uppercase tracking-[0.08em] text-cyan-700 dark:text-cyan-300">
                            Group
                          </div>
                          <div className="mt-0.5 text-xs sm:text-[13px] font-black leading-tight text-slate-950 [overflow-wrap:anywhere] dark:text-white">
                            {groupName}
                          </div>
                        </div>
                        <div className="min-w-0">
                          <div className="text-[9px] font-black uppercase tracking-[0.08em] text-cyan-700 dark:text-cyan-300">
                            Node
                          </div>
                          <div className="mt-0.5 text-xs sm:text-[13px] font-black leading-tight text-slate-950 [overflow-wrap:anywhere] dark:text-white">
                            {nodeIdentifier}
                          </div>
                        </div>
                        <div className="min-w-0">
                          <div className="text-[9px] font-black uppercase tracking-[0.08em] text-cyan-700 dark:text-cyan-300">
                            {slot3Label}
                          </div>
                          <div
                            className={`mt-0.5 text-xs sm:text-[13px] font-black leading-tight ${slot3Class}`}
                          >
                            {slot3Value}
                          </div>
                        </div>
                        <div className="min-w-0">
                          <div className="text-[9px] font-black uppercase tracking-[0.08em] text-cyan-700 dark:text-cyan-300">
                            {slot4Label}
                          </div>
                          <div
                            className={`mt-0.5 text-xs sm:text-[13px] font-black leading-tight ${slot4Class}`}
                          >
                            {slot4Value}
                          </div>
                        </div>
                      </div>
                    </div>
                    {selectedNodeProfileError && (
                      <div className="mt-1 rounded-md border border-amber-400/40 bg-amber-400/10 px-2 py-1 text-xs font-bold text-amber-600 dark:text-amber-300">
                        {selectedNodeProfileError}
                      </div>
                    )}
                  </div>

                  {/* The right-hand column: three views behind tabs. Picking a
                      tab changes only this column; the Lantern Details card
                      beside it stays exactly as it is.

                      On the Historical page the first view answers a different
                      question. The Active Timetable is about what this lantern
                      is SCHEDULED to do, which is a statement about now; a
                      review of a past night is about what it actually did,
                      hour by hour, and that is the timeline. */}
                  <div
                    className={`flex min-h-0 min-w-0 flex-col rounded-xl border p-2.5 shadow-sm ${
                      historyContext
                        ? 'border-cyan-400/25 bg-cyan-50/25 shadow-cyan-950/5 dark:border-cyan-400/20 dark:bg-slate-900/45'
                        : 'border-amber-400/25 bg-amber-50/35 shadow-amber-950/5 dark:border-amber-400/20 dark:bg-slate-900/45'
                    }`}
                  >
                    {fieldReportOnly ? (
                      <div className="mb-2 flex min-w-0 items-start gap-2">
                        <div className="min-w-0 flex-1">
                          <DetailPanelHeader
                            title="Field Report"
                            subtitle="Problems the field team found on site"
                          />
                        </div>
                        {!isCompactDrawer && renderCloseButton('relative')}
                      </div>
                    ) : (
                      <div className="mb-2 flex min-w-0 items-center gap-2">
                        <div
                          role="tablist"
                          aria-label="Lantern detail views"
                          className="grid min-w-0 flex-1 grid-cols-[minmax(0,1.35fr)_minmax(0,1fr)_minmax(0,1fr)] gap-1"
                        >
                          {detailTabs.map((tab) => {
                            const selected = activeDetailTab === tab.id;
                            return (
                              <button
                                key={tab.id}
                                type="button"
                                role="tab"
                                id={detailTabDomId(tab.id)}
                                aria-selected={selected}
                                aria-controls={detailPanelDomId(tab.id)}
                                tabIndex={tab.id === tabStopId ? 0 : -1}
                                onClick={() => setActiveDetailTab(tab.id)}
                                onKeyDown={onDetailTabKeyDown}
                                className={`min-w-0 truncate rounded-lg border px-2 py-1.5 text-[10px] sm:text-[11px] font-black uppercase tracking-[0.08em] transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-400/70 active:scale-[0.98] ${
                                  selected
                                    ? 'border-sky-500 bg-sky-600 text-white shadow-[0_0_16px_-4px_rgba(56,189,248,0.85)] dark:border-sky-300/70 dark:bg-sky-500 dark:text-slate-950'
                                    : 'cursor-pointer border-slate-200/80 bg-white/70 text-slate-600 hover:bg-slate-100 hover:text-slate-900 dark:border-slate-700/70 dark:bg-slate-900/70 dark:text-slate-300 dark:hover:bg-slate-800 dark:hover:text-white'
                                }`}
                              >
                                {tab.label}
                              </button>
                            );
                          })}
                        </div>
                        {!isCompactDrawer && renderCloseButton('relative')}
                      </div>
                    )}

                    {/* The first view stays mounted underneath the other two
                        so the column keeps its height; they are laid over it.
                        min-h keeps History and Telemetry usable when the first
                        view is only a one-line "no profile" note. */}
                    <div className="relative flex min-h-[200px] min-w-0 flex-1 flex-col">
                      <div
                        id={detailPanelDomId(DETAIL_TAB_PRIMARY)}
                        role="tabpanel"
                        aria-labelledby={detailTabDomId(DETAIL_TAB_PRIMARY)}
                        aria-hidden={!isPrimaryTabActive}
                        className={`flex min-h-0 min-w-0 flex-1 flex-col ${isPrimaryTabActive ? '' : 'invisible'}`}
                      >
                        <DrawerErrorBoundary
                          resetKey={`${selectedNodeKey}:${activeDetailTab}`}
                          message="Unable to show this view for this lantern."
                        >
                          {historyContext ? (
                            <HistoricalStatusTimeline
                              rows={heartbeatHistoryRows}
                              ruleIntervals={ruleTimelineIntervals}
                              ruleIntervalsLoading={
                                ruleTimelineQuery.isLoading || ruleTimelineQuery.isFetching
                              }
                              windowStartMs={historicalWindow?.startMs}
                              windowEndMs={historicalWindow?.endMs}
                              cursorMs={historyContext.cursorMs}
                              isLoading={heartbeatHistoryQuery.isLoading}
                              error={
                                heartbeatHistoryQuery.isError
                                  ? heartbeatHistoryQuery.error?.message ||
                                    'Heartbeat history is unavailable.'
                                  : null
                              }
                              truncated={Boolean(heartbeatHistoryQuery.data?.truncated)}
                              /* Its pinned heartbeat card is portalled outside
                                 this column, so hiding the column alone would
                                 leave it floating over the other tabs. */
                              interactive={isPrimaryTabActive}
                            />
                          ) : (
                            <div className="flex min-h-0 min-w-0 flex-1 flex-col">
                              <DetailPanelHeader
                                title="Active Timetable"
                                subtitle="Scheduled profile versus actual execution"
                              >
                                {profile && (
                                  <>
                                    <span className="rounded-md border border-violet-400/40 bg-violet-500/15 px-2 py-0.5 text-[10px] font-black uppercase tracking-[0.08em] text-violet-700 dark:text-violet-200">
                                      Profile P{profileId}
                                    </span>
                                    <span className="rounded-md border border-slate-300/70 bg-white/60 px-2 py-0.5 text-[10px] font-black uppercase tracking-[0.08em] text-slate-500 dark:border-slate-700/70 dark:bg-slate-900/60 dark:text-slate-400">
                                      Expected{' '}
                                      <span className="text-slate-950 dark:text-white">
                                        {expectedNow}
                                      </span>
                                    </span>
                                    <GlowingBadge
                                      status="ACTIVE"
                                      pulse={false}
                                      className="text-[10px] px-2 py-0.5"
                                    >
                                      Group active
                                    </GlowingBadge>
                                  </>
                                )}
                              </DetailPanelHeader>
                              {profile ? (
                                <TimetableChart
                                  stages={timetableStages}
                                  actualHistory={liveSnapshotRows}
                                  actualNode={
                                    isSelmosNode && !isKafkaLantern && selmosRawTelemetry
                                      ? selmosRawTelemetry
                                      : selectedNode
                                  }
                                  actualAt={lastSeenRaw}
                                  actualSeriesLabel={
                                    isSelmosNode && !isKafkaLantern
                                      ? 'Commanded dim'
                                      : 'Reported dim'
                                  }
                                  dutyHistoryRows={heartbeatHistoryRows}
                                  isNarrow={isNarrowDrawer}
                                />
                              ) : (
                                <div className="grid flex-1 place-items-center rounded-md border border-slate-200/70 bg-slate-50/50 px-2.5 py-5 text-center text-xs font-bold text-slate-500 dark:border-slate-800 dark:bg-slate-950/35 dark:text-slate-400">
                                  No timetable profile available.
                                </div>
                              )}
                            </div>
                          )}
                        </DrawerErrorBoundary>
                      </div>

                      {activeTab === DETAIL_TAB_HISTORY && (
                        <div
                          id={detailPanelDomId(DETAIL_TAB_HISTORY)}
                          role="tabpanel"
                          aria-labelledby={detailTabDomId(DETAIL_TAB_HISTORY)}
                          className="absolute inset-0 flex min-h-0 min-w-0 flex-col"
                        >
                          <DrawerErrorBoundary
                            resetKey={`${selectedNodeKey}:${activeDetailTab}`}
                            message="Unable to show the heartbeat history for this lantern."
                          >
                            <DetailPanelHeader
                              title="Heartbeat History"
                              subtitle={heartbeatHistorySubtitle}
                              subtitleTitle={
                                formatNightWindowLabel(heartbeatHistoryDate) ||
                                heartbeatHistorySubtitle
                              }
                            >
                              <label className="flex items-center gap-1 text-[9px] font-black uppercase tracking-[0.08em] text-cyan-700 dark:text-cyan-300">
                                <CalendarDays className="h-3.5 w-3.5" />
                                <span className="sr-only">Select the night window start date</span>
                                <input
                                  type="date"
                                  value={heartbeatHistoryDate}
                                  min={
                                    heartbeatHistoryDates[heartbeatHistoryDates.length - 1] ||
                                    undefined
                                  }
                                  max={heartbeatHistoryDates[0] || undefined}
                                  onChange={(event) => setHeartbeatHistoryDate(event.target.value)}
                                  className="rounded-md border border-cyan-400/35 bg-white/80 px-1.5 py-1 text-[10px] font-black normal-case tracking-normal text-slate-800 outline-none focus:ring-2 focus:ring-cyan-400/50 dark:bg-slate-950/70 dark:text-slate-100"
                                  aria-label="Select the night window start date"
                                  title="The chart runs 18:00 on this date to 18:00 the next day"
                                />
                              </label>
                            </DetailPanelHeader>
                            <div className="flex min-h-0 flex-1 flex-col">
                              {heartbeatHistoryQuery.isLoading && (
                                <div className="grid flex-1 place-items-center rounded-lg border border-cyan-400/20 bg-cyan-500/5 text-xs font-bold text-cyan-600 dark:text-cyan-300">
                                  Loading heartbeat history…
                                </div>
                              )}
                              {heartbeatHistoryQuery.isError && (
                                <div className="rounded-lg border border-rose-400/30 bg-rose-500/10 p-2 text-xs font-bold text-rose-700 dark:text-rose-200">
                                  {heartbeatHistoryQuery.error?.message ||
                                    'Heartbeat history is unavailable.'}
                                </div>
                              )}
                              {!heartbeatHistoryQuery.isLoading &&
                                !heartbeatHistoryQuery.isError &&
                                !heartbeatHistoryRows.length && (
                                  <div className="grid flex-1 place-items-center rounded-lg border border-slate-200/70 bg-slate-50/60 px-3 text-center text-xs font-bold text-slate-500 dark:border-slate-800 dark:bg-slate-950/40 dark:text-slate-400">
                                    {historyContext
                                      ? 'No stored heartbeats for this lantern in the reviewed window.'
                                      : 'No stored heartbeats for this lantern in the last 30 days.'}
                                  </div>
                                )}
                              {heartbeatHistoryRows.length > 0 && (
                                <ElectricalHistoryChart
                                  rows={electricalHistoryRows}
                                  selectedNight={heartbeatHistoryDate}
                                  scheduleOnMinutes={scheduledOnMinutes}
                                  scheduleOffMinutes={scheduledOffMinutes}
                                />
                              )}
                            </div>
                          </DrawerErrorBoundary>
                        </div>
                      )}

                      {isFieldReportOpen && (
                        <div
                          id={detailPanelDomId(DETAIL_TAB_FIELD_REPORT)}
                          role="region"
                          aria-labelledby={fieldReportButtonId}
                          className="absolute inset-0 flex min-h-0 min-w-0 flex-col"
                        >
                          <DrawerErrorBoundary
                            resetKey={`${selectedNodeKey}:${activeDetailTab}`}
                            message="Unable to show the field reports for this lantern."
                          >
                            {!fieldReportOnly && (
                              <DetailPanelHeader
                                title="Field Report"
                                subtitle="Problems the field team found on site"
                              />
                            )}
                            <FieldReportPanel
                              node={selectedNode}
                              reports={fieldReports}
                              isLoading={fieldReportsQuery.isLoading}
                              loadError={fieldReportsQuery.isError ? fieldReportsQuery.error : null}
                              canManage={canManageFieldReports}
                              onChanged={onFieldReportsChanged}
                            />
                          </DrawerErrorBoundary>
                        </div>
                      )}

                      {activeTab === DETAIL_TAB_TELEMETRY && (
                        <div
                          id={detailPanelDomId(DETAIL_TAB_TELEMETRY)}
                          role="tabpanel"
                          aria-labelledby={detailTabDomId(DETAIL_TAB_TELEMETRY)}
                          className="absolute inset-0 flex min-h-0 min-w-0 flex-col"
                        >
                          <DrawerErrorBoundary
                            resetKey={`${selectedNodeKey}:${activeDetailTab}`}
                            message="Unable to show the telemetry for this lantern."
                          >
                            <DetailPanelHeader
                              title="Latest Telemetry"
                              subtitle={`${historyContext ? 'Newest heartbeat by the end of the reviewed window' : 'Most recent values from this lantern'} · ${rawTelemetrySourceLabel}`}
                            >
                              {isKafkaReading && (
                                <span
                                  title={`Received from this lantern's gateway heartbeat on Kafka${readingGatewayId ? ` (${readingGatewayId})` : ''}, not from SELMOS`}
                                  className="inline-flex items-center gap-1 rounded-md border border-emerald-400/40 bg-emerald-500/15 px-2 py-0.5 text-[10px] font-black uppercase tracking-[0.08em] text-emerald-700 dark:text-emerald-200"
                                >
                                  <RadioTower className="h-3 w-3" aria-hidden="true" />
                                  Kafka heartbeat
                                </span>
                              )}
                              {rawTelemetryEntries.length > 0 && (
                                <span className="rounded-md border border-violet-400/40 bg-violet-500/15 px-2 py-0.5 text-[10px] font-black uppercase tracking-[0.08em] text-violet-700 dark:text-violet-200">
                                  {rawTelemetryEntries.length} field
                                  {rawTelemetryEntries.length === 1 ? '' : 's'}
                                </span>
                              )}
                            </DetailPanelHeader>
                            {/* The electrical readings the card used to carry
                                (user spec 2026-10-19: on this tab only), from
                                the same reading as the card's Last Update. */}
                            <div className="mb-1.5 min-w-0 rounded-lg border border-amber-400/20 bg-amber-50/45 px-2 py-1 dark:border-amber-400/20 dark:bg-slate-950/40">
                              <div className="flex items-center gap-1.5">
                                <Zap
                                  className="h-3 w-3 shrink-0 text-amber-600 dark:text-amber-300"
                                  aria-hidden="true"
                                />
                                <h3 className="text-[9px] font-black uppercase tracking-[0.1em] text-amber-700 dark:text-amber-300">
                                  Electrical
                                </h3>
                              </div>
                              <div className="mt-0.5 grid min-w-0 grid-cols-2 gap-x-2.5 gap-y-0.5 sm:grid-cols-4">
                                {electricalDetails.map(([label, value]) => (
                                  <div key={label} className="min-w-0">
                                    <div
                                      className="truncate text-[8.5px] font-black uppercase tracking-[0.06em] text-slate-500 dark:text-slate-400"
                                      title={label}
                                    >
                                      {label}
                                    </div>
                                    <div
                                      className="truncate text-xs sm:text-[13px] font-black leading-tight text-amber-600 dark:text-amber-300"
                                      title={String(value)}
                                    >
                                      {value}
                                    </div>
                                  </div>
                                ))}
                              </div>
                            </div>
                            {rawTelemetryStaleNote && (
                              <div
                                className="mb-1 truncate text-[10px] font-bold text-amber-600 dark:text-amber-300"
                                title={rawTelemetryStaleNote}
                              >
                                {rawTelemetryStaleNote}
                              </div>
                            )}
                            {rawTelemetryLoading && rawTelemetryEntries.length > 0 && (
                              <div className="mb-1 rounded-md border border-cyan-400/30 bg-cyan-500/10 px-2 py-1 text-[10px] font-bold text-cyan-700 dark:text-cyan-200">
                                Refreshing telemetry. The last record stays on screen until the
                                refresh finishes.
                              </div>
                            )}
                            {!rawTelemetryLoading &&
                              rawTelemetryError &&
                              !rawTelemetryEntries.length && (
                                <div className="mb-1 rounded-md border border-rose-400/30 bg-rose-500/10 px-2 py-1 text-[10px] font-bold text-rose-700 dark:text-rose-200">
                                  {rawTelemetryError}
                                </div>
                              )}
                            {!rawTelemetryLoading &&
                              rawTelemetryError &&
                              rawTelemetryEntries.length > 0 && (
                                <div className="mb-1 rounded-md border border-amber-400/30 bg-amber-500/10 px-2 py-1 text-[10px] font-bold text-amber-700 dark:text-amber-200">
                                  {isSelmosNode
                                    ? 'Live SELMOS raw telemetry is temporarily unavailable. Showing the latest stored lantern telemetry.'
                                    : 'The latest heartbeat could not be fetched. Showing the telemetry stored with this lantern.'}
                                </div>
                              )}
                            {!rawTelemetryLoading &&
                              !rawTelemetryError &&
                              isSelmosFallback &&
                              rawTelemetryEntries.length > 0 && (
                                <div className="mb-1 rounded-md border border-amber-400/30 bg-amber-500/10 px-2 py-1 text-[10px] font-bold text-amber-700 dark:text-amber-200">
                                  SELMOS status-history was unavailable for this refresh. Values
                                  supplied by the live or stored bulk fallback are shown; fields
                                  that endpoint does not provide are shown as —.
                                </div>
                              )}
                            {!rawTelemetryLoading &&
                              !rawTelemetryError &&
                              selmosTelemetryMeta.providerPlaceholder &&
                              rawTelemetryEntries.length > 0 && (
                                <div className="mb-1 rounded-md border border-rose-400/30 bg-rose-500/10 px-2 py-1 text-[10px] font-bold text-rose-700 dark:text-rose-200">
                                  SELMOS status-history returned ack_code FAKE for this node. Fields
                                  shown as — are empty in the provider response; they were not
                                  generated by this application.
                                </div>
                              )}
                            <div className="min-h-0 flex-1 overflow-auto custom-scrollbar rounded-lg border border-violet-400/25 bg-white/70 dark:bg-slate-950/45">
                              {rawTelemetryLoading && !rawTelemetryEntries.length && (
                                <div className="grid h-full min-h-[80px] place-items-center text-xs font-bold text-violet-600 dark:text-violet-300">
                                  Loading telemetry…
                                </div>
                              )}
                              {!rawTelemetryLoading && !rawTelemetryEntries.length && (
                                <div className="grid h-full min-h-[80px] place-items-center px-3 text-center text-xs font-bold text-slate-500 dark:text-slate-400">
                                  {historyContext
                                    ? 'No heartbeat from this lantern by the end of the reviewed window.'
                                    : 'No raw telemetry is available for this lantern.'}
                                </div>
                              )}
                              {telemetryTable && rawTelemetryEntries.length > 0 && (
                                <table className="w-full table-fixed border-collapse text-left">
                                  <colgroup>
                                    <col className="w-[36%]" />
                                    <col className="w-[28%]" />
                                    <col className="w-[12%]" />
                                    <col className="w-[24%]" />
                                  </colgroup>
                                  <thead>
                                    <tr className="text-[9px] font-black uppercase tracking-[0.08em] text-violet-700 dark:text-violet-300">
                                      {['Parameter', 'Value', 'Unit', 'Status'].map((heading) => (
                                        <th
                                          key={heading}
                                          scope="col"
                                          className={`sticky top-0 z-10 border-b border-violet-400/25 bg-violet-50 px-2 py-1.5 dark:bg-slate-900 ${heading === 'Value' ? 'text-right' : ''}`}
                                        >
                                          {heading}
                                        </th>
                                      ))}
                                    </tr>
                                  </thead>
                                  <tbody className="divide-y divide-slate-200/80 dark:divide-slate-800">
                                    {telemetryTable.readings.map((row) => (
                                      <TelemetryTableRow key={row.key} row={row} known />
                                    ))}
                                    {telemetryTable.others.length > 0 && (
                                      <tr>
                                        <th
                                          scope="rowgroup"
                                          colSpan={4}
                                          className="bg-slate-100/90 px-2 py-1 text-left text-[9px] font-black uppercase tracking-[0.08em] text-slate-500 dark:bg-slate-900/80 dark:text-slate-400"
                                        >
                                          Other fields ({telemetryTable.others.length})
                                        </th>
                                      </tr>
                                    )}
                                    {telemetryTable.others.map((row) => (
                                      <TelemetryTableRow key={row.key} row={row} known={false} />
                                    ))}
                                  </tbody>
                                </table>
                              )}
                            </div>
                          </DrawerErrorBoundary>
                        </div>
                      )}
                    </div>
                  </div>
                </div>
              </div>
            </DrawerErrorBoundary>
          </div>
        </>
      )}
    </section>
  );
}
