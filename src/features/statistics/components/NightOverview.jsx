/* eslint-disable react/prop-types */
import { useEffect, useState } from 'react';
import { Info } from 'lucide-react';
import { Cell, Pie, PieChart, Tooltip } from 'recharts';
import { formatNumber, formatPercent, number } from '../statisticsFormatters';
import LazyChartMount from './LazyChartMount';
import { CustomTooltip } from './StatisticsPrimitives';

/*
 * The night report's first section (user, 27 Oct: "the layout changes a lot
 * while loading, untidy"). One layout whether the night is loading or loaded:
 * while it loads every number is a placeholder of the same size in the same
 * place, so nothing moves when the answer lands.
 *
 *   headline  the operating state as a donut with the lanterns reviewed in
 *             its middle, one tile per state, and the three performance
 *             rates beside it at the same height
 *   sections  the live map's sections side by side, one card each
 */

export function Shimmer({ className = '' }) {
  return (
    <span
      aria-hidden="true"
      className={`inline-block animate-pulse rounded bg-slate-200 align-middle dark:bg-slate-800 ${className}`}
    />
  );
}

const valueTone = (value) =>
  number(value) === 0 ? 'text-slate-400 dark:text-slate-500' : 'text-slate-900 dark:text-white';

const DONUT_SIZE = 196;

/*
 * Sweeps in as the Today tab's does (user, 27 Oct), when it comes into view
 * (LazyChartMount) and again when a night's numbers land: it is mounted only
 * once they are in, a ring of the same size standing in until then. A fixed
 * size rather than a ResponsiveContainer, which could measure 0 and leave the
 * card without its chart.
 */
function OperatingDonut({ segments, total, loading }) {
  const slices = segments.filter((segment) => number(segment.value) > 0);
  return (
    <div className="relative mx-auto shrink-0" style={{ width: DONUT_SIZE, height: DONUT_SIZE }}>
      {loading || !slices.length ? (
        <div
          className={`absolute inset-[6px] rounded-full border-[26px] border-slate-200 dark:border-slate-800 ${loading ? 'animate-pulse' : ''}`}
        />
      ) : (
        <LazyChartMount>
          <PieChart width={DONUT_SIZE} height={DONUT_SIZE}>
            <Pie
              data={slices}
              dataKey="value"
              nameKey="name"
              cx="50%"
              cy="50%"
              innerRadius={66}
              outerRadius={94}
              paddingAngle={2}
              // A share too thin to see still shows (OFF is often ~1%).
              minAngle={3}
              startAngle={90}
              endAngle={-270}
              stroke="none"
              animationBegin={0}
              animationDuration={900}
              animationEasing="ease-out"
            >
              {slices.map((slice) => (
                <Cell key={slice.name} fill={slice.fill} />
              ))}
            </Pie>
            <Tooltip content={<CustomTooltip />} />
          </PieChart>
        </LazyChartMount>
      )}
      <div className="pointer-events-none absolute inset-0 grid place-content-center text-center">
        {loading ? (
          <Shimmer className="mx-auto h-7 w-24" />
        ) : (
          <span className="text-[26px] font-black tabular-nums leading-none text-slate-900 dark:text-white">
            {formatNumber(total)}
          </span>
        )}
        <span className="mt-1.5 text-[10px] font-black uppercase tracking-[0.16em] text-slate-500">
          Reviewed
        </span>
      </div>
    </div>
  );
}

// The tile's share of the night, grown from nothing once the numbers are in,
// in step with the donut beside it.
function ShareBar({ value, total, fill, loading }) {
  const [grown, setGrown] = useState(false);
  useEffect(() => {
    if (loading) {
      setGrown(false);
      return undefined;
    }
    const frame = window.requestAnimationFrame(() => setGrown(true));
    return () => window.cancelAnimationFrame(frame);
  }, [loading]);
  const share = total > 0 ? Math.min(100, (number(value) / total) * 100) : 0;
  return (
    <div className="mt-3 h-1.5 w-full overflow-hidden rounded-full bg-slate-200 dark:bg-slate-800">
      <div
        className="h-full rounded-full transition-[width] duration-[900ms] ease-out motion-reduce:transition-none"
        style={{
          width: `${grown && share > 0 ? Math.max(1.5, share) : 0}%`,
          backgroundColor: fill,
        }}
      />
    </div>
  );
}

