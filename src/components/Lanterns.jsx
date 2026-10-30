/* eslint-disable react/prop-types */
import { useEffect, useMemo, useState } from 'react';
import MapboxMap, { Layer, Source } from 'react-map-gl/mapbox';
import 'mapbox-gl/dist/mapbox-gl.css';
import {
  AlertTriangle,
  Check,
  Clock3,
  Compass,
  Download,
  Gauge,
  MapPin,
  RadioTower,
  RotateCcw,
  Search,
  X,
  Zap,
} from 'lucide-react';
import { asArray } from '../api/client';
import { getSelmosInventory } from '../api/inventory';
import useLanternManagementData from '../features/lanterns/hooks/useLanternManagementData';
import LoadingState from './common/LoadingState';
import EmptyState from './common/EmptyState';
import ErrorState from './common/ErrorState';
import StatusCard from './common/StatusCard';
import GlowingBadge from './common/GlowingBadge';
import {
  formatCurrent,
  formatPower,
  formatVoltage,
  shortenEui64,
  timeAgo,
} from '../utils/formatters';
import {
  deriveLanternStatus,
  formatStatusLabel,
  compareLanternPriority,
  getLanternClassification,
  getHeartbeatTimeMs,
  getHeartbeatTimestamp,
  getLampState,
  getStatusTone,
  isHeartbeatRecent,
} from '../utils/lanternStatus';
import {
  clearLanternBearing,
  getLanternCoordinates,
  getLanternOrientationKey,
  loadLanternBearings,
  normalizeLanternBearing,
  saveLanternBearing,
} from '../utils/lanternOrientation';
import { downloadSectionedXlsx } from '../utils/excelExport';
import InventoryDashboard from '../features/inventory/InventoryDashboard';
import {
  circlePolygonMeters,
  metersToLngLatByBearing,
  rectanglePolygonMeters,
} from '../features/map/geometry/index.js';

const MAPBOX_TOKEN =
  import.meta.env.VITE_MAPBOX_TOKEN ||
  'pk.eyJ1Ijoic3RzLWxvbyIsImEiOiJjbTk0ZmRvb2kweG5wMmlwbnJ4cm9rdTJ5In0.EUtW2De7-joI4A08nUsk3A';
const LANTERN_STATUS_PAGE_SIZE = 100;
const SELMOS_ASSET_PAGE_SIZE = 100;

const optionValue = (item) =>
  typeof item === 'string' || typeof item === 'number'
    ? String(item).trim()
    : String(
        item?.name ?? item?.value ?? item?.label ?? item?.parlimen ?? item?.status ?? '',
      ).trim();

const optionCount = (item) =>
  typeof item === 'object' && item !== null && item.count !== undefined ? Number(item.count) : null;

const getNodeKey = (row) =>
  row?.node_id || row?.eui64 || row?.device_eui64 || row?.lantern_id || row?.id;
const getGroupLabel = (row) =>
  row?.group_id || row?.group_name || row?.jalan_id || row?.jalan || row?.zone_name || '-';
const getParliamentLabel = (row) =>
  row?.parlimen ||
  row?.parliament ||
  row?.parliament_name ||
  row?.parliamentName ||
  row?.region ||
  row?.zone ||
  '-';
const normalizeFilterValue = (value) =>
  String(value || '')
    .trim()
    .toLowerCase();

const getIdentityKeys = (row = {}) =>
  [row.node_id, row.eui64, row.device_eui64, row.lantern_id, row.id]
    .filter(Boolean)
    .map((value) => String(value).trim().toLowerCase())
    .filter(Boolean);

const formatSelectLabel = (value) =>
  String(value || '')
    .trim()
    .replace(/_/g, ' ')
    .replace(/\b\w/g, (char) => char.toUpperCase());

const setIdentity = (map, row, value) => {
  getIdentityKeys(row).forEach((key) => map.set(key, value));
};

const getByIdentity = (map, row) => {
  for (const key of getIdentityKeys(row)) {
    if (map.has(key)) return map.get(key);
  }
  return null;
};

const numberOrNull = (value) => {
  const number = Number(value);
  return Number.isFinite(number) ? number : null;
};

const formatAvailability = (value) => {
  const number = Number(value);
  if (!Number.isFinite(number)) return '-';
  return `${number.toFixed(1)}%`;
};

const formatCsvNumber = (value, digits = 3) => {
  const number = Number(value);
  return Number.isFinite(number) ? number.toFixed(digits) : '';
};

const formatMalaysiaDateTime = (value) => {
  const timestamp = typeof value === 'number' ? value : Date.parse(value || '');
  if (!Number.isFinite(timestamp)) return '';
  return new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Kuala_Lumpur',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23',
  }).format(new Date(timestamp));
};

const getMalaysiaHour = (timestamp) => {
  if (!Number.isFinite(timestamp)) return null;
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Kuala_Lumpur',
    hour: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(new Date(timestamp));
  const hour = Number(parts.find((part) => part.type === 'hour')?.value);
  return Number.isFinite(hour) ? hour : null;
};

const getMorningCutoffStatus = (row) => {
  const timestamp = getHeartbeatTimeMs(row.heartbeat);
  const hour = getMalaysiaHour(timestamp);
  const evidence = { ...(row.heartbeat || {}), ...row };
  const ruleId = String(evidence.active_rule_id || evidence.rule_id || '')
    .trim()
    .toUpperCase();
  const faultCode = String(evidence.fault_code || evidence.lantern_fault_code || '')
    .trim()
    .toUpperCase();

  if (!Number.isFinite(timestamp)) return 'No heartbeat evidence';
  if (hour == null) return 'Heartbeat time unreadable';
  if (hour < 7) return 'Before 07:00 - no post-cutoff evidence';
  if (hour >= 12) return 'After 12:00 - outside switch-off audit window';
  if (row.operatorStatus === 'OFF') return 'OFF confirmed after 07:00';
  if (row.operatorStatus === 'POWER_CUT') return 'Power cut after 07:00';
  if (row.operatorStatus === 'FAULT') return 'Fault after 07:00';
  if (ruleId === 'R04' || ['DAY_BURNER', 'DAY_BURNING_OBSERVED'].includes(faultCode)) {
    return 'Backend-confirmed failed-to-turn-off';
  }
  return 'After 07:00 - no backend switch-off fault';
};

const getRecommendedAction = (row) => {
  const cutoffStatus = getMorningCutoffStatus(row);
  if (cutoffStatus === 'Backend-confirmed failed-to-turn-off')
    return 'Inspect schedule/control; backend confirmed R04 after cutoff';
  if (cutoffStatus === 'Before 07:00 - no post-cutoff evidence')
    return 'Poll heartbeat or check history after 07:00';
  if (row.operatorStatus === 'POWER_CUT') return 'Check mains supply before lamp status decision';
  if (row.operatorStatus === 'FAULT') return 'Inspect fault code and device diagnostics';
  if (!row.online) return 'Heartbeat stale; poll device or inspect connectivity';
  return 'No action required from latest heartbeat';
};

const statusSortRank = {
  'Backend-confirmed failed-to-turn-off': 0,
  'Before 07:00 - no post-cutoff evidence': 1,
  'Fault after 07:00': 2,
  'Power cut after 07:00': 3,
  'OFF confirmed after 07:00': 5,
};

