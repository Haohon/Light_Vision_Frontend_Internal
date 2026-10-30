/* eslint-disable react/prop-types */
import { createPortal } from 'react-dom';
import GlowingCard from '../../../components/common/GlowingCard';
import { NIGHT_REPORT_SECTIONS } from '../nightReportSections';
import { formatNumber, formatPercent, number } from '../statisticsFormatters';

// `loading`: the value and detail are placeholders of their own size, so the
// card does not change shape when the answer lands.
export function StatCard({ icon: Icon, label, value, detail, tone = 'cyan', loading = false }) {
  const tones = {
    cyan: {
      card: 'bg-cyan-50 dark:bg-cyan-500/[0.09] text-cyan-700 dark:text-cyan-300 ring-1 ring-inset ring-cyan-500/20 dark:ring-cyan-300/10',
      icon: 'bg-cyan-100 text-cyan-700 dark:bg-cyan-950/70 dark:text-cyan-300 dark:border dark:border-cyan-500/30',
    },
    emerald: {
      card: 'bg-emerald-50 dark:bg-emerald-500/[0.09] text-emerald-700 dark:text-emerald-300 ring-1 ring-inset ring-emerald-500/20 dark:ring-emerald-300/10',
      icon: 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950/70 dark:text-emerald-300 dark:border dark:border-emerald-500/30',
    },
    blue: {
      card: 'bg-blue-50 dark:bg-blue-500/[0.1] text-blue-700 dark:text-blue-300 ring-1 ring-inset ring-blue-500/20 dark:ring-blue-300/10',
      icon: 'bg-blue-100 text-blue-700 dark:bg-blue-950/70 dark:text-blue-300 dark:border dark:border-blue-500/30',
    },
    amber: {
      card: 'bg-amber-50 dark:bg-amber-500/[0.1] text-amber-700 dark:text-amber-300 ring-1 ring-inset ring-amber-500/20 dark:ring-amber-300/10',
      icon: 'bg-amber-100 text-amber-700 dark:bg-amber-950/70 dark:text-amber-300 dark:border dark:border-amber-500/30',
    },
    rose: {
      card: 'bg-rose-50 dark:bg-rose-500/[0.1] text-rose-700 dark:text-rose-300 ring-1 ring-inset ring-rose-500/20 dark:ring-rose-300/10',
      icon: 'bg-rose-100 text-rose-700 dark:bg-rose-950/70 dark:text-rose-300 dark:border dark:border-rose-500/30',
    },
    slate: {
      card: 'bg-white dark:bg-slate-900/70 text-slate-700 dark:text-slate-300 ring-1 ring-inset ring-slate-200 dark:ring-slate-400/10',
      icon: 'bg-slate-100 text-slate-700 dark:bg-slate-800/80 dark:text-slate-300 dark:border dark:border-slate-700',
    },
    violet: {
      card: 'bg-violet-50 dark:bg-violet-500/[0.09] text-violet-700 dark:text-violet-300 ring-1 ring-inset ring-violet-500/20 dark:ring-violet-300/10',
      icon: 'bg-violet-100 text-violet-700 dark:bg-violet-950/70 dark:text-violet-300 dark:border dark:border-violet-500/30',
    },
  };
  const glowColors = {
    cyan: '34 211 238',
    emerald: '52 211 153',
    blue: '96 165 250',
    amber: '251 191 36',
    rose: '251 113 133',
    slate: '148 163 184',
    violet: '167 139 250',
  };
  const toneStyle = tones[tone] || tones.cyan;

  return (
    <GlowingCard
      glowColor={glowColors[tone] || glowColors.cyan}
      className={`min-w-0 rounded-lg p-4 shadow-[0_16px_36px_-30px_rgba(0,0,0,0.95)] ${toneStyle.card}`}
    >
      <div className="flex min-h-[112px] flex-col justify-between gap-4">
        <div className="min-w-0">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0 text-[11px] font-black uppercase leading-5 tracking-[0.12em] opacity-85">
              {label}
            </div>
            {Icon && (
              <span
                className={`grid h-7 w-7 shrink-0 place-items-center rounded-md ${toneStyle.icon}`}
              >
                <Icon className="h-4 w-4" />
              </span>
            )}
          </div>
          {loading ? (
            <div
              aria-hidden="true"
              className="mt-3 h-[30px] w-24 animate-pulse rounded bg-slate-900/10 dark:bg-white/10"
            />
          ) : (
            <div className="mt-3 break-words text-3xl font-black leading-none text-slate-900 [overflow-wrap:anywhere] dark:text-white">
              {value}
            </div>
          )}
        </div>
        {loading ? (
          <div aria-hidden="true" className="min-h-[2.5rem]">
            <div className="h-3 w-3/4 animate-pulse rounded bg-slate-900/10 dark:bg-white/10" />
          </div>
        ) : (
          detail && (
            <div className="min-h-[2.5rem] break-words text-xs font-semibold leading-5 opacity-75 [overflow-wrap:anywhere]">
              {detail}
            </div>
          )
        )}
      </div>
    </GlowingCard>
  );
}

