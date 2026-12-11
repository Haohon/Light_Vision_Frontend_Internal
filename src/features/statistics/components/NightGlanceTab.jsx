/* eslint-disable react/prop-types */
/*
 * The Statistic page's Last Night tab (the "Test" tab of 17 Nov 2026 until
 * 10 Dec 2026, when it replaced the old Last Night report): last night at a
 * glance -- big figures and one clear chart per card, little text. Follows the
 * area picked in the left list: all Kuala Lumpur, or one parliament, whose
 * leaderboards then go down to its roads. Data: the Last Night tab's own
 * summary and per-lantern rows (nightGlance.js).
 *
 * Every chart is drawn at its real width in pixels (ChartBox), so its text
 * keeps one size on any screen (user, 18 Nov: "it is too big now"; a viewBox
 * scaled to a 2,500-px screen had grown the labels threefold), and answers the
 * mouse with a highlighted column and a small tooltip, as the 7/30-day charts
 * do.
 */
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  Check,
  ChevronDown,
  Eye,
  Lightbulb,
  Lock,
  Minus,
  Power,
  Sun,
  WifiOff,
} from 'lucide-react';
import {
  NIGHT_HOURS,
  SITE_ISSUE_COLORS,
  SLA_DEFAULT_ISSUES,
  SLA_ISSUES,
  SLA_SITE_ISSUES,
  SLA_SLICES,
  blackoutBars,
  crewRoads,
  earlyOffQuarters,
  issueBars,
  lateOnHours,
  nightSla,
  nightTiles,
  silentBlocks,
  silentLayout,
  slaMix,
  slaMixFromSummary,
  switchOnHours,
  switchOnOutcome,
} from '../nightGlance';

const COLORS = {
  worked: '#10b981',
  warning: '#f59e0b',
  faulty: '#ef4444',
  node: '#f97316',
  supply: '#0ea5e9',
  silent: '#94a3b8',
  never: '#6366f1',
  early: '#e11d48',
  late: '#f59e0b',
};
const TEXT = 'fill-slate-800 dark:fill-slate-100';
const MUTED = 'fill-slate-500 dark:fill-slate-400';
const FAINT = 'fill-slate-400 dark:fill-slate-500';
const TRACK = 'fill-slate-100 dark:fill-slate-800';
const LINE = 'stroke-slate-200 dark:stroke-slate-700';
// The column under the mouse.
const BAND = 'fill-slate-900/[0.05] dark:fill-white/[0.06]';

const fmt = (value) => Number(value || 0).toLocaleString('en-US');
const pctText = (value, digits = 1) =>
  value === null || value === undefined || !Number.isFinite(value) ? '—' : value.toFixed(digits);
const share = (part, whole) => (whole > 0 ? `${((part / whole) * 100).toFixed(1)}%` : '—');
const clip = (text, max) => (text.length > max ? `${text.slice(0, max - 1)}…` : text);
const clock = (minutesSince19) => {
  const total = (19 * 60 + Math.round(minutesSince19)) % (24 * 60);
  return `${String(Math.floor(total / 60)).padStart(2, '0')}:${String(total % 60).padStart(2, '0')}`;
};
const duration = (minutes) => {
  const m = Math.max(0, Math.round(minutes));
  return m >= 60 ? `${Math.floor(m / 60)} h ${m % 60} min` : `${m} min`;
};

// --- shared pieces ---------------------------------------------------------------

function Card({ title, note, className = '', children, dashed = false }) {
  return (
    <section
      className={`flex min-w-0 flex-col gap-2 rounded-xl border bg-white p-3.5 dark:bg-slate-900/50 ${
        dashed
          ? 'border-dashed border-slate-300 dark:border-slate-700'
          : 'border-slate-200 dark:border-slate-800'
      } ${className}`}
    >
      {(title || note) && (
        <div className="flex items-baseline justify-between gap-2">
          <h3 className="text-[13px] font-bold text-slate-900 dark:text-white">{title}</h3>
          {note && <span className="text-[11px] font-semibold text-slate-400">{note}</span>}
        </div>
      )}
      {children}
    </section>
  );
}

function Big({ children, className = '' }) {
  return (
    <div className={`text-[26px] font-black leading-none tabular-nums tracking-tight ${className}`}>
      {children}
    </div>
  );
}

function Waiting({ height = 120 }) {
  return (
    <div
      className="grid animate-pulse place-items-center rounded-lg bg-slate-100 text-xs font-semibold text-slate-400 dark:bg-slate-800/60"
      style={{ height }}
    >
      Loading lanterns…
    </div>
  );
}

function Tile({ icon: Icon, tone, value, unit, label }) {
  return (
    <div className="flex min-w-0 items-center gap-3 rounded-xl border border-slate-200 bg-white p-3 dark:border-slate-800 dark:bg-slate-900/50">
      <div className={`grid h-10 w-10 shrink-0 place-items-center rounded-full ${tone}`}>
        <Icon className="h-[18px] w-[18px]" aria-hidden="true" />
      </div>
      <div className="min-w-0">
        <div className="text-xl font-black leading-tight tabular-nums text-slate-900 dark:text-white">
          {value}
          {unit && <span className="ml-1 text-xs font-bold text-slate-400">{unit}</span>}
        </div>
        <div className="truncate text-[11px] font-semibold text-slate-500">{label}</div>
      </div>
    </div>
  );
}

/*
 * The small dark card that follows the mouse: a title and a row or two,
 * each value in its series' colour (the 7/30-day charts' tooltip).
 */
function Tip({ tip, width }) {
  if (!tip) return null;
  const left = Math.max(4, Math.min(tip.x + 14, width - 190));
  return (
    <div
      className="pointer-events-none absolute z-20 min-w-[130px] max-w-[190px] -translate-y-full rounded-lg border border-slate-700 bg-slate-950/95 px-3 py-2 text-xs shadow-xl"
      style={{ left, top: Math.max(tip.y - 8, 0) }}
    >
      <div className="mb-1 font-black text-white">{tip.content.title}</div>
      {tip.content.rows.map((row) => (
        <div
          key={row.label}
          className="flex items-center justify-between gap-4 font-semibold text-slate-300"
        >
          <span>{row.label}</span>
          <span className="tabular-nums" style={{ color: row.color || '#e2e8f0' }}>
            {row.value}
          </span>
        </div>
      ))}
    </div>
  );
}

// Hover state for any block that shows Tips: `show(event, content)`.
function useTip(ref) {
  const [tip, setTip] = useState(null);
  const show = useCallback(
    (event, content) => {
      const box = ref.current?.getBoundingClientRect();
      if (!box) return;
      setTip({ x: event.clientX - box.left, y: event.clientY - box.top, content });
    },
    [ref],
  );
  const hide = useCallback(() => setTip(null), []);
  return { tip, show, hide };
}

/*
 * A chart drawn in real pixels: measures its width and hands it to the
 * drawing, which places every mark in pixels at fixed font sizes.
 */
