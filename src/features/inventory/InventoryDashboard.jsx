/* eslint-disable react/prop-types */
import { useEffect, useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import Map, { Layer, Marker, NavigationControl, Source } from 'react-map-gl/mapbox';
import 'mapbox-gl/dist/mapbox-gl.css';
import {
  AlertTriangle,
  Boxes,
  CheckCircle2,
  CircleDot,
  ClipboardCheck,
  Link2,
  MapPin,
  Plus,
  QrCode,
  RadioTower,
  RefreshCw,
  Search,
  X,
} from 'lucide-react';
import {
  bindInventoryLanternToPole,
  bindInventoryNodeToLantern,
  createInventoryPole,
  getInventoryDashboard,
} from '../../api/inventory';
import { fetchOptionalJsonAsset } from '../map/mapData';
import { KL_CENTER, MAPBOX_TOKEN, MAP_STYLES } from '../map/mapConstants';
import { queryKeys } from '../../query/queryKeys';
import { useUiStore } from '../../store';
import EmptyState from '../../components/common/EmptyState';
import ErrorState from '../../components/common/ErrorState';
import LoadingState from '../../components/common/LoadingState';
import StatusCard from '../../components/common/StatusCard';

const INITIAL_POLE_FORM = {
  pole_id: '',
  parlimen: '',
  site: '',
  area: '',
  lat: '',
  lon: '',
  arm_count: 1,
  status: 'active',
  notes: '',
};

const INITIAL_LANTERN_FORM = {
  pole_id: '',
  arm_slot: 1,
  lantern_id: '',
  lantern_model_id: '',
  model: '',
  brand: '',
  serial_number: '',
  rated_power_w: '',
  installed_at: '',
  notes: '',
};

const INITIAL_NODE_FORM = {
  lantern_id: '',
  eui64: '',
  node_class: 'NODE_FTD',
  otbr_id: '',
  group_id: '',
};

const INVENTORY_PAGE_SIZE = 100;

const normalize = (value) => String(value || '').trim();
const normalizeUpper = (value) => normalize(value).toUpperCase();

const compactDateTime = (value) => {
  if (!value) return '-';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '-';
  return new Intl.DateTimeFormat('en-MY', {
    timeZone: 'Asia/Kuala_Lumpur',
    day: '2-digit',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  }).format(date);
};

const formatLabel = (value) =>
  normalize(value)
    .replace(/_/g, ' ')
    .replace(/\b\w/g, (letter) => letter.toUpperCase()) || '-';

const getRowTitle = (row) =>
  row?.pole_id || row?.lantern_id || row?.eui64 || row?.node_id || 'Unassigned';

const getLocation = (row) => {
  const lat = Number(row?.lat);
  const lon = Number(row?.lon);
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) return null;
  return { latitude: lat, longitude: lon };
};

const getHealthTone = (health) => {
  if (health === 'online') return 'bg-emerald-500/10 text-emerald-300 border-emerald-400/20';
  if (health === 'stale') return 'bg-amber-500/10 text-amber-200 border-amber-400/20';
  if (health === 'offline' || health === 'faulty')
    return 'bg-rose-500/10 text-rose-200 border-rose-400/20';
  return 'bg-slate-500/10 text-slate-300 border-slate-500/20';
};

const getOperationalStatus = (row = {}) =>
  row.asset_status ||
  row.asset?.status ||
  row.pole_status ||
  row.pole?.status ||
  row.live?.status ||
  null;

function HealthStatusBlock({ row }) {
  const operationalStatus = getOperationalStatus(row);

  return (
    <div className="min-w-0">
      <Pill className={getHealthTone(row.health)}>{formatLabel(row.health)}</Pill>
      {operationalStatus && (
        <div className="mt-1 text-xs font-semibold text-slate-500 dark:text-slate-400">
          {formatLabel(operationalStatus)}
        </div>
      )}
    </div>
  );
}

function isPointInRing(point, ring = []) {
  const [x, y] = point;
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i, i += 1) {
    const [xi, yi] = ring[i];
    const [xj, yj] = ring[j];
    const intersects =
      yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi || Number.EPSILON) + xi;
    if (intersects) inside = !inside;
  }
  return inside;
}

function isPointInPolygon(point, coordinates = []) {
  if (!coordinates.length || !isPointInRing(point, coordinates[0])) return false;
  return !coordinates.slice(1).some((hole) => isPointInRing(point, hole));
}

function detectParlimen(boundaries, longitude, latitude) {
  const features = boundaries?.features || [];
  const point = [Number(longitude), Number(latitude)];
  if (!Number.isFinite(point[0]) || !Number.isFinite(point[1])) return '';

  const match = features.find((feature) => {
    const geometry = feature?.geometry;
    if (geometry?.type === 'Polygon') return isPointInPolygon(point, geometry.coordinates);
    if (geometry?.type === 'MultiPolygon') {
      return geometry.coordinates.some((polygon) => isPointInPolygon(point, polygon));
    }
    return false;
  });

  return normalizeUpper(
    match?.properties?.Parliament ||
      match?.properties?.PARLIMEN ||
      match?.properties?.parlimen ||
      match?.properties?.name,
  );
}

function normalizeDashboard(payload = {}) {
  return {
    kpis: payload.kpis || {},
    rows: Array.isArray(payload.rows) ? payload.rows : [],
    filters: payload.filters || {},
    totalRows: payload.total_rows || 0,
    filteredRows: payload.filtered_rows || 0,
    generatedAt: payload.generated_at || null,
  };
}

function Pill({ children, className = '' }) {
  return (
    <span
      className={`inline-flex min-h-7 items-center rounded-lg border px-2.5 text-xs font-black ${className}`}
    >
      {children}
    </span>
  );
}