export function Section({ id, title, subtitle, icon: Icon, children, action }) {
  return (
    <GlowingCard
      id={id}
      className="scroll-mt-28 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950/[0.88] p-5 shadow-xl shadow-slate-200/50 dark:shadow-slate-950/25"
    >
      <div className="mb-4 flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div className="min-w-0">
          <h2 className="flex items-center gap-2 text-lg font-black text-slate-900 dark:text-white">
            {Icon && <Icon className="h-5 w-5 text-amber-500 dark:text-amber-400" />}
            {title}
          </h2>
          {subtitle && (
            <p className="mt-1 text-sm font-medium text-slate-500 dark:text-slate-400">
              {subtitle}
            </p>
          )}
        </div>
        {action}
      </div>
      {children}
    </GlowingCard>
  );
}

export function NightReportSection({
  id,
  number: sectionNumber,
  title,
  subtitle,
  icon: Icon,
  active,
  children,
}) {
  return (
    <section
      id={id}
      data-night-section={id}
      className={`scroll-mt-36 rounded-xl border p-1 transition-all duration-500 ${
        active
          ? 'border-amber-400/35 bg-amber-400/[0.035] shadow-[0_0_32px_rgba(251,191,36,0.08)]'
          : 'border-transparent'
      }`}
    >
      <div className="mb-3 flex items-start gap-3 px-1 pt-1">
        <div
          className={`grid h-10 w-10 shrink-0 place-items-center rounded-xl border text-xs font-black transition-colors ${
            active
              ? 'border-amber-400/40 bg-amber-400/15 text-amber-700 dark:text-amber-300'
              : 'border-slate-300 bg-slate-100 text-slate-500 dark:border-slate-700 dark:bg-slate-900'
          }`}
        >
          {sectionNumber}
        </div>
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            {Icon && (
              <Icon
                className={`h-4 w-4 ${active ? 'text-amber-600 dark:text-amber-300' : 'text-slate-500'}`}
              />
            )}
            <h3 className="text-base font-black text-slate-900 dark:text-white">{title}</h3>
          </div>
          {subtitle && (
            <p className="mt-1 max-w-4xl text-xs font-semibold leading-relaxed text-slate-500">
              {subtitle}
            </p>
          )}
        </div>
      </div>
      {children}
    </section>
  );
}

export function NightSectionIndicator({
  activeSection,
  visible,
  sections = NIGHT_REPORT_SECTIONS,
}) {
  if (typeof document === 'undefined') return null;
  const currentSection = sections.find((item) => item.id === activeSection) || sections[0];
  if (!currentSection) return null;
  const CurrentIcon = currentSection.icon;

  return createPortal(
    <div
      aria-live="polite"
      className={`pointer-events-none fixed bottom-6 right-4 z-[200] flex max-w-[190px] items-center gap-2.5 rounded-xl border border-slate-200 bg-white/95 px-3 py-2.5 shadow-xl shadow-slate-900/10 dark:border-slate-700/80 dark:bg-slate-950/90 dark:shadow-slate-950/50 backdrop-blur-md transition-all duration-300 sm:right-6 lg:bottom-auto lg:right-5 lg:top-1/2 lg:-translate-y-1/2 ${
        visible ? 'translate-x-0 opacity-100' : 'translate-x-5 opacity-0'
      }`}
    >
      <span className="grid h-8 w-8 shrink-0 place-items-center rounded-lg bg-amber-400/15 text-amber-600 dark:text-amber-300">
        <CurrentIcon className="h-4 w-4" />
      </span>
      <span className="min-w-0">
        <span className="block text-[8px] font-black uppercase tracking-[0.18em] text-slate-500">
          Section {currentSection.number}
        </span>
        <span className="mt-0.5 block break-words text-[11px] font-black leading-4 text-slate-900 [overflow-wrap:anywhere] dark:text-white">
          {currentSection.label}
        </span>
      </span>
    </div>,
    document.body,
  );
}

export function CustomTooltip({ active, payload, label }) {
  if (!active || !payload?.length) return null;
  const formatTooltipValue = (item) => {
    if (['uptime', 'reporting', 'compliance', 'heartbeat'].includes(item.dataKey)) {
      return `${formatNumber(item.value, 1)}%`;
    }
    return formatNumber(item.value, item.dataKey === 'kwh' ? 3 : 0);
  };

  return (
    <div className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs shadow-xl dark:border-slate-700 dark:bg-slate-950">
      <div className="mb-1 font-black text-slate-900 dark:text-white">{label}</div>
      {payload.map((item) => (
        <div
          key={item.dataKey || item.name}
          className="flex items-center justify-between gap-4 font-semibold text-slate-600 dark:text-slate-300"
        >
          <span>{item.name || item.dataKey}</span>
          <span style={{ color: item.color }}>{formatTooltipValue(item)}</span>
        </div>
      ))}
    </div>
  );
}