function OperatingTile({ segment, total, loading }) {
  return (
    <div
      className="flex min-w-0 flex-col rounded-lg border border-slate-200 bg-slate-50 px-3 py-3 dark:border-slate-800 dark:bg-slate-950/50"
      title={segment.hint}
    >
      <div className="flex items-center gap-2 text-[10px] font-black uppercase tracking-[0.14em] text-slate-500">
        <span className="h-2 w-2 shrink-0 rounded-full" style={{ backgroundColor: segment.fill }} />
        <span className="truncate">{segment.name}</span>
      </div>
      <div className="mt-2 flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
        {loading ? (
          <Shimmer className="h-7 w-24" />
        ) : (
          <span
            className={`text-[28px] font-black tabular-nums leading-none ${valueTone(segment.value)}`}
          >
            {formatNumber(segment.value)}
          </span>
        )}
        {!loading && (
          <span className="text-xs font-bold tabular-nums text-slate-500">
            {formatPercent(segment.value, total)}
          </span>
        )}
      </div>
      <ShareBar value={segment.value} total={total} fill={segment.fill} loading={loading} />
      {segment.hint && (
        <div className="mt-auto truncate pt-2 text-[11px] font-semibold text-slate-500">
          {segment.hint}
        </div>
      )}
    </div>
  );
}

function PulseGauge({ label, value, color, caption, loading }) {
  const safeValue = Math.max(0, Math.min(100, number(value)));
  return (
    <div className="flex min-w-0 flex-1 items-center gap-3 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2.5 [--gauge-track:#e2e8f0] dark:border-slate-800 dark:bg-slate-950/50 dark:[--gauge-track:#1e293b]">
      <div
        className={`relative grid h-14 w-14 shrink-0 place-items-center rounded-full ${loading ? 'animate-pulse' : ''}`}
        style={{
          background: loading
            ? 'var(--gauge-track)'
            : `conic-gradient(${color} ${safeValue * 3.6}deg, var(--gauge-track) 0deg)`,
        }}
      >
        <div className="grid h-10 w-10 place-items-center rounded-full bg-slate-50 dark:bg-slate-950">
          {!loading && (
            <span className="text-xs font-black tabular-nums text-slate-900 dark:text-white">
              {formatNumber(safeValue, 1)}%
            </span>
          )}
        </div>
      </div>
      <div className="min-w-0">
        <div className="text-[10px] font-black uppercase tracking-[0.14em] text-slate-500">
          {label}
        </div>
        <div className="mt-1 text-xs font-semibold text-slate-600 dark:text-slate-300">
          {loading ? <Shimmer className="h-3 w-40" /> : caption}
        </div>
      </div>
    </div>
  );
}

