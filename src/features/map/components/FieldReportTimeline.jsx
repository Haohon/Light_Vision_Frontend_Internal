/* eslint-disable react/prop-types */
import { useState } from 'react';
import {
  Activity,
  AlertTriangle,
  CalendarClock,
  Camera,
  CircleCheck,
  EyeOff,
  Flag,
  Info,
  MapPin,
  PencilLine,
  X,
} from 'lucide-react';
import { fieldReportPhotoUrl } from '../../../api/fieldReports';
import {
  TIMELINE_FILTERS,
  filterTimelineEvents,
  formatTimelineDate,
  formatTimelineTime,
} from '../fieldReportTimeline';
import { OUT_OF_SERVICE_COLOR } from '../outOfServiceIcon';

/*
 * The Field Report timeline (user, 23 Nov 2026, from the "Field report
 * timeline" design): a status line with the one figure that matters, the
 * report's life on one bar drawn to scale, what its dates say, and its events
 * newest first. The data is fieldReportTimeline.js; this draws it.
 */

const SECTION_LABEL =
  'text-[9px] font-black uppercase tracking-[0.12em] text-cyan-700 dark:text-cyan-300';

// One fill per bar tone (fieldReportTimeline SEGMENT_TONES). Hatching tells
// "not yet in the system" and an extension apart from the solid period.
const TONE_FILL = Object.freeze({
  reporting: 'linear-gradient(90deg, rgba(34,211,238,0.05), #22d3ee)',
  silent: 'repeating-linear-gradient(90deg, rgba(148,163,184,0.7) 0 2px, transparent 2px 6px)',
  fault: '#f87171',
  pending:
    'repeating-linear-gradient(135deg, rgba(245,158,11,0.8) 0 5px, rgba(245,158,11,0.22) 5px 10px)',
  period: '#f59e0b',
  extension: 'repeating-linear-gradient(45deg, #f59e0b 0 3px, rgba(245,158,11,0.35) 3px 6px)',
  overdue: '#ea580c',
  outOfService: '#d97706',
  decommissioned: '#94a3b8',
  issue: '#a78bfa',
  service: '#34d399',
});
const SWATCH_FILL = { ...TONE_FILL, reporting: '#22d3ee' };

const FINDING_CLASS = Object.freeze({
  warn: 'border-amber-400/50 bg-amber-500/10 text-amber-800 dark:text-amber-200',
  good: 'border-emerald-400/40 bg-emerald-500/10 text-emerald-800 dark:text-emerald-200',
  info: 'border-slate-300/70 bg-slate-500/10 text-slate-700 dark:border-slate-600/70 dark:text-slate-200',
});

// The event's icon and ring colour.
const KIND_STYLE = Object.freeze({
  site: { Icon: MapPin, ring: '#f59e0b' },
  office: { Icon: PencilLine, ring: '#a78bfa' },
  closed: { Icon: CircleCheck, ring: '#34d399' },
  map: { Icon: EyeOff, ring: '#94a3b8' },
  photo: { Icon: Camera, ring: '#a78bfa' },
  review: { Icon: CalendarClock, ring: '#f59e0b' },
  reading: { Icon: Activity, ring: '#22d3ee' },
  fault: { Icon: AlertTriangle, ring: '#f87171' },
  'fault-note': { Icon: Info, ring: '#94a3b8' },
});

// A label at `pct` along the bar, kept inside it at both ends.
const anchorStyle = (pct) => {
  if (pct < 12) return { left: `${pct}%`, transform: 'translateX(-4px)', textAlign: 'left' };
  if (pct > 88)
    return { left: `${pct}%`, transform: 'translateX(calc(-100% + 4px))', textAlign: 'right' };
  return { left: `${pct}%`, transform: 'translateX(-50%)', textAlign: 'center' };
};

