/* eslint-disable react/prop-types */
import {
  AlertTriangle,
  CheckCircle2,
  ChevronLeft,
  Code2,
  FlaskConical,
  GripHorizontal,
  Loader2,
  Search,
  Send,
  Undo2,
  X,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  getSimulationLantern,
  getSimulationStatus,
  listSimulationGroups,
  listSimulationLanterns,
  listSimulationParliaments,
  sendSimulatedHeartbeat,
  simulationErrorMessage,
  testSimulatedHeartbeat,
  undoSimulation,
} from '../../api/simulation';
import SimulationHistory from './SimulationHistory';
import useAsyncRequest from './useAsyncRequest';
import { ruleDisplayName } from '../../utils/problemNames';
import {
  ACK_CODE_OPTIONS,
  buildPreviewEvent,
  emptyFields,
  fieldsFromLastReading,
  confirmationProgress,
  lifecycleActionName,
  fieldsFromEvent,
  lifecycleName,
  mapDisplayFor,
  matchingPreset,
  panelRowFor,
  PRESET_GROUPS,
  PRESETS,
  qualityText,
  SIMULATION_GATEWAY_ID,
  STATUS_FIELDS,
  TELEMETRY_FIELDS,
} from './simulationMessage';

/*
 * Heartbeat simulator window (toggled with the F key, see App.jsx).
 *
 * Pick a SELMOS lantern (area -> street group -> lantern), type a heartbeat in
 * the s3-gateway Kafka format, and either Test it (the rule engine's full
 * verdict, nothing saved) or Send it (through the Kafka consumer's handler,
 * so the live map and alerts change). Undo puts a sent lantern back.
 */

const POSITION_KEY = 'heartbeat_simulator_position';
const WIDTH = 460;

const readPosition = () => {
  try {
    const parsed = JSON.parse(window.localStorage.getItem(POSITION_KEY) || 'null');
    if (parsed && Number.isFinite(parsed.x) && Number.isFinite(parsed.y)) return parsed;
  } catch {
    // storage unavailable: fall back to the default corner
  }
  return null;
};

const writePosition = (position) => {
  try {
    window.localStorage.setItem(POSITION_KEY, JSON.stringify(position));
  } catch {
    // per-viewer convenience only
  }
};

const clampPosition = ({ x, y }) => {
  const maxX = Math.max(8, window.innerWidth - Math.min(WIDTH, window.innerWidth - 16) - 8);
  const maxY = Math.max(8, window.innerHeight - 120);
  return { x: Math.min(Math.max(8, x), maxX), y: Math.min(Math.max(8, y), maxY) };
};

const defaultPosition = () => clampPosition({ x: window.innerWidth - WIDTH - 24, y: 72 });

const HEALTH_TONE = {
  NORMAL: 'border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300',
  UNDER_VOLTAGE: 'border-amber-500/40 bg-amber-500/10 text-amber-700 dark:text-amber-300',
  SUSPECT: 'border-amber-500/40 bg-amber-500/10 text-amber-700 dark:text-amber-300',
  UNKNOWN: 'border-slate-400/40 bg-slate-500/10 text-slate-600 dark:text-slate-300',
};
const FAULT_TONE = 'border-rose-500/40 bg-rose-500/10 text-rose-700 dark:text-rose-300';

const toneFor = (health) => HEALTH_TONE[health] || FAULT_TONE;

function stateLabel(ruleState) {
  if (!ruleState) return 'No reading yet';
  const name = ruleDisplayName(ruleState.rule_id);
  if (ruleState.lifecycle_status === 'ACTIVE' && name) return name;
  if (ruleState.lifecycle_status === 'CANDIDATE' && name) return `Maybe: ${name}`;
  return name || lifecycleName(ruleState.lifecycle_status);
}