function ChartBox({ height, label, children }) {
  const ref = useRef(null);
  const [width, setWidth] = useState(0);
  const { tip, show, hide } = useTip(ref);
  useLayoutEffect(() => {
    const node = ref.current;
    if (!node) return undefined;
    const update = () => setWidth(Math.round(node.clientWidth));
    update();
    if (typeof ResizeObserver === 'undefined') return undefined;
    const observer = new ResizeObserver(update);
    observer.observe(node);
    return () => observer.disconnect();
  }, []);
  return (
    <div ref={ref} className="relative w-full" style={{ height }} onMouseLeave={hide}>
      {width > 0 && (
        <svg
          width={width}
          height={height}
          viewBox={`0 0 ${width} ${height}`}
          role="img"
          aria-label={label}
          className="block overflow-visible"
        >
          {children({ width, height, show, hide, active: tip?.content?.key ?? null })}
        </svg>
      )}
      <Tip tip={tip} width={width} />
    </div>
  );
}

// --- donut --------------------------------------------------------------------------

function arcPath(cx, cy, r0, r1, a0, a1) {
  const p = (r, a) => [cx + r * Math.cos(a), cy + r * Math.sin(a)];
  const large = a1 - a0 > Math.PI ? 1 : 0;
  const [sx, sy] = p(r1, a0);
  const [ex, ey] = p(r1, a1);
  const [ix, iy] = p(r0, a1);
  const [jx, jy] = p(r0, a0);
  return `M${sx},${sy}A${r1},${r1} 0 ${large} 1 ${ex},${ey}L${ix},${iy}A${r0},${r0} 0 ${large} 0 ${jx},${jy}Z`;
}

// The slices of a ring; the one under the mouse stands out a little.
function DonutPaths({ cx, cy, r0, r1, segments, gap = 0.012, active = null, onHover, onLeave }) {
  const total = segments.reduce((sum, s) => sum + s.value, 0);
  if (!total)
    return (
      <circle
        cx={cx}
        cy={cy}
        r={(r0 + r1) / 2}
        fill="none"
        strokeWidth={r1 - r0}
        className={LINE}
      />
    );
  let angle = -Math.PI / 2;
  return segments.map((segment) => {
    if (!segment.value) return null;
    const span = (segment.value / total) * Math.PI * 2;
    const start = angle;
    angle += span;
    const lift = active === segment.key ? 5 : 0;
    const dim = active && active !== segment.key ? 0.45 : 1;
    const handlers = onHover
      ? {
          onMouseMove: (event) => onHover(event, segment),
          onMouseLeave: onLeave,
          style: { cursor: 'pointer', transition: 'opacity 120ms' },
        }
      : {};
    if (span >= Math.PI * 2 - 1e-6)
      return (
        <circle
          key={segment.key}
          cx={cx}
          cy={cy}
          r={(r0 + r1) / 2}
          fill="none"
          stroke={segment.color}
          strokeWidth={r1 - r0 + lift}
          opacity={dim}
          {...handlers}
        />
      );
    const g = Math.min(gap, span / 3);
    return (
      <path
        key={segment.key}
        d={arcPath(cx, cy, r0, r1 + lift, start + g / 2, start + span - g / 2)}
        fill={segment.color}
        opacity={dim}
        {...handlers}
      />
    );
  });
}

// --- SLA ---------------------------------------------------------------------------------

/*
 * The viewer ticks which issues count as failures (user, 2 Dec 2026, from the
 * "SLA Issue Picker" prototype); Worked is always counted and No signal never
 * is. The choice lives on screen only: it starts at the default and goes back
 * to it on reload. The rules are nightSla's (nightGlance.js).
 */
const SLA_LABELS = {
  worked: 'Worked',
  lantern: 'Lantern fault',
  node: 'Node degraded',
  group: 'Power loss in a group',
  alone: 'Power loss alone',
  late: 'Late power ON',
  voltage: 'Under- or over-voltage',
};
const SLA_HINTS = {
  worked: 'Lamp went ON and OFF as told (R01, R02), with no ticked issue. Always counted.',
  lantern: 'Lamp or driver failed (R08, R09); faults on its node (R07, R06) are folded in.',
  node: 'Voltage sensor reads 0 V (R05), and day burners: a lamp lit by day.',
  group: 'Lost power with its neighbours: a blackout (R13) or a member of a blackout group.',
  alone: 'Lost power on its own (R12).',
  late: 'Power reached the lantern after its switch-on time. Most still lit once it came.',
  voltage: 'Low voltage (R10), high voltage (R11) or an unstable supply (R15).',
};
const SLA_COLORS = {
  worked: COLORS.worked,
  lantern: COLORS.faulty,
  node: COLORS.node,
  ...SITE_ISSUE_COLORS,
};
// The Site issue row's own box.
const SITE_ROW_COLOR = '#e11d48';
const SLA_ROW =
  'relative flex min-h-[30px] items-center gap-2.5 rounded-lg px-2 py-1 text-[12px] font-semibold transition-colors';

function SlaBox({ checked, mixed = false, color }) {
  return (
    <span
      aria-hidden="true"
      className="grid h-4 w-4 shrink-0 place-items-center rounded border-[1.5px] peer-focus-visible:ring-2 peer-focus-visible:ring-sky-400 peer-disabled:opacity-40"
      style={{ borderColor: color, background: checked || mixed ? color : 'transparent' }}
    >
      {checked ? (
        <Check className="h-3 w-3 text-white" strokeWidth={3.5} />
      ) : mixed ? (
        <Minus className="h-3 w-3 text-white" strokeWidth={3.5} />
      ) : null}
    </span>
  );
}

function SlaOption({
  issue,
  count,
  checked,
  disabled = false,
  meta,
  sub = false,
  onToggle,
  onHover,
}) {
  const color = SLA_COLORS[issue];
  return (
    <label
      title={SLA_HINTS[issue]}
      onMouseEnter={() => onHover(issue)}
      onMouseLeave={() => onHover(null)}
      className={`${SLA_ROW} hover:bg-slate-50 dark:hover:bg-white/[0.04] ${sub ? 'pl-8' : ''} ${
        disabled ? 'cursor-not-allowed' : 'cursor-pointer'
      } ${checked ? 'text-slate-800 dark:text-slate-100' : 'text-slate-400 dark:text-slate-500'}`}
    >
      <input
        type="checkbox"
        className="peer sr-only"
        checked={checked}
        disabled={disabled}
        onChange={() => onToggle(issue)}
      />
      <SlaBox checked={checked} color={color} />
      <span className="h-2 w-2 shrink-0 rounded-full" style={{ background: color }} />
      <span className="min-w-0 flex-1 truncate">
        {SLA_LABELS[issue]}
        {meta && <span className="ml-1.5 text-[11px] font-semibold text-slate-400">{meta}</span>}
      </span>
      <span
        className={`tabular-nums ${checked ? 'font-black text-slate-900 dark:text-white' : ''}`}
      >
        {count}
      </span>
    </label>
  );
}

