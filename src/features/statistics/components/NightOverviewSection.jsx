/* eslint-disable react/prop-types */
import NightBlackoutGroups from './NightBlackoutGroups';
import NightOverview from './NightOverview';
import { asArray } from '../../../api/client';
import { NIGHT_DIMENSIONS_EXPLANATION, NIGHT_OUTCOME_EXPLANATION } from '../nightOutcome';
import { STATUS_COLORS } from '../statisticsConstants';
import { formatNumber, number } from '../statisticsFormatters';
import { NightReportSection, StatCard } from './StatisticsPrimitives';
import { BatteryCharging, Clock3, Moon, PowerOff, ShieldCheck } from 'lucide-react';

/*
 * Moved verbatim out of StatisticsPage.jsx (11 Nov 2026, codebase quality
 * pass): every value it reads is a prop of the same name.
 */
export default function NightOverviewSection({
  activeNightSection,
  displayScope,
  nightAuthority,
  nightCompliance,
  nightDimensions,
  nightFleetCoveragePct,
  nightFleetLitPct,
  nightHeadlineSegments,
  nightHeartbeat,
  nightLoading,
  nightOverviewGroups,
  nightSummary,
  nightTotal,
  shownNightPhrase,
  state,
  switchOnTiming,
  turnOnAnalysis,
}) {
  return (
    <NightReportSection
      id="night-overview"
      number="01"
      title="Night Overview"
      subtitle="Start here for the final classification, operational health, reporting coverage, SLA, and energy totals."
      icon={Moon}
      active={activeNightSection === 'night-overview'}
    >
      <NightOverview
        loading={nightLoading}
        total={nightTotal}
        scopeLabel={displayScope}
        authority={nightAuthority}
        explanation={
          nightDimensions || nightLoading ? NIGHT_DIMENSIONS_EXPLANATION : NIGHT_OUTCOME_EXPLANATION
        }
        operating={nightHeadlineSegments}
        groups={nightOverviewGroups}
        pulse={[
          /* Was "Operational uptime", reading operational_uptime_pct,
             which the backend returns equal to the heartbeat reporting
             rate below. Lit-when-seen is the genuinely third rate. */
          {
            label: 'Lit when seen',
            value: nightFleetLitPct == null ? 0 : nightFleetLitPct,
            color: '#a78bfa',
            caption:
              nightFleetLitPct == null
                ? `No telemetry arrived ${shownNightPhrase}`
                : `Of the ${formatNumber(nightFleetCoveragePct, 0)}% of the night telemetry covered`,
          },
          {
            label: 'Operation compliance',
            value: nightCompliance,
            color: '#34d399',
            caption: `${formatNumber(nightSummary.normal)} lanterns completed normally`,
          },
          {
            label: 'Heartbeat reporting',
            value: nightHeartbeat,
            color: '#38bdf8',
            caption: `${formatNumber(nightSummary.missing_heartbeat)} heartbeat reports missing`,
          },
        ]}
      />

      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-5">
        <StatCard
          loading={nightLoading}
          icon={Clock3}
          label="Late On"
          value={formatNumber(turnOnAnalysis.late_on)}
          detail={`${formatNumber(turnOnAnalysis.late_on_pct, 1)}% ${switchOnTiming.lateDetail}`}
          tone="amber"
        />
        <StatCard
          loading={nightLoading}
          icon={PowerOff}
          label="Early Off"
          value={formatNumber(turnOnAnalysis.early_off)}
          // A lantern counts when its power cut began 05:00-07:00. One
          // already out before 05:00 belongs to the night, not here.
          detail={`${number(turnOnAnalysis.early_off) === 1 ? 'lantern' : 'lanterns'} lost power between 05:00 and 07:00, before the morning switch-off`}
          tone="rose"
        />
        <StatCard
          loading={nightLoading}
          icon={ShieldCheck}
          label="SLA"
          value={`${formatNumber(nightSummary.sla_performance_pct, 1)}%`}
          detail={nightSummary.sla_status === 'met' ? 'target met' : 'target missed'}
          tone={nightSummary.sla_status === 'met' ? 'emerald' : 'rose'}
        />
        <StatCard
          loading={nightLoading}
          icon={BatteryCharging}
          label="Night Energy"
          value={`${formatNumber(nightSummary.total_night_kwh, 3)} kWh`}
          detail={`${formatNumber(nightSummary.missing_kwh_report)} reports missing`}
          tone="cyan"
        />
        <StatCard
          loading={nightLoading}
          icon={BatteryCharging}
          label="Accumulator"
          value={`${formatNumber(nightSummary.consumption_accumulator_kwh, 3)} kWh`}
          detail={`${formatNumber(nightSummary.avg_consumption_accumulator_kwh, 3)} average`}
          tone="violet"
        />
      </div>

      <NightBlackoutGroups
        loading={nightLoading}
        groups={asArray(state.nightSummary.blackout_groups)}
        color={STATUS_COLORS.blackout}
      />
    </NightReportSection>
  );
}