export function TimelineHeadline({ headline }) {
  if (!headline) return null;
  const icon =
    headline.tone === 'issue' ? (
      <span className="grid h-6 w-6 shrink-0 place-items-center rounded-full bg-rose-600 text-white">
        <AlertTriangle className="h-3.5 w-3.5" strokeWidth={2.5} />
      </span>
    ) : headline.tone === 'outOfService' ? (
      <span
        className="grid h-6 w-6 shrink-0 place-items-center rounded-full text-white"
        style={{ backgroundColor: OUT_OF_SERVICE_COLOR }}
      >
        <X className="h-3.5 w-3.5" strokeWidth={3} />
      </span>
    ) : (
      <span className="grid h-6 w-6 shrink-0 place-items-center rounded-full bg-emerald-600 text-white">
        <CircleCheck className="h-3.5 w-3.5" strokeWidth={2.5} />
      </span>
    );
  return (
    <div className="flex items-start gap-3">
      <div className="flex min-w-0 flex-1 flex-wrap items-center gap-x-2 gap-y-1">
        {icon}
        <span className="text-sm font-black text-slate-900 dark:text-white">{headline.title}</span>
        {headline.tag && (
          <span
            className={`rounded border px-1.5 py-0.5 text-[9px] font-black uppercase tracking-[0.08em] ${
              headline.tone === 'issue'
                ? 'border-rose-400/40 bg-rose-500/15 text-rose-700 dark:text-rose-200'
                : 'border-slate-400/40 bg-slate-500/15 text-slate-600 dark:text-slate-300'
            }`}
          >
            {headline.tag}
          </span>
        )}
        {headline.sub && (
          <span className="basis-full pl-8 text-[11px] font-semibold text-slate-500 dark:text-slate-400">
            {headline.sub}
          </span>
        )}
      </div>
      {headline.figure && (
        <div className="shrink-0 text-right">
          <div className="text-lg font-black leading-none text-slate-900 dark:text-white">
            {headline.figure.value}
          </div>
          <div className="mt-0.5 max-w-[9.5rem] text-[10px] font-semibold leading-tight text-slate-500 dark:text-slate-400">
            {headline.figure.caption}
          </div>
        </div>
      )}
    </div>
  );
}

function GlanceBar({ bar }) {
  const main = bar.segments.filter((segment) => segment.lane !== 'faults');
  const faults = bar.segments.filter((segment) => segment.lane === 'faults');
  const describe = (segment) =>
    `${segment.label}: ${formatTimelineDate(segment.startMs)} to ${formatTimelineDate(segment.endMs)}${segment.future ? ' (ahead)' : ''}`;
  return (
    <div
      className="relative h-[64px]"
      role="img"
      aria-label={`Report drawn to scale, ${bar.rangeLabel}`}
    >
      {bar.pins.map((pin) => (
        <div key={pin.key} className="absolute top-0 flex flex-col" style={anchorStyle(pin.pct)}>
          <span className="whitespace-nowrap text-[10px] font-bold leading-tight text-slate-800 dark:text-slate-100">
            {pin.flag && <Flag className="mr-0.5 inline h-2.5 w-2.5 align-[-1px] text-amber-500" />}
            {pin.label}
          </span>
          <span className="whitespace-nowrap text-[9.5px] font-semibold leading-tight text-slate-500 dark:text-slate-400">
            {pin.dateLabel}
          </span>
        </div>
      ))}
      {bar.pins.map((pin) => (
        <span
          key={`tick-${pin.key}`}
          aria-hidden="true"
          className="absolute top-[26px] h-[20px] w-px -translate-x-1/2 bg-slate-500/70 dark:bg-slate-300/70"
          style={{ left: `${pin.pct}%` }}
        />
      ))}
      <div className="absolute inset-x-0 top-[34px] h-3 rounded-full bg-slate-200/90 dark:bg-slate-800/90" />
      <div className="absolute inset-x-0 top-[34px] h-3 overflow-hidden rounded-full">
        {main.map((segment) => (
          <span
            key={segment.key}
            title={describe(segment)}
            className="absolute inset-y-0"
            style={{
              left: `${segment.leftPct}%`,
              width: `${segment.widthPct}%`,
              background: TONE_FILL[segment.tone],
              opacity: segment.future ? 0.4 : 1,
            }}
          />
        ))}
      </div>
      {faults.map((segment) => (
        <span
          key={segment.key}
          title={describe(segment)}
          className="absolute top-[50px] h-1 rounded-full"
          style={{
            left: `${segment.leftPct}%`,
            width: `${segment.widthPct}%`,
            background: TONE_FILL.fault,
          }}
        />
      ))}
      {bar.nowPct !== null && (
        <span
          aria-hidden="true"
          className="absolute top-[30px] h-[24px] w-0.5 -translate-x-1/2 rounded bg-slate-900 dark:bg-white"
          style={{ left: `${bar.nowPct}%` }}
          title="Today"
        />
      )}
    </div>
  );
}