function SlaCard({ sla, picked, onPick, lateReady, lateNote }) {
  const [hint, setHint] = useState('');
  const [siteOpen, setSiteOpen] = useState(true);
  const [hovered, setHovered] = useState(null);
  const siteBox = useRef(null);
  const ticked = new Set(picked);
  const siteTicked = SLA_SITE_ISSUES.filter((issue) => ticked.has(issue));
  // Late power ON is told only by the night's rows; until they come it waits.
  const siteChoosable = SLA_SITE_ISSUES.filter((issue) => issue !== 'late' || lateReady);
  const siteAll = siteChoosable.every((issue) => ticked.has(issue));
  const siteMixed = siteTicked.length > 0 && !siteAll;
  useEffect(() => {
    if (siteBox.current) siteBox.current.indeterminate = siteMixed;
  }, [siteMixed]);
  const isDefault =
    picked.length === SLA_DEFAULT_ISSUES.length &&
    SLA_DEFAULT_ISSUES.every((issue) => ticked.has(issue));

  const choose = (next) => {
    if (!next.length) {
      setHint('Keep at least one issue ticked. With none, every night would read 100%.');
      return;
    }
    setHint('');
    onPick(SLA_ISSUES.filter((issue) => next.includes(issue)));
  };
  const toggle = (issue) =>
    choose(ticked.has(issue) ? picked.filter((i) => i !== issue) : [...picked, issue]);
  const toggleSite = () =>
    choose(
      siteAll
        ? picked.filter((issue) => !SLA_SITE_ISSUES.includes(issue))
        : [...picked, ...siteChoosable],
    );

  const segments = SLA_SLICES.map((key) => ({
    key,
    label: SLA_LABELS[key],
    value: sla.slices[key],
    color: SLA_COLORS[key],
  }));
  const met = sla.pct !== null && sla.pct >= sla.target;
  const siteMeta =
    siteTicked.length === 0
      ? 'none counted'
      : siteTicked.length === SLA_SITE_ISSUES.length
        ? 'all 4 types'
        : `${siteTicked.length} of 4 types`;
  return (
    <Card
      title={
        <span className="inline-flex items-center gap-2">
          SLA
          {!isDefault && (
            <span className="rounded-full bg-sky-100 px-2 py-px text-[10px] font-black uppercase tracking-wide text-sky-700 dark:bg-sky-400/15 dark:text-sky-300">
              Custom
            </span>
          )}
        </span>
      }
      note={`target ${sla.target}%`}
      className="lg:col-span-4"
    >
      <ChartBox height={200} label={`SLA ${pctText(sla.pct)}%`}>
        {({ width, show, hide, active }) => {
          const cx = width / 2;
          const cy = 100;
          const t = -Math.PI / 2 + (sla.target / 100) * Math.PI * 2;
          // A row under the mouse lights its slice, as the slice itself does.
          const rowSlice = hovered && sla.slices[hovered] > 0 ? hovered : null;
          return (
            <>
              <DonutPaths
                cx={cx}
                cy={cy}
                r0={62}
                r1={88}
                segments={segments}
                active={active ?? rowSlice}
                onLeave={hide}
                onHover={(event, segment) =>
                  show(event, {
                    key: segment.key,
                    title: segment.label,
                    rows: [
                      { label: 'Lanterns', value: fmt(segment.value), color: segment.color },
                      { label: 'Share', value: share(segment.value, sla.counted) },
                    ],
                  })
                }
              />
              <line
                x1={cx + 56 * Math.cos(t)}
                y1={cy + 56 * Math.sin(t)}
                x2={cx + 96 * Math.cos(t)}
                y2={cy + 96 * Math.sin(t)}
                strokeWidth="2"
                className="pointer-events-none stroke-slate-800 dark:stroke-slate-100"
              />
              <text
                x={cx}
                y={cy + 6}
                textAnchor="middle"
                fontSize="28"
                fontWeight="800"
                className={`pointer-events-none ${TEXT}`}
              >
                {pctText(sla.pct)}%
              </text>
              {rowSlice && !active ? (
                <text
                  x={cx}
                  y={cy + 24}
                  textAnchor="middle"
                  fontSize="11"
                  fontWeight="700"
                  className={`pointer-events-none ${MUTED}`}
                >
                  {SLA_LABELS[rowSlice]} {share(sla.slices[rowSlice], sla.counted)}
                </text>
              ) : (
                <text
                  x={cx}
                  y={cy + 24}
                  textAnchor="middle"
                  fontSize="11"
                  fontWeight="700"
                  className="pointer-events-none"
                  fill={met ? COLORS.worked : COLORS.faulty}
                >
                  {sla.pct === null ? 'no readings' : met ? 'target met' : 'below target'}
                </text>
              )}
            </>
          );
        }}
      </ChartBox>

      <div className="flex items-baseline justify-between gap-2 text-[11px] font-bold text-slate-500">
        <span>Included in the SLA</span>
        <span className="font-medium text-slate-400">Tick to count as a failure</span>
      </div>
      <div className="-mt-1 flex flex-col" role="group" aria-label="Issues counted as failures">
        <div
          title={SLA_HINTS.worked}
          onMouseEnter={() => setHovered('worked')}
          onMouseLeave={() => setHovered(null)}
          className={`${SLA_ROW} text-slate-800 dark:text-slate-100`}
        >
          <Lock className="h-4 w-4 shrink-0 p-px text-emerald-500" strokeWidth={2.4} />
          <span className="h-2 w-2 shrink-0 rounded-full" style={{ background: COLORS.worked }} />
          <span className="min-w-0 flex-1 truncate">
            Worked
            <span className="ml-1.5 text-[11px] font-semibold text-slate-400">always included</span>
          </span>
          <span className="font-black tabular-nums text-slate-900 dark:text-white">
            {fmt(sla.slices.worked)}
          </span>
        </div>
        {['lantern', 'node'].map((issue) => (
          <SlaOption
            key={issue}
            issue={issue}
            count={fmt(sla.lanterns[issue])}
            checked={ticked.has(issue)}
            onToggle={toggle}
            onHover={setHovered}
          />
        ))}
        <div className="flex items-center gap-1">
          <label
            className={`${SLA_ROW} flex-1 cursor-pointer hover:bg-slate-50 dark:hover:bg-white/[0.04] ${
              siteTicked.length
                ? 'text-slate-800 dark:text-slate-100'
                : 'text-slate-400 dark:text-slate-500'
            }`}
          >
            <input
              ref={siteBox}
              type="checkbox"
              className="peer sr-only"
              checked={siteAll}
              onChange={toggleSite}
            />
            <SlaBox checked={siteAll} mixed={siteMixed} color={SITE_ROW_COLOR} />
            <span className="inline-flex shrink-0 gap-0.5" aria-hidden="true">
              {SLA_SITE_ISSUES.map((issue) => (
                <span
                  key={issue}
                  className="h-2 w-[5px] rounded-sm"
                  style={{ background: SLA_COLORS[issue] }}
                />
              ))}
            </span>
            <span className="min-w-0 flex-1 truncate">
              Site issue
              <span className="ml-1.5 text-[11px] font-semibold text-slate-400">{siteMeta}</span>
            </span>
            <span
              className={`tabular-nums ${siteTicked.length ? 'font-black text-slate-900 dark:text-white' : ''}`}
            >
              {fmt(sla.lanterns.site)}
            </span>
          </label>
          <button
            type="button"
            aria-expanded={siteOpen}
            aria-controls="sla-site-issues"
            aria-label={siteOpen ? 'Hide the site issue types' : 'Show the site issue types'}
            onClick={() => setSiteOpen((open) => !open)}
            className="grid h-7 w-7 shrink-0 place-items-center rounded-md text-slate-400 transition-colors hover:bg-slate-100 hover:text-slate-600 dark:hover:bg-white/[0.06] dark:hover:text-slate-200"
          >
            <ChevronDown
              className={`h-4 w-4 transition-transform ${siteOpen ? '' : '-rotate-90'}`}
            />
          </button>
        </div>
        {siteOpen && (
          <div
            id="sla-site-issues"
            className="relative flex flex-col before:absolute before:bottom-1 before:left-[15px] before:top-1 before:w-px before:bg-slate-200 before:content-[''] dark:before:bg-slate-700"
          >
            {SLA_SITE_ISSUES.map((issue) => {
              const waiting = issue === 'late' && !lateReady;
              return (
                <SlaOption
                  key={issue}
                  sub
                  issue={issue}
                  count={waiting ? '…' : fmt(sla.lanterns[issue])}
                  meta={waiting ? lateNote : null}
                  disabled={waiting}
                  checked={ticked.has(issue)}
                  onToggle={toggle}
                  onHover={setHovered}
                />
              );
            })}
          </div>
        )}
      </div>
      {hint && (
        <p role="status" className="text-[11px] font-semibold text-rose-500">
          {hint}
        </p>
      )}
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 border-t border-slate-100 pt-2 text-[11px] font-semibold text-slate-500 dark:border-slate-800">
        <span>
          <b className="tabular-nums text-slate-900 dark:text-white">{fmt(sla.slices.worked)}</b>{' '}
          worked ÷ <b className="tabular-nums text-slate-900 dark:text-white">{fmt(sla.counted)}</b>{' '}
          counted
        </span>
        {isDefault ? (
          <span className="text-slate-400">Default selection</span>
        ) : (
          <button
            type="button"
            onClick={() => choose([...SLA_DEFAULT_ISSUES])}
            className="font-bold text-sky-600 hover:underline dark:text-sky-400"
          >
            Back to default
          </button>
        )}
      </div>
    </Card>
  );
}

