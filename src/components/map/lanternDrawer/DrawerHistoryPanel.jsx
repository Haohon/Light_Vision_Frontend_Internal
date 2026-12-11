/* eslint-disable react/prop-types */
import { ElectricalHistoryChart } from './ElectricalHistoryChart';
import { DetailPanelHeader, DrawerErrorBoundary } from './drawerParts';
import { DETAIL_TAB_HISTORY } from './drawerTabs';
import { formatNightWindowLabel } from './drawerTelemetry';

/*
 * Moved verbatim out of LanternDetailsDrawer.jsx (11 Nov 2026, codebase quality pass):
 * every value it reads is a prop of the same name.
 */
export default function DrawerHistoryPanel({
  activeDetailTab,
  detailPanelDomId,
  detailTabDomId,
  electricalHistoryRows,
  heartbeatHistoryDate,
  heartbeatHistoryQuery,
  heartbeatHistoryRows,
  heartbeatHistorySubtitle,
  historyContext,
  scheduledOffMinutes,
  scheduledOnMinutes,
  selectedNodeKey,
}) {
  return (
    <div
      id={detailPanelDomId(DETAIL_TAB_HISTORY)}
      role="tabpanel"
      aria-labelledby={detailTabDomId(DETAIL_TAB_HISTORY)}
      className="absolute inset-0 flex min-h-0 min-w-0 flex-col"
    >
      <DrawerErrorBoundary
        resetKey={`${selectedNodeKey}:${activeDetailTab}`}
        message="Unable to show the heartbeat history for this lantern."
      >
        {/* No date box here (user, 3 Dec 2026): the chart shows the newest
            night, the reviewed one in Historical. */}
        <DetailPanelHeader
          title="Heartbeat History"
          subtitle={heartbeatHistorySubtitle}
          subtitleTitle={formatNightWindowLabel(heartbeatHistoryDate) || heartbeatHistorySubtitle}
        />
        <div className="flex min-h-0 flex-1 flex-col">
          {heartbeatHistoryQuery.isLoading && (
            <div className="grid flex-1 place-items-center rounded-lg border border-cyan-400/20 bg-cyan-500/5 text-xs font-bold text-cyan-600 dark:text-cyan-300">
              Loading heartbeat history…
            </div>
          )}
          {heartbeatHistoryQuery.isError && (
            <div className="rounded-lg border border-rose-400/30 bg-rose-500/10 p-2 text-xs font-bold text-rose-700 dark:text-rose-200">
              {heartbeatHistoryQuery.error?.message || 'Heartbeat history is unavailable.'}
            </div>
          )}
          {!heartbeatHistoryQuery.isLoading &&
            !heartbeatHistoryQuery.isError &&
            !heartbeatHistoryRows.length && (
              <div className="grid flex-1 place-items-center rounded-lg border border-slate-200/70 bg-slate-50/60 px-3 text-center text-xs font-bold text-slate-500 dark:border-slate-800 dark:bg-slate-950/40 dark:text-slate-400">
                {historyContext
                  ? 'No stored heartbeats for this lantern in the reviewed window.'
                  : 'No stored heartbeats for this lantern in the last 30 days.'}
              </div>
            )}
          {heartbeatHistoryRows.length > 0 && (
            <ElectricalHistoryChart
              rows={electricalHistoryRows}
              selectedNight={heartbeatHistoryDate}
              scheduleOnMinutes={scheduledOnMinutes}
              scheduleOffMinutes={scheduledOffMinutes}
            />
          )}
        </div>
      </DrawerErrorBoundary>
    </div>
  );
}