function Field({ label, children }) {
  return (
    <label className="block min-w-0">
      <span className="mb-1.5 block text-xs font-black uppercase tracking-[0.12em] text-slate-500 dark:text-slate-400">
        {label}
      </span>
      {children}
    </label>
  );
}

function TextInput(props) {
  return (
    <input
      {...props}
      className={`h-11 w-full min-w-0 rounded-lg border border-slate-300 bg-white px-3 text-sm font-semibold text-slate-900 outline-none transition placeholder:text-slate-400 focus:border-cyan-500 dark:border-white/10 dark:bg-slate-950/70 dark:text-white ${props.className || ''}`}
    />
  );
}

function SelectInput(props) {
  return (
    <select
      {...props}
      className={`h-11 w-full min-w-0 rounded-lg border border-slate-300 bg-white px-3 text-sm font-semibold text-slate-900 outline-none transition focus:border-cyan-500 dark:border-white/10 dark:bg-slate-950/70 dark:text-white ${props.className || ''}`}
    />
  );
}

function ModalShell({ title, subtitle, icon: Icon, onClose, children, footer }) {
  return (
    <div className="fixed inset-0 z-[80] flex items-center justify-center bg-slate-950/75 p-3 backdrop-blur-sm">
      <div className="max-h-[92vh] w-full max-w-5xl overflow-hidden rounded-xl border border-slate-200 bg-white shadow-2xl dark:border-white/10 dark:bg-[#0b1220]">
        <div className="flex items-start justify-between gap-4 border-b border-slate-200 px-5 py-4 dark:border-white/10">
          <div className="flex min-w-0 items-start gap-3">
            {Icon && (
              <div className="grid h-10 w-10 shrink-0 place-items-center rounded-lg bg-cyan-500/10 text-cyan-500">
                <Icon className="h-5 w-5" />
              </div>
            )}
            <div className="min-w-0">
              <h2 className="text-lg font-black text-slate-950 dark:text-white">{title}</h2>
              {subtitle && (
                <p className="mt-1 text-sm font-semibold text-slate-500 dark:text-slate-400">
                  {subtitle}
                </p>
              )}
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="grid h-10 w-10 shrink-0 place-items-center rounded-lg border border-slate-200 text-slate-500 transition hover:bg-slate-100 dark:border-white/10 dark:hover:bg-white/10"
            aria-label="Close"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
        <div className="max-h-[calc(92vh-145px)] overflow-y-auto p-5">{children}</div>
        {footer && (
          <div className="border-t border-slate-200 px-5 py-4 dark:border-white/10">{footer}</div>
        )}
      </div>
    </div>
  );
}

function MapPicker({ value, onPick, boundaries }) {
  const marker =
    value?.lat && value?.lon ? { latitude: Number(value.lat), longitude: Number(value.lon) } : null;

  const boundaryData = useMemo(() => {
    if (!boundaries) return null;
    return {
      ...boundaries,
      features: (boundaries.features || []).map((feature) => ({
        ...feature,
        properties: {
          ...(feature.properties || {}),
          fillColor: '#22d3ee',
        },
      })),
    };
  }, [boundaries]);

  const handlePick = (event) => {
    const { lng, lat } = event.lngLat;
    const parlimen = detectParlimen(boundaries, lng, lat);
    onPick({
      lat: lat.toFixed(6),
      lon: lng.toFixed(6),
      parlimen,
    });
  };

  return (
    <div className="overflow-hidden rounded-xl border border-slate-200 bg-slate-100 dark:border-white/10 dark:bg-slate-950">
      <div className="h-[360px]">
        <Map
          mapboxAccessToken={MAPBOX_TOKEN}
          mapStyle={MAP_STYLES.light}
          initialViewState={{
            longitude: marker?.longitude || KL_CENTER.longitude,
            latitude: marker?.latitude || KL_CENTER.latitude,
            zoom: marker ? 17 : 11.4,
            pitch: 0,
            bearing: 0,
          }}
          onClick={handlePick}
          cursor="crosshair"
          reuseMaps
        >
          <NavigationControl position="top-right" />
          {boundaryData && (
            <Source id="inventory-picker-boundaries" type="geojson" data={boundaryData}>
              <Layer
                id="inventory-picker-boundary-fill"
                type="fill"
                paint={{
                  'fill-color': ['get', 'fillColor'],
                  'fill-opacity': 0.08,
                }}
              />
              <Layer
                id="inventory-picker-boundary-line"
                type="line"
                paint={{
                  'line-color': '#0891b2',
                  'line-opacity': 0.7,
                  'line-width': 1.3,
                }}
              />
            </Source>
          )}
          {marker && (
            <Marker latitude={marker.latitude} longitude={marker.longitude} anchor="bottom">
              <div className="grid h-10 w-10 place-items-center rounded-full border-2 border-white bg-cyan-500 text-white shadow-lg">
                <MapPin className="h-5 w-5" />
              </div>
            </Marker>
          )}
        </Map>
      </div>
      <div className="flex flex-col gap-2 border-t border-slate-200 px-4 py-3 text-sm font-semibold text-slate-600 dark:border-white/10 dark:text-slate-300 sm:flex-row sm:items-center sm:justify-between">
        <span>Click the map to capture GPS and auto-detect parlimen.</span>
        <span className="font-mono text-xs">
          {marker
            ? `${marker.latitude.toFixed(6)}, ${marker.longitude.toFixed(6)}`
            : 'No point selected'}
        </span>
      </div>
    </div>
  );
}