const buildLiveHeartbeatSections = (rows, exportedAt) => {
  const sortedRows = [...rows].sort((a, b) => {
    const rankA = statusSortRank[getMorningCutoffStatus(a)] ?? 20;
    const rankB = statusSortRank[getMorningCutoffStatus(b)] ?? 20;
    return (
      rankA - rankB ||
      String(a.groupLabel).localeCompare(String(b.groupLabel)) ||
      String(a.displayName).localeCompare(String(b.displayName))
    );
  });

  const statusCounts = sortedRows.reduce((acc, row) => {
    const status = row.operatorStatus || 'UNKNOWN';
    acc[status] = (acc[status] || 0) + 1;
    return acc;
  }, {});
  const cutoffCounts = sortedRows.reduce((acc, row) => {
    const status = getMorningCutoffStatus(row);
    acc[status] = (acc[status] || 0) + 1;
    return acc;
  }, {});

  const detailRows = sortedRows.map((row, index) => {
    const timestamp = getHeartbeatTimeMs(row.heartbeat);
    return {
      priority: index + 1,
      lantern: row.displayName,
      eui64: row.eui64 || row.node_id || '',
      status: row.operatorStatus,
      lampState: row.lampState,
      freshness: row.online ? 'Fresh' : 'Stale / Missing',
      heartbeat: formatMalaysiaDateTime(timestamp),
      hour: getMalaysiaHour(timestamp) ?? '',
      power: formatCsvNumber(row.power, 3),
      voltage: formatCsvNumber(row.voltage, 3),
      current: formatCsvNumber(row.current, 3),
      brightness: formatCsvNumber(row.brightness, 1),
      ackCode: row.ackCode,
      parliament: row.parliamentLabel,
      group: row.groupLabel,
      otbr: row.otbrId,
      cutoffEvidence: getMorningCutoffStatus(row),
      action: getRecommendedAction(row),
      latitude: formatCsvNumber(row.latitude ?? row.lat, 6),
      longitude: formatCsvNumber(row.longitude ?? row.lng ?? row.lon, 6),
    };
  });

  return [
    {
      title: 'Live Lantern Heartbeat Report',
      columns: [
        { key: 'metric', label: 'Metric' },
        { key: 'value', label: 'Value' },
      ],
      rows: [
        { metric: 'Exported At (MYT)', value: formatMalaysiaDateTime(exportedAt) },
        { metric: 'Total Lanterns', value: sortedRows.length },
        { metric: 'Online/Fresh Heartbeat', value: sortedRows.filter((row) => row.online).length },
        {
          metric: 'Offline/Stale Heartbeat',
          value: sortedRows.filter((row) => !row.online).length,
        },
      ],
    },
    {
      title: 'Status Summary',
      columns: [
        { key: 'status', label: 'Status' },
        { key: 'count', label: 'Count' },
      ],
      rows: Object.entries(statusCounts)
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([status, count]) => ({ status, count })),
    },
    {
      title: '07:00 Switch-Off Evidence Summary',
      columns: [
        { key: 'evidence', label: 'Evidence' },
        { key: 'count', label: 'Count' },
      ],
      rows: Object.entries(cutoffCounts)
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([evidence, count]) => ({ evidence, count })),
    },
    {
      title: 'Lantern Details',
      columns: [
        { key: 'priority', label: 'Priority' },
        { key: 'lantern', label: 'Lantern Name' },
        { key: 'eui64', label: 'EUI64' },
        { key: 'status', label: 'Operator Status' },
        { key: 'lampState', label: 'Lamp State' },
        { key: 'freshness', label: 'Heartbeat Fresh' },
        { key: 'heartbeat', label: 'Last Heartbeat (MYT)' },
        { key: 'hour', label: 'Heartbeat Hour (MYT)' },
        { key: 'power', label: 'Power W' },
        { key: 'voltage', label: 'Voltage V' },
        { key: 'current', label: 'Current A' },
        { key: 'brightness', label: 'Brightness %' },
        { key: 'ackCode', label: 'Ack Code' },
        { key: 'parliament', label: 'Parliament' },
        { key: 'group', label: 'Group / Jalan' },
        { key: 'otbr', label: 'OTBR' },
        { key: 'cutoffEvidence', label: '07:00 Switch-Off Evidence' },
        { key: 'action', label: 'Recommended Action' },
        { key: 'latitude', label: 'Latitude' },
        { key: 'longitude', label: 'Longitude' },
      ],
      rows: detailRows,
    },
  ];
};

const buildRows = (devices, heartbeats, alerts, lanterns, overviewPoints) => {
  const heartbeatByNode = new Map();
  const alertByNode = new Map();
  const lanternByNode = new Map();
  const overviewByNode = new Map();
  const matchedLanternKeys = new Set();
  const matchedOverviewKeys = new Set();

  asArray(heartbeats).forEach((heartbeat) => setIdentity(heartbeatByNode, heartbeat, heartbeat));
  asArray(alerts).forEach((alert) =>
    setIdentity(alertByNode, { ...alert, id: alert.device_id || alert.id }, alert),
  );
  asArray(lanterns).forEach((lantern) => setIdentity(lanternByNode, lantern, lantern));
  asArray(overviewPoints).forEach((point) => setIdentity(overviewByNode, point, point));

  const makeRow = (source) => {
    const heartbeat = getByIdentity(heartbeatByNode, source);
    const alert = getByIdentity(alertByNode, source);
    const status = deriveLanternStatus(heartbeat, alert);
    const classification = getLanternClassification(
      { ...(source || {}), ...(heartbeat || {}) },
      alert,
    );

    return {
      ...source,
      key: getNodeKey(source),
      displayName: source.lantern_id || source.node_id || shortenEui64(source.eui64),
      heartbeat,
      alert,
      operatorStatus: status,
      lampState: getLampState(heartbeat),
      online: isHeartbeatRecent(heartbeat),
      lastSeen:
        getHeartbeatTimestamp(heartbeat) ||
        source.updatedAt ||
        source.registered_at ||
        source.createdAt,
      brightness: numberOrNull(heartbeat?.brightness),
      power: numberOrNull(heartbeat?.pwr ?? heartbeat?.power ?? heartbeat?.powerW),
      voltage: numberOrNull(heartbeat?.vrms ?? heartbeat?.voltage),
      current: numberOrNull(heartbeat?.irms ?? heartbeat?.current),
      ackCode: heartbeat?.ack_code || heartbeat?.status || '-',
      otbrId: source.otbr_id || heartbeat?.otbr_id || '-',
      groupLabel: getGroupLabel(source),
      parliamentLabel: getParliamentLabel(source),
      healthStatus: classification.healthStatus,
      faultCode: classification.faultCode,
      faultDomain: classification.faultDomain,
      severity: classification.severity,
      lanternFaulty: classification.lanternFaulty,
      effectiveCommand: classification.effectiveCommand,
      priorityRank: classification.priorityRank,
      priorityLabel: classification.priorityLabel,
      priorityTone: classification.priorityTone,
    };
  };

  const deviceRows = asArray(devices).map((device) => {
    const lantern = getByIdentity(lanternByNode, device);
    const overview = getByIdentity(overviewByNode, device);
    if (lantern) getIdentityKeys(lantern).forEach((key) => matchedLanternKeys.add(key));
    if (overview) getIdentityKeys(overview).forEach((key) => matchedOverviewKeys.add(key));
    return makeRow({ ...(overview || {}), ...(lantern || {}), ...device });
  });

  const lanternOnlyRows = asArray(lanterns)
    .filter((lantern) => !getIdentityKeys(lantern).some((key) => matchedLanternKeys.has(key)))
    .map((lantern) => {
      const overview = getByIdentity(overviewByNode, lantern);
      if (overview) getIdentityKeys(overview).forEach((key) => matchedOverviewKeys.add(key));
      return makeRow({ ...(overview || {}), ...lantern });
    });

  const overviewOnlyRows = asArray(overviewPoints)
    .filter((point) => !getIdentityKeys(point).some((key) => matchedOverviewKeys.has(key)))
    .map(makeRow);

  return [...deviceRows, ...lanternOnlyRows, ...overviewOnlyRows];
};

function StatusBadge({ status }) {
  return (
    <GlowingBadge status={formatStatusLabel(status)} className={getStatusTone(status)}>
      {formatStatusLabel(status)}
    </GlowingBadge>
  );
}