export function PerformanceGauge({ label, value, color, caption }) {
  const safeValue = Math.max(0, Math.min(100, number(value)));
  return (
    <GlowingCard
      glowColor="167 139 250"
      className="min-w-0 rounded-lg border border-slate-200 bg-white p-3 [--gauge-track:#e2e8f0] dark:border-slate-800 dark:bg-slate-950/55 dark:[--gauge-track:#1e293b]"
    >
      <div className="flex min-w-0 items-center gap-3">
        <div
          className="relative grid h-16 w-16 shrink-0 place-items-center rounded-full"
          style={{
            background: `conic-gradient(${color} ${safeValue * 3.6}deg, var(--gauge-track) 0deg)`,
          }}
        >
          <div className="grid h-12 w-12 place-items-center rounded-full bg-white dark:bg-slate-950">
            <span className="text-sm font-black text-slate-900 dark:text-white">
              {formatNumber(safeValue, 1)}%
            </span>
          </div>
        </div>
        <div className="min-w-0">
          <div className="text-[10px] font-black uppercase tracking-[0.16em] text-slate-500">
            {label}
          </div>
          <div className="mt-1 text-xs font-bold text-slate-600 dark:text-slate-300">{caption}</div>
        </div>
      </div>
    </GlowingCard>
  );
}

export function OutcomeLegendItem({ item, total }) {
  return (
    <GlowingCard className="rounded-lg border border-slate-200 bg-white px-3 py-3 dark:border-slate-800 dark:bg-slate-950/55">
      <div className="flex items-center justify-between gap-3">
        <span className="flex min-w-0 items-center gap-2 text-xs font-bold text-slate-700 dark:text-slate-300">
          <span
            className="h-2.5 w-2.5 shrink-0 rounded-full"
            style={{ backgroundColor: item.fill }}
          />
          <span className="break-words [overflow-wrap:anywhere]">{item.name}</span>
        </span>
        <span className="text-lg font-black text-slate-900 dark:text-white">
          {formatNumber(item.value)}
        </span>
      </div>
      <div className="mt-1 pl-[18px] text-[10px] font-bold text-slate-500">
        {formatPercent(item.value, total)} of reviewed
      </div>
    </GlowingCard>
  );
}

/*
|--------------------------------------------------------------------------
| Night telemetry vocabulary
|--------------------------------------------------------------------------
| One tile per measure, stated as the fraction it is, because the previous
| version of this section used the single word "uptime" for two different
| fractions and the reader had no way to tell them apart. Naming the
| denominator on screen is the whole point of these tiles.
*/
const NIGHT_METRIC_TONES = {
  sky: 'border-sky-400/40 bg-sky-400/10 text-sky-700 dark:text-sky-300',
  amber: 'border-amber-400/40 bg-amber-400/10 text-amber-700 dark:text-amber-300',
  emerald: 'border-emerald-400/40 bg-emerald-400/10 text-emerald-700 dark:text-emerald-300',
};

export function NightMetricDefinition({ label, value, fraction, note, tone = 'sky' }) {
  return (
    <div
      className={`rounded-lg border px-3 py-2.5 ${NIGHT_METRIC_TONES[tone] || NIGHT_METRIC_TONES.sky}`}
    >
      <div className="text-[10px] font-black uppercase tracking-wide opacity-80">{label}</div>
      <div className="mt-0.5 text-xl font-black tabular-nums text-slate-900 dark:text-white">
        {value}
      </div>
      <div className="mt-0.5 text-[11px] font-bold leading-snug">{fraction}</div>
      {note ? (
        <div className="mt-1 text-[10px] font-semibold leading-snug text-slate-500 dark:text-slate-400">
          {note}
        </div>
      ) : null}
    </div>
  );
}

/*
| The three measures travel together in the tooltip even though only one of
| them is ever the bar. A coverage bar read on its own says nothing about
| whether the road was lit, and a lit rate read on its own is meaningless
| without the coverage it was measured over -- that pairing is exactly what the
| old two-chart layout broke apart.
*/
export function NightTelemetryTooltip({ active, payload, label }) {
  if (!active || !payload?.length) return null;
  const row = payload[0]?.payload || {};
  const pct = (value) => (value == null ? 'No telemetry' : `${formatNumber(value, 1)}%`);
  const rows = [
    ['Lanterns', formatNumber(number(row.lanterns), 0)],
    ['Silent lanterns', pct(row.silentPct)],
    ['Coverage of night', pct(row.coverage)],
    ['Lit when seen', pct(row.litPct)],
  ];
  return (
    <div className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs shadow-xl dark:border-slate-700 dark:bg-slate-950">
      <div className="mb-1 font-black text-slate-900 dark:text-white">{label}</div>
      {rows.map(([name, value]) => (
        <div
          key={name}
          className="flex items-center justify-between gap-4 font-semibold text-slate-600 dark:text-slate-300"
        >
          <span>{name}</span>
          <span className="tabular-nums text-slate-900 dark:text-white">{value}</span>
        </div>
      ))}
    </div>
  );
}