// --- switch-on timeline -------------------------------------------------------------------

function OutcomeBar({ outcome }) {
  const reported = outcome.onTime + outcome.late + outcome.neverOn;
  const parts = [
    { key: 'on', label: 'On time', value: outcome.onTime, color: COLORS.worked },
    { key: 'late', label: 'Late', value: outcome.late, color: COLORS.late },
    { key: 'never', label: 'Never on', value: outcome.neverOn, color: COLORS.never },
  ];
  return (
    <ChartBox height={36} label="Switch-on outcome">
      {({ width, show, hide, active }) => {
        let x = 0;
        return (
          <>
            {reported > 0 &&
              parts.map((part) => {
                const w = (part.value / reported) * width;
                const at = x;
                x += w;
                if (!part.value) return null;
                return (
                  <rect
                    key={part.key}
                    x={at}
                    y={active === part.key ? 0 : 2}
                    width={Math.max(w - 2, 3)}
                    height={active === part.key ? 18 : 14}
                    rx="4"
                    fill={part.color}
                    opacity={active && active !== part.key ? 0.5 : 1}
                    style={{ cursor: 'pointer' }}
                    onMouseMove={(event) =>
                      show(event, {
                        key: part.key,
                        title: part.label,
                        rows: [
                          { label: 'Lanterns', value: fmt(part.value), color: part.color },
                          { label: 'Of those reporting', value: share(part.value, reported) },
                        ],
                      })
                    }
                    onMouseLeave={hide}
                  />
                );
              })}
            <text x="0" y="32" fontSize="11" fontWeight="700" className={MUTED}>
              On time {fmt(outcome.onTime)}
            </text>
            <text
              x={width / 2}
              y="32"
              textAnchor="middle"
              fontSize="11"
              fontWeight="700"
              fill={COLORS.late}
            >
              Late {fmt(outcome.late)}
            </text>
            <text
              x={width}
              y="32"
              textAnchor="end"
              fontSize="11"
              fontWeight="700"
              className={MUTED}
            >
              Never on {fmt(outcome.neverOn)}
            </text>
          </>
        );
      }}
    </ChartBox>
  );
}