function DetailModal({ row, onClose }) {
  if (!row) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4">
      <div className="max-h-[88vh] w-full max-w-3xl overflow-y-auto rounded-2xl border border-white/10 bg-slate-950 shadow-2xl">
        <div className="sticky top-0 flex items-start justify-between gap-4 border-b border-white/10 bg-slate-950 p-5">
          <div>
            <h2 className="text-xl font-bold text-white">{row.displayName}</h2>
            <p className="mt-1 text-sm text-slate-400">{row.eui64 || row.node_id || '-'}</p>
          </div>
          <button
            onClick={onClose}
            className="grid h-9 w-9 place-items-center rounded-xl border border-white/10 text-slate-300 transition hover:bg-white/10"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="space-y-5 p-5">
          <div className="grid gap-3 sm:grid-cols-3">
            <InfoTile label="Status" value={<StatusBadge status={row.operatorStatus} />} />
            <InfoTile label="Lamp" value={row.lampState} />
            <InfoTile label="Last Seen" value={timeAgo(row.lastSeen)} />
          </div>

          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <InfoTile label="Voltage" value={formatVoltage(row.voltage)} />
            <InfoTile label="Current" value={formatCurrent(row.current)} />
            <InfoTile label="Power" value={formatPower(row.power)} />
            <InfoTile
              label="Brightness"
              value={row.brightness == null ? '-' : `${row.brightness}%`}
            />
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <InfoTile label="Node ID" value={row.node_id || '-'} />
            <InfoTile label="Parliament" value={row.parliamentLabel} />
            <InfoTile label="Group" value={row.groupLabel} />
            <InfoTile label="OTBR" value={row.otbrId} />
            <InfoTile label="Ack Code" value={row.ackCode} />
            <InfoTile label="Alert" value={row.alert?.type || row.alert?.alert_type || '-'} />
          </div>

          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            <InfoTile
              label="Health Status"
              value={formatStatusLabel(row.healthStatus || row.operatorStatus || 'UNKNOWN')}
            />
            <InfoTile label="Fault Code" value={row.faultCode || '-'} />
            <InfoTile label="Fault Domain" value={row.faultDomain || '-'} />
            <InfoTile label="Severity" value={row.severity || '-'} />
            <InfoTile label="Lantern Faulty" value={row.lanternFaulty ? 'true' : 'false'} />
            <InfoTile label="Priority" value={row.priorityLabel || '-'} />
          </div>
        </div>
      </div>
    </div>
  );
}

const buildSingleLantern3dGeoJson = (center, bearing, state) => {
  const common = { state, selected: true };
  const armCenter = metersToLngLatByBearing(center, 0.85, bearing);
  const headCenter = metersToLngLatByBearing(center, 1.75, bearing);

  return {
    type: 'FeatureCollection',
    features: [
      {
        type: 'Feature',
        geometry: { type: 'Polygon', coordinates: circlePolygonMeters(center, 1.2, 8) },
        properties: { ...common, part: 'base', base: 0, height: 0.22 },
      },
      {
        type: 'Feature',
        geometry: { type: 'Polygon', coordinates: circlePolygonMeters(center, 0.45, 8) },
        properties: { ...common, part: 'pole', base: 0.18, height: 10.1 },
      },
      {
        type: 'Feature',
        geometry: { type: 'Polygon', coordinates: circlePolygonMeters(center, 0.55, 8) },
        properties: { ...common, part: 'top-collar', base: 9.85, height: 10.4 },
      },
      {
        type: 'Feature',
        geometry: {
          type: 'Polygon',
          coordinates: rectanglePolygonMeters(armCenter, 1.8, 0.5, bearing),
        },
        properties: { ...common, part: 'arm', base: 10.05, height: 10.25 },
      },
      {
        type: 'Feature',
        geometry: {
          type: 'Polygon',
          coordinates: rectanglePolygonMeters(headCenter, 1.2, 0.8, bearing),
        },
        properties: { ...common, part: 'lamp-head', base: 9.85, height: 10.18 },
      },
      {
        type: 'Feature',
        geometry: {
          type: 'Polygon',
          coordinates: rectanglePolygonMeters(headCenter, 0.9, 0.6, bearing),
        },
        properties: { ...common, part: 'lamp-glass', base: 10.18, height: 10.24 },
      },
    ],
  };
};

const buildSingleLanternGlowGeoJson = (center, state) => ({
  type: 'FeatureCollection',
  features: [
    {
      type: 'Feature',
      geometry: { type: 'Point', coordinates: center },
      properties: { state },
    },
  ],
});

function MiniLantern3dMap({ coordinates, bearing, status }) {
  const center = useMemo(
    () => [coordinates.longitude, coordinates.latitude],
    [coordinates.latitude, coordinates.longitude],
  );
  const state = String(status || 'UNKNOWN').toUpperCase();
  const parts = useMemo(
    () => buildSingleLantern3dGeoJson(center, bearing, state),
    [bearing, center, state],
  );
  const glow = useMemo(() => buildSingleLanternGlowGeoJson(center, state), [center, state]);

  return (
    <MapboxMap
      mapboxAccessToken={MAPBOX_TOKEN}
      initialViewState={{
        longitude: coordinates.longitude,
        latitude: coordinates.latitude,
        zoom: 19.25,
        pitch: 62,
        bearing: -18,
      }}
      mapStyle="mapbox://styles/mapbox/dark-v11"
      interactive={false}
      attributionControl={false}
      logoPosition="bottom-right"
      reuseMaps
      style={{ width: '100%', height: '100%' }}
    >
      <Source id="single-lantern-glow-source" type="geojson" data={glow}>
        <Layer
          id="single-lantern-glow"
          type="circle"
          paint={{
            'circle-color': [
              'match',
              ['get', 'state'],
              'ON',
              '#fffbd1',
              'DIM',
              '#f2bd2e',
              'FAULT',
              '#ff3030',
              'BLACKOUT',
              '#b195ff',
              'POWER_LOSS',
              '#ff7043',
              'OFF',
              '#6b6f75',
              'OFFLINE',
              '#f1f5f9',
              'UNKNOWN',
              '#f1f5f9',
              '#f1f5f9',
            ],
            'circle-radius': 38,
            'circle-blur': 1.1,
            'circle-opacity': 0.34,
            'circle-pitch-alignment': 'map',
          }}
        />
      </Source>
      <Source id="single-lantern-3d-source" type="geojson" data={parts}>
        <Layer
          id="single-lantern-base"
          type="fill-extrusion"
          filter={['==', ['get', 'part'], 'base']}
          paint={{
            'fill-extrusion-color': '#a3a3a3',
            'fill-extrusion-height': ['get', 'height'],
            'fill-extrusion-base': ['get', 'base'],
            'fill-extrusion-opacity': 1,
          }}
        />
        <Layer
          id="single-lantern-pole"
          type="fill-extrusion"
          filter={['==', ['get', 'part'], 'pole']}
          paint={{
            'fill-extrusion-color': [
              'match',
              ['get', 'state'],
              'OFFLINE',
              '#e0f2fe',
              'UNKNOWN',
              '#e0f2fe',
              'OFF',
              '#475569',
              '#94a3b8',
            ],
            'fill-extrusion-height': ['get', 'height'],
            'fill-extrusion-base': ['get', 'base'],
            'fill-extrusion-opacity': 1,
          }}
        />
        <Layer
          id="single-lantern-top-collar"
          type="fill-extrusion"
          filter={['==', ['get', 'part'], 'top-collar']}
          paint={{
            'fill-extrusion-color': '#94a3b8',
            'fill-extrusion-height': ['get', 'height'],
            'fill-extrusion-base': ['get', 'base'],
            'fill-extrusion-opacity': 1,
          }}
        />
        <Layer
          id="single-lantern-arm"
          type="fill-extrusion"
          filter={['==', ['get', 'part'], 'arm']}
          paint={{
            'fill-extrusion-color': '#94a3b8',
            'fill-extrusion-height': ['get', 'height'],
            'fill-extrusion-base': ['get', 'base'],
            'fill-extrusion-opacity': 1,
          }}
        />
        <Layer
          id="single-lantern-lamp-head"
          type="fill-extrusion"
          filter={['==', ['get', 'part'], 'lamp-head']}
          paint={{
            'fill-extrusion-color': [
              'match',
              ['get', 'state'],
              'ON',
              '#d4d4d4',
              'DIM',
              '#a3a3a3',
              'FAULT',
              '#7f1d1d',
              'BLACKOUT',
              '#4c1d95',
              'POWER_LOSS',
              '#7c2d12',
              'OFF',
              '#64748b',
              'OFFLINE',
              '#94a3b8',
              'UNKNOWN',
              '#94a3b8',
              '#64748b',
            ],
            'fill-extrusion-height': ['get', 'height'],
            'fill-extrusion-base': ['get', 'base'],
            'fill-extrusion-opacity': 1,
          }}
        />
        <Layer
          id="single-lantern-lamp-glass"
          type="fill-extrusion"
          filter={['==', ['get', 'part'], 'lamp-glass']}
          paint={{
            'fill-extrusion-color': [
              'match',
              ['get', 'state'],
              'ON',
              '#fff7cc',
              'DIM',
              '#fde68a',
              'FAULT',
              '#ef4444',
              'BLACKOUT',
              '#8b5cf6',
              'POWER_LOSS',
              '#fb923c',
              'OFF',
              '#cbd5e1',
              'OFFLINE',
              '#f1f5f9',
              'UNKNOWN',
              '#f1f5f9',
              '#cbd5e1',
            ],
            'fill-extrusion-height': ['get', 'height'],
            'fill-extrusion-base': ['get', 'base'],
            'fill-extrusion-opacity': 0.92,
          }}
        />
      </Source>
    </MapboxMap>
  );
}