function SectionCard({ group, total, loading }) {
  const groupTotal = group.items.reduce((sum, item) => sum + number(item.value), 0);
  return (
    <div className="flex min-w-0 flex-col overflow-hidden rounded-lg border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-950/40">
      <div className="h-[3px] w-full" style={{ backgroundColor: group.accent }} />
      <div className="flex items-center justify-between gap-2 px-3 pb-2 pt-2.5">
        <span
          className="truncate text-[11px] font-black uppercase tracking-[0.12em]"
          style={{ color: group.accent }}
        >
          {group.title}
        </span>
        {loading ? (
          <Shimmer className="h-4 w-16 rounded-full" />
        ) : (
          <span className="shrink-0 rounded-full border border-slate-200 bg-slate-50 px-2 py-0.5 text-[10px] font-black tabular-nums text-slate-600 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300">
            {group.badgeText ?? `${formatNumber(groupTotal)} · ${formatPercent(groupTotal, total)}`}
          </span>
        )}
      </div>
      <div className="flex-1 divide-y divide-slate-100 px-3 pb-1 dark:divide-slate-800/80">
        {!loading && group.items.length === 0 && group.emptyText && (
          <div className="py-2.5 text-xs font-semibold text-slate-500">{group.emptyText}</div>
        )}
        {group.items.map((item) => (
          <div
            key={item.key ?? item.name}
            className="flex items-start justify-between gap-3 py-2"
            title={item.hint ? `${item.name}: ${item.hint}` : undefined}
          >
            <div className="min-w-0">
              <div className="flex items-center gap-2 text-xs font-bold text-slate-700 dark:text-slate-200">
                <span
                  className="h-2 w-2 shrink-0 rounded-full"
                  style={{ backgroundColor: item.fill }}
                />
                <span className="truncate">{item.name}</span>
              </div>
              <div className="mt-0.5 truncate pl-4 text-[11px] font-semibold tabular-nums text-slate-500">
                {loading ? (
                  <Shimmer className="h-2.5 w-24" />
                ) : (
                  (item.detail ?? formatPercent(item.value, total))
                )}
              </div>
            </div>
            {loading ? (
              <Shimmer className="mt-0.5 h-4 w-12" />
            ) : (
              <span
                className={`shrink-0 text-base font-black tabular-nums leading-tight ${valueTone(item.value)}`}
              >
                {formatNumber(item.value)}
              </span>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}

export default function NightOverview({
  total,
  scopeLabel,
  authority,
  explanation,
  operating,
  groups,
  pulse,
  loading = false,
}) {
  return (
    <div className="space-y-3">
      {/* Side by side only where the headline keeps room for its three
          tiles; narrower, the rates sit under it in a row. */}
      <div className="grid gap-3 2xl:grid-cols-[minmax(0,1fr)_minmax(340px,400px)]">
        <div className="flex min-w-0 flex-col gap-3 rounded-lg border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900/50">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="min-w-0">
              <div className="text-sm font-black text-slate-900 dark:text-white">Night outcome</div>
              <div className="mt-0.5 text-xs font-semibold text-slate-500">
                {loading ? 'Loading the night…' : `${formatNumber(total)} lanterns reviewed`}
                {scopeLabel ? ` · ${scopeLabel}` : ''}
              </div>
            </div>
            {loading ? (
              <Shimmer className="h-6 w-52 rounded-full" />
            ) : (
              authority && (
                <span
                  className={`inline-flex items-center rounded-full border px-2.5 py-1 text-[10px] font-black uppercase tracking-[0.12em] ${
                    authority.ok
                      ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
                      : 'border-amber-500/30 bg-amber-500/10 text-amber-700 dark:text-amber-300'
                  }`}
                >
                  {authority.label}
                </span>
              )
            )}
          </div>
          {/* Grows to the height of the rates beside it. */}
          <div className="grid flex-1 items-stretch gap-4 sm:grid-cols-[auto_minmax(0,1fr)]">
            <div className="grid place-items-center">
              <OperatingDonut segments={operating} total={total} loading={loading} />
            </div>
            <div
              className={`grid gap-2 ${operating.length > 3 ? 'grid-cols-2' : 'md:grid-cols-3'}`}
            >
              {operating.map((segment) => (
                <OperatingTile
                  key={segment.name}
                  segment={segment}
                  total={total}
                  loading={loading}
                />
              ))}
            </div>
          </div>
          {explanation && (
            <details className="group text-xs">
              <summary className="inline-flex cursor-pointer list-none items-center gap-1.5 font-bold text-slate-500 transition hover:text-slate-800 dark:hover:text-slate-200 [&::-webkit-details-marker]:hidden">
                <Info className="h-3.5 w-3.5" aria-hidden="true" />
                <span className="group-open:hidden">How these numbers are counted</span>
                <span className="hidden group-open:inline">Hide how these numbers are counted</span>
              </summary>
              <p className="mt-2 max-w-5xl font-semibold leading-relaxed text-slate-500 dark:text-slate-400">
                {explanation}
              </p>
            </details>
          )}
        </div>

        <div className="flex min-w-0 flex-col gap-2 rounded-lg border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900/50">
          <div className="text-[10px] font-black uppercase tracking-[0.16em] text-slate-500">
            Performance pulse
          </div>
          <div className="grid flex-1 gap-2 md:grid-cols-3 2xl:grid-cols-1">
            {pulse.map((gauge) => (
              <PulseGauge key={gauge.label} {...gauge} loading={loading} />
            ))}
          </div>
        </div>
      </div>

      <div className="grid gap-3 md:grid-cols-2 2xl:grid-cols-4">
        {groups.map((group) => (
          <SectionCard key={group.key} group={group} total={total} loading={loading} />
        ))}
      </div>
    </div>
  );
}

// Placeholder rows for a table whose lanterns are still loading.
export function TableLoadingRows({ columns, rows = 6 }) {
  return Array.from({ length: rows }, (_, row) => (
    <tr key={row} aria-hidden="true">
      {Array.from({ length: columns }, (__, column) => (
        <td key={column} className="px-3 py-3">
          <Shimmer
            className={`h-3 ${column === 0 ? 'w-16' : column % 3 === 0 ? 'w-10' : 'w-24'}`}
          />
        </td>
      ))}
    </tr>
  ));
}

// A section that waits for the night's lantern rows.
export function LoadingPanel({ label, className = 'min-h-[320px]' }) {
  return (
    <div
      role="status"
      className={`grid place-content-center gap-3 rounded-lg border border-slate-200 bg-white p-6 text-center dark:border-slate-800 dark:bg-slate-900/50 ${className}`}
    >
      <div className="mx-auto flex items-end gap-1.5" aria-hidden="true">
        {[40, 64, 52, 76, 46].map((height, index) => (
          <span
            key={height}
            className="w-3 animate-pulse rounded-sm bg-slate-200 dark:bg-slate-800"
            style={{ height, animationDelay: `${index * 120}ms` }}
          />
        ))}
      </div>
      <div className="text-xs font-bold text-slate-500">{label}</div>
    </div>
  );
}