function SwitchOnCard({ outcome, hours, quarters, rowsLoading }) {
  const top = Math.max(1, ...hours.map((h) => h.onTime + h.late));
  const earlyMax = Math.max(1, ...quarters.map((q) => q.lanterns));
  return (
    <Card
      title="Switch-on timeline"
      note="first ON per hour · early OFF below the line"
      className="lg:col-span-8"
    >
      <div className="flex items-end gap-4">
        <div className="shrink-0">
          <Big className="text-emerald-500">
            {pctText(outcome.onByPct)}
            <span className="ml-1 text-xs font-bold text-slate-400">%</span>
          </Big>
          <div className="text-[11px] font-semibold text-slate-400">ON by 07:00</div>
        </div>
        <div className="min-w-0 flex-1">
          <OutcomeBar outcome={outcome} />
        </div>
      </div>
      <ChartBox height={196} label="First ON per hour and early OFF">
        {({ width, show, hide, active }) => {
          const L = 30;
          const R = width - 6;
          const base = 128;
          const slot = (R - L) / 12;
          const barW = Math.min(slot * 0.56, 46);
          const scale = (value) => Math.sqrt(value / top) * 96;
          return (
            <>
              <rect
                x={L}
                y="16"
                width={slot * 2}
                height={base - 16}
                fill={COLORS.worked}
                opacity="0.07"
              />
              <rect
                x={L + slot * 10}
                y={base}
                width={slot * 2}
                height="64"
                fill={COLORS.early}
                opacity="0.06"
              />
              <line x1={L} y1={base} x2={R} y2={base} strokeWidth="1.5" className={LINE} />
              <text x={L + 4} y="11" fontSize="10.5" fontWeight="700" fill={COLORS.worked}>
                on time
              </text>
              <text x={L + slot * 2 + 4} y="11" fontSize="10.5" fontWeight="700" fill={COLORS.late}>
                late ON →
              </text>
              {hours.map((h, i) => {
                const value = h.onTime + h.late;
                const cx = L + slot * i + slot / 2;
                const hh = scale(value);
                const lateH = value ? (h.late / value) * hh : 0;
                const key = `h${h.hour}`;
                return (
                  <g key={h.hour}>
                    {active === key && (
                      <rect
                        x={L + slot * i + 1}
                        y="14"
                        width={slot - 2}
                        height={base - 14}
                        rx="4"
                        className={BAND}
                      />
                    )}
                    {value > 0 && (
                      <rect
                        x={cx - barW / 2}
                        y={base - hh}
                        width={barW}
                        height={Math.max(hh, 2)}
                        rx="4"
                        fill={COLORS.worked}
                      />
                    )}
                    {lateH > 0 && (
                      <rect
                        x={cx - barW / 2}
                        y={base - lateH}
                        width={barW}
                        height={Math.max(lateH, 2)}
                        rx="4"
                        fill={COLORS.late}
                      />
                    )}
                    <text
                      x={cx}
                      y={base - hh - 5}
                      textAnchor="middle"
                      fontSize="11"
                      fontWeight="800"
                      className={value ? TEXT : FAINT}
                    >
                      {fmt(value)}
                    </text>
                    <text
                      x={L + slot * i}
                      y={base + 13}
                      textAnchor="middle"
                      fontSize="10"
                      fontWeight="600"
                      className={MUTED}
                    >
                      {String(NIGHT_HOURS[i]).padStart(2, '0')}:00
                    </text>
                    <rect
                      x={L + slot * i}
                      y="0"
                      width={slot}
                      height={base}
                      fill="transparent"
                      onMouseMove={(event) =>
                        show(event, {
                          key,
                          title: `${String(h.hour).padStart(2, '0')}:00 – ${String((h.hour + 1) % 24).padStart(2, '0')}:00`,
                          rows: [
                            { label: 'On time', value: fmt(h.onTime), color: COLORS.worked },
                            { label: 'Late ON', value: fmt(h.late), color: COLORS.late },
                          ],
                        })
                      }
                      onMouseLeave={hide}
                    />
                  </g>
                );
              })}
              <text
                x={R}
                y={base + 13}
                textAnchor="end"
                fontSize="10"
                fontWeight="600"
                className={MUTED}
              >
                07:00
              </text>
              <text
                x={L + slot * 10 - 6}
                y={base + 34}
                textAnchor="end"
                fontSize="10.5"
                fontWeight="700"
                fill={COLORS.early}
              >
                early OFF {fmt(outcome.earlyOff)} ↓
              </text>
              {/* 06:00-06:45 in quarters, under the 06:00 hour; 05:00's are with them in the Early OFF card. */}
              {!rowsLoading &&
                quarters.slice(4).map((q, i) => {
                  const qx = L + slot * 11 + (i * slot) / 4;
                  const h = (q.lanterns / earlyMax) * 40;
                  const key = `q${q.label}`;
                  return (
                    <g key={q.label}>
                      {active === key && (
                        <rect x={qx} y={base + 2} width={slot / 4} height="60" className={BAND} />
                      )}
                      {q.lanterns > 0 && (
                        <>
                          <rect
                            x={qx + 2}
                            y={base + 16}
                            width={Math.max(slot / 4 - 4, 2)}
                            height={h}
                            rx="2"
                            fill={COLORS.early}
                          />
                          <text
                            x={qx + slot / 8}
                            y={base + 27 + h}
                            textAnchor="middle"
                            fontSize="10"
                            fontWeight="800"
                            fill={COLORS.early}
                          >
                            {q.lanterns}
                          </text>
                        </>
                      )}
                      <rect
                        x={qx}
                        y={base + 2}
                        width={slot / 4}
                        height="62"
                        fill="transparent"
                        onMouseMove={(event) =>
                          show(event, {
                            key,
                            title: `Early OFF from ${q.label}`,
                            rows: [
                              { label: 'Lanterns', value: fmt(q.lanterns), color: COLORS.early },
                            ],
                          })
                        }
                        onMouseLeave={hide}
                      />
                    </g>
                  );
                })}
            </>
          );
        }}
      </ChartBox>
    </Card>
  );
}

// --- late on / early off -----------------------------------------------------------------

function LateOnCard({ late, bins, rowsLoading }) {
  const max = Math.max(1, ...bins.map((b) => b.lanterns));
  const maxHour = Math.max(10, ...bins.map((b) => b.hours));
  return (
    <Card title="Late ON" note="hours late" className="lg:col-span-3">
      <Big className="text-amber-500">{fmt(late)}</Big>
      {rowsLoading ? (
        <Waiting height={120} />
      ) : (
        <ChartBox height={120} label="How late the Late ON lanterns were">
          {({ width, show, hide, active }) => {
            const L = 8;
            const R = width - 8;
            const base = 96;
            const slot = (R - L) / maxHour;
            const barW = Math.min(slot * 0.7, 26);
            return (
              <>
                <line x1={L} y1={base} x2={R} y2={base} strokeWidth="1.5" className={LINE} />
                {bins.map((b) => {
                  const cx = L + slot * (b.hours - 0.5);
                  const h = (b.lanterns / max) * 70;
                  const key = `l${b.hours}`;
                  return (
                    <g key={b.hours}>
                      {active === key && (
                        <rect
                          x={cx - slot / 2 + 1}
                          y="4"
                          width={slot - 2}
                          height={base - 4}
                          rx="3"
                          className={BAND}
                        />
                      )}
                      <rect
                        x={cx - barW / 2}
                        y={base - h}
                        width={barW}
                        height={h}
                        rx="3"
                        fill={COLORS.late}
                      />
                      <text
                        x={cx}
                        y={base - h - 4}
                        textAnchor="middle"
                        fontSize="10"
                        fontWeight="800"
                        className={TEXT}
                      >
                        {b.lanterns}
                      </text>
                      <rect
                        x={cx - slot / 2}
                        y="0"
                        width={slot}
                        height={base}
                        fill="transparent"
                        onMouseMove={(event) =>
                          show(event, {
                            key,
                            title: `${b.hours}–${b.hours + 1} h late`,
                            rows: [
                              { label: 'Late ON', value: fmt(b.lanterns), color: COLORS.late },
                            ],
                          })
                        }
                        onMouseLeave={hide}
                      />
                    </g>
                  );
                })}
                {[1, Math.round(maxHour / 2), maxHour].map((h, i) => (
                  <text
                    key={h}
                    x={L + slot * (h - 0.5)}
                    y={base + 14}
                    textAnchor={i === 0 ? 'start' : i === 2 ? 'end' : 'middle'}
                    fontSize="10"
                    fontWeight="600"
                    className={MUTED}
                  >
                    {h}h
                  </text>
                ))}
                {!bins.length && (
                  <text
                    x={width / 2}
                    y="56"
                    textAnchor="middle"
                    fontSize="11"
                    fontWeight="600"
                    className={FAINT}
                  >
                    None late
                  </text>
                )}
              </>
            );
          }}
        </ChartBox>
      )}
    </Card>
  );
}