function OrientationModal({ row, onClose, onSaved }) {
  const orientationKey = getLanternOrientationKey(row);
  const storedBearing = loadLanternBearings()[orientationKey];
  const initialBearing =
    storedBearing ??
    normalizeLanternBearing(row.visual_bearing ?? row.lantern_bearing ?? row.bearing ?? 0);
  const [bearing, setBearing] = useState(initialBearing);
  const coordinates = getLanternCoordinates(row);
  const liveStatus = row.operatorStatus || 'UNKNOWN';
  const liveStatusLabel = formatStatusLabel(liveStatus);
  const liveTone = getStatusTone(liveStatus);
  const isLive = row.online;

  const save = () => {
    const savedBearing = saveLanternBearing(row, bearing);
    onSaved?.(savedBearing);
    onClose();
  };

  const reset = () => {
    clearLanternBearing(row);
    setBearing(0);
    onSaved?.(null);
  };

  return (
    <div className="fixed inset-0 z-[70] flex items-center justify-center bg-slate-950/80 p-4 backdrop-blur-sm">
      <div className="w-full max-w-3xl overflow-hidden rounded-3xl border border-cyan-400/25 bg-slate-950 shadow-[0_30px_100px_-30px_rgba(34,211,238,0.45)]">
        <div className="flex items-start justify-between gap-4 border-b border-white/10 px-5 py-4">
          <div>
            <div className="flex items-center gap-2 text-cyan-300">
              <Compass className="h-5 w-5" />
              <h2 className="text-lg font-black">Lantern Direction</h2>
            </div>
            <p className="mt-1 text-sm font-semibold text-slate-400">
              {row.displayName} · {row.groupLabel}
            </p>
          </div>
          <button
            onClick={onClose}
            className="grid h-10 w-10 place-items-center rounded-full border border-white/10 text-slate-300 transition hover:bg-white/10"
            aria-label="Close direction editor"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="p-5">
          <div className="relative h-[330px] overflow-hidden rounded-2xl border border-white/10 bg-[radial-gradient(circle_at_center,#172033,#050914_72%)]">
            {coordinates ? (
              <MiniLantern3dMap coordinates={coordinates} bearing={bearing} status={liveStatus} />
            ) : (
              <div className="grid h-full place-items-center text-center text-slate-400">
                <div>
                  <MapPin className="mx-auto h-8 w-8 text-slate-500" />
                  <p className="mt-3 font-bold">No GPS location is available</p>
                  <p className="mt-1 text-xs">
                    Direction can still be configured using the compass.
                  </p>
                </div>
              </div>
            )}

            <div className="absolute right-3 top-3 max-w-[calc(100%-1.5rem)] rounded-xl border border-white/10 bg-slate-950/85 px-3 py-2 text-xs font-bold text-slate-200 shadow-xl shadow-slate-950/40 backdrop-blur">
              <div className="flex items-center justify-between gap-3">
                <span className="min-w-0 truncate text-[10px] uppercase tracking-[0.14em] text-slate-500">
                  Live Status
                </span>
                <GlowingBadge status={liveStatusLabel} className={liveTone}>
                  {liveStatusLabel}
                </GlowingBadge>
              </div>
              <div className="mt-2 grid grid-cols-2 gap-x-3 gap-y-1 text-[10px]">
                <span className="text-slate-500">Lamp</span>
                <span className="text-right text-slate-100">{row.lampState || '-'}</span>
                <span className="text-slate-500">Seen</span>
                <span className="text-right text-slate-100">{timeAgo(row.lastSeen)}</span>
              </div>
            </div>

            {coordinates && (
              <div className="absolute bottom-3 left-3 rounded-lg border border-white/10 bg-slate-950/80 px-3 py-2 text-[10px] font-bold text-slate-300 backdrop-blur">
                {coordinates.latitude.toFixed(6)}, {coordinates.longitude.toFixed(6)}
              </div>
            )}
          </div>

          <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <div className="rounded-2xl border border-white/10 bg-slate-900/70 p-3">
              <div className="text-[10px] font-black uppercase tracking-[0.14em] text-slate-500">
                Heartbeat
              </div>
              <div className="mt-2 flex items-center gap-2">
                <span
                  className={`h-2.5 w-2.5 rounded-full ${isLive ? 'bg-emerald-400 shadow-[0_0_12px_rgba(52,211,153,0.75)]' : 'bg-slate-500'}`}
                />
                <span className="text-sm font-black text-slate-100">
                  {isLive ? 'Live' : row.lastSeen ? 'Stale' : 'Offline'}
                </span>
              </div>
              <div className="mt-1 text-xs font-semibold text-slate-500">
                {timeAgo(row.lastSeen)}
              </div>
            </div>
            <div className="rounded-2xl border border-white/10 bg-slate-900/70 p-3">
              <div className="text-[10px] font-black uppercase tracking-[0.14em] text-slate-500">
                Power
              </div>
              <div className="mt-2 text-sm font-black text-slate-100">{formatPower(row.power)}</div>
              <div className="mt-1 text-xs font-semibold text-slate-500">Ack {row.ackCode}</div>
            </div>
            <div className="rounded-2xl border border-white/10 bg-slate-900/70 p-3">
              <div className="text-[10px] font-black uppercase tracking-[0.14em] text-slate-500">
                Voltage
              </div>
              <div className="mt-2 text-sm font-black text-slate-100">
                {formatVoltage(row.voltage)}
              </div>
              <div className="mt-1 text-xs font-semibold text-slate-500">
                Current {formatCurrent(row.current)}
              </div>
            </div>
            <div className="rounded-2xl border border-white/10 bg-slate-900/70 p-3">
              <div className="text-[10px] font-black uppercase tracking-[0.14em] text-slate-500">
                Brightness
              </div>
              <div className="mt-2 text-sm font-black text-slate-100">
                {row.brightness == null ? '-' : `${row.brightness}%`}
              </div>
              <div className="mt-1 text-xs font-semibold text-slate-500">{row.parliamentLabel}</div>
            </div>
          </div>

          <div className="mt-5 rounded-2xl border border-white/10 bg-slate-900/70 p-4">
            <div className="flex items-center justify-between gap-4">
              <div>
                <div className="text-xs font-black uppercase tracking-[0.16em] text-slate-400">
                  Direction
                </div>
                <div className="mt-1 text-sm font-semibold text-slate-500">
                  0° is north; rotate clockwise.
                </div>
              </div>
              <div className="rounded-xl border border-cyan-400/25 bg-cyan-400/10 px-4 py-2 text-xl font-black text-cyan-200">
                {Math.round(bearing)}°
              </div>
            </div>
            <input
              type="range"
              min="0"
              max="359"
              step="1"
              value={bearing}
              onChange={(event) => setBearing(normalizeLanternBearing(event.target.value))}
              className="mt-5 h-2 w-full accent-cyan-400"
              aria-label="Lantern direction"
            />
            <div className="mt-4 flex flex-col-reverse gap-3 sm:flex-row sm:justify-between">
              <button
                type="button"
                onClick={reset}
                className="inline-flex h-11 items-center justify-center gap-2 rounded-xl border border-white/10 px-4 text-sm font-black text-slate-300 transition hover:bg-white/10"
              >
                <RotateCcw className="h-4 w-4" />
                Reset to auto
              </button>
              <button
                type="button"
                onClick={save}
                className="inline-flex h-11 items-center justify-center gap-2 rounded-xl bg-cyan-400 px-5 text-sm font-black text-slate-950 transition hover:bg-cyan-300 active:scale-95"
              >
                <Check className="h-4 w-4" />
                Save direction
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

function InfoTile({ label, value }) {
  return (
    <div className="rounded-xl border border-white/10 bg-slate-900/70 p-4">
      <p className="text-xs uppercase tracking-wide text-slate-500">{label}</p>
      <div className="mt-2 text-sm font-semibold text-slate-100">{value}</div>
    </div>
  );
}

function LanternStatusPanel() {
  const lanternQuery = useLanternManagementData(buildRows);
  const state = {
    loading: lanternQuery.isPending,
    error: lanternQuery.error?.message || null,
    rows: lanternQuery.data?.rows || [],
    overviewSummary: lanternQuery.data?.overviewSummary || {},
    lastUpdated: lanternQuery.data?.lastUpdated || null,
  };
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState('all');
  const [parliamentFilter, setParliamentFilter] = useState('all');
  const [groupFilter, setGroupFilter] = useState('all');
  const [healthFilter, setHealthFilter] = useState('all');
  const [faultCodeFilter, setFaultCodeFilter] = useState('all');
  const [faultDomainFilter, setFaultDomainFilter] = useState('all');
  const [severityFilter, setSeverityFilter] = useState('all');
  const [lanternFaultyFilter, setLanternFaultyFilter] = useState('all');
  const [selectedRow, setSelectedRow] = useState(null);
  const [orientationRow, setOrientationRow] = useState(null);
  const [orientationRevision, setOrientationRevision] = useState(0);
  const [exportingLiveCsv, setExportingLiveCsv] = useState(false);
  const [exportError, setExportError] = useState('');
  const [page, setPage] = useState(1);

  const parliamentOptions = useMemo(
    () =>
      Array.from(
        new Set(
          state.rows.map((row) => row.parliamentLabel).filter((value) => value && value !== '-'),
        ),
      ).sort((a, b) => a.localeCompare(b)),
    [state.rows],
  );

  const groupOptions = useMemo(
    () =>
      Array.from(
        new Set(
          state.rows
            .filter(
              (row) =>
                parliamentFilter === 'all' ||
                normalizeFilterValue(row.parliamentLabel) ===
                  normalizeFilterValue(parliamentFilter),
            )
            .map((row) => row.groupLabel)
            .filter((value) => value && value !== '-'),
        ),
      ).sort((a, b) => a.localeCompare(b)),
    [parliamentFilter, state.rows],
  );

  const healthOptions = useMemo(
    () =>
      Array.from(
        new Set(
          state.rows.map((row) => row.healthStatus).filter((value) => value && value !== '-'),
        ),
      ).sort((a, b) => a.localeCompare(b)),
    [state.rows],
  );

  const faultCodeOptions = useMemo(
    () =>
      Array.from(
        new Set(state.rows.map((row) => row.faultCode).filter((value) => value && value !== '-')),
      ).sort((a, b) => a.localeCompare(b)),
    [state.rows],
  );

  const faultDomainOptions = useMemo(
    () =>
      Array.from(
        new Set(state.rows.map((row) => row.faultDomain).filter((value) => value && value !== '-')),
      ).sort((a, b) => a.localeCompare(b)),
    [state.rows],
  );

  const severityOptions = useMemo(
    () =>
      Array.from(
        new Set(state.rows.map((row) => row.severity).filter((value) => value && value !== '-')),
      ).sort((a, b) => a.localeCompare(b)),
    [state.rows],
  );

  const filteredRows = useMemo(() => {
    const text = query.trim().toLowerCase();
    return [...state.rows]
      .filter((row) => {
        if (filter === 'online') return row.online;
        if (filter === 'offline') return !row.online;
        if (filter === 'alert') return Boolean(row.alert) || row.operatorStatus === 'ALERT';
        return true;
      })
      .filter(
        (row) =>
          parliamentFilter === 'all' ||
          normalizeFilterValue(row.parliamentLabel) === normalizeFilterValue(parliamentFilter),
      )
      .filter(
        (row) =>
          groupFilter === 'all' ||
          normalizeFilterValue(row.groupLabel) === normalizeFilterValue(groupFilter),
      )
      .filter(
        (row) =>
          healthFilter === 'all' ||
          normalizeFilterValue(row.healthStatus) === normalizeFilterValue(healthFilter),
      )
      .filter(
        (row) =>
          faultCodeFilter === 'all' ||
          normalizeFilterValue(row.faultCode) === normalizeFilterValue(faultCodeFilter),
      )
      .filter(
        (row) =>
          faultDomainFilter === 'all' ||
          normalizeFilterValue(row.faultDomain) === normalizeFilterValue(faultDomainFilter),
      )
      .filter(
        (row) =>
          severityFilter === 'all' ||
          normalizeFilterValue(row.severity) === normalizeFilterValue(severityFilter),
      )
      .filter((row) => {
        if (lanternFaultyFilter === 'all') return true;
        if (lanternFaultyFilter === 'true') return Boolean(row.lanternFaulty);
        return !row.lanternFaulty;
      })
      .filter((row) => {
        if (!text) return true;
        return [
          row.displayName,
          row.node_id,
          row.eui64,
          row.otbrId,
          row.parliamentLabel,
          row.groupLabel,
          row.operatorStatus,
          row.healthStatus,
          row.faultCode,
          row.faultDomain,
          row.severity,
          row.priorityLabel,
        ]
          .filter(Boolean)
          .some((value) => String(value).toLowerCase().includes(text));
      })
      .sort(compareLanternPriority);
  }, [
    faultCodeFilter,
    faultDomainFilter,
    filter,
    groupFilter,
    healthFilter,
    lanternFaultyFilter,
    parliamentFilter,
    query,
    severityFilter,
    state.rows,
  ]);

  useEffect(() => {
    setPage(1);
  }, [
    faultCodeFilter,
    faultDomainFilter,
    filter,
    groupFilter,
    healthFilter,
    lanternFaultyFilter,
    parliamentFilter,
    query,
    severityFilter,
  ]);

  const pageCount = Math.max(1, Math.ceil(filteredRows.length / LANTERN_STATUS_PAGE_SIZE));
  const currentPage = Math.min(page, pageCount);
  const visibleRows = useMemo(() => {
    const start = (currentPage - 1) * LANTERN_STATUS_PAGE_SIZE;
    return filteredRows.slice(start, start + LANTERN_STATUS_PAGE_SIZE);
  }, [currentPage, filteredRows]);

  const counts = useMemo(() => {
    const total = state.rows.length;
    const online = state.rows.filter((row) => row.online).length;
    const alerts = state.rows.filter((row) => row.alert || row.operatorStatus === 'ALERT').length;
    const summaryAvailability = numberOrNull(state.overviewSummary.availability_percent);
    const availability = summaryAvailability ?? (total ? (online / total) * 100 : null);

    return {
      total,
      online,
      alerts,
      availability,
    };
  }, [state.overviewSummary.availability_percent, state.rows]);

  const exportLiveHeartbeatCsv = async () => {
    setExportingLiveCsv(true);
    setExportError('');
    try {
      const result = await lanternQuery.refetch();
      const liveRows = result.data?.rows || state.rows;
      const exportedAt = new Date();
      const filenameStamp = new Intl.DateTimeFormat('en-CA', {
        timeZone: 'Asia/Kuala_Lumpur',
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
        hourCycle: 'h23',
      })
        .format(exportedAt)
        .replace(/[^\d]/g, '')
        .replace(/^(\d{8})(\d{6})$/, '$1-$2');
      await downloadSectionedXlsx(
        `live-lantern-heartbeats-${filenameStamp}.xlsx`,
        buildLiveHeartbeatSections(liveRows, exportedAt),
      );
    } catch (error) {
      setExportError(error?.message || 'Unable to export live heartbeat Excel report');
    } finally {
      setExportingLiveCsv(false);
    }
  };

  return (
    <div className="h-full overflow-auto bg-slate-50 p-6 text-slate-950 dark:bg-slate-950 dark:text-white sm:p-8">
      <div className="mb-8 flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
        <div>
          <h1 className="text-3xl font-bold text-white">Lantern Status</h1>
          <p className="mt-2 text-slate-400">
            Latest heartbeat, lamp state, active alert, and OTBR relationship.
          </p>
        </div>
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
          <button
            type="button"
            onClick={exportLiveHeartbeatCsv}
            disabled={state.loading || exportingLiveCsv}
            className="inline-flex h-11 items-center justify-center gap-2 rounded-xl border border-cyan-400/25 bg-cyan-400/10 px-4 text-sm font-black text-cyan-100 transition hover:border-cyan-300/50 hover:bg-cyan-400/15 disabled:cursor-not-allowed disabled:opacity-50"
          >
            <Download className="h-4 w-4" />
            {exportingLiveCsv ? 'Refreshing...' : 'Export Live Excel'}
          </button>
          <div className="rounded-xl border border-white/10 bg-slate-900/80 px-4 py-3 text-sm text-slate-400">
            Last update:{' '}
            <span className="text-slate-100">
              {state.lastUpdated ? new Date(state.lastUpdated).toLocaleString() : '-'}
            </span>
          </div>
        </div>
      </div>

      {exportError && (
        <div className="mb-4 rounded-xl border border-rose-400/20 bg-rose-500/10 px-4 py-3 text-sm font-semibold text-rose-200">
          {exportError}
        </div>
      )}

      {state.loading && <LoadingState message="Loading lantern status..." />}

      {!state.loading && state.error && (
        <div className="mb-6">
          <ErrorState message={state.error} onRetry={() => lanternQuery.refetch()} />
        </div>
      )}

      {!state.loading && !state.error && state.rows.length === 0 && (
        <EmptyState title="No lanterns found" message="The devices endpoint returned no rows." />
      )}

      {!state.loading && state.rows.length > 0 && (
        <>
          <div className="mb-6 grid gap-4 md:grid-cols-2 xl:grid-cols-4">
            <StatusCard
              icon={<RadioTower className="h-5 w-5" />}
              title="Total Lanterns"
              value={counts.total}
              tone="cyan"
            />
            <StatusCard
              icon={<Zap className="h-5 w-5" />}
              title="Online"
              value={counts.online}
              tone="green"
            />
            <StatusCard
              icon={<Gauge className="h-5 w-5" />}
              title="Availability"
              value={formatAvailability(counts.availability)}
              subtitle="Review"
              tone={counts.availability >= 90 ? 'green' : 'amber'}
            />
            <StatusCard
              icon={<AlertTriangle className="h-5 w-5" />}
              title="Alerts"
              value={counts.alerts}
              tone={counts.alerts ? 'red' : 'slate'}
            />
          </div>

          <div className="mb-4 grid gap-3 md:grid-cols-2 xl:grid-cols-[minmax(320px,1fr)_200px_220px_160px]">
            <div className="relative md:col-span-2 xl:col-span-1">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500" />
              <input
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder="Search lantern, EUI64, parliament, group, OTBR, status"
                className="h-11 w-full rounded-xl border border-white/10 bg-slate-900/80 pl-10 pr-3 text-sm text-white outline-none transition placeholder:text-slate-500 focus:border-cyan-400/60"
              />
            </div>
            <select
              value={parliamentFilter}
              onChange={(event) => {
                setParliamentFilter(event.target.value);
                setGroupFilter('all');
              }}
              className="h-11 min-w-0 rounded-xl border border-white/10 bg-slate-900/80 px-3 text-sm text-white outline-none focus:border-cyan-400/60"
              aria-label="Filter lanterns by parliament"
            >
              <option value="all">All parliaments</option>
              {parliamentOptions.map((parliament) => (
                <option key={parliament} value={parliament}>
                  {parliament}
                </option>
              ))}
            </select>
            <select
              value={groupFilter}
              onChange={(event) => setGroupFilter(event.target.value)}
              className="h-11 min-w-0 rounded-xl border border-white/10 bg-slate-900/80 px-3 text-sm text-white outline-none focus:border-cyan-400/60"
              aria-label="Filter lanterns by group"
            >
              <option value="all">All groups</option>
              {groupOptions.map((group) => (
                <option key={group} value={group}>
                  {group}
                </option>
              ))}
            </select>
            <select
              value={filter}
              onChange={(event) => setFilter(event.target.value)}
              className="h-11 min-w-0 rounded-xl border border-white/10 bg-slate-900/80 px-3 text-sm text-white outline-none focus:border-cyan-400/60"
            >
              <option value="all">All statuses</option>
              <option value="online">Online only</option>
              <option value="offline">Offline only</option>
              <option value="alert">Alerts only</option>
            </select>
          </div>

          <div className="mb-4 grid gap-3 md:grid-cols-2 xl:grid-cols-5">
            <select
              value={healthFilter}
              onChange={(event) => setHealthFilter(event.target.value)}
              className="h-11 min-w-0 rounded-xl border border-white/10 bg-slate-900/80 px-3 text-sm text-white outline-none focus:border-cyan-400/60"
              aria-label="Filter lanterns by health status"
            >
              <option value="all">All health statuses</option>
              {healthOptions.map((status) => (
                <option key={status} value={status}>
                  {formatSelectLabel(status)}
                </option>
              ))}
            </select>
            <select
              value={faultCodeFilter}
              onChange={(event) => setFaultCodeFilter(event.target.value)}
              className="h-11 min-w-0 rounded-xl border border-white/10 bg-slate-900/80 px-3 text-sm text-white outline-none focus:border-cyan-400/60"
              aria-label="Filter lanterns by fault code"
            >
              <option value="all">All fault codes</option>
              {faultCodeOptions.map((code) => (
                <option key={code} value={code}>
                  {code}
                </option>
              ))}
            </select>
            <select
              value={faultDomainFilter}
              onChange={(event) => setFaultDomainFilter(event.target.value)}
              className="h-11 min-w-0 rounded-xl border border-white/10 bg-slate-900/80 px-3 text-sm text-white outline-none focus:border-cyan-400/60"
              aria-label="Filter lanterns by fault domain"
            >
              <option value="all">All fault domains</option>
              {faultDomainOptions.map((domain) => (
                <option key={domain} value={domain}>
                  {domain}
                </option>
              ))}
            </select>
            <select
              value={severityFilter}
              onChange={(event) => setSeverityFilter(event.target.value)}
              className="h-11 min-w-0 rounded-xl border border-white/10 bg-slate-900/80 px-3 text-sm text-white outline-none focus:border-cyan-400/60"
              aria-label="Filter lanterns by severity"
            >
              <option value="all">All severities</option>
              {severityOptions.map((value) => (
                <option key={value} value={value}>
                  {formatSelectLabel(value)}
                </option>
              ))}
            </select>
            <select
              value={lanternFaultyFilter}
              onChange={(event) => setLanternFaultyFilter(event.target.value)}
              className="h-11 min-w-0 rounded-xl border border-white/10 bg-slate-900/80 px-3 text-sm text-white outline-none focus:border-cyan-400/60"
              aria-label="Filter lanterns by lantern faulty flag"
            >
              <option value="all">All lantern fault flags</option>
              <option value="true">lantern_faulty = true</option>
              <option value="false">lantern_faulty = false</option>
            </select>
          </div>

          <div className="overflow-hidden rounded-2xl border border-white/10 bg-slate-900/80">
            <div className="border-b border-white/10 px-4 py-2 text-xs font-semibold text-slate-400">
              Showing {visibleRows.length} of {filteredRows.length} filtered, {state.rows.length}{' '}
              total lanterns
            </div>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[980px] text-left text-sm">
                <thead className="border-b border-white/10 bg-slate-950/70 text-xs uppercase tracking-wide text-slate-500">
                  <tr>
                    <th className="px-4 py-3">Lantern / Node</th>
                    <th className="px-4 py-3">Status</th>
                    <th className="px-4 py-3">Lamp</th>
                    <th className="px-4 py-3">Heartbeat</th>
                    <th className="px-4 py-3">Power</th>
                    <th className="px-4 py-3">Voltage</th>
                    <th className="px-4 py-3">Group</th>
                    <th className="px-4 py-3">OTBR</th>
                    <th className="px-4 py-3">Alert</th>
                    <th className="px-4 py-3 text-center">Direction</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/10">
                  {filteredRows.length === 0 && (
                    <tr>
                      <td
                        colSpan="10"
                        className="px-4 py-10 text-center text-sm font-semibold text-slate-400"
                      >
                        No lanterns match the selected filters.
                      </td>
                    </tr>
                  )}
                  {visibleRows.map((row) => (
                    <tr key={row.key || row.id} className="transition hover:bg-white/[0.04]">
                      <td className="px-4 py-3">
                        <button
                          onClick={() => setSelectedRow(row)}
                          className="text-left font-semibold text-cyan-200 hover:text-cyan-100"
                        >
                          {row.displayName}
                        </button>
                        <div className="mt-1 text-xs text-slate-500">
                          {row.eui64 || row.node_id || '-'}
                        </div>
                      </td>
                      <td className="px-4 py-3">
                        <div className="flex flex-wrap items-center gap-2">
                          <span
                            className={`rounded-full border px-2 py-1 text-[9px] font-black uppercase ${row.priorityTone || 'bg-slate-500/15 text-slate-200 border-slate-400/20'}`}
                          >
                            {row.priorityLabel || 'Priority -'}
                          </span>
                          <StatusBadge status={row.operatorStatus} />
                        </div>
                        <div className="mt-1 text-[11px] font-semibold text-slate-400">
                          {formatStatusLabel(row.healthStatus || 'UNKNOWN')}
                        </div>
                        <div className="mt-0.5 text-[10px] text-slate-500">
                          {row.faultCode || '-'}{' '}
                          {row.faultDomain && row.faultDomain !== '-' ? `· ${row.faultDomain}` : ''}
                        </div>
                      </td>
                      <td className="px-4 py-3 text-slate-200">{row.lampState}</td>
                      <td className="px-4 py-3">
                        <GlowingBadge
                          status={row.online ? 'LIVE' : row.lastSeen ? 'STALE' : 'OFFLINE'}
                        >
                          {row.online ? 'Live' : row.lastSeen ? 'Stale' : 'Offline'}
                        </GlowingBadge>
                        <div className="mt-1 flex items-center gap-2 text-slate-400">
                          <Clock3 className="h-3.5 w-3.5" />
                          {timeAgo(row.lastSeen)}
                        </div>
                        <div className="mt-1 text-xs text-slate-500">Ack {row.ackCode}</div>
                      </td>
                      <td className="px-4 py-3 text-slate-200">{formatPower(row.power)}</td>
                      <td className="px-4 py-3 text-slate-200">{formatVoltage(row.voltage)}</td>
                      <td className="px-4 py-3 font-mono text-xs text-slate-300">
                        {row.groupLabel}
                      </td>
                      <td className="px-4 py-3 font-mono text-xs text-slate-300">{row.otbrId}</td>
                      <td className="px-4 py-3 text-slate-300">
                        {row.alert ? (
                          <GlowingBadge status={row.alert.severity || 'HIGH'}>
                            {row.alert.severity || row.alert.type || row.alert.alert_type || 'High'}
                          </GlowingBadge>
                        ) : (
                          '-'
                        )}
                      </td>
                      <td className="px-4 py-3 text-center">
                        <button
                          type="button"
                          onClick={() => setOrientationRow(row)}
                          className="inline-flex h-9 items-center gap-2 rounded-xl border border-cyan-400/20 bg-cyan-400/10 px-3 text-xs font-black text-cyan-200 transition hover:border-cyan-400/40 hover:bg-cyan-400/15"
                          title="Set lantern direction"
                        >
                          <Compass className="h-4 w-4" />
                          Set
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {filteredRows.length > LANTERN_STATUS_PAGE_SIZE && (
              <div className="flex flex-col gap-2 border-t border-white/10 px-4 py-3 text-xs font-black text-slate-400 sm:flex-row sm:items-center sm:justify-between">
                <span>
                  Page {currentPage} of {pageCount}
                </span>
                <div className="flex gap-2">
                  <button
                    type="button"
                    disabled={currentPage <= 1}
                    onClick={() => setPage((value) => Math.max(1, value - 1))}
                    className="h-9 rounded-lg border border-white/10 px-3 transition hover:bg-white/10 disabled:cursor-not-allowed disabled:opacity-40"
                  >
                    Previous
                  </button>
                  <button
                    type="button"
                    disabled={currentPage >= pageCount}
                    onClick={() => setPage((value) => Math.min(pageCount, value + 1))}
                    className="h-9 rounded-lg border border-white/10 px-3 transition hover:bg-white/10 disabled:cursor-not-allowed disabled:opacity-40"
                  >
                    Next
                  </button>
                </div>
              </div>
            )}
          </div>
        </>
      )}

      {selectedRow && <DetailModal row={selectedRow} onClose={() => setSelectedRow(null)} />}
      {orientationRow && (
        <OrientationModal
          key={`${getLanternOrientationKey(orientationRow)}-${orientationRevision}`}
          row={orientationRow}
          onClose={() => setOrientationRow(null)}
          onSaved={() => setOrientationRevision((revision) => revision + 1)}
        />
      )}
    </div>
  );
}

function SelmosFeedPanel() {
  const [query, setQuery] = useState('');
  const [parliament, setParliament] = useState('all');
  const [status, setStatus] = useState('all');
  const [page, setPage] = useState(1);
  const [payload, setPayload] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    setPage(1);
  }, [query, parliament, status]);

  useEffect(() => {
    let cancelled = false;
    const load = async () => {
      setLoading(true);
      setError('');
      try {
        const result = await getSelmosInventory({
          q: query,
          parlimen: parliament,
          status,
          page,
          limit: SELMOS_ASSET_PAGE_SIZE,
        });
        if (!cancelled) setPayload(result);
      } catch (err) {
        if (!cancelled) setError(err?.message || 'Unable to load SELMOS feed');
      } finally {
        if (!cancelled) setLoading(false);
      }
    };
    load();
    return () => {
      cancelled = true;
    };
  }, [page, parliament, query, status]);

  const rows = payload?.rows || [];
  const pageCount = payload?.total_pages || 1;
  const parliaments = payload?.filters?.parlimens || [];
  const statuses = payload?.filters?.statuses || [];
  const totalNodes = payload?.kpis?.total_nodes ?? payload?.kpis?.total ?? payload?.total_rows ?? 0;
  const filteredNodes =
    payload?.kpis?.filtered_nodes ?? payload?.kpis?.filtered ?? payload?.filtered_rows ?? 0;
  const lastSynced = payload?.kpis?.latest_synced_at
    ? new Date(payload.kpis.latest_synced_at).toLocaleString()
    : '-';

  return (
    <div className="h-full overflow-auto bg-slate-950 p-6 text-white sm:p-8">
      <div className="mb-8 flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
        <div>
          <h1 className="text-3xl font-bold text-slate-950 dark:text-white">SELMOS Feed</h1>
          <p className="mt-2 max-w-3xl text-slate-600 dark:text-slate-400">
            Read-only SELMOS assets from the stored feed. These are not S5 physical inventory
            bindings until you bind them to poles/arms.
          </p>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white px-4 py-3 text-sm text-slate-600 shadow-sm dark:border-white/10 dark:bg-slate-900/80 dark:text-slate-400">
          Last sync:{' '}
          <span className="font-semibold text-slate-950 dark:text-slate-100">{lastSynced}</span>
        </div>
      </div>

      <div className="mb-6 grid gap-4 md:grid-cols-3">
        <StatusCard
          icon={<RadioTower className="h-5 w-5" />}
          title="Stored SELMOS Nodes"
          value={totalNodes}
          tone="cyan"
        />
        <StatusCard
          icon={<Search className="h-5 w-5" />}
          title="Filtered"
          value={filteredNodes}
          tone="slate"
        />
        <StatusCard
          icon={<Clock3 className="h-5 w-5" />}
          title="Page Size"
          value={SELMOS_ASSET_PAGE_SIZE}
          tone="green"
        />
      </div>

      <div className="mb-4 grid gap-3 lg:grid-cols-[minmax(260px,1fr)_240px_200px]">
        <div className="relative">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500" />
          <input
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Search node, lantern, street, pole, parliament"
            className="h-11 w-full rounded-xl border border-slate-200 bg-white pl-10 pr-3 text-sm font-semibold text-slate-950 outline-none transition placeholder:text-slate-400 focus:border-cyan-400/60 dark:border-white/10 dark:bg-slate-900/80 dark:text-white dark:placeholder:text-slate-500"
          />
        </div>
        <select
          value={parliament}
          onChange={(event) => setParliament(event.target.value)}
          className="h-11 min-w-0 rounded-xl border border-slate-200 bg-white px-3 text-sm font-semibold text-slate-950 outline-none focus:border-cyan-400/60 dark:border-white/10 dark:bg-slate-900/80 dark:text-white"
        >
          <option value="all">All parliaments</option>
          {parliaments.map((item) => {
            const value = optionValue(item);
            const count = optionCount(item);
            if (!value) return null;
            return (
              <option key={value} value={value}>
                {value}
                {count !== null ? ` (${count})` : ''}
              </option>
            );
          })}
        </select>
        <select
          value={status}
          onChange={(event) => setStatus(event.target.value)}
          className="h-11 min-w-0 rounded-xl border border-slate-200 bg-white px-3 text-sm font-semibold text-slate-950 outline-none focus:border-cyan-400/60 dark:border-white/10 dark:bg-slate-900/80 dark:text-white"
        >
          <option value="all">All statuses</option>
          {statuses.map((item) => {
            const value = optionValue(item);
            const count = optionCount(item);
            if (!value) return null;
            return (
              <option key={value} value={value}>
                {formatSelectLabel(value)}
                {count !== null ? ` (${count})` : ''}
              </option>
            );
          })}
        </select>
      </div>

      {loading && <LoadingState message="Loading SELMOS feed..." />}
      {!loading && error && (
        <ErrorState message={error} onRetry={() => setPage((value) => value)} />
      )}
      {!loading && !error && (
        <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm dark:border-white/10 dark:bg-slate-900/80">
          <div className="flex flex-col gap-2 border-b border-slate-200 px-4 py-3 text-xs font-black uppercase tracking-[0.12em] text-slate-600 dark:border-white/10 dark:text-slate-400 sm:flex-row sm:items-center sm:justify-between">
            <span>
              Showing {rows.length} of {payload?.filtered_rows || 0} filtered,{' '}
              {payload?.total_rows || 0} total
            </span>
            <span>
              Page {payload?.page || page} of {pageCount}
            </span>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[1080px] text-left text-sm">
              <thead className="border-b border-slate-200 bg-slate-100/80 text-xs uppercase tracking-wide text-slate-600 dark:border-white/10 dark:bg-slate-950/70 dark:text-slate-400">
                <tr>
                  <th className="px-4 py-3">Lantern / Node</th>
                  <th className="px-4 py-3">Parliament</th>
                  <th className="px-4 py-3">Street / Pole</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3">Voltage</th>
                  <th className="px-4 py-3">Power</th>
                  <th className="px-4 py-3">Dim</th>
                  <th className="px-4 py-3">Last Heartbeat</th>
                  <th className="px-4 py-3">GPS</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-white/10">
                {rows.length === 0 ? (
                  <tr>
                    <td
                      colSpan="9"
                      className="px-4 py-10 text-center text-sm font-semibold text-slate-400"
                    >
                      No SELMOS rows match this filter.
                    </td>
                  </tr>
                ) : (
                  rows.map((row) => (
                    <tr
                      key={row.row_id || row.node_id}
                      className="transition hover:bg-slate-50 dark:hover:bg-white/[0.04]"
                    >
                      <td className="px-4 py-3">
                        <div className="font-semibold text-cyan-700 dark:text-cyan-200">
                          {row.lantern_id || '-'}
                        </div>
                        <div className="mt-1 font-mono text-xs text-slate-600 dark:text-slate-500">
                          {row.node_id || '-'}
                        </div>
                      </td>
                      <td className="px-4 py-3 text-slate-950 dark:text-slate-200">
                        <div>{row.parliament || row.parlimen || '-'}</div>
                        <div className="mt-1 text-xs text-slate-600 dark:text-slate-500">
                          {row.parliament_id || '-'}
                        </div>
                      </td>
                      <td className="px-4 py-3 text-slate-950 dark:text-slate-200">
                        <div>{row.street_code || '-'}</div>
                        <div className="mt-1 text-xs text-slate-600 dark:text-slate-500">
                          {row.pole_id || '-'}
                        </div>
                      </td>
                      <td className="px-4 py-3">
                        <StatusBadge status={row.status || 'unknown'} />
                      </td>
                      <td className="px-4 py-3 text-slate-950 dark:text-slate-200">
                        {formatVoltage(row.voltage)}
                      </td>
                      <td className="px-4 py-3 text-slate-950 dark:text-slate-200">
                        {formatPower(row.active_power)}
                      </td>
                      <td className="px-4 py-3 text-slate-950 dark:text-slate-200">
                        {row.dim ?? '-'}
                      </td>
                      <td className="px-4 py-3 text-slate-700 dark:text-slate-300">
                        {timeAgo(row.refresh_time)}
                      </td>
                      <td className="px-4 py-3 font-mono text-xs text-slate-700 dark:text-slate-400">
                        {Number.isFinite(Number(row.lat)) && Number.isFinite(Number(row.lon))
                          ? `${Number(row.lat).toFixed(5)}, ${Number(row.lon).toFixed(5)}`
                          : '-'}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
          <div className="flex flex-col gap-2 border-t border-slate-200 px-4 py-3 text-xs font-black text-slate-600 dark:border-white/10 dark:text-slate-400 sm:flex-row sm:items-center sm:justify-between">
            <span>
              Page {payload?.page || page} of {pageCount}
            </span>
            <div className="flex gap-2">
              <button
                type="button"
                disabled={page <= 1 || loading}
                onClick={() => setPage((value) => Math.max(1, value - 1))}
                className="h-9 rounded-lg border border-slate-200 px-3 transition hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-40 dark:border-white/10 dark:hover:bg-white/10"
              >
                Previous
              </button>
              <button
                type="button"
                disabled={page >= pageCount || loading}
                onClick={() => setPage((value) => Math.min(pageCount, value + 1))}
                className="h-9 rounded-lg border border-slate-200 px-3 transition hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-40 dark:border-white/10 dark:hover:bg-white/10"
              >
                Next
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

export default function LanternManagement() {
  const [activeTab, setActiveTab] = useState('inventory');

  return (
    <div className="flex h-full min-h-0 flex-col bg-slate-950">
      <div className="shrink-0 border-b border-slate-200 bg-white px-4 py-3 dark:border-white/10 dark:bg-[#07101d] sm:px-6">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          <div>
            <div className="text-xs font-black uppercase tracking-[0.18em] text-cyan-600 dark:text-cyan-300">
              Assets
            </div>
            <div className="mt-1 text-xl font-black text-slate-950 dark:text-white">
              Inventory and Lantern Status
            </div>
          </div>
          <div className="inline-grid h-11 grid-cols-3 rounded-lg border border-slate-200 bg-slate-100 p-1 dark:border-white/10 dark:bg-black/20">
            {[
              ['inventory', 'Inventory'],
              ['selmos', 'SELMOS Feed'],
              ['live', 'Live Status'],
            ].map(([id, label]) => (
              <button
                key={id}
                type="button"
                onClick={() => setActiveTab(id)}
                className={`rounded-md px-4 text-sm font-black transition ${
                  activeTab === id
                    ? 'bg-slate-950 text-white shadow-sm dark:bg-cyan-400 dark:text-slate-950'
                    : 'text-slate-500 hover:text-slate-950 dark:text-slate-400 dark:hover:text-white'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>
      </div>
      <div className="min-h-0 flex-1 overflow-hidden">
        {activeTab === 'inventory' ? (
          <InventoryDashboard />
        ) : activeTab === 'selmos' ? (
          <SelmosFeedPanel />
        ) : (
          <LanternStatusPanel />
        )}
      </div>
    </div>
  );
}