export function TimelineGlance({ timeline }) {
  if (!timeline) return null;
  const { bar, findings } = timeline;
  return (
    <section className="space-y-1.5 rounded-xl border border-slate-200/80 bg-white/60 px-2.5 py-2 dark:border-slate-700/70 dark:bg-slate-950/50">
      <div className="flex items-baseline justify-between gap-2">
        <span className={SECTION_LABEL}>At a glance · {bar.rangeLabel}</span>
        <span className="text-[10px] font-semibold text-slate-500 dark:text-slate-400">
          Drawn to scale
        </span>
      </div>
      <GlanceBar bar={bar} />
      <div className="relative h-3.5 text-[9.5px] font-semibold text-slate-500 dark:text-slate-400">
        {bar.ticks.map((tick) => (
          <span
            key={`${tick.label}-${tick.ms}`}
            className={`absolute whitespace-nowrap ${tick.today ? 'font-black text-slate-800 dark:text-slate-100' : ''}`}
            style={anchorStyle(tick.pct)}
          >
            {tick.label}
          </span>
        ))}
      </div>
      <div className="flex flex-wrap gap-x-3 gap-y-1 text-[10px] font-semibold text-slate-600 dark:text-slate-300">
        {bar.legend.map((entry) => (
          <span key={entry.tone} className="inline-flex items-center gap-1.5">
            <span
              aria-hidden="true"
              className={`inline-block w-3.5 rounded-sm ${entry.tone === 'fault' ? 'h-1' : 'h-2'}`}
              style={{ background: SWATCH_FILL[entry.tone] }}
            />
            {entry.label}
          </span>
        ))}
      </div>
      {findings.length > 0 && (
        <div className="flex flex-wrap gap-1.5 pt-0.5">
          {findings.map((finding) => (
            <span
              key={finding.key}
              className={`rounded-full border px-2 py-0.5 text-[10.5px] font-bold ${FINDING_CLASS[finding.tone] || FINDING_CLASS.info}`}
            >
              {finding.text}
            </span>
          ))}
        </div>
      )}
    </section>
  );
}

function EventTime({ event }) {
  if (event.today) {
    return (
      <>
        <div className="text-[11px] font-black text-slate-900 dark:text-white">Today</div>
        <div className="text-[10px] font-semibold text-slate-500 dark:text-slate-400">
          {formatTimelineDate(event.atMs)}
        </div>
      </>
    );
  }
  if (event.undated) {
    return (
      <div className="text-[11px] font-black text-slate-500 dark:text-slate-400">
        {event.undated}
      </div>
    );
  }
  return (
    <>
      <div className="text-[11px] font-black text-slate-900 dark:text-white">
        {formatTimelineDate(event.atMs)}
      </div>
      <div className="text-[10px] font-semibold text-slate-500 dark:text-slate-400">
        {event.upcoming ? 'ahead' : formatTimelineTime(event.atMs)}
      </div>
    </>
  );
}

function EventMark({ event }) {
  if (event.today) {
    return (
      <span className="mt-1 block h-3 w-3 rounded-full border-2 border-slate-500 dark:border-slate-300" />
    );
  }
  const { Icon, ring } = KIND_STYLE[event.kind] || KIND_STYLE['fault-note'];
  return (
    <span
      className={`grid h-5 w-5 place-items-center rounded-full border ${event.upcoming || event.kind === 'fault-note' ? 'border-dashed' : ''}`}
      style={{ borderColor: ring, backgroundColor: `${ring}26`, color: ring }}
    >
      <Icon className="h-3 w-3" strokeWidth={2.4} />
    </span>
  );
}

