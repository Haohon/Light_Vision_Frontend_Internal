/* eslint-disable react/prop-types */
import { useEffect, useMemo, useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { getLanternIncidents } from '../../../api/analytics';
import {
  buildIncidentCards,
  buildIncidentLanes,
  cardWithin,
  clippedSpan,
  describeEvenings,
  describeRun,
  formatDay,
  formatDayTime,
  formatDuration,
  formatTime,
  INCIDENT_LANES,
  INCIDENT_RANGES,
  incidentColor,
  incidentTag,
  incidentWindow,
  summarizeIncidents,
  ticketById,
} from './lanternIncidents';

/*
 * The Historical lantern drawer's Incidents tab (user, 11 Nov 2026; mock-ups
 * of 24 h and 30 d). Loaded only while the tab is open. Data and grouping are
 * lanternIncidents.js; this draws them:
 *
 *   range chips   24 h (the reviewed window) · 7 d · 30 d, ending where it ends
 *   pills         incidents, time in fault, nights with a fault, longest run,
 *                 tickets
 *   strip         one row per kind; hover a mark for its detail, click it to
 *                 find its card, drag across the strip to keep only that
 *                 stretch (Reset clears it)
 *   cards         newest first, each with its own start and end times
 *                 (a "Go to" jump was removed on 11 Nov: opening another
 *                 night from here loaded the whole Historical page again)
 */
const LANE_HEIGHT = 18;
const LABEL_WIDTH = 92;
// Drawn at the drawer's real width (ResizeObserver), so its labels stay at
// their own size instead of shrinking with a fixed viewBox.
const MIN_STRIP_WIDTH = 320;

const TICKET_STATUS = Object.freeze({
  todo: 'To do',
  in_progress: 'In progress',
  on_hold: 'On hold',
  resolved: 'Resolved',
});

const pillClass =
  'rounded-full border border-slate-300 px-2.5 py-1 text-[11px] font-bold text-slate-600 dark:border-slate-600/80 dark:text-slate-300';
const chipClass = (on) =>
  `rounded-full border px-2.5 py-1 text-[11px] font-black transition ${
    on
      ? 'border-cyan-500 bg-cyan-500 text-slate-950'
      : 'border-slate-300 text-slate-600 hover:bg-slate-100 dark:border-slate-600/80 dark:text-slate-300 dark:hover:bg-slate-800'
  }`;

function Strip({ lanes, fromMs, toMs, rangeKey, ruleChanges, selection, onSelect, onPick }) {
  const svgRef = useRef(null);
  const boxRef = useRef(null);
  const [STRIP_WIDTH, setStripWidth] = useState(640);
  useEffect(() => {
    const element = boxRef.current;
    if (!element || typeof ResizeObserver === 'undefined') return undefined;
    const observer = new ResizeObserver(([entry]) => {
      const width = Math.round(entry?.contentRect?.width || 0);
      if (width) setStripWidth(Math.max(MIN_STRIP_WIDTH, width));
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, []);
  const [hover, setHover] = useState(null);
  const [drag, setDrag] = useState(null);
  const span = Math.max(1, toMs - fromMs);
  const plotWidth = STRIP_WIDTH - LABEL_WIDTH - 8;
  const xOf = (ms) => LABEL_WIDTH + ((ms - fromMs) / span) * plotWidth;
  const msOfX = (x) => fromMs + ((x - LABEL_WIDTH) / plotWidth) * span;
  const height = INCIDENT_LANES.length * LANE_HEIGHT + 22;

  // Ticks: hours over 24 h, days over longer ranges.
  const ticks = useMemo(() => {
    const out = [];
    // About one label per 56 px, so a narrow drawer never overlaps them.
    const room = Math.max(2, Math.floor((STRIP_WIDTH - LABEL_WIDTH) / 56));
    if (rangeKey === '24h') {
      const stepHours = [2, 3, 4, 6].find((hours) => 24 / hours <= room) || 6;
      for (let ms = fromMs; ms < toMs; ms += stepHours * 60 * 60 * 1000)
        out.push({ ms, label: formatTime(ms) });
    } else {
      const days = Math.round((toMs - fromMs) / (24 * 60 * 60 * 1000));
      const stepDays = [1, 2, 3, 5, 7].find((step) => days / step <= room) || 7;
      for (let ms = fromMs; ms < toMs; ms += stepDays * 24 * 60 * 60 * 1000)
        out.push({ ms, label: formatDay(ms) });
    }
    return out;
  }, [fromMs, toMs, rangeKey, STRIP_WIDTH]);

  const pointerX = (event) => {
    const box = svgRef.current?.getBoundingClientRect();
    if (!box) return null;
    return ((event.clientX - box.left) / box.width) * STRIP_WIDTH;
  };

  return (
    <div className="relative" ref={boxRef}>
      <svg
        ref={svgRef}
        viewBox={`0 0 ${STRIP_WIDTH} ${height}`}
        className="block w-full select-none"
        onPointerDown={(event) => {
          const x = pointerX(event);
          if (x === null || x < LABEL_WIDTH) return;
          event.currentTarget.setPointerCapture?.(event.pointerId);
          setDrag({ x0: x, x1: x });
        }}
        onPointerMove={(event) => {
          if (!drag) return;
          const x = pointerX(event);
          if (x !== null) setDrag((current) => (current ? { ...current, x1: x } : current));
        }}
        onPointerUp={() => {
          if (!drag) return;
          const [a, b] = [drag.x0, drag.x1].sort((p, q) => p - q);
          setDrag(null);
          // A short press is a click on a mark, not a selection.
          if (b - a < 6) return;
          onSelect({
            fromMs: Math.max(fromMs, msOfX(a)),
            toMs: Math.min(toMs, msOfX(b)),
          });
        }}
      >
        {INCIDENT_LANES.map((lane, index) => (
          <g key={lane.key}>
            <text
              x={0}
              y={index * LANE_HEIGHT + 13}
              className="fill-slate-600 dark:fill-slate-300"
              fontSize="10"
              fontWeight="700"
            >
              {lane.label}
            </text>
            <line
              x1={LABEL_WIDTH}
              x2={STRIP_WIDTH}
              y1={index * LANE_HEIGHT + LANE_HEIGHT - 1}
              y2={index * LANE_HEIGHT + LANE_HEIGHT - 1}
              className="stroke-slate-200 dark:stroke-slate-800"
            />
          </g>
        ))}
        {ticks.map((tick) => (
          <text
            key={tick.ms}
            x={xOf(tick.ms)}
            y={INCIDENT_LANES.length * LANE_HEIGHT + 14}
            className="fill-slate-500 dark:fill-slate-400"
            fontSize="9"
          >
            {tick.label}
          </text>
        ))}
        {ruleChanges
          .map((change) => ({ ...change, ms: Date.parse(`${change.date}T00:00:00+08:00`) }))
          .filter((change) => change.ms > fromMs && change.ms < toMs)
          .map((change) => (
            <g key={change.date}>
              <line
                x1={xOf(change.ms)}
                x2={xOf(change.ms)}
                y1={0}
                y2={INCIDENT_LANES.length * LANE_HEIGHT}
                stroke="#f59e0b"
                strokeDasharray="3 3"
              >
                <title>{`Rules changed ${formatDay(change.ms)}: ${change.label}`}</title>
              </line>
            </g>
          ))}
        {lanes.map((mark) => {
          const laneIndex = INCIDENT_LANES.findIndex((lane) => lane.key === mark.lane);
          if (laneIndex < 0) return null;
          const x = xOf(mark.startMs);
          const width = Math.max(3, xOf(mark.endMs) - x);
          return (
            <rect
              key={`${mark.ref}-${mark.startMs}`}
              x={x}
              y={laneIndex * LANE_HEIGHT + 3}
              width={width}
              height={LANE_HEIGHT - 7}
              rx={2}
              fill={mark.color}
              className="cursor-pointer"
              onPointerEnter={(event) => {
                const box = svgRef.current?.getBoundingClientRect();
                setHover({
                  mark,
                  left: box ? event.clientX - box.left : 0,
                });
              }}
              onPointerLeave={() => setHover(null)}
              onClick={() => onPick(mark.ref)}
            />
          );
        })}
        {selection && (
          <rect
            x={xOf(selection.fromMs)}
            y={0}
            width={Math.max(2, xOf(selection.toMs) - xOf(selection.fromMs))}
            height={INCIDENT_LANES.length * LANE_HEIGHT}
            fill="rgba(34,211,238,0.10)"
            stroke="#22d3ee"
            strokeWidth="1.5"
            rx="3"
            pointerEvents="none"
          />
        )}
        {drag && (
          <rect
            x={Math.min(drag.x0, drag.x1)}
            y={0}
            width={Math.abs(drag.x1 - drag.x0)}
            height={INCIDENT_LANES.length * LANE_HEIGHT}
            fill="rgba(34,211,238,0.15)"
            pointerEvents="none"
          />
        )}
      </svg>
      {hover && (
        <div
          className="pointer-events-none absolute z-10 -translate-x-1/2 whitespace-nowrap rounded-md border border-cyan-400/50 bg-slate-950/95 px-2 py-1 text-[11px] text-slate-100 shadow-xl"
          style={{ left: hover.left, top: -34 }}
        >
          <span className="font-bold">{hover.mark.label}</span> ·{' '}
          {formatDayTime(hover.mark.startMs)} → {formatTime(hover.mark.endMs)} ·{' '}
          {formatDuration(hover.mark.endMs - hover.mark.startMs)}
        </div>
      )}
    </div>
  );
}

function Evidence({ incident }) {
  const evidence = incident.evidence || {};
  if (incident.kind !== 'device' || evidence.power_w === null || evidence.power_w === undefined)
    return null;
  const told = evidence.effective_command ? `Told ${evidence.effective_command}, ` : '';
  return (
    <span>
      {told}drew{' '}
      <b className="text-slate-800 dark:text-slate-100">{Math.round(evidence.power_w)} W</b>
      {evidence.irms !== null && evidence.irms !== undefined ? (
        <>
          {' '}
          at{' '}
          <b className="text-slate-800 dark:text-slate-100">{Number(evidence.irms).toFixed(2)} A</b>
        </>
      ) : null}
    </span>
  );
}

function TicketLine({ ticket }) {
  if (!ticket) return null;
  return (
    <span>
      Ticket <b className="text-slate-800 dark:text-slate-100">#{ticket.id}</b> ·{' '}
      <b className={ticket.status === 'resolved' ? 'text-emerald-500' : 'text-amber-500'}>
        {TICKET_STATUS[ticket.status] || ticket.status}
      </b>
      {ticket.crew ? ` · ${ticket.crew}` : ''}
    </span>
  );
}

function IncidentCard({ card, data, highlighted, nowMs, toMs }) {
  const incident = card.incident;
  const color = incidentColor(incident);
  const ticket = ticketById(data, incident.ticket_id);
  const startMs = Date.parse(incident.started_at);
  const endMs = incident.ended_at ? Date.parse(incident.ended_at) : null;
  const [, clippedEnd] = clippedSpan(incident, startMs, Math.max(toMs, startMs), nowMs);

  let title = incident.title;
  let when = null;
  let duration = formatDuration((endMs ?? clippedEnd) - startMs);
  if (card.type === 'run') {
    title = `${card.title} · ${card.nights} nights in a row`;
    when = describeRun(card);
    duration = `${card.nights} nights`;
  } else if (incident.source === 'late') {
    when = `Evening of ${formatDay(startMs)} · ${incident.late_minutes} min after its timetable switch-on`;
    duration = `${incident.late_minutes}m late`;
  } else {
    when = `${formatDayTime(startMs)} → ${endMs ? formatDayTime(endMs) : 'still open'}`;
  }
  const flickered = incident.episodes > 1 ? ` · raised and cleared ${incident.episodes} times` : '';

  return (
    <div
      id={`incident-card-${card.key}`}
      className={`grid grid-cols-[4px_minmax(0,1fr)_auto] gap-3 overflow-hidden rounded-lg border bg-white py-2 pr-3 dark:bg-slate-900/60 ${
        highlighted
          ? 'border-cyan-400 ring-1 ring-cyan-400'
          : 'border-slate-200 dark:border-slate-700/70'
      }`}
    >
      <div className="rounded-r" style={{ background: color }} />
      <div className="min-w-0">
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-[13px] font-black text-slate-900 dark:text-white">{title}</span>
          <span
            className="rounded px-1.5 py-0.5 text-[9px] font-black uppercase tracking-wider"
            style={{ background: `${color}26`, color }}
          >
            {incidentTag(incident)}
          </span>
        </div>
        <div className="mt-0.5 text-[12px] text-slate-700 dark:text-slate-200">
          {when}
          <span className="text-slate-500 dark:text-slate-400">{flickered}</span>
        </div>
        <div className="mt-1 flex flex-wrap gap-x-4 gap-y-0.5 text-[11px] text-slate-500 dark:text-slate-400">
          <Evidence incident={incident} />
          {incident.group ? (
            <span>
              Group{' '}
              <b className="text-slate-800 dark:text-slate-100">
                {incident.group.name || incident.group.id}
              </b>{' '}
              · <b className="text-slate-800 dark:text-slate-100">{incident.group.member_count}</b>{' '}
              lanterns lost power together
            </span>
          ) : null}
          <TicketLine ticket={ticket} />
        </div>
      </div>
      <div className="flex flex-col items-end gap-1">
        <div className="text-[14px] font-black tabular-nums" style={{ color }}>
          {duration}
        </div>
      </div>
    </div>
  );
}

function FoldRow({ card, data, nowMs, toMs }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="rounded-lg border border-slate-200 dark:border-slate-700/70">
      <button
        type="button"
        onClick={() => setOpen((value) => !value)}
        aria-expanded={open}
        className="flex w-full items-center justify-between gap-3 px-3 py-2 text-left text-[12px] text-slate-600 dark:text-slate-300"
      >
        <span className="min-w-0 truncate">
          <b className="text-slate-900 dark:text-white">
            {open ? '▾' : '▸'} {card.nights} × {card.title}
          </b>{' '}
          {describeEvenings(card.evenings)}
        </span>
        <span>{open ? 'Hide' : 'Show'}</span>
      </button>
      {open ? (
        <div className="flex flex-col gap-1.5 px-2 pb-2">
          {card.items.map((item) => (
            <IncidentCard
              key={item.id}
              card={{ type: 'single', key: item.id, incident: item }}
              data={data}
              nowMs={nowMs}
              toMs={toMs}
            />
          ))}
        </div>
      ) : null}
    </div>
  );
}

export default function IncidentsPanel({ identities, windowStartMs, windowEndMs }) {
  const [rangeKey, setRangeKey] = useState('24h');
  const [selection, setSelection] = useState(null);
  const [picked, setPicked] = useState(null);
  /*
   * Where the 7 d / 30 d ranges end. Fixed while the operator jumps around
   * inside them (11 Nov); re-anchored for a new lantern, or when back on 24 h, which
   * always shows the reviewed night.
   */
  const [anchor, setAnchor] = useState({ startMs: windowStartMs, endMs: windowEndMs });
  useEffect(() => {
    setAnchor({ startMs: windowStartMs, endMs: windowEndMs });
    // Only a new lantern re-anchors the longer ranges.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [identities]);
  const { fromMs, toMs } =
    rangeKey === '24h'
      ? incidentWindow('24h', windowStartMs, windowEndMs)
      : incidentWindow(rangeKey, anchor.startMs, anchor.endMs);
  const enabled = Boolean(identities) && Number.isFinite(fromMs) && Number.isFinite(toMs);

  const query = useQuery({
    queryKey: ['analytics', 'lantern-incidents', identities, fromMs, toMs],
    queryFn: ({ signal }) =>
      getLanternIncidents({
        identities,
        from: new Date(fromMs).toISOString(),
        to: new Date(toMs).toISOString(),
        signal,
      }),
    enabled,
    staleTime: 60_000,
    gcTime: 10 * 60_000,
    retry: 1,
  });

  // A new range or lantern starts unselected (a jump keeps what was picked).
  useEffect(() => {
    setSelection(null);
    setPicked(null);
  }, [rangeKey, identities]);
  // Back on 24 h, the longer ranges re-anchor on the night now reviewed.
  useEffect(() => {
    if (rangeKey === '24h') setAnchor({ startMs: windowStartMs, endMs: windowEndMs });
  }, [rangeKey, windowStartMs, windowEndMs]);

  const data = query.data;
  const nowMs = Date.now();
  const cards = useMemo(
    () => (data ? buildIncidentCards(data.incidents, { rangeKey }) : []),
    [data, rangeKey],
  );
  const summary = useMemo(
    () => (data ? summarizeIncidents(data, { fromMs, toMs, nowMs }) : null),
    // nowMs only moves an open incident's end; recomputing per render is fine.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [data, cards, fromMs, toMs],
  );
  const lanes = useMemo(
    () => (data ? buildIncidentLanes(data, { fromMs, toMs, nowMs }) : []),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [data, fromMs, toMs],
  );
  const shown = cards.filter((card) => cardWithin(card, selection));

  // A mark clicked on the strip: its card, highlighted and brought into view.
  const pick = (ref) => {
    const card = cards.find(
      (entry) => entry.incident?.id === ref || (entry.items || []).some((item) => item.id === ref),
    );
    if (!card) return;
    setPicked(card.key);
    document.getElementById(`incident-card-${card.key}`)?.scrollIntoView({ block: 'nearest' });
  };

  const eventsFromMs = Date.parse(`${data?.data_from?.events || '2026-08-27'}T00:00:00+08:00`);

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-2 overflow-y-auto pr-1">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex gap-1.5" role="group" aria-label="Incident range">
          {INCIDENT_RANGES.map((range) => (
            <button
              key={range.key}
              type="button"
              aria-pressed={rangeKey === range.key}
              onClick={() => setRangeKey(range.key)}
              className={chipClass(rangeKey === range.key)}
            >
              {range.label}
            </button>
          ))}
        </div>
        <div className="text-[11px] text-slate-500 dark:text-slate-400">
          {formatDayTime(fromMs)} – {formatDayTime(toMs)} MYT
        </div>
      </div>

      {query.isPending ? (
        <div className="grid h-32 place-items-center text-[12px] text-slate-500 dark:text-slate-400">
          Loading incidents…
        </div>
      ) : query.isError ? (
        <div className="grid h-32 place-items-center text-[12px] text-rose-500">
          Could not load the incidents.{' '}
          <button type="button" className="underline" onClick={() => query.refetch()}>
            Try again
          </button>
        </div>
      ) : (
        <>
          <div className="flex flex-wrap gap-1.5">
            <span className={pillClass}>
              <b className="text-slate-900 dark:text-white">{summary.incidents}</b>{' '}
              {summary.incidents === 1 ? 'incident' : 'incidents'}
            </span>
            <span className={pillClass}>
              <b className="text-slate-900 dark:text-white">{formatDuration(summary.faultMs)}</b> in
              fault
            </span>
            {rangeKey !== '24h' ? (
              <>
                <span className={pillClass}>
                  <b className="text-slate-900 dark:text-white">
                    {summary.faultNights} of {summary.totalNights}
                  </b>{' '}
                  nights with a fault
                </span>
                <span className={pillClass}>
                  longest run <b className="text-slate-900 dark:text-white">{summary.longestRun}</b>{' '}
                  {summary.longestRun === 1 ? 'night' : 'nights'}
                </span>
              </>
            ) : null}
            <span className={pillClass}>
              <b className="text-slate-900 dark:text-white">{summary.tickets}</b>{' '}
              {summary.tickets === 1 ? 'ticket' : 'tickets'}
            </span>
            <span className={pillClass}>
              <b className="text-slate-900 dark:text-white">{summary.reports}</b> field{' '}
              {summary.reports === 1 ? 'report' : 'reports'}
            </span>
          </div>

          <div className="rounded-lg border border-slate-200 bg-slate-50 p-2 pt-3 dark:border-slate-700/70 dark:bg-slate-950/40">
            <Strip
              lanes={lanes}
              fromMs={fromMs}
              toMs={toMs}
              rangeKey={rangeKey}
              ruleChanges={data.rule_changes || []}
              selection={selection}
              onSelect={setSelection}
              onPick={pick}
            />
            <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[10px] text-slate-500 dark:text-slate-400">
              <span>
                Hover a mark for detail · click it to find its card · drag across to keep a stretch
              </span>
              {fromMs < eventsFromMs ? (
                <span className="text-amber-600 dark:text-amber-300">
                  Exact times from {formatDay(eventsFromMs)}
                </span>
              ) : null}
              {(data.unavailable || []).length ? (
                <span className="text-amber-600 dark:text-amber-300">
                  Not loaded: {data.unavailable.join(', ')}
                </span>
              ) : null}
              {selection ? (
                <button
                  type="button"
                  onClick={() => setSelection(null)}
                  className="ml-auto font-bold text-cyan-700 dark:text-cyan-300"
                >
                  Showing {formatDayTime(selection.fromMs)} → {formatDayTime(selection.toMs)} ·
                  Reset
                </button>
              ) : null}
            </div>
          </div>

          <div className="flex flex-col gap-1.5">
            {shown.length ? (
              shown.map((card) =>
                card.type === 'fold' ? (
                  <FoldRow key={card.key} card={card} data={data} nowMs={nowMs} toMs={toMs} />
                ) : (
                  <IncidentCard
                    key={card.key}
                    card={card}
                    data={data}
                    highlighted={picked === card.key}
                    nowMs={nowMs}
                    toMs={toMs}
                  />
                ),
              )
            ) : (
              <div className="rounded-lg border border-dashed border-slate-300 px-3 py-6 text-center text-[12px] text-slate-500 dark:border-slate-700 dark:text-slate-400">
                {selection
                  ? 'No incidents in the selected stretch.'
                  : 'No incidents in this window.'}
              </div>
            )}
          </div>
        </>
      )}
    </div>
  );
}