function AddPoleModal({ boundaries, onClose, onSubmit, isSaving }) {
  const [form, setForm] = useState(INITIAL_POLE_FORM);

  const setValue = (key, value) => setForm((current) => ({ ...current, [key]: value }));
  const submit = (event) => {
    event.preventDefault();
    onSubmit({
      ...form,
      pole_id: normalizeUpper(form.pole_id),
      parlimen: normalizeUpper(form.parlimen),
      arm_count: Number(form.arm_count),
      lat: form.lat === '' ? null : Number(form.lat),
      lon: form.lon === '' ? null : Number(form.lon),
    });
  };

  return (
    <ModalShell
      title="Add Pole"
      subtitle="Create the physical pole first, then bind lanterns and nodes to it."
      icon={MapPin}
      onClose={onClose}
      footer={
        <div className="flex flex-col-reverse gap-3 sm:flex-row sm:justify-end">
          <button
            type="button"
            onClick={onClose}
            className="h-11 rounded-lg border border-slate-300 px-4 text-sm font-black text-slate-700 transition hover:bg-slate-100 dark:border-white/10 dark:text-slate-200 dark:hover:bg-white/10"
          >
            Cancel
          </button>
          <button
            type="submit"
            form="inventory-add-pole-form"
            disabled={isSaving}
            className="inline-flex h-11 items-center justify-center gap-2 rounded-lg bg-cyan-500 px-5 text-sm font-black text-white transition hover:bg-cyan-400 disabled:cursor-not-allowed disabled:opacity-60"
          >
            <CheckCircle2 className="h-4 w-4" />
            {isSaving ? 'Saving...' : 'Save Pole'}
          </button>
        </div>
      }
    >
      <form
        id="inventory-add-pole-form"
        onSubmit={submit}
        className="grid gap-5 lg:grid-cols-[1.1fr_0.9fr]"
      >
        <div className="space-y-4">
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Pole ID">
              <TextInput
                required
                value={form.pole_id}
                onChange={(event) => setValue('pole_id', event.target.value)}
                placeholder="P-001"
              />
            </Field>
            <Field label="Parlimen">
              <TextInput
                value={form.parlimen}
                onChange={(event) => setValue('parlimen', event.target.value)}
                placeholder="Auto from map"
              />
            </Field>
            <Field label="Site">
              <TextInput
                value={form.site}
                onChange={(event) => setValue('site', event.target.value)}
                placeholder="Sri Petaling"
              />
            </Field>
            <Field label="Area">
              <TextInput
                value={form.area}
                onChange={(event) => setValue('area', event.target.value)}
                placeholder="Jalan Radin Bagus 4"
              />
            </Field>
            <Field label="Latitude">
              <TextInput
                value={form.lat}
                onChange={(event) => setValue('lat', event.target.value)}
                placeholder="3.096930"
                inputMode="decimal"
              />
            </Field>
            <Field label="Longitude">
              <TextInput
                value={form.lon}
                onChange={(event) => setValue('lon', event.target.value)}
                placeholder="101.692600"
                inputMode="decimal"
              />
            </Field>
            <Field label="Arms">
              <SelectInput
                value={form.arm_count}
                onChange={(event) => setValue('arm_count', event.target.value)}
              >
                {[1, 2, 3, 4].map((value) => (
                  <option key={value} value={value}>
                    {value} arm{value > 1 ? 's' : ''}
                  </option>
                ))}
              </SelectInput>
            </Field>
            <Field label="Status">
              <SelectInput
                value={form.status}
                onChange={(event) => setValue('status', event.target.value)}
              >
                <option value="planned">Planned</option>
                <option value="active">Active</option>
                <option value="maintenance">Maintenance</option>
                <option value="retired">Retired</option>
              </SelectInput>
            </Field>
          </div>
          <Field label="Notes">
            <textarea
              value={form.notes}
              onChange={(event) => setValue('notes', event.target.value)}
              rows={4}
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-semibold text-slate-900 outline-none focus:border-cyan-500 dark:border-white/10 dark:bg-slate-950/70 dark:text-white"
            />
          </Field>
        </div>
        <MapPicker
          boundaries={boundaries}
          value={form}
          onPick={(point) =>
            setForm((current) => ({
              ...current,
              lat: point.lat,
              lon: point.lon,
              parlimen: point.parlimen || current.parlimen,
            }))
          }
        />
      </form>
    </ModalShell>
  );
}

