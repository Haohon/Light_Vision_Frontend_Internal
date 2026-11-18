/*
 * Every lantern of the night classified for the Statistics report tables
 * (38,212 city-wide), moved verbatim out of StatisticsPage.jsx's memo (11 Nov
 * 2026, codebase quality pass). Pure: the page memoises it on the same three
 * inputs as before.
 */
import {
  ANALYTICS_FAULT_TYPES,
  SENSOR_EVIDENCE_TYPES,
  getBackendOutcomeEvidence,
  getV2NightOutcome,
  isConfirmedFailedToTurnOff,
} from './nightOutcome';
import { getStreetlightRulePresentation } from '../../utils/streetlightRulePresentation';
import { normalizeToken } from './statisticsNormalize';
import { number } from './statisticsFormatters';

export function buildNightLanternClassifications({
  classificationSources,
  warningsByLantern,
  nightFaultAudit,
}) {
  return classificationSources
    .map((row) => {
      const identities = [row.eui64, row.node_id, row.lantern_id, row.id]
        .filter(Boolean)
        .map((value) => String(value).trim().toLowerCase());
      const lanternWarnings = Array.from(
        new Set(identities.flatMap((identity) => warningsByLantern[identity] || [])),
      );
      const warningTypes = Array.from(
        new Set(
          lanternWarnings.map((warning) =>
            normalizeToken(warning.warning_type || warning.type || 'UNKNOWN'),
          ),
        ),
      );
      const codes = Array.from(
        new Set(
          identities.flatMap((identity) => nightFaultAudit?.codesByLantern?.[identity] || []),
        ),
      ).map(normalizeToken);
      const actionableFaultCodes = codes.filter((code) => /^E[3-5]$/.test(code));
      const confirmedFailedOffWarning = lanternWarnings.find(isConfirmedFailedToTurnOff);
      const confirmedFailedToTurnOff = Boolean(confirmedFailedOffWarning);
      const failedOffReading = confirmedFailedOffWarning?.actual_reading || null;
      const analyticsFaultTypes = warningTypes.filter((type) => ANALYTICS_FAULT_TYPES.has(type));
      const sensorEvidenceTypes = warningTypes.filter((type) => SENSOR_EVIDENCE_TYPES.has(type));
      const powerCutWarnings = codes.some((c) =>
        ['E2', 'POWER_CUT', 'POWER_LOSS', 'AC_LOSS', 'BLACKOUT'].includes(c),
      )
        ? ['CRITICAL_POWER_CUT']
        : [];
      const backendEvidence = getBackendOutcomeEvidence(row);
      const storedOutcome = normalizeToken(row.outcome || row.worst_state);
      const v2Classification = getV2NightOutcome(row);

      const isPowerCut =
        powerCutWarnings.length > 0 ||
        backendEvidence.isCriticalFault ||
        ['CRITICAL', 'POWER_CUT', 'POWER_LOSS', 'E2', 'BLACKOUT'].includes(storedOutcome);
      const sensorFaultEvidence =
        sensorEvidenceTypes.length > 0 ||
        backendEvidence.isSensorFault ||
        storedOutcome === 'SENSOR_FAULT';
      const nodeFaultEvidence =
        confirmedFailedToTurnOff || backendEvidence.isNodeFault || storedOutcome === 'NODE_FAULT';
      const supplyFaultEvidence =
        !isPowerCut && (backendEvidence.isSupplyFault || storedOutcome === 'SUPPLY_FAULT');
      const lanternFaultEvidence =
        backendEvidence.isLanternFault ||
        ['FAULT', 'FAULTY', 'LANTERN_FAULT'].includes(storedOutcome);

      const legacyOutcome =
        storedOutcome === 'DAY_BURNER'
          ? 'DAY_BURNER'
          : storedOutcome === 'BLACKOUT'
            ? 'BLACKOUT'
            : storedOutcome === 'ASSET_FAULT'
              ? 'ASSET_FAULT'
              : storedOutcome === 'NO_DATA'
                ? 'NO_DATA'
                : storedOutcome === 'INCOMPLETE_TELEMETRY'
                  ? 'INCOMPLETE_TELEMETRY'
                  : isPowerCut
                    ? 'CRITICAL'
                    : lanternFaultEvidence
                      ? 'FAULT'
                      : supplyFaultEvidence
                        ? 'SUPPLY_FAULT'
                        : sensorFaultEvidence
                          ? 'SENSOR_FAULT'
                          : nodeFaultEvidence
                            ? 'NODE_FAULT'
                            : ['NORMAL', 'WARNING'].includes(storedOutcome)
                              ? storedOutcome
                              : actionableFaultCodes.length
                                ? 'WARNING'
                                : 'NORMAL';
      const outcome = v2Classification?.outcome || legacyOutcome;
      const rulePresentation = v2Classification?.rule || getStreetlightRulePresentation(row);
      const observedTypes = Array.from(
        new Set([
          ...(rulePresentation.ruleId
            ? [`${rulePresentation.ruleId}: ${rulePresentation.label}`]
            : []),
          ...(outcome === 'NO_DATA' ? ['NO_HEARTBEAT_DURING_OPERATION'] : []),
          ...(outcome === 'INCOMPLETE_TELEMETRY'
            ? [
                `HEARTBEAT_RECEIVED_BUT_V2_FIELDS_INCOMPLETE (${number(row.classifiable_count)}/${number(row.observation_count)} classifiable)`,
              ]
            : []),
          ...(outcome === 'PENDING'
            ? ['Fault readings seen but not confirmed (earlier confirmation policy)']
            : []),
          ...(outcome === 'NODE_FAULT' ? ['NODE_CONTROL_OFF_MISMATCH'] : []),
          ...powerCutWarnings,
          ...(outcome === 'FAULT' || outcome === 'WARNING' || outcome === 'SENSOR_FAULT'
            ? actionableFaultCodes.map((code) => `NODE_REPORTED_${code}`)
            : []),
          ...analyticsFaultTypes,
          ...(backendEvidence.faultCode && backendEvidence.faultCode !== '-'
            ? [backendEvidence.faultCode]
            : []),
          ...(warningTypes.includes('NO_KWH_REPORT') ? ['NO_KWH_REPORT'] : []),
        ]),
      );

      return {
        lanternId: row.lantern_id || row.node_id || row.eui64 || 'Unknown lantern',
        eui64: row.eui64 || row.node_id || '-',
        group: row.group_id || row.jalan_id || row.jalan || 'Unknown',
        parlimen: row.parlimen || row.parliament || row.region || 'Unknown',
        outcome,
        ruleId: rulePresentation.ruleId || null,
        ruleLabel: rulePresentation.label,
        lifecycle: rulePresentation.lifecycle || null,
        classificationAuthority: v2Classification
          ? 'streetlight_rule_engine_v2'
          : 'legacy_nightly_classifier',
        types: observedTypes.length
          ? observedTypes
          : [
              outcome === 'NO_DATA'
                ? 'NO_HEARTBEAT_DURING_OPERATION'
                : ['NORMAL', 'WARNING'].includes(outcome)
                  ? 'NORMAL_OPERATION'
                  : outcome,
            ],
        confirmedFailedToTurnOff,
        failedOffEvidence: failedOffReading
          ? {
              confirmedAt: failedOffReading.heartbeat_at || confirmedFailedOffWarning.time || null,
              confirmedPower: failedOffReading.pwr ?? null,
              confirmedVoltage: failedOffReading.vrms ?? null,
              turnedOffAt: failedOffReading.turned_off_at || null,
              turnOffDelayMinutes: failedOffReading.turn_off_delay_minutes ?? null,
              offPower: failedOffReading.off_pwr ?? null,
              offVoltage: failedOffReading.off_vrms ?? null,
              offAckCode: failedOffReading.off_ack_code || null,
              turnOffReason: failedOffReading.turn_off_reason || null,
            }
          : null,
      };
    })
    .sort((a, b) => {
      const priority = {
        BLACKOUT: 0,
        CRITICAL: 1,
        SUPPLY_FAULT: 2,
        SENSOR_FAULT: 3,
        NODE_FAULT: 4,
        DAY_BURNER: 5,
        FAULT: 6,
        ASSET_FAULT: 7,
        PENDING: 8,
        WARNING: 9,
        NODE_DEGRADED: 9,
        INCOMPLETE_TELEMETRY: 10,
        NO_DATA: 11,
        NORMAL: 12,
      };
      return priority[a.outcome] - priority[b.outcome] || a.lanternId.localeCompare(b.lanternId);
    });
}