function EarlyOffCard({ earlyOff, quarters, rowsLoading }) {
  const max = Math.max(1, ...quarters.map((q) => q.lanterns));
  return (
    <Card title="Early OFF" note="05:00 – 07:00" className="lg:col-span-3">
      <Big className="text-rose-600">{fmt(earlyOff)}</Big>
      {rowsLoading ? (
        <Waiting height={120} />
      ) : (
        <ChartBox height={120} label="Early OFF by quarter hour">
          {({ width, show, hide, active }) => {
            const L = 8;
            const R = width - 8;
            const base = 96;
            const slot = (R - L) / 8;
            const barW = Math.min(slot * 0.7, 26);
            return (
              <>
                <line x1={L} y1={base} x2={R} y2={base} strokeWidth="1.5" className={LINE} />
                {quarters.map((q, i) => {
                  const cx = L + slot * i + slot / 2;
                  const h = (q.lanterns / max) * 70;
                  const key = `e${q.label}`;
                  return (
                    <g key={q.label}>
                      {active === key && (
                        <rect
                          x={L + slot * i + 1}
                          y="4"
                          width={slot - 2}
                          height={base - 4}
                          rx="3"
                          className={BAND}
                        />
                      )}
                      <rect
                        x={cx - barW / 2}
                        y={base - Math.max(h, 2)}
                        width={barW}
                        height={Math.max(h, 2)}
                        rx="3"
                        fill={q.lanterns ? COLORS.early : undefined}
                        className={q.lanterns ? undefined : TRACK}
                      />
                      {q.lanterns > 0 && (
                        <text
                          x={cx}
                          y={base - h - 4}
                          textAnchor="middle"
                          fontSize="10"
                          fontWeight="800"
                          className={TEXT}
                        >
                          {q.lanterns}
                        </text>
                      )}
                      <rect
                        x={L + slot * i}
                        y="0"
                        width={slot}
                        height={base}
                        fill="transparent"
                        onMouseMove={(event) =>
                          show(event, {
                            key,
                            title: `From ${q.label}`,
                            rows: [
                              { label: 'Early OFF', value: fmt(q.lanterns), color: COLORS.early },
                            ],
                          })
                        }
                        onMouseLeave={hide}
                      />
                    </g>
                  );
                })}
                {['05:00', '05:30', '06:00', '06:30', '07:00'].map((t, i) => (
                  <text
                    key={t}
                    x={L + slot * 2 * i}
                    y={base + 14}
                    textAnchor={i === 0 ? 'start' : i === 4 ? 'end' : 'middle'}
                    fontSize="10"
                    fontWeight="600"
                    className={MUTED}
                  >
                    {t}
                  </text>
                ))}
              </>
            );
          }}
        </ChartBox>
      )}
    </Card>
  );
}

// --- blackout groups -------------------------------------------------------------------

const AREA_PALETTE = [
  '#ef4444',
  '#8b5cf6',
  '#0ea5e9',
  '#14b8a6',
  '#f59e0b',
  '#ec4899',
  '#22c55e',
  '#6366f1',
  '#f97316',
  '#06b6d4',
  '#a3a3a3',
];

function BlackoutCard({ bars, nightPhrase }) {
  const areas = [...new Set(bars.map((bar) => bar.area))];
  const colorOf = (area) => AREA_PALETTE[areas.indexOf(area) % AREA_PALETTE.length];
  const rowH = 22;
  const lanterns = bars.reduce((sum, bar) => sum + bar.lanterns, 0);
  return (
    <Card
      title="Blackout groups"
      note={`${bars.length} ${bars.length === 1 ? 'group' : 'groups'} · ${fmt(lanterns)} lanterns · bar = dark time, thickness = lanterns`}
      className="lg:col-span-6"
    >
      {!bars.length ? (
        <div className="grid h-24 place-items-center text-sm font-semibold text-slate-400">
          No blackout {nightPhrase}
        </div>
      ) : (
        <ChartBox height={44 + bars.length * rowH} label="Blackout groups over the night">
          {({ width, show, hide, active }) => {
            const GL = Math.min(170, width * 0.32);
            const GR = width - 30;
            const gx = (minutes) => GL + (minutes / 720) * (GR - GL);
            const axisY = 6 + bars.length * rowH;
            let legendX = GL;
            return (
              <>
                {[0, 120, 240, 360, 480, 600, 720].map((m) => (
                  <g key={m}>
                    <line
                      x1={gx(m)}
                      y1="2"
                      x2={gx(m)}
                      y2={axisY}
                      strokeWidth="1"
                      className={LINE}
                    />
                    <text
                      x={gx(m)}
                      y={axisY + 13}
                      textAnchor="middle"
                      fontSize="10"
                      fontWeight="600"
                      className={MUTED}
                    >
                      {clock(m)}
                    </text>
                  </g>
                ))}
                {bars.map((bar, i) => {
                  const y = 4 + i * rowH + rowH / 2;
                  const th = Math.min(4 + Math.sqrt(bar.lanterns) * 1.8, rowH - 4);
                  const x0 = gx(bar.start);
                  const w = Math.max(gx(bar.end) - x0, 5);
                  const key = `b${i}`;
                  return (
                    <g key={key}>
                      {active === key && (
                        <rect
                          x="0"
                          y={y - rowH / 2}
                          width={width}
                          height={rowH}
                          rx="4"
                          className={BAND}
                        />
                      )}
                      <text
                        x={GL - 8}
                        y={y + 3.5}
                        textAnchor="end"
                        fontSize="11"
                        fontWeight="700"
                        className={TEXT}
                      >
                        {clip(bar.name, Math.max(8, Math.floor(GL / 6.6)))}
                      </text>
                      <rect x={GL} y={y - 1} width={GR - GL} height="2" className={TRACK} />
                      <rect
                        x={x0}
                        y={y - th / 2}
                        width={w}
                        height={th}
                        rx={th / 2}
                        fill={colorOf(bar.area)}
                      />
                      <text
                        x={Math.min(x0 + w + 5, GR + 4)}
                        y={y + 4}
                        fontSize="10.5"
                        fontWeight="800"
                        className={TEXT}
                      >
                        {bar.lanterns}
                      </text>
                      <rect
                        x="0"
                        y={y - rowH / 2}
                        width={width}
                        height={rowH}
                        fill="transparent"
                        onMouseMove={(event) =>
                          show(event, {
                            key,
                            title: bar.name,
                            rows: [
                              { label: 'Area', value: bar.area },
                              { label: 'Dark', value: `${clock(bar.start)} → ${clock(bar.end)}` },
                              { label: 'For', value: duration(bar.end - bar.start) },
                              {
                                label: 'Lanterns',
                                value: fmt(bar.lanterns),
                                color: colorOf(bar.area),
                              },
                            ],
                          })
                        }
                        onMouseLeave={hide}
                      />
                    </g>
                  );
                })}
                {areas.map((area) => {
                  const lx = legendX;
                  legendX += area.length * 6.2 + 28;
                  return (
                    <g key={area}>
                      <circle cx={lx + 4} cy={axisY + 30} r="4" fill={colorOf(area)} />
                      <text
                        x={lx + 12}
                        y={axisY + 34}
                        fontSize="10.5"
                        fontWeight="600"
                        className={MUTED}
                      >
                        {area}
                      </text>
                    </g>
                  );
                })}
              </>
            );
          }}
        </ChartBox>
      )}
    </Card>
  );
}

// --- faults & issues -------------------------------------------------------------------------