function BindLanternModal({ initial, onClose, onSubmit, isSaving }) {
  const [form, setForm] = useState({ ...INITIAL_LANTERN_FORM, ...(initial || {}) });
  const setValue = (key, value) => setForm((current) => ({ ...current, [key]: value }));
  const submit = (event) => {
    event.preventDefault();
    const payload = {
      ...form,
      pole_id: normalizeUpper(form.pole_id),
      lantern_id: normalizeUpper(form.lantern_id),
      arm_slot: Number(form.arm_slot),
      lantern_model_id: form.lantern_model_id ? Number(form.lantern_model_id) : null,
      rated_power_w: form.rated_power_w ? Number(form.rated_power_w) : null,
      installed_at: form.installed_at || null,
    };
    onSubmit(payload);
  };

  return (
    <ModalShell
      title="Bind Lantern To Pole"
      subtitle="This installs one lantern asset on one pole arm slot."
      icon={Link2}
      onClose={onClose}
      footer={
        <div className="flex flex-col-reverse gap-3 sm:flex-row sm:justify-end">
          <button
            type="button"
            onClick={onClose}
            className="h-11 rounded-lg border border-slate-300 px-4 text-sm font-black text-slate-700 transition hover:bg-slate-100 dark:border-white/10 dark:text-slate-200 dark:hover:bg-white/10"
          >
            Cancel
          </button>
          <button
            type="submit"
            form="inventory-bind-lantern-form"
            disabled={isSaving}
            className="inline-flex h-11 items-center justify-center gap-2 rounded-lg bg-cyan-500 px-5 text-sm font-black text-white transition hover:bg-cyan-400 disabled:cursor-not-allowed disabled:opacity-60"
          >
            <Link2 className="h-4 w-4" />
            {isSaving ? 'Binding...' : 'Bind Lantern'}
          </button>
        </div>
      }
    >
      <form
        id="inventory-bind-lantern-form"
        onSubmit={submit}
        className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3"
      >
        <Field label="Pole ID">
          <TextInput
            required
            value={form.pole_id}
            onChange={(event) => setValue('pole_id', event.target.value)}
          />
        </Field>
        <Field label="Arm Slot">
          <SelectInput
            value={form.arm_slot}
            onChange={(event) => setValue('arm_slot', event.target.value)}
          >
            {[1, 2, 3, 4].map((value) => (
              <option key={value} value={value}>
                Arm {value}
              </option>
            ))}
          </SelectInput>
        </Field>
        <Field label="Lantern ID">
          <TextInput
            required
            value={form.lantern_id}
            onChange={(event) => setValue('lantern_id', event.target.value)}
          />
        </Field>
        <Field label="Model">
          <TextInput
            value={form.model}
            onChange={(event) => setValue('model', event.target.value)}
          />
        </Field>
        <Field label="Brand">
          <TextInput
            value={form.brand}
            onChange={(event) => setValue('brand', event.target.value)}
          />
        </Field>
        <Field label="Serial Number">
          <TextInput
            value={form.serial_number}
            onChange={(event) => setValue('serial_number', event.target.value)}
          />
        </Field>
        <Field label="Rated Power W">
          <TextInput
            value={form.rated_power_w}
            onChange={(event) => setValue('rated_power_w', event.target.value)}
            inputMode="decimal"
          />
        </Field>
        <Field label="Installed At">
          <TextInput
            type="datetime-local"
            value={form.installed_at}
            onChange={(event) => setValue('installed_at', event.target.value)}
          />
        </Field>
        <Field label="Notes">
          <TextInput
            value={form.notes}
            onChange={(event) => setValue('notes', event.target.value)}
          />
        </Field>
      </form>
    </ModalShell>
  );
}

function BindNodeModal({ initial, onClose, onSubmit, isSaving }) {
  const [form, setForm] = useState({ ...INITIAL_NODE_FORM, ...(initial || {}) });
  const setValue = (key, value) => setForm((current) => ({ ...current, [key]: value }));
  const submit = (event) => {
    event.preventDefault();
    onSubmit({
      ...form,
      lantern_id: normalizeUpper(form.lantern_id),
      eui64: normalizeUpper(form.eui64),
    });
  };

  return (
    <ModalShell
      title="Bind Node To Lantern"
      subtitle="This connects the live controller EUI-64 to the installed lantern."
      icon={RadioTower}
      onClose={onClose}
      footer={
        <div className="flex flex-col-reverse gap-3 sm:flex-row sm:justify-end">
          <button
            type="button"
            onClick={onClose}
            className="h-11 rounded-lg border border-slate-300 px-4 text-sm font-black text-slate-700 transition hover:bg-slate-100 dark:border-white/10 dark:text-slate-200 dark:hover:bg-white/10"
          >
            Cancel
          </button>
          <button
            type="submit"
            form="inventory-bind-node-form"
            disabled={isSaving}
            className="inline-flex h-11 items-center justify-center gap-2 rounded-lg bg-cyan-500 px-5 text-sm font-black text-white transition hover:bg-cyan-400 disabled:cursor-not-allowed disabled:opacity-60"
          >
            <RadioTower className="h-4 w-4" />
            {isSaving ? 'Binding...' : 'Bind Node'}
          </button>
        </div>
      }
    >
      <form id="inventory-bind-node-form" onSubmit={submit} className="grid gap-3 sm:grid-cols-2">
        <Field label="Lantern ID">
          <TextInput
            required
            value={form.lantern_id}
            onChange={(event) => setValue('lantern_id', event.target.value)}
          />
        </Field>
        <Field label="EUI-64">
          <TextInput
            required
            value={form.eui64}
            onChange={(event) => setValue('eui64', event.target.value)}
            placeholder="404CCAFFFE56BBB8"
          />
        </Field>
        <Field label="Node Class">
          <SelectInput
            value={form.node_class}
            onChange={(event) => setValue('node_class', event.target.value)}
          >
            <option value="NODE_FTD">NODE FTD</option>
            <option value="NODE_OTBR">NODE OTBR</option>
          </SelectInput>
        </Field>
        <Field label="OTBR ID">
          <TextInput
            value={form.otbr_id}
            onChange={(event) => setValue('otbr_id', event.target.value)}
          />
        </Field>
        <Field label="Group ID">
          <TextInput
            value={form.group_id}
            onChange={(event) => setValue('group_id', event.target.value)}
          />
        </Field>
      </form>
    </ModalShell>
  );
}

