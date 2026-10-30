/* eslint-disable react/prop-types */
import {
  ChevronLeft,
  Code2,
  FlaskConical,
  Loader2,
  RotateCcw,
  Search,
  Send,
  Undo2,
} from 'lucide-react';
import { useMemo, useState } from 'react';
import { getSimulationHistory, listSimulationHistory } from '../../api/simulation';
import { ruleDisplayName } from '../../utils/problemNames';
import {
  ackLabel,
  lifecycleActionName,
  lifecycleName,
  mapDisplayFor,
  qualityText,
} from './simulationMessage';
import useAsyncRequest from './useAsyncRequest';

/*
 * The simulator's History tab: every lantern that has been simulated, and for
 * one lantern every reading that was set -- sent to the live system (still
 * live, or undone) and Test runs -- with the values used and what the rule
 * engine made of them.
 */

const MODE_FILTERS = [
  { id: 'all', label: 'All' },
  { id: 'live', label: 'Sent to live' },
  { id: 'test', label: 'Tests' },
];

const LAMP_COMMAND = { 0: 'Off', 1: 'On', 2: 'Dim' };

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

const show = (value, unit = '') =>
  value === null || value === undefined || value === '' ? '—' : `${value}${unit}`;

function KindBadge({ entry }) {
  if (entry.mode === 'test') {
    return (
      <span className="inline-flex items-center gap-1 rounded bg-cyan-500/15 px-1.5 py-0.5 text-[10px] font-black text-cyan-700 dark:text-cyan-300">
        <FlaskConical className="h-3 w-3" /> Test
      </span>
    );
  }
  if (entry.undone_at) {
    return (
      <span className="inline-flex items-center gap-1 rounded bg-slate-500/15 px-1.5 py-0.5 text-[10px] font-black text-slate-600 dark:text-slate-300">
        <Undo2 className="h-3 w-3" /> Sent · undone
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1 rounded bg-amber-500/15 px-1.5 py-0.5 text-[10px] font-black text-amber-700 dark:text-amber-300">
      <Send className="h-3 w-3" /> Sent · live now
    </span>
  );
}

function resultHeadline(result = {}) {
  const verdict = result.verdict;
  if (!verdict) {
    // Runs recorded before the History tab kept only the rule.
    return (
      ruleDisplayName(result.rule_id) || (result.rule_id ? 'Other problem' : 'No result recorded')
    );
  }
  if (verdict.quality && verdict.quality.status !== 'VALID') return 'Reading ignored';
  return (
    ruleDisplayName(verdict.rule_id) || (verdict.rule_id ? 'Other problem' : 'No rule matched')
  );
}

function EntryCard({ entry, onUseValues }) {
  const [showMessage, setShowMessage] = useState(false);
  const event = entry.event || {};
  const telemetry = event.telemetry || {};
  const status = event.status || {};
  const result = entry.result || {};
  const verdict = result.verdict || null;
  const before = verdict?.lifecycle_before;
  const after = verdict?.lifecycle_after;
  const mapDisplay = verdict
    ? mapDisplayFor({ verdict, evaluated_at: result.evaluated_at, event })
    : null;

  return (
    <div className="rounded-lg border border-slate-200 bg-white p-2 text-[11.5px] dark:border-slate-700 dark:bg-slate-900/70">
      <div className="flex flex-wrap items-center justify-between gap-1">
        <div className="flex items-center gap-1.5">
          <KindBadge entry={entry} />
          <span className="font-bold text-slate-700 dark:text-slate-200">
            {fmtTime(entry.created_at)}
          </span>
        </div>
        <span className="text-[10.5px] text-slate-500 dark:text-slate-400">
          {entry.created_by || '—'}
        </span>
      </div>

      <div className="mt-1.5 text-[13px] font-black text-slate-900 dark:text-white">
        {resultHeadline(result)}
      </div>
      {after ? (
        <div className="text-slate-600 dark:text-slate-300">
          {lifecycleName(before?.status)} → <b>{lifecycleName(after.status)}</b>
          <span className="text-slate-500 dark:text-slate-400">
            {' '}
            · {lifecycleActionName(after.action)}
          </span>
        </div>
      ) : null}
      {mapDisplay ? (
        <div className="text-slate-600 dark:text-slate-300">
          Map {entry.mode === 'test' ? 'would show' : 'showed'}: <b>{mapDisplay.text}</b>
        </div>
      ) : null}
      {verdict?.quality && verdict.quality.status !== 'VALID' ? (
        <div className="text-amber-700 dark:text-amber-300">{qualityText(verdict.quality)}</div>
      ) : null}
      {entry.undone_at ? (
        <div className="text-slate-500 dark:text-slate-400">Undone {fmtTime(entry.undone_at)}</div>
      ) : null}

      <div className="mt-1.5 grid grid-cols-[96px_1fr] gap-x-2 gap-y-0.5 border-t border-slate-200 pt-1.5 dark:border-slate-800">
        <span className="font-bold text-slate-500 dark:text-slate-400">Message type</span>
        <span>{ackLabel(event.ack_code)}</span>
        <span className="font-bold text-slate-500 dark:text-slate-400">Readings</span>
        <span>
          {show(telemetry.voltage_v, ' V')} · {show(telemetry.current_a, ' A')} ·{' '}
          {show(telemetry.power_w, ' W')}
          {' · PF '}
          {show(telemetry.power_factor)}
        </span>
        <span className="font-bold text-slate-500 dark:text-slate-400">Controller</span>
        <span>
          Lamp command {LAMP_COMMAND[status.lamp_ctrl] ?? show(status.lamp_ctrl)}
          {' · on/off/dim outputs '}
          {show(status.on_ctrl)}/{show(status.off_ctrl)}/{show(status.dim_ctrl)}
          {' · mains '}
          {status.ac_status === 1 ? 'present' : status.ac_status === 0 ? 'lost' : '—'}
          {' · wave '}
          {show(status.zcd)}
        </span>
        <span className="font-bold text-slate-500 dark:text-slate-400">Reading time</span>
        <span>
          {fmtTime(result.normalized?.source_timestamp || result.source_timestamp)}
          <span className="font-mono text-[10px] text-slate-400">
            {' '}
            ({event.device_timestamp || '—'})
          </span>
          {result.clock_overridden ? ' · test clock' : ''}
          {result.ignored_current_state ? ' · ignored current state' : ''}
        </span>
        {verdict?.expected ? (
          <>
            <span className="font-bold text-slate-500 dark:text-slate-400">Timetable said</span>
            <span>
              {verdict.expected.expected_on === true
                ? 'ON'
                : verdict.expected.expected_on === false
                  ? 'OFF'
                  : 'Unknown'}
            </span>
          </>
        ) : null}
      </div>

      <div className="mt-1.5 flex flex-wrap gap-1.5">
        <button
          type="button"
          onClick={() => onUseValues(entry)}
          className="inline-flex items-center gap-1 rounded-md border border-cyan-500/50 px-2 py-0.5 text-[10.5px] font-bold text-cyan-700 hover:bg-cyan-500/10 dark:text-cyan-300"
        >
          <RotateCcw className="h-3 w-3" /> Use these values again
        </button>
        <button
          type="button"
          onClick={() => setShowMessage((value) => !value)}
          className="inline-flex items-center gap-1 rounded-md border border-slate-300 px-2 py-0.5 text-[10.5px] font-bold text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
        >
          <Code2 className="h-3 w-3" /> {showMessage ? 'Hide message' : 'Message'}
        </button>
      </div>
      {showMessage ? (
        <pre className="mt-1.5 max-h-56 overflow-auto rounded-md bg-slate-950 p-2 text-[10.5px] leading-snug text-slate-100">
          {JSON.stringify(event, null, 2)}
        </pre>
      ) : null}
    </div>
  );
}

export default function SimulationHistory({
  open,
  refreshKey,
  busy,
  onOpenLantern,
  onUseValues,
  onUndo,
}) {
  const [mode, setMode] = useState('all');
  const [filter, setFilter] = useState('');
  const [nodeId, setNodeId] = useState('');

  const list = useAsyncRequest(
    open && !nodeId ? (options) => listSimulationHistory(mode, options) : null,
    [open, nodeId, mode, refreshKey],
  );
  const detail = useAsyncRequest(
    open && nodeId ? (options) => getSimulationHistory(nodeId, mode, options) : null,
    [open, nodeId, mode, refreshKey],
  );

  const rows = useMemo(() => {
    const all = list.data?.lanterns || [];
    const needle = filter.trim().toUpperCase();
    if (!needle) return all;
    return all.filter((row) =>
      `${row.lantern_id} ${row.node_id} ${row.group_id || ''} ${row.parliament || ''}`
        .toUpperCase()
        .includes(needle),
    );
  }, [filter, list.data]);

  const modeChips = (
    <div className="flex gap-1">
      {MODE_FILTERS.map((item) => (
        <button
          key={item.id}
          type="button"
          onClick={() => setMode(item.id)}
          className={`rounded-full border px-2 py-0.5 text-[10.5px] font-bold ${
            mode === item.id
              ? 'border-cyan-500 bg-cyan-500/15 text-cyan-700 dark:text-cyan-300'
              : 'border-slate-300 text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800'
          }`}
        >
          {item.label}
        </button>
      ))}
    </div>
  );

  if (nodeId) {
    const lantern = detail.data?.lantern || { node_id: nodeId };
    const entries = detail.data?.entries || [];
    const openCount = detail.data?.open_count || 0;
    return (
      <div className="space-y-2">
        <button
          type="button"
          onClick={() => setNodeId('')}
          className="inline-flex items-center text-[11px] font-bold text-cyan-700 hover:underline dark:text-cyan-400"
        >
          <ChevronLeft className="h-3.5 w-3.5" /> All simulated lanterns
        </button>
        <div className="rounded-md border border-slate-200 bg-white px-2 py-1.5 dark:border-slate-800 dark:bg-slate-900/60">
          <div className="text-[12.5px] font-black">
            Lantern {lantern.lantern_id || lantern.node_id}
            {lantern.lantern_id && lantern.lantern_id !== lantern.node_id ? (
              <span className="ml-1 font-mono text-[10.5px] font-normal text-slate-500">
                node {lantern.node_id}
              </span>
            ) : null}
          </div>
          <div className="text-[11px] text-slate-500 dark:text-slate-400">
            {lantern.parliament || '—'} › {lantern.group_id || '—'}
            {' · '}
            {entries.length} reading(s){openCount ? ` · ${openCount} live now` : ''}
          </div>
          <div className="mt-1.5 flex flex-wrap gap-1.5">
            <button
              type="button"
              onClick={() => onOpenLantern(lantern.node_id)}
              className="inline-flex items-center gap-1 rounded-md bg-cyan-600 px-2 py-1 text-[11px] font-black text-white hover:bg-cyan-500"
            >
              <FlaskConical className="h-3.5 w-3.5" /> Simulate this lantern
            </button>
            {openCount ? (
              <button
                type="button"
                disabled={Boolean(busy)}
                onClick={() => onUndo(lantern.node_id)}
                className="inline-flex items-center gap-1 rounded-md border border-amber-500/60 px-2 py-1 text-[11px] font-black text-amber-700 hover:bg-amber-500/10 disabled:opacity-50 dark:text-amber-300"
              >
                {busy === 'undo' ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Undo2 className="h-3.5 w-3.5" />
                )}
                Undo ({openCount} live)
              </button>
            ) : null}
          </div>
        </div>
        {modeChips}
        {detail.loading && !detail.data ? (
          <div className="text-[11px] text-slate-500">Loading history…</div>
        ) : null}
        {detail.error ? <div className="text-[11px] text-rose-500">{detail.error}</div> : null}
        {!detail.loading && detail.data && !entries.length ? (
          <div className="text-[11px] text-slate-500">Nothing recorded for this filter.</div>
        ) : null}
        {entries.map((entry) => (
          <EntryCard
            key={entry.id}
            entry={entry}
            onUseValues={(item) => onUseValues(item, lantern.node_id)}
          />
        ))}
      </div>
    );
  }

  return (
    <div className="space-y-2">
      <div className="text-[11px] text-slate-500 dark:text-slate-400">
        Every lantern simulated from this window, newest first. Open one to see each reading that
        was set.
      </div>
      {modeChips}
      <div className="relative">
        <Search className="pointer-events-none absolute left-2 top-2 h-4 w-4 text-slate-400" />
        <input
          value={filter}
          onChange={(event) => setFilter(event.target.value)}
          placeholder="Search lantern, group or area…"
          className="h-8 w-full rounded-md border border-slate-300 bg-white pl-7 pr-2 text-[12px] text-slate-900 outline-none focus:border-cyan-500 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
        />
      </div>
      <div className="max-h-[52vh] overflow-y-auto rounded-md border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900/50">
        {list.loading && !list.data ? (
          <div className="p-2 text-[11px] text-slate-500">Loading…</div>
        ) : null}
        {list.error ? <div className="p-2 text-[11px] text-rose-500">{list.error}</div> : null}
        {!list.loading && list.data && !rows.length ? (
          <div className="p-2 text-[11px] text-slate-500">No simulated lanterns yet.</div>
        ) : null}
        {rows.map((row) => (
          <button
            key={row.node_id}
            type="button"
            onClick={() => setNodeId(row.node_id)}
            className="block w-full border-b border-slate-100 px-2 py-1.5 text-left last:border-b-0 hover:bg-cyan-500/10 dark:border-slate-800"
          >
            <div className="flex items-center justify-between gap-2">
              <span className="min-w-0 truncate text-[12px] font-bold">
                {row.lantern_id || row.node_id}
                {row.lantern_id && row.lantern_id !== row.node_id ? (
                  <span className="ml-1 font-mono text-[10.5px] font-normal text-slate-500">
                    {row.node_id}
                  </span>
                ) : null}
              </span>
              <span className="flex shrink-0 items-center gap-1">
                {row.open_count ? (
                  <span className="rounded bg-amber-500/15 px-1 text-[10px] font-black text-amber-700 dark:text-amber-300">
                    Live now
                  </span>
                ) : null}
                <span className="text-[10.5px] text-slate-500 dark:text-slate-400">
                  {fmtTime(row.last_at)}
                </span>
              </span>
            </div>
            <div className="flex items-center justify-between gap-2 text-[10.5px] text-slate-500 dark:text-slate-400">
              <span className="truncate">
                {row.parliament || '—'} › {row.group_id || '—'}
              </span>
              <span className="shrink-0">
                {row.live_count} sent · {row.test_count} test{row.test_count === 1 ? '' : 's'}
              </span>
            </div>
            <div className="text-[10.5px] text-slate-600 dark:text-slate-300">
              Last:{' '}
              {ruleDisplayName(row.last_rule_id) || (row.last_rule_id ? 'Other problem' : '—')}
              {row.last_mode === 'test' ? ' (test)' : ''}
            </div>
          </button>
        ))}
      </div>
    </div>
  );
}