function IssuesCard({ rows }) {
  const max = Math.max(1, ...rows.map((row) => row.total));
  return (
    <Card title="Faults & issues" note="lanterns" className="lg:col-span-8">
      <ChartBox height={140} label="Device faults, site issues and asset conditions">
        {({ width, show, hide, active }) => {
          const IL = 150;
          const IR = width - 4;
          return rows.map((row, i) => {
            const y = 4 + i * 46;
            let x = IL;
            let lx = IL;
            return (
              <g key={row.key}>
                <text x="0" y={y + 13} fontSize="12" fontWeight="700" className={TEXT}>
                  {row.title}
                </text>
                <text
                  x={IL - 10}
                  y={y + 13}
                  textAnchor="end"
                  fontSize="14"
                  fontWeight="800"
                  className={TEXT}
                >
                  {fmt(row.total)}
                </text>
                {row.parts.map((part) => {
                  const w = (part.value / max) * (IR - IL);
                  const at = x;
                  x += w;
                  const key = `${row.key}-${part.key}`;
                  const bar = part.value ? (
                    <rect
                      key={`b-${part.key}`}
                      x={at}
                      y={active === key ? y - 1 : y + 1}
                      width={Math.max(w - 2, 3)}
                      height={active === key ? 18 : 14}
                      rx="3"
                      fill={part.color}
                      opacity={active && active !== key && active.startsWith(row.key) ? 0.5 : 1}
                      style={{ cursor: 'pointer' }}
                      onMouseMove={(event) =>
                        show(event, {
                          key,
                          title: part.label,
                          rows: [
                            { label: 'Lanterns', value: fmt(part.value), color: part.color },
                            {
                              label: `Of ${row.title.toLowerCase()}`,
                              value: share(part.value, row.total),
                            },
                          ],
                        })
                      }
                      onMouseLeave={hide}
                    />
                  ) : null;
                  if (!part.value && part.key === 'node') return bar;
                  const legend = (
                    <g key={`l-${part.key}`}>
                      <circle cx={lx + 4} cy={y + 28} r="3.5" fill={part.color} />
                      <text
                        x={lx + 11}
                        y={y + 31.5}
                        fontSize="10.5"
                        fontWeight="600"
                        className={MUTED}
                      >
                        {part.label}{' '}
                        <tspan fontWeight="800" className={TEXT}>
                          {fmt(part.value)}
                        </tspan>
                      </text>
                    </g>
                  );
                  lx += (part.label.length + String(part.value).length) * 6 + 28;
                  return [bar, legend];
                })}
              </g>
            );
          });
        }}
      </ChartBox>
    </Card>
  );
}

function EnergySlot() {
  return (
    <Card title="Night energy" dashed className="lg:col-span-4">
      <span className="-mt-1 w-fit rounded-full bg-slate-100 px-2 py-0.5 text-[10.5px] font-bold text-slate-500 dark:bg-slate-800">
        reserved
      </span>
      <Big className="text-slate-300 dark:text-slate-600">
        — <span className="text-xs font-bold">kWh</span>
      </Big>
      <svg
        viewBox="0 0 300 60"
        preserveAspectRatio="none"
        className="h-14 w-full"
        aria-hidden="true"
      >
        <path
          d="M0 48 C40 44 60 18 100 22 S160 42 200 26 260 12 300 16 V60 H0Z"
          className={TRACK}
        />
        <path
          d="M0 48 C40 44 60 18 100 22 S160 42 200 26 260 12 300 16"
          fill="none"
          strokeWidth="2"
          strokeDasharray="5 5"
          vectorEffect="non-scaling-stroke"
          className="stroke-slate-300 dark:stroke-slate-600"
        />
      </svg>
      <div className="text-[11px] font-semibold text-slate-400">
        Fills in once lanterns report energy
      </div>
    </Card>
  );
}

// --- leaderboards ---------------------------------------------------------------------------

function CrewCard({ roads, byRoad, rowsLoading }) {
  const max = Math.max(1, ...roads.map((road) => road.broken)) * 1.04;
  const rowH = 26;
  return (
    <Card
      title="Most Fault Lanterns"
      note="lamps to fix per road · % of the road"
      className="lg:col-span-6"
    >
      {rowsLoading ? (
        <Waiting height={260} />
      ) : !roads.length ? (
        <div className="grid h-24 place-items-center text-sm font-semibold text-slate-400">
          Nothing to fix
        </div>
      ) : (
        <ChartBox height={roads.length * rowH + 4} label="Roads with the most lamps to fix">
          {({ width, show, hide, active }) => {
            const CL = 124;
            const CR = width - 44;
            return roads.map((road, i) => {
              const y = 2 + i * rowH;
              const w = ((CR - CL) * road.broken) / max;
              const key = `c${road.name}`;
              return (
                <g key={road.name}>
                  {active === key && (
                    <rect x="0" y={y} width={width} height={rowH} rx="4" className={BAND} />
                  )}
                  <text
                    x="4"
                    y={y + (byRoad ? 17 : 12)}
                    fontSize="11.5"
                    fontWeight="700"
                    className={TEXT}
                  >
                    {clip(road.name, 17)}
                  </text>
                  {!byRoad && (
                    <text x="4" y={y + 23} fontSize="9.5" fontWeight="600" className={FAINT}>
                      {road.area}
                    </text>
                  )}
                  <rect x={CL} y={y + 6} width={CR - CL} height="13" rx="6.5" className={TRACK} />
                  <rect
                    x={CL}
                    y={y + 6}
                    width={Math.max(w, 4)}
                    height="13"
                    rx="6.5"
                    fill={COLORS.faulty}
                  />
                  <text x={CL + w + 7} y={y + 17} fontSize="11.5" fontWeight="800" className={TEXT}>
                    {road.broken}
                  </text>
                  <text
                    x={width - 4}
                    y={y + 17}
                    textAnchor="end"
                    fontSize="10"
                    fontWeight="700"
                    className={MUTED}
                  >
                    {Math.round((road.broken / road.total) * 100)}%
                  </text>
                  <rect
                    x="0"
                    y={y}
                    width={width}
                    height={rowH}
                    fill="transparent"
                    onMouseMove={(event) =>
                      show(event, {
                        key,
                        title: road.name,
                        rows: [
                          { label: 'Area', value: road.area },
                          { label: 'Lamps to fix', value: fmt(road.broken), color: COLORS.faulty },
                          { label: 'Lanterns on the road', value: fmt(road.total) },
                        ],
                      })
                    }
                    onMouseLeave={hide}
                  />
                </g>
              );
            });
          }}
        </ChartBox>
      )}
    </Card>
  );
}