function PoleArmSlots({ row, onBindLantern, onBindNode }) {
  const slots = Array.isArray(row?.arm_slots) ? row.arm_slots : [];
  if (!slots.length) return null;

  return (
    <div className="grid gap-2 sm:grid-cols-2">
      {slots.map((slot) => (
        <div
          key={slot.arm_slot}
          className="rounded-lg border border-slate-200 bg-slate-50 p-3 dark:border-white/10 dark:bg-white/[0.03]"
        >
          <div className="flex items-start justify-between gap-3">
            <div>
              <div className="text-sm font-black text-slate-950 dark:text-white">
                Arm {slot.arm_slot}
              </div>
              <div className="mt-1 text-xs font-semibold text-slate-500 dark:text-slate-400">
                {slot.occupied ? slot.lantern_id || 'Installed lantern' : 'Empty slot'}
              </div>
              {slot.eui64 && (
                <div className="mt-1 font-mono text-[11px] text-slate-500 dark:text-slate-400">
                  {slot.eui64}
                </div>
              )}
            </div>
            {slot.occupied ? (
              <button
                type="button"
                onClick={() => onBindNode({ lantern_id: slot.lantern_id || '' })}
                className="h-8 rounded-lg border border-cyan-400/30 px-2 text-xs font-black text-cyan-600 transition hover:bg-cyan-500/10 dark:text-cyan-300"
              >
                Bind Node
              </button>
            ) : (
              <button
                type="button"
                onClick={() => onBindLantern({ pole_id: row.pole_id, arm_slot: slot.arm_slot })}
                className="h-8 rounded-lg border border-emerald-400/30 px-2 text-xs font-black text-emerald-600 transition hover:bg-emerald-500/10 dark:text-emerald-300"
              >
                Bind Lantern
              </button>
            )}
          </div>
        </div>
      ))}
    </div>
  );
}

function RowDetailDrawer({ row, onClose, onBindLantern, onBindNode }) {
  if (!row) return null;

  return (
    <aside className="fixed right-0 top-0 z-[70] flex h-full w-full max-w-xl flex-col border-l border-slate-200 bg-white shadow-2xl dark:border-white/10 dark:bg-[#0b1220]">
      <div className="flex items-start justify-between gap-4 border-b border-slate-200 p-5 dark:border-white/10">
        <div className="min-w-0">
          <h2 className="break-words text-xl font-black text-slate-950 dark:text-white">
            {getRowTitle(row)}
          </h2>
          <p className="mt-1 text-sm font-semibold text-slate-500 dark:text-slate-400">
            {row.asset_chain?.join(' / ') || row.source || 'Inventory asset'}
          </p>
        </div>
        <button
          type="button"
          onClick={onClose}
          className="grid h-10 w-10 shrink-0 place-items-center rounded-lg border border-slate-200 text-slate-500 transition hover:bg-slate-100 dark:border-white/10 dark:hover:bg-white/10"
          aria-label="Close details"
        >
          <X className="h-4 w-4" />
        </button>
      </div>
      <div className="min-h-0 flex-1 space-y-5 overflow-y-auto p-5">
        <div className="flex flex-wrap gap-2">
          <HealthStatusBlock row={row} />
          <Pill className="border-slate-300 bg-slate-100 text-slate-700 dark:border-white/10 dark:bg-white/5 dark:text-slate-200">
            {formatLabel(row.asset_type)}
          </Pill>
          {row.missing_location && (
            <Pill className="border-amber-400/30 bg-amber-500/10 text-amber-700 dark:text-amber-200">
              Missing GPS
            </Pill>
          )}
        </div>

        <div className="grid gap-3 sm:grid-cols-2">
          {[
            ['Pole', row.pole_id],
            ['Lantern', row.lantern_id],
            ['Node / EUI-64', row.eui64 || row.node_id],
            ['Parlimen', row.parlimen],
            ['Site', row.site],
            ['Area', row.area],
            ['Arm Slot', row.arm_slot ? `Arm ${row.arm_slot}` : '-'],
            ['Operational Status', getOperationalStatus(row)],
            ['Last Seen', compactDateTime(row.last_seen_at)],
            ['Pole QR', row.pole?.qr_code_id],
            ['Asset QR', row.asset?.qr_code_id],
          ].map(([label, value]) => (
            <div
              key={label}
              className="rounded-lg border border-slate-200 bg-slate-50 p-3 dark:border-white/10 dark:bg-white/[0.03]"
            >
              <div className="text-xs font-black uppercase tracking-[0.12em] text-slate-500">
                {label}
              </div>
              <div className="mt-1 break-words text-sm font-black text-slate-950 dark:text-white">
                {value || '-'}
              </div>
            </div>
          ))}
        </div>

        <div>
          <div className="mb-2 text-xs font-black uppercase tracking-[0.12em] text-slate-500 dark:text-slate-400">
            Pole Arms
          </div>
          <PoleArmSlots row={row} onBindLantern={onBindLantern} onBindNode={onBindNode} />
        </div>

        <div>
          <div className="mb-2 text-xs font-black uppercase tracking-[0.12em] text-slate-500 dark:text-slate-400">
            Quality Review
          </div>
          <div className="flex flex-wrap gap-2">
            {(row.quality_flags || []).length ? (
              row.quality_flags.map((flag) => (
                <Pill
                  key={flag}
                  className="border-amber-400/30 bg-amber-500/10 text-amber-700 dark:text-amber-200"
                >
                  {formatLabel(flag)}
                </Pill>
              ))
            ) : (
              <Pill className="border-emerald-400/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-200">
                No quality flags
              </Pill>
            )}
          </div>
        </div>

        <div>
          <div className="mb-2 text-xs font-black uppercase tracking-[0.12em] text-slate-500 dark:text-slate-400">
            QR Ready Links
          </div>
          <div className="space-y-2">
            {Object.entries(row.qr_payloads || {}).length ? (
              Object.entries(row.qr_payloads).map(([key, value]) => (
                <div
                  key={key}
                  className="flex items-center gap-2 rounded-lg border border-slate-200 bg-slate-50 p-3 dark:border-white/10 dark:bg-white/[0.03]"
                >
                  <QrCode className="h-4 w-4 shrink-0 text-cyan-500" />
                  <div className="min-w-0">
                    <div className="text-xs font-black uppercase tracking-[0.12em] text-slate-500">
                      {formatLabel(key)}
                    </div>
                    <div className="break-words text-xs font-semibold text-slate-700 dark:text-slate-300">
                      {value}
                    </div>
                  </div>
                </div>
              ))
            ) : (
              <div className="rounded-lg border border-slate-200 bg-slate-50 p-3 text-sm font-semibold text-slate-500 dark:border-white/10 dark:bg-white/[0.03]">
                No QR payloads yet.
              </div>
            )}
          </div>
        </div>
      </div>
    </aside>
  );
}