const fmtTime = (value) => {
  if (!value) return '—';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '—';
  return date.toLocaleString('en-MY', {
    day: '2-digit',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
};

const inputClass =
  'h-8 w-full rounded-md border border-slate-300 bg-white px-2 text-[12px] text-slate-900 outline-none focus:border-cyan-500 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100';

function SectionTitle({ step, children, action }) {
  return (
    <div className="mb-1.5 flex items-center justify-between gap-2">
      <div className="flex items-center gap-2 text-[11px] font-black uppercase tracking-wide text-slate-500 dark:text-slate-400">
        <span className="grid h-4 w-4 place-items-center rounded-full bg-slate-200 text-[10px] text-slate-700 dark:bg-slate-700 dark:text-slate-200">
          {step}
        </span>
        {children}
      </div>
      {action}
    </div>
  );
}

function FilterBox({ value, onChange, placeholder }) {
  return (
    <div className="relative mb-1.5">
      <Search className="pointer-events-none absolute left-2 top-2 h-4 w-4 text-slate-400" />
      <input
        value={value}
        onChange={(event) => onChange(event.target.value)}
        placeholder={placeholder}
        className={`${inputClass} pl-7`}
      />
    </div>
  );
}

function FieldInput({ field, value, onChange }) {
  const id = `sim-field-${field.key}`;
  return (
    <label htmlFor={id} className="block min-w-0">
      <span className="flex items-baseline justify-between gap-1 text-[11px] font-bold text-slate-600 dark:text-slate-300">
        <span className="truncate">
          {field.label}
          {field.unit ? ` (${field.unit})` : ''}
        </span>
      </span>
      <span className="block truncate font-mono text-[9.5px] text-slate-400">{field.path}</span>
      {field.options ? (
        <select
          id={id}
          value={value === '' || value === null || value === undefined ? '' : String(value)}
          onChange={(event) =>
            onChange(event.target.value === '' ? '' : Number(event.target.value))
          }
          className={inputClass}
        >
          <option value="">— (blank)</option>
          {field.options.map((option) => (
            <option key={option.value} value={String(option.value)}>
              {option.label}
            </option>
          ))}
        </select>
      ) : (
        <input
          id={id}
          type={field.text ? 'text' : 'number'}
          step={field.step}
          value={value ?? ''}
          onChange={(event) => onChange(event.target.value)}
          className={inputClass}
        />
      )}
    </label>
  );
}

function DetailRow({ label, children }) {
  return (
    <div className="grid grid-cols-[132px_1fr] gap-2 border-t border-slate-200 py-1 text-[11.5px] first:border-t-0 dark:border-slate-800">
      <div className="font-bold text-slate-500 dark:text-slate-400">{label}</div>
      <div className="min-w-0 break-words text-slate-800 dark:text-slate-100">{children}</div>
    </div>
  );
}

function ResultCard({ result, onUndo, busy }) {
  const verdict = result.verdict || {};
  const quality = verdict.quality;
  const accepted = quality?.status === 'VALID';
  const mapDisplay = mapDisplayFor(result);
  // The engine believes the lamp command in the message over the timetable,
  // so a lit lamp the timetable wants off is "normal ON" unless the command
  // is 0 -- the usual surprise when testing a day burner.
  const commandOverridesTimetable =
    accepted &&
    verdict.command?.source === 'raw_lamp_ctrl' &&
    verdict.expected?.expected_on === false &&
    ['ON', 'DIM'].includes(verdict.command?.effective_command) &&
    ['ON', 'DIM'].includes(verdict.lamp_actual_state);
  const name = ruleDisplayName(verdict.rule_id);
  const headline = !accepted
    ? 'Reading ignored'
    : name || (verdict.rule_id ? 'Other problem' : 'No rule matched this reading');
  const health = !accepted ? 'UNKNOWN' : verdict.health_status;
  const before = verdict.lifecycle_before || {};
  const after = verdict.lifecycle_after || {};
  const progress = confirmationProgress(verdict);
  const others = (verdict.candidates || []).filter((entry) => entry.rule_id !== verdict.rule_id);
  const [showMessage, setShowMessage] = useState(false);

  return (
    <div className="rounded-lg border border-slate-200 bg-white p-2.5 dark:border-slate-700 dark:bg-slate-900/70">
      <div className={`flex items-start gap-2 rounded-md border px-2.5 py-2 ${toneFor(health)}`}>
        {health === 'NORMAL' ? (
          <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
        ) : (
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
        )}
        <div className="min-w-0">
          <div className="text-[14px] font-black leading-tight">{headline}</div>
          <div className="mt-0.5 text-[11px] font-semibold opacity-90">
            {result.written
              ? 'Sent to the live system. The map shows it within about 30 seconds.'
              : 'Test only. The lantern and the map were not changed.'}
          </div>
        </div>
      </div>

      {commandOverridesTimetable ? (
        <div className="mt-2 rounded-md border border-amber-500/40 bg-amber-500/10 px-2 py-1.5 text-[11px] font-semibold text-amber-800 dark:text-amber-200">
          The timetable says OFF, but this message&apos;s lamp command is ON, and the rule engine
          believes the lamp command. A day burner needs Lamp command = 0 (use the &ldquo;Light on
          during the day&rdquo; preset).
        </div>
      ) : null}

      <div className="mt-2">
        <DetailRow label="Map shows">
          <b>{mapDisplay.text}</b>
          {mapDisplay.note ? (
            <div className="text-slate-500 dark:text-slate-400">{mapDisplay.note}</div>
          ) : null}
        </DetailRow>
        <DetailRow label="Right panel">{panelRowFor(result)}</DetailRow>
        <DetailRow label="Reading">{qualityText(quality)}</DetailRow>
        {!result.normalized?.parse_ok && result.normalized?.parse_errors?.length ? (
          <DetailRow label="Problems in message">
            {result.normalized.parse_errors.join(', ')}
          </DetailRow>
        ) : null}
        <DetailRow label="Timetable says">
          {verdict.expected?.expected_on === true
            ? 'Should be ON'
            : verdict.expected?.expected_on === false
              ? 'Should be OFF'
              : 'Unknown'}
        </DetailRow>
        <DetailRow label="Lamp command">
          {verdict.command?.effective_command || '—'}
          <span className="text-slate-400">
            {verdict.command?.source === 'raw_lamp_ctrl'
              ? ' (from the lamp command field)'
              : verdict.command?.source
                ? ` (from ${verdict.command.source})`
                : ''}
          </span>
        </DetailRow>
        <DetailRow label="Lamp measured">{verdict.lamp_actual_state || '—'}</DetailRow>
        <DetailRow label="Lantern state">
          {lifecycleName(before.status)}
          {before.active_rule_id
            ? ` (${ruleDisplayName(before.active_rule_id) || before.active_rule_id})`
            : ''}
          {' → '}
          <b>{lifecycleName(after.status)}</b>
          {after.active_rule_id
            ? ` (${ruleDisplayName(after.active_rule_id) || after.active_rule_id})`
            : ''}
          <div className="text-slate-500 dark:text-slate-400">
            {lifecycleActionName(after.action)}
            {progress
              ? ` · ${ruleDisplayName(progress.ruleId) || progress.ruleId} ${progress.seen} of ${progress.needed} in a row`
              : ''}
          </div>
        </DetailRow>
        <DetailRow label="Power cut alarm">
          {verdict.power_loss?.status_before || 'NORMAL'} →{' '}
          {verdict.power_loss?.status_after || 'NORMAL'}
        </DetailRow>
        {others.length ? (
          <DetailRow label="Also matched">
            {others.map((entry) => ruleDisplayName(entry.rule_id) || entry.rule_id).join(', ')}
          </DetailRow>
        ) : null}
        <DetailRow label="Reading time">
          {fmtTime(result.normalized?.source_timestamp)}
          <span className="text-slate-400">
            {result.normalized?.timestamp_source === 'transport'
              ? ' (lantern clock unusable, Kafka time used)'
              : ''}
          </span>
        </DetailRow>
        <DetailRow label="Judged at">
          {fmtTime(result.evaluated_at)}
          {result.clock_overridden ? ' (test clock)' : ''}
        </DetailRow>
        <DetailRow label="Technical">
          <span className="font-mono text-[10.5px] text-slate-500 dark:text-slate-400">
            rule {verdict.rule_id || '—'} · {after.status} · {after.action}
            {' · '}key {result.kafka?.key} · topic {result.kafka?.topic} (not published)
            {result.observation_id ? ` · observation ${result.observation_id}` : ''}
          </span>
        </DetailRow>
      </div>

      <div className="mt-2 flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={() => setShowMessage((value) => !value)}
          className="inline-flex items-center gap-1 rounded-md border border-slate-300 px-2 py-1 text-[11px] font-bold text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
        >
          <Code2 className="h-3.5 w-3.5" /> {showMessage ? 'Hide message' : 'Message used'}
        </button>
        {result.written ? (
          <button
            type="button"
            disabled={Boolean(busy)}
            onClick={onUndo}
            className="inline-flex items-center gap-1 rounded-md border border-amber-500/50 px-2 py-1 text-[11px] font-bold text-amber-700 hover:bg-amber-500/10 disabled:opacity-50 dark:text-amber-300"
          >
            <Undo2 className="h-3.5 w-3.5" /> Undo this lantern
          </button>
        ) : null}
      </div>
      {showMessage ? (
        <pre className="mt-2 max-h-56 overflow-auto rounded-md bg-slate-950 p-2 text-[10.5px] leading-snug text-slate-100">
          {JSON.stringify(result.event, null, 2)}
        </pre>
      ) : null}
    </div>
  );
}

export default function HeartbeatSimulator({ open, onClose }) {
  const [position, setPosition] = useState(() => readPosition() || defaultPosition());
  const dragRef = useRef(null);

  const [statusTick, setStatusTick] = useState(0);
  const [listTick, setListTick] = useState(0);
  const [parliamentId, setParliamentId] = useState('');
  const [groupId, setGroupId] = useState('');
  const [nodeId, setNodeId] = useState('');
  const [groupFilter, setGroupFilter] = useState('');
  const [lanternFilter, setLanternFilter] = useState('');

  const [fields, setFields] = useState(emptyFields);
  // The preset the form still matches, so its row and explanation show.
  const matchedPreset = useMemo(() => matchingPreset(fields), [fields]);
  const [gatewayId, setGatewayId] = useState(SIMULATION_GATEWAY_ID);
  const [ageSeconds, setAgeSeconds] = useState(0);
  const [clockLost, setClockLost] = useState(false);
  const [jsonMode, setJsonMode] = useState(false);
  const [jsonText, setJsonText] = useState('');
  const [keepMessageTime, setKeepMessageTime] = useState(false);
  const [useTestClock, setUseTestClock] = useState(false);
  const [testClock, setTestClock] = useState('');
  const [ignoreState, setIgnoreState] = useState(false);

  const [busy, setBusy] = useState(null);
  const [result, setResult] = useState(null);
  const [error, setError] = useState(null);
  const [confirmSend, setConfirmSend] = useState(false);
  const [notice, setNotice] = useState(null);
  const [tab, setTab] = useState('simulate');
  const [historyTick, setHistoryTick] = useState(0);

  const status = useAsyncRequest(open ? (options) => getSimulationStatus(options) : null, [
    open,
    statusTick,
  ]);
  const parliaments = useAsyncRequest(
    open ? (options) => listSimulationParliaments(options) : null,
    [open],
  );
  const groups = useAsyncRequest(
    open && parliamentId ? (options) => listSimulationGroups(parliamentId, options) : null,
    [open, parliamentId],
  );
  const lanterns = useAsyncRequest(
    open && parliamentId && groupId
      ? (options) => listSimulationLanterns(parliamentId, groupId, options)
      : null,
    [open, parliamentId, groupId, listTick],
  );
  const lantern = useAsyncRequest(
    open && nodeId ? (options) => getSimulationLantern(nodeId, options) : null,
    [open, nodeId, listTick],
  );
  const lanternInfo = lantern.data;

  // A newly picked lantern starts from its own last real reading.
  const filledFor = useRef(null);
  useEffect(() => {
    // Only the lantern now selected: while a newly chosen one loads, the
    // previous lantern's data is still here and must not fill the form.
    if (!lanternInfo || String(lanternInfo.node_id).toUpperCase() !== String(nodeId).toUpperCase())
      return;
    if (filledFor.current === lanternInfo.node_id) return;
    filledFor.current = lanternInfo.node_id;
    setFields(fieldsFromLastReading(lanternInfo.last_reading));
    setResult(null);
    setError(null);
    setJsonMode(false);
  }, [lanternInfo, nodeId]);

  const preview = useMemo(
    () =>
      nodeId
        ? buildPreviewEvent({
            nodeId: lanternInfo?.node_id || nodeId,
            fields,
            readingMs:
              (useTestClock && testClock ? new Date(testClock).getTime() : Date.now()) -
              Number(ageSeconds || 0) * 1000,
            gatewayId,
            clockLost,
          })
        : null,
    [ageSeconds, clockLost, fields, gatewayId, lanternInfo, nodeId, testClock, useTestClock],
  );

  const toggleJsonMode = () => {
    if (!jsonMode && preview) setJsonText(JSON.stringify(preview, null, 2));
    setJsonMode((value) => !value);
  };

  const onDragStart = (event) => {
    if (event.button !== 0) return;
    dragRef.current = { startX: event.clientX, startY: event.clientY, origin: position };
    event.currentTarget.setPointerCapture?.(event.pointerId);
  };
  const onDragMove = (event) => {
    const drag = dragRef.current;
    if (!drag) return;
    setPosition(
      clampPosition({
        x: drag.origin.x + event.clientX - drag.startX,
        y: drag.origin.y + event.clientY - drag.startY,
      }),
    );
  };
  const onDragEnd = () => {
    if (!dragRef.current) return;
    dragRef.current = null;
    setPosition((current) => {
      writePosition(current);
      return current;
    });
  };

  useEffect(() => {
    const onResize = () => setPosition((current) => clampPosition(current));
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  const payload = useCallback(
    (mode) => {
      const body = {
        node_id: lanternInfo?.node_id || nodeId,
        age_seconds: Number(ageSeconds || 0),
      };
      if (jsonMode) {
        body.event = jsonText;
        body.keep_message_time = keepMessageTime;
      } else {
        body.fields = fields;
        body.gateway_id = gatewayId;
        body.clock_lost = clockLost;
      }
      if (mode === 'test') {
        if (useTestClock && testClock) body.evaluate_at = new Date(testClock).toISOString();
        body.ignore_current_state = ignoreState;
      }
      return body;
    },
    [
      ageSeconds,
      clockLost,
      fields,
      gatewayId,
      ignoreState,
      jsonMode,
      jsonText,
      keepMessageTime,
      lanternInfo,
      nodeId,
      testClock,
      useTestClock,
    ],
  );

  const run = async (mode) => {
    setBusy(mode);
    setError(null);
    setNotice(null);
    setConfirmSend(false);
    try {
      const response =
        mode === 'test'
          ? await testSimulatedHeartbeat(payload('test'))
          : await sendSimulatedHeartbeat(payload('send'));
      setResult(response);
      setHistoryTick((value) => value + 1);
      if (mode === 'send') {
        setStatusTick((value) => value + 1);
        setListTick((value) => value + 1);
      }
    } catch (err) {
      setError(simulationErrorMessage(err));
    } finally {
      setBusy(null);
    }
  };

  const undo = async ({ all = false, node = null } = {}) => {
    setBusy('undo');
    setError(null);
    setNotice(null);
    try {
      const response = await undoSimulation(
        all ? { all: true } : { node_id: node || lanternInfo?.node_id || nodeId },
      );
      setNotice(
        `Put back ${response.undone_lanterns} lantern(s) and removed ${response.deleted_readings} simulated reading(s).`,
      );
      setResult(null);
      setStatusTick((value) => value + 1);
      setListTick((value) => value + 1);
      setHistoryTick((value) => value + 1);
    } catch (err) {
      setError(simulationErrorMessage(err));
    } finally {
      setBusy(null);
    }
  };

  // From the History tab: open a lantern in the form as it is now...
  const openLanternFromHistory = (node) => {
    filledFor.current = null;
    setNodeId(node);
    setResult(null);
    setError(null);
    setNotice(null);
    setJsonMode(false);
    setTab('simulate');
  };

  // ...or with the exact values of a past reading.
  const loadValuesFromHistory = (entry, node) => {
    const restored = fieldsFromEvent(entry.event);
    filledFor.current = String(node).toUpperCase();
    setNodeId(node);
    setFields(restored.fields);
    setGatewayId(restored.gatewayId);
    setClockLost(restored.clockLost);
    setJsonMode(false);
    setResult(null);
    setError(null);
    setNotice(
      `Loaded the values from ${entry.mode === 'test' ? 'a test' : 'a sent reading'}. Press Test or Send to run them again.`,
    );
    setTab('simulate');
  };

  const groupRows = useMemo(() => {
    const rows = groups.data?.groups || [];
    const filter = groupFilter.trim().toUpperCase();
    return filter ? rows.filter((row) => row.group_id.toUpperCase().includes(filter)) : rows;
  }, [groupFilter, groups.data]);

  const lanternRows = useMemo(() => {
    const rows = lanterns.data?.lanterns || [];
    const filter = lanternFilter.trim().toUpperCase();
    return filter
      ? rows.filter((row) => `${row.lantern_id} ${row.node_id}`.toUpperCase().includes(filter))
      : rows;
  }, [lanternFilter, lanterns.data]);

  const openSims = status.data?.open_simulations || [];
  const selmosOn = status.data?.selmos_ingest_enabled === true;
  const sendBlocked = lanternInfo?.kafka_active === true;
  const parliamentName =
    (parliaments.data?.parliaments || []).find((row) => row.parliament_id === parliamentId)
      ?.parliament || parliamentId;

  if (!open) return null;

  return (
    <div
      role="dialog"
      aria-label="Heartbeat simulator"
      className="fixed z-[70] flex flex-col overflow-hidden rounded-xl border border-slate-300 bg-slate-50 text-slate-900 shadow-2xl dark:border-slate-700 dark:bg-[#0b1322] dark:text-slate-100"
      style={{
        left: position.x,
        top: position.y,
        width: `min(${WIDTH}px, calc(100vw - 16px))`,
        // Measured from where the window sits, so its bottom -- and the
        // Test / Send bar -- never hangs off the screen.
        maxHeight: `calc(100vh - ${position.y + 12}px)`,
      }}
    >
      <div
        className="flex cursor-move select-none items-center gap-2 border-b border-slate-200 bg-white px-3 py-2 dark:border-slate-800 dark:bg-[#0e1829]"
        onPointerDown={onDragStart}
        onPointerMove={onDragMove}
        onPointerUp={onDragEnd}
        onPointerCancel={onDragEnd}
      >
        <GripHorizontal className="h-4 w-4 text-slate-400" />
        <FlaskConical className="h-4 w-4 text-cyan-600 dark:text-cyan-400" />
        <div className="min-w-0 flex-1">
          <div className="text-[13px] font-black leading-tight">Heartbeat simulator</div>
          <div className="truncate text-[10.5px] font-semibold text-slate-500 dark:text-slate-400">
            SELMOS lanterns · s3 gateway Kafka message · press F to hide
          </div>
        </div>
        <button
          type="button"
          onPointerDown={(event) => event.stopPropagation()}
          onClick={onClose}
          className="rounded-md p-1 text-slate-500 hover:bg-slate-100 hover:text-slate-900 dark:hover:bg-slate-800 dark:hover:text-white"
          aria-label="Close simulator"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      <div className="flex gap-1 border-b border-slate-200 bg-white px-3 pt-1.5 dark:border-slate-800 dark:bg-[#0e1829]">
        {[
          { id: 'simulate', label: 'Simulate' },
          { id: 'history', label: 'History', badge: openSims.length },
        ].map((item) => (
          <button
            key={item.id}
            type="button"
            onClick={() => setTab(item.id)}
            className={`-mb-px inline-flex items-center gap-1.5 border-b-2 px-2.5 py-1.5 text-[12px] font-black ${
              tab === item.id
                ? 'border-cyan-500 text-cyan-700 dark:text-cyan-300'
                : 'border-transparent text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-100'
            }`}
          >
            {item.label}
            {item.badge ? (
              <span
                className="rounded-full bg-amber-500/20 px-1.5 text-[10px] text-amber-700 dark:text-amber-300"
                title="Lanterns showing simulated readings now"
              >
                {item.badge}
              </span>
            ) : null}
          </button>
        ))}
      </div>

      <div className="min-h-0 flex-1 space-y-3 overflow-y-auto px-3 py-2.5">
        {tab === 'history' ? (
          <>
            {error ? (
              <div className="rounded-md border border-rose-500/40 bg-rose-500/10 px-2 py-1.5 text-[11.5px] font-semibold text-rose-700 dark:text-rose-300">
                {error}
              </div>
            ) : null}
            {notice ? (
              <div className="rounded-md border border-emerald-500/40 bg-emerald-500/10 px-2 py-1.5 text-[11.5px] font-semibold text-emerald-700 dark:text-emerald-300">
                {notice}
              </div>
            ) : null}
            <SimulationHistory
              open={open && tab === 'history'}
              refreshKey={historyTick}
              busy={busy}
              onOpenLantern={openLanternFromHistory}
              onUseValues={loadValuesFromHistory}
              onUndo={(node) => undo({ node })}
            />
          </>
        ) : (
          <>
            <div
              className={`rounded-md border px-2 py-1.5 text-[11px] font-semibold ${
                selmosOn
                  ? 'border-amber-500/40 bg-amber-500/10 text-amber-800 dark:text-amber-200'
                  : 'border-slate-300 bg-white text-slate-600 dark:border-slate-700 dark:bg-slate-900/60 dark:text-slate-300'
              }`}
            >
              {status.loading && !status.data
                ? 'Checking…'
                : selmosOn
                  ? 'The SELMOS feed is still on, so its next reading can replace a simulated one.'
                  : 'The SELMOS feed is off. Simulated readings stay until you undo them.'}
              {openSims.length ? (
                <div className="mt-1 flex items-center justify-between gap-2">
                  <span>{openSims.length} lantern(s) currently showing simulated readings.</span>
                  <button
                    type="button"
                    disabled={Boolean(busy)}
                    onClick={() => undo({ all: true })}
                    className="inline-flex items-center gap-1 rounded border border-amber-500/50 px-1.5 py-0.5 text-[10.5px] font-black text-amber-700 hover:bg-amber-500/10 disabled:opacity-50 dark:text-amber-300"
                  >
                    <Undo2 className="h-3 w-3" /> Undo all
                  </button>
                </div>
              ) : null}
            </div>

            {!nodeId ? (
              <>
                <div>
                  <SectionTitle step="1">Area</SectionTitle>
                  <select
                    value={parliamentId}
                    onChange={(event) => {
                      setParliamentId(event.target.value);
                      setGroupId('');
                      setGroupFilter('');
                    }}
                    className={inputClass}
                  >
                    <option value="">
                      {parliaments.loading ? 'Loading areas…' : 'Choose an area'}
                    </option>
                    {(parliaments.data?.parliaments || []).map((row) => (
                      <option key={row.parliament_id} value={row.parliament_id}>
                        {row.parliament} · {row.lantern_count.toLocaleString()} lanterns
                      </option>
                    ))}
                  </select>
                  {parliaments.error ? (
                    <div className="mt-1 text-[11px] text-rose-500">{parliaments.error}</div>
                  ) : null}
                </div>

                {parliamentId && !groupId ? (
                  <div>
                    <SectionTitle step="2">Street group</SectionTitle>
                    <FilterBox
                      value={groupFilter}
                      onChange={setGroupFilter}
                      placeholder="Search groups…"
                    />
                    <div className="max-h-56 overflow-y-auto rounded-md border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900/50">
                      {groups.loading ? (
                        <div className="p-2 text-[11px] text-slate-500">Loading groups…</div>
                      ) : null}
                      {groups.error ? (
                        <div className="p-2 text-[11px] text-rose-500">{groups.error}</div>
                      ) : null}
                      {groupRows.map((row) => (
                        <button
                          key={row.group_id}
                          type="button"
                          onClick={() => {
                            setGroupId(row.group_id);
                            setLanternFilter('');
                          }}
                          className="flex w-full items-center justify-between border-b border-slate-100 px-2 py-1.5 text-left text-[12px] last:border-b-0 hover:bg-cyan-500/10 dark:border-slate-800"
                        >
                          <span className="font-bold">{row.group_id}</span>
                          <span className="text-[11px] text-slate-500">
                            {row.lantern_count} lanterns
                          </span>
                        </button>
                      ))}
                      {!groups.loading && groups.data && !groupRows.length ? (
                        <div className="p-2 text-[11px] text-slate-500">No groups match.</div>
                      ) : null}
                    </div>
                  </div>
                ) : null}

                {parliamentId && groupId ? (
                  <div>
                    <SectionTitle
                      step="3"
                      action={
                        <button
                          type="button"
                          onClick={() => setGroupId('')}
                          className="inline-flex items-center text-[11px] font-bold text-cyan-700 hover:underline dark:text-cyan-400"
                        >
                          <ChevronLeft className="h-3.5 w-3.5" /> {groupId}
                        </button>
                      }
                    >
                      Lantern
                    </SectionTitle>
                    <FilterBox
                      value={lanternFilter}
                      onChange={setLanternFilter}
                      placeholder="Search lanterns…"
                    />
                    <div className="max-h-64 overflow-y-auto rounded-md border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900/50">
                      {lanterns.loading && !lanterns.data ? (
                        <div className="p-2 text-[11px] text-slate-500">Loading lanterns…</div>
                      ) : null}
                      {lanterns.error ? (
                        <div className="p-2 text-[11px] text-rose-500">{lanterns.error}</div>
                      ) : null}
                      {lanternRows.map((row) => (
                        <button
                          key={row.node_id}
                          type="button"
                          onClick={() => setNodeId(row.node_id)}
                          className="flex w-full items-center justify-between gap-2 border-b border-slate-100 px-2 py-1.5 text-left text-[12px] last:border-b-0 hover:bg-cyan-500/10 dark:border-slate-800"
                        >
                          <span className="min-w-0">
                            <span className="font-bold">{row.lantern_id}</span>
                            {row.lantern_id !== row.node_id ? (
                              <span className="ml-1 font-mono text-[10.5px] text-slate-500">
                                {row.node_id}
                              </span>
                            ) : null}
                          </span>
                          <span className="flex shrink-0 items-center gap-1">
                            {row.simulated_readings ? (
                              <span className="rounded bg-amber-500/15 px-1 text-[10px] font-black text-amber-700 dark:text-amber-300">
                                Simulated
                              </span>
                            ) : null}
                            {row.kafka_active ? (
                              <span className="rounded bg-slate-500/15 px-1 text-[10px] font-black text-slate-600 dark:text-slate-300">
                                On Kafka
                              </span>
                            ) : null}
                            <span className="text-[11px] text-slate-500 dark:text-slate-400">
                              {stateLabel(row.rule_state)}
                            </span>
                          </span>
                        </button>
                      ))}
                    </div>
                  </div>
                ) : null}
              </>
            ) : (
              <>
                <div className="flex items-center justify-between gap-2 rounded-md border border-slate-200 bg-white px-2 py-1.5 dark:border-slate-800 dark:bg-slate-900/60">
                  <div className="min-w-0 text-[11.5px]">
                    <div className="truncate font-black">
                      Lantern {lanternInfo?.lantern_id || nodeId}
                      {lanternInfo && lanternInfo.lantern_id !== lanternInfo.node_id ? (
                        <span className="ml-1 font-mono font-normal text-slate-500">
                          node {lanternInfo.node_id}
                        </span>
                      ) : null}
                    </div>
                    <div className="truncate text-slate-500 dark:text-slate-400">
                      {lanternInfo?.parliament || parliamentName} ›{' '}
                      {lanternInfo?.group_id || groupId}
                      {' · now: '}
                      {lantern.loading && !lanternInfo ? '…' : stateLabel(lanternInfo?.rule_state)}
                    </div>
                    <div className="truncate text-[10.5px] text-slate-400">
                      Last SELMOS reading {fmtTime(lanternInfo?.selmos_reported_at)}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setNodeId('');
                      setResult(null);
                      setError(null);
                      filledFor.current = null;
                    }}
                    className="shrink-0 rounded-md border border-slate-300 px-2 py-1 text-[11px] font-bold text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
                  >
                    Change
                  </button>
                </div>
                {lantern.error ? (
                  <div className="text-[11px] text-rose-500">{lantern.error}</div>
                ) : null}
                {sendBlocked ? (
                  <div className="rounded-md border border-slate-300 px-2 py-1.5 text-[11px] text-slate-600 dark:border-slate-700 dark:text-slate-300">
                    This lantern had real Kafka heartbeats in the last 48 hours, so only Test is
                    allowed for it.
                  </div>
                ) : null}

                <div>
                  <SectionTitle
                    step="4"
                    action={
                      <button
                        type="button"
                        onClick={toggleJsonMode}
                        className="inline-flex items-center gap-1 text-[11px] font-bold text-cyan-700 hover:underline dark:text-cyan-400"
                      >
                        <Code2 className="h-3.5 w-3.5" />{' '}
                        {jsonMode ? 'Back to form' : 'Edit as JSON'}
                      </button>
                    }
                  >
                    Heartbeat
                  </SectionTitle>

                  {!jsonMode ? (
                    <>
                      <div className="mb-2 flex flex-wrap gap-1">
                        <button
                          type="button"
                          onClick={() =>
                            setFields(fieldsFromLastReading(lanternInfo?.last_reading))
                          }
                          className="rounded-full border border-cyan-500/50 px-2 py-0.5 text-[10.5px] font-bold text-cyan-700 hover:bg-cyan-500/10 dark:text-cyan-300"
                        >
                          Last real reading
                        </button>
                      </div>
                      {PRESET_GROUPS.map((group) => (
                        <div key={group.id} className="mb-1.5">
                          <div className="mb-0.5 text-[10px] font-black uppercase tracking-wide text-slate-400">
                            {group.label}
                          </div>
                          <div className="flex flex-wrap gap-1">
                            {PRESETS.filter((preset) => preset.group === group.id).map((preset) => (
                              <button
                                key={preset.id}
                                type="button"
                                title={preset.panel}
                                onClick={() => setFields({ ...preset.fields })}
                                className={`rounded-full border px-2 py-0.5 text-[10.5px] font-bold ${
                                  preset.id === matchedPreset?.id
                                    ? 'border-cyan-500 bg-cyan-500/15 text-cyan-800 dark:text-cyan-200'
                                    : 'border-slate-300 text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800'
                                }`}
                              >
                                {preset.label}
                              </button>
                            ))}
                          </div>
                        </div>
                      ))}
                      {matchedPreset ? (
                        <div className="mb-2 rounded-md border border-slate-200 bg-slate-50 px-2 py-1.5 text-[11px] text-slate-600 dark:border-slate-700 dark:bg-slate-800/60 dark:text-slate-300">
                          <div className="font-bold text-slate-800 dark:text-slate-100">
                            Lands in: {matchedPreset.panel}
                          </div>
                          {matchedPreset.note ? (
                            <div className="mt-0.5">{matchedPreset.note}</div>
                          ) : null}
                        </div>
                      ) : null}

                      <div className="grid grid-cols-2 gap-2">
                        <label className="col-span-2 block">
                          <span className="text-[11px] font-bold text-slate-600 dark:text-slate-300">
                            Message type
                          </span>
                          <span className="block font-mono text-[9.5px] text-slate-400">
                            ack_code
                          </span>
                          <select
                            value={fields.ack_code}
                            onChange={(event) =>
                              setFields((current) => ({ ...current, ack_code: event.target.value }))
                            }
                            className={inputClass}
                          >
                            {ACK_CODE_OPTIONS.map((option) => (
                              <option key={option.value} value={option.value}>
                                {option.label}
                              </option>
                            ))}
                          </select>
                        </label>
                      </div>

                      <div className="mt-2 text-[10.5px] font-black uppercase tracking-wide text-slate-400">
                        Readings
                      </div>
                      <div className="mt-1 grid grid-cols-3 gap-2">
                        {TELEMETRY_FIELDS.map((field) => (
                          <FieldInput
                            key={field.key}
                            field={field}
                            value={fields[field.key]}
                            onChange={(value) =>
                              setFields((current) => ({ ...current, [field.key]: value }))
                            }
                          />
                        ))}
                      </div>

                      <div className="mt-2 text-[10.5px] font-black uppercase tracking-wide text-slate-400">
                        Controller status
                      </div>
                      <div className="mt-1 grid grid-cols-3 gap-2">
                        {STATUS_FIELDS.map((field) => (
                          <FieldInput
                            key={field.key}
                            field={field}
                            value={fields[field.key]}
                            onChange={(value) =>
                              setFields((current) => ({ ...current, [field.key]: value }))
                            }
                          />
                        ))}
                      </div>

                      <div className="mt-2 grid grid-cols-2 gap-2">
                        <label className="block">
                          <span className="text-[11px] font-bold text-slate-600 dark:text-slate-300">
                            Gateway
                          </span>
                          <span className="block font-mono text-[9.5px] text-slate-400">
                            gateway_id
                          </span>
                          <input
                            value={gatewayId}
                            onChange={(event) => setGatewayId(event.target.value)}
                            className={inputClass}
                          />
                        </label>
                        <label className="flex items-end gap-1.5 pb-1.5 text-[11px] font-semibold text-slate-600 dark:text-slate-300">
                          <input
                            type="checkbox"
                            checked={clockLost}
                            onChange={(event) => setClockLost(event.target.checked)}
                          />
                          Lantern clock lost (sends 00-00:00:00)
                        </label>
                      </div>
                    </>
                  ) : (
                    <>
                      <textarea
                        value={jsonText}
                        onChange={(event) => setJsonText(event.target.value)}
                        spellCheck={false}
                        className="h-72 w-full rounded-md border border-slate-300 bg-slate-950 p-2 font-mono text-[10.5px] leading-snug text-slate-100 outline-none focus:border-cyan-500 dark:border-slate-700"
                      />
                      <label className="mt-1 flex items-center gap-1.5 text-[11px] font-semibold text-slate-600 dark:text-slate-300">
                        <input
                          type="checkbox"
                          checked={keepMessageTime}
                          onChange={(event) => setKeepMessageTime(event.target.checked)}
                        />
                        Keep the times written in the message (otherwise they are set to the reading
                        time)
                      </label>
                    </>
                  )}

                  <div className="mt-2 grid grid-cols-2 gap-2">
                    <label className="block">
                      <span className="text-[11px] font-bold text-slate-600 dark:text-slate-300">
                        Reading age (seconds)
                      </span>
                      <span className="block text-[9.5px] text-slate-400">
                        older than 300 is ignored as stale
                      </span>
                      <input
                        type="number"
                        min="0"
                        max={status.data?.max_age_seconds || 21600}
                        value={ageSeconds}
                        onChange={(event) => setAgeSeconds(event.target.value)}
                        className={inputClass}
                      />
                    </label>
                    <div className="space-y-1 text-[11px] font-semibold text-slate-600 dark:text-slate-300">
                      <div className="text-[10px] font-black uppercase tracking-wide text-slate-400">
                        Test only
                      </div>
                      <label className="flex items-center gap-1.5">
                        <input
                          type="checkbox"
                          checked={useTestClock}
                          onChange={(event) => setUseTestClock(event.target.checked)}
                        />
                        Judge as if it were
                      </label>
                      {useTestClock ? (
                        <input
                          type="datetime-local"
                          step="1"
                          value={testClock}
                          onChange={(event) => setTestClock(event.target.value)}
                          className={inputClass}
                        />
                      ) : null}
                      <label className="flex items-center gap-1.5">
                        <input
                          type="checkbox"
                          checked={ignoreState}
                          onChange={(event) => setIgnoreState(event.target.checked)}
                        />
                        Ignore the lantern&apos;s current state
                      </label>
                    </div>
                  </div>
                </div>

                <div className="sticky bottom-0 -mx-3 flex flex-wrap items-center gap-2 border-t border-slate-200 bg-slate-50/95 px-3 py-2 dark:border-slate-800 dark:bg-[#0b1322]/95">
                  <button
                    type="button"
                    disabled={Boolean(busy) || !lanternInfo}
                    onClick={() => run('test')}
                    className="inline-flex items-center gap-1.5 rounded-md bg-cyan-600 px-3 py-1.5 text-[12px] font-black text-white hover:bg-cyan-500 disabled:opacity-50"
                  >
                    {busy === 'test' ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <FlaskConical className="h-3.5 w-3.5" />
                    )}
                    Test (map not changed)
                  </button>
                  {!confirmSend ? (
                    <button
                      type="button"
                      disabled={Boolean(busy) || !lanternInfo || sendBlocked || useTestClock}
                      title={useTestClock ? 'Turn off the test clock to send' : undefined}
                      onClick={() => setConfirmSend(true)}
                      className="inline-flex items-center gap-1.5 rounded-md border border-amber-500/60 px-3 py-1.5 text-[12px] font-black text-amber-700 hover:bg-amber-500/10 disabled:opacity-50 dark:text-amber-300"
                    >
                      <Send className="h-3.5 w-3.5" /> Send to live system
                    </button>
                  ) : (
                    <div className="flex w-full flex-wrap items-center gap-2 rounded-md border border-amber-500/50 bg-amber-500/10 px-2 py-1.5 text-[11px] font-semibold text-amber-800 dark:text-amber-200">
                      <span className="min-w-0 flex-1">
                        This changes lantern {lanternInfo?.lantern_id} on the live map and can raise
                        alerts in the control room. You can undo it.
                      </span>
                      <button
                        type="button"
                        onClick={() => run('send')}
                        className="inline-flex items-center gap-1 rounded bg-amber-500 px-2 py-1 text-[11px] font-black text-slate-950 hover:bg-amber-400"
                      >
                        {busy === 'send' ? (
                          <Loader2 className="h-3 w-3 animate-spin" />
                        ) : (
                          <Send className="h-3 w-3" />
                        )}{' '}
                        Send
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmSend(false)}
                        className="rounded px-2 py-1 text-[11px] font-bold hover:bg-amber-500/10"
                      >
                        Cancel
                      </button>
                    </div>
                  )}
                  {lanternInfo?.simulated_readings ? (
                    <button
                      type="button"
                      disabled={Boolean(busy)}
                      onClick={() => undo()}
                      className="inline-flex items-center gap-1 rounded-md px-2 py-1.5 text-[11px] font-bold text-slate-600 hover:bg-slate-200 disabled:opacity-50 dark:text-slate-300 dark:hover:bg-slate-800"
                    >
                      {busy === 'undo' ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <Undo2 className="h-3.5 w-3.5" />
                      )}
                      Undo ({lanternInfo.simulated_readings})
                    </button>
                  ) : null}
                </div>

                {error ? (
                  <div className="rounded-md border border-rose-500/40 bg-rose-500/10 px-2 py-1.5 text-[11.5px] font-semibold text-rose-700 dark:text-rose-300">
                    {error}
                  </div>
                ) : null}
                {notice ? (
                  <div className="rounded-md border border-emerald-500/40 bg-emerald-500/10 px-2 py-1.5 text-[11.5px] font-semibold text-emerald-700 dark:text-emerald-300">
                    {notice}
                  </div>
                ) : null}
                {result ? <ResultCard result={result} busy={busy} onUndo={() => undo()} /> : null}
              </>
            )}

            {!nodeId && error ? (
              <div className="rounded-md border border-rose-500/40 bg-rose-500/10 px-2 py-1.5 text-[11.5px] font-semibold text-rose-700 dark:text-rose-300">
                {error}
              </div>
            ) : null}
            {!nodeId && notice ? (
              <div className="rounded-md border border-emerald-500/40 bg-emerald-500/10 px-2 py-1.5 text-[11.5px] font-semibold text-emerald-700 dark:text-emerald-300">
                {notice}
              </div>
            ) : null}
          </>
        )}
      </div>
    </div>
  );
}