function SilentCard({ silent, byRoad, scope, rowsLoading }) {
  const top = Math.max(1, ...silent.blocks.filter((b) => !b.more).map((b) => b.value));
  const total = silent.blocks.reduce((sum, b) => sum + b.value, 0);
  return (
    <Card
      title={byRoad ? `Silent roads in ${scope}` : 'Silent areas'}
      note="lanterns with no signal"
      className="lg:col-span-6"
    >
      <div className="flex flex-wrap items-baseline gap-x-5 gap-y-1">
        <div>
          <span className="text-2xl font-black tabular-nums text-slate-900 dark:text-white">
            {rowsLoading ? '—' : fmt(silent.roads)}
          </span>
          <span className="ml-1.5 text-xs font-bold text-slate-400">whole roads silent</span>
        </div>
        <div>
          <span className="text-lg font-black tabular-nums text-slate-900 dark:text-white">
            {rowsLoading ? '—' : fmt(silent.lanterns)}
          </span>
          <span className="ml-1.5 text-xs font-bold text-slate-400">lanterns</span>
        </div>
      </div>
      {rowsLoading ? (
        <Waiting height={210} />
      ) : !silent.blocks.length ? (
        <div className="grid h-24 place-items-center text-sm font-semibold text-slate-400">
          Every lantern reported
        </div>
      ) : (
        <ChartBox height={210} label="Lanterns with no signal">
          {({ width, height, show, hide, active }) =>
            silentLayout(silent.blocks, width, height).map((cell) => {
              const key = `s${cell.name}`;
              const isActive = active === key;
              return (
                <g
                  key={cell.name}
                  onMouseMove={(event) =>
                    show(event, {
                      key,
                      title: cell.name,
                      rows: [
                        { label: 'No signal', value: fmt(cell.value), color: '#cbd5e1' },
                        { label: 'Of these', value: share(cell.value, total) },
                      ],
                    })
                  }
                  onMouseLeave={hide}
                >
                  <rect
                    x={cell.x + 2}
                    y={cell.y + 2}
                    width={Math.max(cell.w - 4, 1)}
                    height={Math.max(cell.h - 4, 1)}
                    rx="6"
                    fill={COLORS.silent}
                    fillOpacity={
                      (cell.more ? 0.18 : 0.3 + 0.55 * (cell.value / top)) + (isActive ? 0.15 : 0)
                    }
                    stroke={isActive ? '#f8fafc' : cell.more ? COLORS.silent : 'none'}
                    strokeWidth={isActive ? 1.5 : 1}
                    strokeDasharray={cell.more && !isActive ? '4 4' : undefined}
                  />
                  {cell.w > 58 && cell.h > 32 && (
                    <>
                      <text
                        x={cell.x + 9}
                        y={cell.y + 18}
                        fontSize="11"
                        fontWeight="700"
                        className={`pointer-events-none ${TEXT}`}
                      >
                        {clip(cell.name, Math.max(4, Math.floor(cell.w / 6.8)))}
                      </text>
                      <text
                        x={cell.x + 9}
                        y={cell.y + 34}
                        fontSize={cell.h > 64 ? 15 : 12}
                        fontWeight="800"
                        className={`pointer-events-none ${TEXT}`}
                      >
                        {fmt(cell.value)}
                      </text>
                    </>
                  )}
                </g>
              );
            })
          }
        </ChartBox>
      )}
    </Card>
  );
}

const EMPTY = Object.freeze({});

export default function NightGlanceTab({
  nightSummary,
  loading,
  rowsLoading,
  scopeLabel,
  areaName,
  byRoad,
  // 10 Dec 2026: this is the Last Night tab now, and a night picked in the
  // calendar is drawn here too, so the words follow the night on screen.
  heading = 'Last night at a glance',
  nightPhrase = 'last night',
}) {
  const summary = nightSummary?.summary || EMPTY;
  const dimensions = nightSummary?.state_dimensions || EMPTY;
  const turnOn = nightSummary?.turn_on_analysis || EMPTY;
  const rows = useMemo(
    () => (Array.isArray(turnOn.lanterns) ? turnOn.lanterns : []),
    [turnOn.lanterns],
  );

  const tiles = useMemo(
    () => nightTiles(summary, dimensions, nightSummary?.uptime_by_parlimen),
    [summary, dimensions, nightSummary?.uptime_by_parlimen],
  );
  // The SLA's issues, as the viewer ticks them (on screen only).
  const [slaIssues, setSlaIssues] = useState(() => [...SLA_DEFAULT_ISSUES]);
  // Late power ON comes only from the night's rows; until they arrive the
  // summary gives every other group.
  const lateReady = rows.length > 0;
  const mix = useMemo(
    () => (lateReady ? slaMix(rows) : slaMixFromSummary(summary, dimensions)),
    [lateReady, rows, summary, dimensions],
  );
  const sla = useMemo(() => nightSla(mix, slaIssues), [mix, slaIssues]);
  const outcome = useMemo(() => switchOnOutcome(turnOn), [turnOn]);
  const hours = useMemo(() => switchOnHours(turnOn), [turnOn]);
  const quarters = useMemo(() => earlyOffQuarters(rows), [rows]);
  const lateBins = useMemo(() => lateOnHours(rows), [rows]);
  const bars = useMemo(
    () => blackoutBars(nightSummary?.blackout_groups),
    [nightSummary?.blackout_groups],
  );
  const issues = useMemo(() => issueBars(dimensions), [dimensions]);
  const crew = useMemo(() => crewRoads(rows), [rows]);
  const silent = useMemo(() => silentBlocks(rows, { byRoad }), [rows, byRoad]);

  if (loading) {
    return (
      <div className="grid gap-3">
        <Waiting height={80} />
        <Waiting height={240} />
      </div>
    );
  }

  return (
    <div className="space-y-3">
      <div>
        <h2 className="text-base font-black text-slate-900 dark:text-white">{heading}</h2>
        <div className="text-[11px] font-semibold text-slate-500">{scopeLabel}</div>
      </div>

      <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
        <Tile
          icon={Lightbulb}
          tone="bg-slate-100 text-slate-500 dark:bg-slate-800"
          value={fmt(tiles.total)}
          label="Lanterns"
        />
        <Tile
          icon={Sun}
          tone="bg-amber-100 text-amber-500 dark:bg-amber-500/15"
          value={fmt(tiles.on)}
          label="ON"
        />
        <Tile
          icon={Power}
          tone="bg-indigo-100 text-indigo-500 dark:bg-indigo-500/15"
          value={fmt(tiles.off)}
          label="OFF all night"
        />
        <Tile
          icon={WifiOff}
          tone="bg-slate-100 text-slate-400 dark:bg-slate-800"
          value={fmt(tiles.noSignal)}
          label="No signal"
        />
        <Tile
          icon={Eye}
          tone="bg-emerald-100 text-emerald-500 dark:bg-emerald-500/15"
          value={pctText(tiles.litPct)}
          unit="%"
          label="Lit when seen"
        />
        <Tile
          icon={Activity}
          tone="bg-teal-100 text-teal-500 dark:bg-teal-500/15"
          value={pctText(tiles.reportedPct)}
          unit="%"
          label="Reported"
        />
      </div>

      <div className="grid gap-3 lg:grid-cols-12">
        <SlaCard
          sla={sla}
          picked={slaIssues}
          onPick={setSlaIssues}
          lateReady={lateReady}
          lateNote={rowsLoading ? 'loading…' : 'not available'}
        />
        <SwitchOnCard
          outcome={outcome}
          hours={hours}
          quarters={quarters}
          rowsLoading={rowsLoading}
        />
      </div>

      <div className="grid gap-3 lg:grid-cols-12">
        <LateOnCard late={outcome.late} bins={lateBins} rowsLoading={rowsLoading} />
        <EarlyOffCard earlyOff={outcome.earlyOff} quarters={quarters} rowsLoading={rowsLoading} />
        <BlackoutCard bars={bars} nightPhrase={nightPhrase} />
      </div>

      <div className="grid gap-3 lg:grid-cols-12">
        <IssuesCard rows={issues} />
        <EnergySlot />
      </div>

      <div className="grid gap-3 lg:grid-cols-12">
        <CrewCard roads={crew} byRoad={byRoad} rowsLoading={rowsLoading} />
        <SilentCard silent={silent} byRoad={byRoad} scope={areaName} rowsLoading={rowsLoading} />
      </div>
    </div>
  );
}