export default function InventoryDashboard() {
  const queryClient = useQueryClient();
  const addToast = useUiStore((state) => state.addToast);
  const [query, setQuery] = useState('');
  const [typeFilter, setTypeFilter] = useState('all');
  const [qualityFilter, setQualityFilter] = useState('all');
  const [selectedRow, setSelectedRow] = useState(null);
  const [modal, setModal] = useState(null);
  const [page, setPage] = useState(1);

  const dashboardQuery = useQuery({
    queryKey: queryKeys.inventory.dashboard({}),
    queryFn: () => getInventoryDashboard(),
    select: normalizeDashboard,
    refetchInterval: 15_000,
  });

  const boundariesQuery = useQuery({
    queryKey: queryKeys.staticAssets.parliamentBoundaries,
    queryFn: () =>
      fetchOptionalJsonAsset([
        '/data/kuala-lumpur-parlimen.geojson',
        '/data/Kuala_Lumpur_parlimen.geojson',
      ]),
    staleTime: Infinity,
  });

  const invalidateInventory = async () => {
    await queryClient.invalidateQueries({ queryKey: queryKeys.inventory.all });
  };

  const createPoleMutation = useMutation({
    mutationFn: createInventoryPole,
    onSuccess: async () => {
      addToast('Pole created', 'success');
      setModal(null);
      await invalidateInventory();
    },
    onError: (error) =>
      addToast(error?.body?.error || error.message || 'Failed to create pole', 'error'),
  });

  const bindLanternMutation = useMutation({
    mutationFn: (payload) => bindInventoryLanternToPole(payload.pole_id, payload),
    onSuccess: async () => {
      addToast('Lantern bound to pole', 'success');
      setModal(null);
      await invalidateInventory();
    },
    onError: (error) =>
      addToast(error?.body?.error || error.message || 'Failed to bind lantern', 'error'),
  });

  const bindNodeMutation = useMutation({
    mutationFn: (payload) => bindInventoryNodeToLantern(payload.lantern_id, payload),
    onSuccess: async () => {
      addToast('Node bound to lantern', 'success');
      setModal(null);
      await invalidateInventory();
    },
    onError: (error) =>
      addToast(error?.body?.error || error.message || 'Failed to bind node', 'error'),
  });

  const dashboard = dashboardQuery.data || normalizeDashboard();
  const rows = dashboard.rows;

  const filteredRows = useMemo(() => {
    const needle = query.trim().toLowerCase();
    return rows
      .filter(
        (row) =>
          typeFilter === 'all' || row.asset_type === typeFilter || row.node_class === typeFilter,
      )
      .filter((row) => qualityFilter === 'all' || (row.quality_flags || []).includes(qualityFilter))
      .filter((row) => {
        if (!needle) return true;
        return [
          row.pole_id,
          row.lantern_id,
          row.node_id,
          row.eui64,
          row.parlimen,
          row.site,
          row.area,
          row.group_id,
          row.otbr_id,
        ].some((value) => normalize(value).toLowerCase().includes(needle));
      });
  }, [qualityFilter, query, rows, typeFilter]);

  useEffect(() => {
    setPage(1);
  }, [qualityFilter, query, typeFilter]);

  const pageCount = Math.max(1, Math.ceil(filteredRows.length / INVENTORY_PAGE_SIZE));
  const currentPage = Math.min(page, pageCount);
  const visibleRows = useMemo(() => {
    const start = (currentPage - 1) * INVENTORY_PAGE_SIZE;
    return filteredRows.slice(start, start + INVENTORY_PAGE_SIZE);
  }, [currentPage, filteredRows]);

  const qualityOptions = dashboard.filters.quality_flags || [];
  const assetTypes = dashboard.filters.asset_types || [];

  const openBindLantern = (initial = {}) => setModal({ type: 'bind-lantern', initial });
  const openBindNode = (initial = {}) => setModal({ type: 'bind-node', initial });

  return (
    <div className="h-full overflow-auto bg-slate-50 p-4 text-slate-950 dark:bg-[#070d18] dark:text-white sm:p-6">
      <div className="mb-5 flex flex-col gap-4 xl:flex-row xl:items-end xl:justify-between">
        <div>
          <div className="text-xs font-black uppercase tracking-[0.18em] text-cyan-600 dark:text-cyan-300">
            Physical Assets
          </div>
          <h1 className="mt-1 text-3xl font-black tracking-tight">Inventory Dashboard</h1>
          <p className="mt-2 max-w-3xl text-sm font-semibold text-slate-500 dark:text-slate-400">
            Track poles, lanterns, nodes, QR identities, quality flags, and live device binding.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => dashboardQuery.refetch()}
            className="inline-flex h-11 items-center gap-2 rounded-lg border border-slate-300 bg-white px-4 text-sm font-black text-slate-700 transition hover:bg-slate-100 dark:border-white/10 dark:bg-white/5 dark:text-slate-200 dark:hover:bg-white/10"
          >
            <RefreshCw className={`h-4 w-4 ${dashboardQuery.isFetching ? 'animate-spin' : ''}`} />
            Refresh
          </button>
          <button
            type="button"
            onClick={() => setModal({ type: 'add-pole' })}
            className="inline-flex h-11 items-center gap-2 rounded-lg bg-cyan-500 px-4 text-sm font-black text-white transition hover:bg-cyan-400"
          >
            <Plus className="h-4 w-4" />
            Add Pole
          </button>
          <button
            type="button"
            onClick={() => openBindLantern()}
            className="inline-flex h-11 items-center gap-2 rounded-lg bg-slate-950 px-4 text-sm font-black text-white transition hover:bg-slate-800 dark:bg-white dark:text-slate-950 dark:hover:bg-slate-200"
          >
            <Link2 className="h-4 w-4" />
            Bind Lantern
          </button>
          <button
            type="button"
            onClick={() => openBindNode()}
            className="inline-flex h-11 items-center gap-2 rounded-lg border border-cyan-400/30 bg-cyan-500/10 px-4 text-sm font-black text-cyan-700 transition hover:bg-cyan-500/15 dark:text-cyan-200"
          >
            <RadioTower className="h-4 w-4" />
            Bind Node
          </button>
        </div>
      </div>

      {dashboardQuery.isPending && <LoadingState message="Loading inventory..." />}

      {!dashboardQuery.isPending && dashboardQuery.error && (
        <ErrorState
          message={dashboardQuery.error.message}
          onRetry={() => dashboardQuery.refetch()}
        />
      )}

      {!dashboardQuery.isPending && !dashboardQuery.error && (
        <>
          <div className="mb-5 grid gap-3 md:grid-cols-2 xl:grid-cols-6">
            <StatusCard
              icon={<MapPin className="h-5 w-5" />}
              title="Poles"
              value={dashboard.kpis.total_poles || 0}
              tone="cyan"
            />
            <StatusCard
              icon={<CircleDot className="h-5 w-5" />}
              title="Lanterns"
              value={dashboard.kpis.installed_lanterns || 0}
              tone="amber"
            />
            <StatusCard
              icon={<RadioTower className="h-5 w-5" />}
              title="Nodes"
              value={dashboard.kpis.installed_nodes || 0}
              tone="green"
            />
            <StatusCard
              icon={<Boxes className="h-5 w-5" />}
              title="Spares"
              value={dashboard.kpis.spare_assets || 0}
              tone="slate"
            />
            <StatusCard
              icon={<AlertTriangle className="h-5 w-5" />}
              title="Faulty"
              value={dashboard.kpis.faulty_assets || 0}
              tone="red"
            />
            <StatusCard
              icon={<ClipboardCheck className="h-5 w-5" />}
              title="Quality"
              value={dashboard.kpis.quality_warnings || 0}
              tone={dashboard.kpis.quality_warnings ? 'amber' : 'green'}
            />
          </div>

          <div className="mb-4 grid gap-3 lg:grid-cols-[minmax(260px,1fr)_180px_220px]">
            <div className="relative">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <TextInput
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder="Search pole, lantern, EUI-64, parlimen, group"
                className="pl-10"
              />
            </div>
            <SelectInput value={typeFilter} onChange={(event) => setTypeFilter(event.target.value)}>
              <option value="all">All types</option>
              {assetTypes.map((type) => (
                <option key={type} value={type}>
                  {formatLabel(type)}
                </option>
              ))}
            </SelectInput>
            <SelectInput
              value={qualityFilter}
              onChange={(event) => setQualityFilter(event.target.value)}
            >
              <option value="all">All quality</option>
              {qualityOptions.map((flag) => (
                <option key={flag} value={flag}>
                  {formatLabel(flag)}
                </option>
              ))}
            </SelectInput>
          </div>

          <div className="overflow-hidden rounded-xl border border-slate-200 bg-white dark:border-white/10 dark:bg-[#0b1220]">
            <div className="flex items-center justify-between gap-3 border-b border-slate-200 px-4 py-3 text-xs font-black uppercase tracking-[0.12em] text-slate-500 dark:border-white/10">
              <span>
                Showing {visibleRows.length} of {filteredRows.length} filtered,{' '}
                {dashboard.totalRows || rows.length} total
              </span>
              <span>{dashboard.kpis.missing_location || 0} missing GPS</span>
            </div>
            {filteredRows.length === 0 ? (
              <div className="p-8">
                <EmptyState
                  title="No inventory rows found"
                  message="Try changing the search or quality filter."
                />
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full min-w-[1120px] text-left text-sm">
                  <thead className="bg-slate-50 text-xs font-black uppercase tracking-[0.12em] text-slate-500 dark:bg-white/[0.03]">
                    <tr>
                      <th className="px-4 py-3">Pole</th>
                      <th className="px-4 py-3">Lantern</th>
                      <th className="px-4 py-3">Node / EUI-64</th>
                      <th className="px-4 py-3">Type</th>
                      <th className="px-4 py-3">Location</th>
                      <th className="px-4 py-3">Health</th>
                      <th className="px-4 py-3">Quality</th>
                      <th className="px-4 py-3">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200 dark:divide-white/10">
                    {visibleRows.map((row) => (
                      <tr
                        key={row.row_id || `${row.pole_id}-${row.lantern_id}-${row.eui64}`}
                        className="transition hover:bg-slate-50 dark:hover:bg-white/[0.03]"
                      >
                        <td className="px-4 py-3">
                          <button
                            type="button"
                            onClick={() => setSelectedRow(row)}
                            className="font-black text-cyan-700 hover:text-cyan-500 dark:text-cyan-200"
                          >
                            {row.pole_id || 'Unassigned'}
                          </button>
                          <div className="mt-1 text-xs font-semibold text-slate-500">
                            {row.arm_slot
                              ? `Arm ${row.arm_slot}`
                              : row.arm_count
                                ? `${row.arm_count} arms`
                                : '-'}
                          </div>
                        </td>
                        <td className="px-4 py-3 font-semibold text-slate-700 dark:text-slate-200">
                          {row.lantern_id || '-'}
                        </td>
                        <td className="px-4 py-3">
                          <div className="font-mono text-xs font-black text-slate-700 dark:text-slate-200">
                            {row.eui64 || row.node_id || '-'}
                          </div>
                          <div className="mt-1 text-xs text-slate-500">
                            {row.otbr_id || row.group_id || '-'}
                          </div>
                        </td>
                        <td className="px-4 py-3">
                          <Pill className="border-slate-300 bg-slate-100 text-slate-700 dark:border-white/10 dark:bg-white/5 dark:text-slate-200">
                            {formatLabel(row.asset_type || row.node_class)}
                          </Pill>
                        </td>
                        <td className="px-4 py-3">
                          <div className="font-semibold text-slate-700 dark:text-slate-200">
                            {row.parlimen || '-'}
                          </div>
                          <div className="mt-1 text-xs text-slate-500">
                            {getLocation(row)
                              ? `${Number(row.lat).toFixed(5)}, ${Number(row.lon).toFixed(5)}`
                              : 'Missing GPS'}
                          </div>
                        </td>
                        <td className="px-4 py-3">
                          <HealthStatusBlock row={row} />
                        </td>
                        <td className="px-4 py-3">
                          <div className="flex flex-wrap gap-1.5">
                            {(row.quality_flags || []).length ? (
                              row.quality_flags.slice(0, 2).map((flag) => (
                                <Pill
                                  key={flag}
                                  className="border-amber-400/30 bg-amber-500/10 text-amber-700 dark:text-amber-200"
                                >
                                  {formatLabel(flag)}
                                </Pill>
                              ))
                            ) : (
                              <Pill className="border-emerald-400/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-200">
                                Clean
                              </Pill>
                            )}
                          </div>
                        </td>
                        <td className="px-4 py-3">
                          <div className="flex flex-wrap gap-2">
                            <button
                              type="button"
                              onClick={() => setSelectedRow(row)}
                              className="h-9 rounded-lg border border-slate-300 px-3 text-xs font-black text-slate-700 transition hover:bg-slate-100 dark:border-white/10 dark:text-slate-200 dark:hover:bg-white/10"
                            >
                              Open
                            </button>
                            {row.pole_id && (
                              <button
                                type="button"
                                onClick={() =>
                                  openBindLantern({
                                    pole_id: row.pole_id,
                                    arm_slot: row.arm_slot || 1,
                                  })
                                }
                                className="h-9 rounded-lg border border-cyan-400/30 px-3 text-xs font-black text-cyan-700 transition hover:bg-cyan-500/10 dark:text-cyan-200"
                              >
                                Lantern
                              </button>
                            )}
                            {row.lantern_id && (
                              <button
                                type="button"
                                onClick={() => openBindNode({ lantern_id: row.lantern_id })}
                                className="h-9 rounded-lg border border-emerald-400/30 px-3 text-xs font-black text-emerald-700 transition hover:bg-emerald-500/10 dark:text-emerald-200"
                              >
                                Node
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            {filteredRows.length > INVENTORY_PAGE_SIZE && (
              <div className="flex flex-col gap-2 border-t border-slate-200 px-4 py-3 text-xs font-black text-slate-500 dark:border-white/10 sm:flex-row sm:items-center sm:justify-between">
                <span>
                  Page {currentPage} of {pageCount}
                </span>
                <div className="flex gap-2">
                  <button
                    type="button"
                    disabled={currentPage <= 1}
                    onClick={() => setPage((value) => Math.max(1, value - 1))}
                    className="h-9 rounded-lg border border-slate-300 px-3 transition hover:bg-slate-100 disabled:cursor-not-allowed disabled:opacity-40 dark:border-white/10 dark:hover:bg-white/10"
                  >
                    Previous
                  </button>
                  <button
                    type="button"
                    disabled={currentPage >= pageCount}
                    onClick={() => setPage((value) => Math.min(pageCount, value + 1))}
                    className="h-9 rounded-lg border border-slate-300 px-3 transition hover:bg-slate-100 disabled:cursor-not-allowed disabled:opacity-40 dark:border-white/10 dark:hover:bg-white/10"
                  >
                    Next
                  </button>
                </div>
              </div>
            )}
          </div>
        </>
      )}

      <RowDetailDrawer
        row={selectedRow}
        onClose={() => setSelectedRow(null)}
        onBindLantern={(initial) => {
          setSelectedRow(null);
          openBindLantern(initial);
        }}
        onBindNode={(initial) => {
          setSelectedRow(null);
          openBindNode(initial);
        }}
      />

      {modal?.type === 'add-pole' && (
        <AddPoleModal
          boundaries={boundariesQuery.data}
          onClose={() => setModal(null)}
          onSubmit={(payload) => createPoleMutation.mutate(payload)}
          isSaving={createPoleMutation.isPending}
        />
      )}
      {modal?.type === 'bind-lantern' && (
        <BindLanternModal
          initial={modal.initial}
          onClose={() => setModal(null)}
          onSubmit={(payload) => bindLanternMutation.mutate(payload)}
          isSaving={bindLanternMutation.isPending}
        />
      )}
      {modal?.type === 'bind-node' && (
        <BindNodeModal
          initial={modal.initial}
          onClose={() => setModal(null)}
          onSubmit={(payload) => bindNodeMutation.mutate(payload)}
          isSaving={bindNodeMutation.isPending}
        />
      )}
    </div>
  );
}
