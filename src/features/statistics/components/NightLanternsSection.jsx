/* eslint-disable react/prop-types */
import GlowingBadge from '../../../components/common/GlowingBadge';
import { ANALYTICS_FAULT_TYPES, WARNING_RULE_LABEL } from '../nightOutcome';
import { formatMalaysiaTime, formatNumber, number } from '../statisticsFormatters';
import { titleize } from '../statisticsNormalize';
import { TableLoadingRows } from './NightOverview';
import { NightReportSection } from './StatisticsPrimitives';
import { Lightbulb, Search } from 'lucide-react';

/*
 * Moved verbatim out of StatisticsPage.jsx (11 Nov 2026, codebase quality
 * pass): every value it reads is a prop of the same name.
 */
export default function NightLanternsSection({
  activeNightSection,
  filteredNightLanternClassifications,
  hasLimitedNightDetails,
  nightClassificationBadgeCounts,
  nightLanternQuery,
  nightLanternsLoading,
  nightReportJalan,
  nightReportJalanOptions,
  nightReportOutcome,
  nightReportParliament,
  nightReportParliamentOptions,
  nightSummary,
  selmosNightMeta,
  setNightLanternQuery,
  setNightReportJalan,
  setNightReportOutcome,
  setNightReportParliament,
  shownNightTitle,
}) {
  return (
    <NightReportSection
      id="night-lanterns"
      number="04"
      title="Lantern Classification & Evidence"
      subtitle="Filter, search, inspect, and export the final stored outcome and supporting statuses for every lantern."
      icon={Lightbulb}
      active={activeNightSection === 'night-lanterns'}
    >
      <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/50 p-4">
        <div className="flex flex-col gap-3">
          <div>
            <div className="text-sm font-black text-slate-900 dark:text-white">
              {shownNightTitle} Lantern Classification
            </div>
            <div className="mt-1 text-xs font-semibold text-slate-500">
              V2 rows use the persisted backend rule and lifecycle exactly. Older rows without V2
              authority remain labelled as legacy and are never presented as a V2 result.
              {hasLimitedNightDetails
                ? ` Totals below use the full backend summary for ${formatNumber(number(nightSummary.total_lanterns))} lanterns; the table shows ${formatNumber(selmosNightMeta.detail_count)} SELMOS evidence sample rows.`
                : ''}
            </div>
          </div>
          <div className="grid gap-2 md:grid-cols-2 xl:grid-cols-[1fr_1fr_160px_minmax(220px,1.4fr)_auto]">
            <select
              value={nightReportParliament}
              onChange={(event) => {
                setNightReportParliament(event.target.value);
                setNightReportJalan('');
              }}
              className="h-10 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 text-xs font-semibold text-slate-900 dark:text-white outline-none focus:border-cyan-400/60"
            >
              <option value="">All Parliaments</option>
              {nightReportParliamentOptions.map((name) => (
                <option key={name} value={name}>
                  {name}
                </option>
              ))}
            </select>
            <select
              value={nightReportJalan}
              onChange={(event) => setNightReportJalan(event.target.value)}
              className="h-10 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 text-xs font-semibold text-slate-900 dark:text-white outline-none focus:border-cyan-400/60"
            >
              <option value="">All Jalan / Groups</option>
              {nightReportJalanOptions.map((name) => (
                <option key={name} value={name}>
                  {name}
                </option>
              ))}
            </select>
            <select
              value={nightReportOutcome}
              onChange={(event) => setNightReportOutcome(event.target.value)}
              className="h-10 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 text-xs font-semibold text-slate-900 dark:text-white outline-none focus:border-cyan-400/60"
            >
              <option value="">All Outcomes</option>
              <option value="NORMAL">Normal</option>
              <option value="WARNING">{WARNING_RULE_LABEL}</option>
              <option value="NODE_DEGRADED">Node degraded</option>
              <option value="CRITICAL">Critical / Power Loss</option>
              <option value="BLACKOUT">Blackout</option>
              <option value="SUPPLY_FAULT">Supply Fault</option>
              <option value="SENSOR_FAULT">Sensor Fault</option>
              <option value="NODE_FAULT">Node Fault</option>
              <option value="DAY_BURNER">Day Burner</option>
              <option value="FAULT">Fault</option>
              <option value="ASSET_FAULT">Asset Event</option>
              <option value="PENDING">Pending Confirmation</option>
              <option value="INCOMPLETE_TELEMETRY">Incomplete Telemetry</option>
              <option value="NO_DATA">No Data</option>
            </select>
            <div className="relative">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <input
                value={nightLanternQuery}
                onChange={(event) => setNightLanternQuery(event.target.value)}
                placeholder="Search lantern, EUI64, status..."
                className="h-10 w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 pl-9 pr-3 text-xs font-semibold text-slate-900 dark:text-white outline-none placeholder:text-slate-500 dark:placeholder:text-slate-600 focus:border-cyan-400/60"
              />
            </div>
          </div>
        </div>

        <div className="mt-3 flex flex-wrap gap-2 text-xs font-black">
          <span className="rounded bg-emerald-500/10 px-2.5 py-1.5 text-emerald-700 dark:text-emerald-300">
            Normal {formatNumber(nightClassificationBadgeCounts.NORMAL)}
          </span>
          <span className="rounded bg-amber-500/10 px-2.5 py-1.5 text-amber-700 dark:text-amber-300">
            Warning {formatNumber(nightClassificationBadgeCounts.WARNING)}
          </span>
          <span className="rounded bg-red-500/10 px-2.5 py-1.5 text-red-700 dark:text-red-300">
            Critical {formatNumber(nightClassificationBadgeCounts.CRITICAL)}
          </span>
          <span className="rounded bg-violet-500/10 px-2.5 py-1.5 text-violet-700 dark:text-violet-300">
            Blackout {formatNumber(nightClassificationBadgeCounts.BLACKOUT)}
          </span>
          <span className="rounded bg-blue-500/10 px-2.5 py-1.5 text-blue-700 dark:text-blue-300">
            Supply Fault {formatNumber(nightClassificationBadgeCounts.SUPPLY_FAULT)}
          </span>
          <span className="rounded bg-amber-500/10 px-2.5 py-1.5 text-amber-700 dark:text-amber-300">
            Sensor Fault {formatNumber(nightClassificationBadgeCounts.SENSOR_FAULT)}
          </span>
          <span className="rounded bg-orange-500/10 px-2.5 py-1.5 text-orange-700 dark:text-orange-300">
            Node Fault {formatNumber(nightClassificationBadgeCounts.NODE_FAULT)}
          </span>
          <span className="rounded bg-orange-500/10 px-2.5 py-1.5 text-orange-700 dark:text-orange-300">
            Day Burner {formatNumber(nightClassificationBadgeCounts.DAY_BURNER)}
          </span>
          <span className="rounded bg-rose-500/10 px-2.5 py-1.5 text-rose-700 dark:text-rose-300">
            Lantern Fault {formatNumber(nightClassificationBadgeCounts.FAULT)}
          </span>
          <span className="rounded bg-pink-500/10 px-2.5 py-1.5 text-pink-700 dark:text-pink-300">
            Asset Event {formatNumber(nightClassificationBadgeCounts.ASSET_FAULT)}
          </span>
          <span
            className="rounded bg-yellow-500/10 px-2.5 py-1.5 text-yellow-700 dark:text-yellow-300"
            title="Records kept from an earlier confirmation policy. A fault is now accepted on its first valid reading."
          >
            Legacy Pending {formatNumber(nightClassificationBadgeCounts.PENDING)}
          </span>
          <span
            className="rounded bg-violet-500/10 px-2.5 py-1.5 text-violet-700 dark:text-violet-300"
            title="Heartbeat received, but required V2 electrical fields were missing or invalid."
          >
            Incomplete Telemetry {formatNumber(nightClassificationBadgeCounts.INCOMPLETE_TELEMETRY)}
          </span>
          <span className="rounded bg-slate-500/10 px-2.5 py-1.5 text-slate-600 dark:text-slate-300">
            No Data {formatNumber(nightClassificationBadgeCounts.NO_DATA)}
          </span>
        </div>

        <div className="custom-scrollbar mt-4 max-h-[520px] overflow-auto rounded-lg border border-slate-200 dark:border-slate-800">
          <table className="w-full min-w-[1260px] text-sm">
            <thead className="sticky top-0 z-10 bg-slate-100 dark:bg-slate-900 text-[10px] font-black uppercase tracking-[0.14em] text-slate-500">
              <tr>
                <th className="px-3 py-3 text-left">Lantern</th>
                <th className="px-3 py-3 text-left">EUI64</th>
                <th className="px-3 py-3 text-left">Group / Jalan</th>
                <th className="px-3 py-3 text-left">Outcome</th>
                <th className="px-3 py-3 text-left">Observed Statuses</th>
                <th className="px-3 py-3 text-left">Fault Evidence</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
              {nightLanternsLoading ? (
                <TableLoadingRows columns={6} />
              ) : filteredNightLanternClassifications.length ? (
                filteredNightLanternClassifications.slice(0, 250).map((row) => (
                  <tr
                    key={`${row.eui64}-${row.lanternId}`}
                    className="bg-slate-50 dark:bg-slate-950/30 hover:bg-slate-100 dark:hover:bg-slate-900/60"
                  >
                    <td className="px-3 py-3 font-black text-slate-900 dark:text-white">
                      {row.lanternId}
                    </td>
                    <td className="px-3 py-3 font-mono text-xs text-slate-500 dark:text-slate-400">
                      {row.eui64}
                    </td>
                    <td className="px-3 py-3">
                      <div className="font-semibold text-slate-900 dark:text-slate-300">
                        {row.group}
                      </div>
                      <div className="mt-0.5 text-[10px] font-bold uppercase text-slate-500 dark:text-slate-600">
                        {row.parlimen}
                      </div>
                    </td>
                    <td className="px-3 py-3">
                      <GlowingBadge
                        status={row.outcome}
                        className={`${
                          row.outcome === 'SUPPLY_FAULT'
                            ? 'bg-blue-500/15 text-blue-700 dark:text-blue-300'
                            : row.outcome === 'SENSOR_FAULT'
                              ? 'bg-amber-500/15 text-amber-700 dark:text-amber-300'
                              : row.outcome === 'NODE_FAULT'
                                ? 'bg-orange-500/15 text-orange-700 dark:text-orange-300'
                                : row.outcome === 'DAY_BURNER'
                                  ? 'bg-orange-500/15 text-orange-700 dark:text-orange-300'
                                  : row.outcome === 'BLACKOUT'
                                    ? 'bg-violet-500/15 text-violet-700 dark:text-violet-300'
                                    : row.outcome === 'ASSET_FAULT'
                                      ? 'bg-pink-500/15 text-pink-700 dark:text-pink-300'
                                      : row.outcome === 'FAULT'
                                        ? 'bg-rose-500/15 text-rose-700 dark:text-rose-300'
                                        : row.outcome === 'WARNING' ||
                                            row.outcome === 'NODE_DEGRADED'
                                          ? 'bg-amber-500/15 text-amber-700 dark:text-amber-300'
                                          : row.outcome === 'INCOMPLETE_TELEMETRY'
                                            ? 'bg-violet-500/15 text-violet-700 dark:text-violet-300'
                                            : row.outcome === 'NO_DATA'
                                              ? 'bg-slate-500/15 text-slate-600 dark:text-slate-300'
                                              : 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                        }`}
                      >
                        {row.outcome === 'NO_DATA' ? 'NO DATA' : row.outcome.replace(/_/g, ' ')}
                      </GlowingBadge>
                      <div className="mt-1 text-[10px] font-bold text-slate-500">
                        {row.ruleId
                          ? `${row.ruleId} · ${row.ruleLabel}`
                          : row.outcome === 'INCOMPLETE_TELEMETRY'
                            ? 'V2 held · required telemetry missing'
                            : 'No confirmed V2 rule'}
                      </div>
                    </td>
                    <td className="px-3 py-3">
                      <div className="flex flex-wrap gap-1.5">
                        {row.types.map((type) => (
                          <span
                            key={type}
                            className={`rounded border px-2 py-1 text-[10px] font-bold ${
                              type === 'NO_KWH_REPORT'
                                ? 'border-slate-300 dark:border-slate-600/30 bg-slate-200 dark:bg-slate-700/20 text-slate-600 dark:text-slate-400'
                                : type === 'NORMAL_OPERATION'
                                  ? 'border-emerald-500/20 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
                                  : type.startsWith('FAULT_') ||
                                      ANALYTICS_FAULT_TYPES.has(type) ||
                                      (type === 'FAILED_TO_TURN_OFF' &&
                                        row.confirmedFailedToTurnOff)
                                    ? 'border-rose-500/20 bg-rose-500/10 text-rose-700 dark:text-rose-300'
                                    : 'border-amber-500/20 bg-amber-500/10 text-amber-700 dark:text-amber-300'
                            }`}
                          >
                            {type === 'FAILED_TO_TURN_OFF'
                              ? row.confirmedFailedToTurnOff
                                ? 'Failed To Turn Off · Confirmed After 07:00'
                                : 'Failed To Turn Off · Before 07:00 (Normal)'
                              : type === 'NODE_CONTROL_OFF_MISMATCH'
                                ? 'Day Burner'
                                : titleize(type)}
                          </span>
                        ))}
                      </div>
                    </td>
                    <td className="px-3 py-3">
                      {row.failedOffEvidence ? (
                        <div className="min-w-[260px] rounded-lg border border-rose-500/20 bg-rose-50 dark:bg-rose-500/[0.06] p-2.5 text-[10px]">
                          <div className="font-black text-rose-700 dark:text-rose-300">
                            Confirmed {formatMalaysiaTime(row.failedOffEvidence.confirmedAt)}
                            {' · '}
                            {formatNumber(row.failedOffEvidence.confirmedPower, 2)} W{' · '}
                            {formatNumber(row.failedOffEvidence.confirmedVoltage, 2)} V
                          </div>
                          {row.failedOffEvidence.turnedOffAt ? (
                            <>
                              <div className="mt-1.5 font-bold text-emerald-700 dark:text-emerald-300">
                                First OFF {formatMalaysiaTime(row.failedOffEvidence.turnedOffAt)}
                                {' · '}
                                {formatNumber(row.failedOffEvidence.turnOffDelayMinutes, 2)} min
                                after 07:00
                              </div>
                              <div className="mt-1 text-slate-500 dark:text-slate-400">
                                {formatNumber(row.failedOffEvidence.offPower, 2)} W{' · '}
                                {formatNumber(row.failedOffEvidence.offVoltage, 2)} V
                                {row.failedOffEvidence.offAckCode
                                  ? ` · ${row.failedOffEvidence.offAckCode}`
                                  : ''}
                                {row.failedOffEvidence.turnOffReason
                                  ? ` · ${titleize(row.failedOffEvidence.turnOffReason)}`
                                  : ''}
                              </div>
                            </>
                          ) : (
                            <div className="mt-1.5 font-bold text-amber-700 dark:text-amber-300">
                              No OFF heartbeat found before 12:00 MYT
                            </div>
                          )}
                        </div>
                      ) : (
                        <span className="text-xs font-semibold text-slate-500 dark:text-slate-600">
                          —
                        </span>
                      )}
                    </td>
                  </tr>
                ))
              ) : (
                <tr>
                  <td
                    colSpan={6}
                    className="px-3 py-8 text-center font-semibold text-slate-500 dark:text-slate-400"
                  >
                    No lanterns match this search.
                  </td>
                </tr>
              )}
              {filteredNightLanternClassifications.length > 250 && (
                <tr>
                  <td
                    colSpan={6}
                    className="px-3 py-4 text-center text-xs font-semibold text-slate-500"
                  >
                    Showing first 250 of {filteredNightLanternClassifications.length} lanterns.
                    Export to view all.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
    </NightReportSection>
  );
}
