/* eslint-disable react/prop-types */
/*
|--------------------------------------------------------------------------
| What happened to the lanterns last night
|--------------------------------------------------------------------------
| Everything here counts LANTERNS, one bucket each, so a bar is always the
| whole area and the shares always add to 100%.
|
| It replaced a panel of three time-weighted measures that could not answer
| "how many were fine": operational uptime, reporting availability and
| observation coverage came back as the SAME number in every parliament row,
| and the lit rate sat at 99-100% for 164 of 250 roads because it is measured
| only over the ~14% of the night telemetry covered. The road lists below
| replaced a "weakest coverage first" chart whose top entries were roads with
| a single heartbeat, each reported as "100% lit".
|
| Wording is deliberately plain -- operators read this, not the people who
| named the fields. "No signal", not "silent/unobserved"; "Faulty", not
| "worst_state in (lantern_fault, supply_fault, sensor_fault, critical)".
*/

const OUTCOME_SEGMENTS = [
  {
    key: 'healthy',
    label: 'Worked all night',
    bar: 'bg-emerald-500',
    dot: 'bg-emerald-500',
    text: 'text-emerald-600 dark:text-emerald-400',
    note: 'No problem found at any point in the night.',
  },
  {
    key: 'warning',
    label: 'Needs checking',
    bar: 'bg-amber-400',
    dot: 'bg-amber-400',
    text: 'text-amber-600 dark:text-amber-400',
    note: 'Lit, but the supply was off: low mains voltage, or power that came after its timetable switch-on. Not a fault.',
  },
  {
    key: 'faulted',
    label: 'Faulty',
    bar: 'bg-rose-500',
    dot: 'bg-rose-500',
    text: 'text-rose-600 dark:text-rose-400',
    note: 'A lamp, controller or supply fault at some point in the night, as the Live Map counts them.',
  },
  {
    key: 'silent',
    label: 'No signal',
    bar: 'bg-slate-400 dark:bg-slate-600',
    dot: 'bg-slate-400 dark:bg-slate-600',
    text: 'text-slate-500 dark:text-slate-400',
    note: 'Sent nothing all night, so we do not know whether it was lit or not.',
  },
  {
    key: 'other',
    label: 'Unknown state',
    bar: 'bg-violet-500',
    dot: 'bg-violet-500',
    text: 'text-violet-600 dark:text-violet-400',
    note: 'Out of service under a field report, or readings that no rule could judge.',
  },
];

const count = (value) => Number(value || 0).toLocaleString();
const pct = (value) => `${Number(value || 0).toFixed(1)}%`;

const PANEL =
  'rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/50 p-4';
const PANEL_TITLE = 'text-sm font-black text-slate-900 dark:text-white';
const PANEL_NOTE = 'mt-0.5 text-xs font-semibold text-slate-500';

function OutcomeBar({ row, segments }) {
  return (
    <div className="flex h-3 w-full overflow-hidden rounded-full bg-slate-200 dark:bg-slate-800">
      {segments.map((segment) => {
        const value = row[segment.key] || 0;
        if (!value) return null;
        const share = row.total > 0 ? (value / row.total) * 100 : 0;
        return (
          <div
            key={segment.key}
            className={segment.bar}
            style={{ width: `${share}%` }}
            title={`${segment.label}: ${count(value)} lanterns (${share.toFixed(1)}%)`}
          />
        );
      })}
    </div>
  );
}

function RoadRow({ children }) {
  return (
    <div className="flex items-baseline gap-2 border-b border-slate-200/70 py-1.5 last:border-0 dark:border-slate-800/70">
      {children}
    </div>
  );
}