function EventPhotos({ reportId, photos }) {
  if (!photos?.length) return null;
  return (
    <div className="mt-1 flex flex-wrap gap-1">
      {photos.map((photo) => {
        const url = fieldReportPhotoUrl(reportId, photo.id);
        return (
          <a
            key={photo.id}
            href={url}
            target="_blank"
            rel="noreferrer"
            className="block h-11 w-14 overflow-hidden rounded-md border border-slate-200 bg-slate-100 dark:border-slate-700 dark:bg-slate-900"
            title="Open the full photo"
          >
            <img
              src={url}
              alt="Field report photo"
              loading="lazy"
              className="h-full w-full object-cover"
            />
          </a>
        );
      })}
    </div>
  );
}

// In "All", a long run of the system's faults folds after this many.
const FAULTS_SHOWN_IN_ALL = 3;

export function TimelineEvents({ timeline, reportId }) {
  const [filter, setFilter] = useState('all');
  if (!timeline) return null;
  let events = filterTimelineEvents(timeline.events, filter);
  let foldedFaults = 0;
  if (filter === 'all') {
    let faultsSeen = 0;
    events = events.filter((event) => {
      if (event.kind !== 'fault') return true;
      faultsSeen += 1;
      if (faultsSeen <= FAULTS_SHOWN_IN_ALL) return true;
      foldedFaults += 1;
      return false;
    });
  }
  return (
    <section className="space-y-1.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className={SECTION_LABEL}>Timeline · newest first</span>
        <div
          role="group"
          aria-label="Show"
          className="flex gap-0.5 rounded-lg border border-slate-200/80 bg-white/50 p-0.5 dark:border-slate-700/70 dark:bg-slate-900/50"
        >
          {TIMELINE_FILTERS.map((option) => (
            <button
              key={option.key}
              type="button"
              aria-pressed={filter === option.key}
              onClick={() => setFilter(option.key)}
              className={`rounded-md px-2 py-0.5 text-[10.5px] font-bold transition ${
                filter === option.key
                  ? 'bg-slate-900 text-white dark:bg-white/15'
                  : 'text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-100'
              }`}
            >
              {option.label}
            </button>
          ))}
        </div>
      </div>
      <ol className="m-0 list-none p-0">
        {events.map((event, index) => {
          const last = index === events.length - 1 && !foldedFaults;
          return (
            <li key={event.key} className="grid grid-cols-[76px_22px_minmax(0,1fr)] gap-x-2">
              <div className="pt-0.5 text-right">
                <EventTime event={event} />
              </div>
              <div className="flex flex-col items-center">
                <EventMark event={event} />
                {!last && <span className="w-px flex-1 bg-slate-300/80 dark:bg-slate-600/60" />}
              </div>
              <div className={`min-w-0 ${last ? 'pb-0.5' : 'pb-3'}`}>
                <div
                  className={`text-[12px] font-bold leading-snug ${
                    event.overdue
                      ? 'text-orange-700 dark:text-orange-300'
                      : event.kind === 'fault-note'
                        ? 'text-slate-600 dark:text-slate-300'
                        : 'text-slate-900 dark:text-white'
                  }`}
                >
                  {event.title}
                </div>
                {event.detail && (
                  <div className="text-[11px] font-semibold leading-snug text-slate-500 [overflow-wrap:anywhere] dark:text-slate-400">
                    {event.detail}
                  </div>
                )}
                {event.chip && (
                  <span className="mt-1 inline-block rounded-full bg-amber-500/15 px-2 py-0.5 text-[10px] font-bold text-amber-800 dark:text-amber-200">
                    {event.chip}
                  </span>
                )}
                <EventPhotos reportId={reportId} photos={event.photos} />
              </div>
            </li>
          );
        })}
        {foldedFaults > 0 && (
          <li className="grid grid-cols-[76px_22px_minmax(0,1fr)] gap-x-2">
            <span />
            <span className="mx-auto mt-1 h-2 w-2 rounded-full bg-rose-400/70" />
            <button
              type="button"
              onClick={() => setFilter('faults')}
              className="justify-self-start text-[11px] font-bold text-cyan-700 hover:underline dark:text-cyan-300"
            >
              {foldedFaults} earlier fault{foldedFaults === 1 ? '' : 's'} the system raised · show
              all
            </button>
          </li>
        )}
        {events.length === 0 && (
          <li className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
            Nothing to show here.
          </li>
        )}
      </ol>
    </section>
  );
}