export default function NightOutcomeByParliament({
  rows = [],
  fleet = null,
  roads = null,
  coveragePct = null,
  nightPhrase = 'last night',
}) {
  if (!rows.length) {
    return (
      <div className={`${PANEL} text-xs font-semibold text-slate-500`}>
        This report has no per-lantern results, so {nightPhrase} cannot be counted.
      </div>
    );
  }

  // An outcome nobody has any lanterns in is noise in the legend.
  const segments = OUTCOME_SEGMENTS.filter(
    (segment) => (fleet?.[segment.key] || 0) > 0 || rows.some((row) => (row[segment.key] || 0) > 0),
  );

  return (
    <div className="space-y-4">
      {fleet && (
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          {segments.map((segment) => {
            const isHealthy = segment.key === 'healthy';
            return (
              <div
                key={segment.key}
                title={segment.note}
                className={
                  isHealthy
                    ? 'rounded-lg border border-emerald-400/40 bg-emerald-500/10 p-3'
                    : 'rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/50 p-3'
                }
              >
                <div className="flex items-center gap-1.5 text-[10px] font-black uppercase tracking-[0.12em] text-slate-500 dark:text-slate-400">
                  <span className={`h-2 w-2 rounded-full ${segment.dot}`} />
                  {segment.label}
                </div>
                <div
                  className={`mt-0.5 font-black leading-none ${isHealthy ? 'text-3xl' : 'text-2xl'} ${segment.text}`}
                >
                  {pct(fleet[`${segment.key}Pct`])}
                </div>
                <div className="mt-1 text-[11px] font-bold text-slate-600 dark:text-slate-300">
                  {count(fleet[segment.key])} of {count(fleet.total)} lanterns
                </div>
                <div className="mt-1 text-[10px] font-medium leading-snug text-slate-500">
                  {segment.note}
                </div>
              </div>
            );
          })}
        </div>
      )}

      <div className={PANEL}>
        <div className={PANEL_TITLE}>How each area did</div>
        <div className={PANEL_NOTE}>
          Worst first. Each bar is all the lanterns in that area, so the four colours always add up
          to the whole area.
        </div>

        <div className="mb-3 mt-3 flex flex-wrap gap-x-4 gap-y-1">
          {segments.map((segment) => (
            <span
              key={segment.key}
              title={segment.note}
              className="inline-flex items-center gap-1.5 text-[10px] font-black uppercase tracking-[0.08em] text-slate-500 dark:text-slate-400"
            >
              <span className={`h-2 w-2 rounded-full ${segment.dot}`} />
              {segment.label}
            </span>
          ))}
        </div>

        <div className="space-y-2.5">
          {/* The share sits beside the name, not at the right edge: the
              floating night-section indicator overlays that edge and was
              covering the very number this panel exists to show. */}
          {rows.map((row) => (
            <div key={row.key}>
              <div className="flex items-baseline gap-2">
                <span className="w-16 shrink-0 text-base font-black tabular-nums text-emerald-600 dark:text-emerald-400">
                  {pct(row.healthyPct)}
                </span>
                <span className="min-w-0 flex-1 truncate text-xs font-bold text-slate-700 dark:text-slate-200">
                  {row.name}
                </span>
                <span className="shrink-0 pr-28 text-[10px] font-semibold tabular-nums text-slate-500">
                  {count(row.healthy)} of {count(row.total)} worked all night
                </span>
              </div>
              <div className="mt-1">
                <OutcomeBar row={row} segments={segments} />
              </div>
            </div>
          ))}
        </div>
      </div>

      {roads && (roads.faulty?.length > 0 || roads.silent?.length > 0) && (
        <div className="grid gap-4 xl:grid-cols-2">
          {roads.faulty?.length > 0 && (
            <div className={PANEL}>
              <div className={PANEL_TITLE}>Where to send a crew first</div>
              <div className={PANEL_NOTE}>
                Road groups with the most faulty lanterns {nightPhrase} — {count(roads.faultyTotal)}{' '}
                faulty lanterns across {count(roads.groupCount)} road groups in total. Ranked by how
                many lamps are broken, not by percentage.
              </div>
              <div className="mt-2">
                {roads.faulty.map((road) => (
                  <RoadRow key={road.key}>
                    <span className="w-10 shrink-0 text-right text-base font-black tabular-nums text-rose-600 dark:text-rose-400">
                      {count(road.faulted)}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-xs font-bold text-slate-700 dark:text-slate-200">
                        {road.name}
                      </span>
                      {road.parliament && (
                        <span className="block truncate text-[10px] font-medium text-slate-500">
                          {road.parliament}
                        </span>
                      )}
                    </span>
                    <span className="shrink-0 text-[10px] font-semibold tabular-nums text-slate-500">
                      of {count(road.total)} lanterns
                    </span>
                  </RoadRow>
                ))}
              </div>
            </div>
          )}

          {roads.silent?.length > 0 && (
            <div className={PANEL}>
              <div className={PANEL_TITLE}>Whole roads with no signal</div>
              <div className={PANEL_NOTE}>
                Every lantern on these roads went quiet all night. That is usually one shared cause
                — a feeder, a gateway or a comms link — so it is one thing to check, not one per
                lamp. {count(roads.silentGroupCount)} road groups like this, covering{' '}
                {count(roads.silentLanternCount)} lanterns.
              </div>
              <div className="mt-2">
                {roads.silent.map((road) => (
                  <RoadRow key={road.key}>
                    <span className="w-10 shrink-0 text-right text-base font-black tabular-nums text-slate-600 dark:text-slate-300">
                      {count(road.total)}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-xs font-bold text-slate-700 dark:text-slate-200">
                        {road.name}
                      </span>
                      {road.parliament && (
                        <span className="block truncate text-[10px] font-medium text-slate-500">
                          {road.parliament}
                        </span>
                      )}
                    </span>
                    <span className="shrink-0 text-[10px] font-semibold text-slate-500">
                      all quiet
                    </span>
                  </RoadRow>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {Number.isFinite(coveragePct) && (
        <div className="rounded-lg border border-sky-400/30 bg-sky-500/5 px-3 py-2 text-[11px] font-semibold leading-snug text-slate-600 dark:text-slate-300">
          Worth knowing: lanterns only reported for {pct(coveragePct)} of the night, so &ldquo;no
          signal&rdquo; is common and a lantern that failed between two reports may still be counted
          as having worked. Everything above counts lanterns, not minutes.
        </div>
      )}
    </div>
  );
}
