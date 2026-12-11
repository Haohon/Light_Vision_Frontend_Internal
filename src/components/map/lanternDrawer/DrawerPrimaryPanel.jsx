/* eslint-disable react/prop-types */
import GlowingBadge from '../../common/GlowingBadge';
import HistoricalStatusTimeline from '../HistoricalStatusTimeline';
import { TimetableChart } from './TimetableChart';
import { DetailPanelHeader, DrawerErrorBoundary } from './drawerParts';
import { DETAIL_TAB_PRIMARY } from './drawerTabs';

/*
 * Moved verbatim out of LanternDetailsDrawer.jsx (11 Nov 2026, codebase quality pass):
 * every value it reads is a prop of the same name.
 */
export default function DrawerPrimaryPanel({
  activeDetailTab,
  detailPanelDomId,
  detailTabDomId,
  expectedNow,
  heartbeatHistoryQuery,
  heartbeatHistoryRows,
  historicalWindow,
  historyContext,
  isKafkaLantern,
  isNarrowDrawer,
  isPrimaryTabActive,
  isSelmosNode,
  lastSeenRaw,
  liveSnapshotRows,
  profile,
  profileId,
  ruleTimelineIntervals,
  ruleTimelineQuery,
  selectedNode,
  selectedNodeKey,
  selmosRawTelemetry,
  timetableStages,
}) {
  return (
    <div
      id={detailPanelDomId(DETAIL_TAB_PRIMARY)}
      role="tabpanel"
      aria-labelledby={detailTabDomId(DETAIL_TAB_PRIMARY)}
      aria-hidden={!isPrimaryTabActive}
      className={`flex min-h-0 min-w-0 flex-1 flex-col ${isPrimaryTabActive ? '' : 'invisible'}`}
    >
      <DrawerErrorBoundary
        resetKey={`${selectedNodeKey}:${activeDetailTab}`}
        message="Unable to show this view for this lantern."
      >
        {historyContext ? (
          <HistoricalStatusTimeline
            rows={heartbeatHistoryRows}
            ruleIntervals={ruleTimelineIntervals}
            ruleIntervalsLoading={ruleTimelineQuery.isLoading || ruleTimelineQuery.isFetching}
            windowStartMs={historicalWindow?.startMs}
            windowEndMs={historicalWindow?.endMs}
            cursorMs={historyContext.cursorMs}
            isLoading={heartbeatHistoryQuery.isLoading}
            error={
              heartbeatHistoryQuery.isError
                ? heartbeatHistoryQuery.error?.message || 'Heartbeat history is unavailable.'
                : null
            }
            truncated={Boolean(heartbeatHistoryQuery.data?.truncated)}
            /* Its pinned heartbeat card is portalled outside
               this column, so hiding the column alone would
               leave it floating over the other tabs. */
            interactive={isPrimaryTabActive}
          />
        ) : (
          <div className="flex min-h-0 min-w-0 flex-1 flex-col">
            <DetailPanelHeader
              title="Active Timetable"
              subtitle="Scheduled profile versus actual execution"
            >
              {profile && (
                <>
                  <span className="rounded-md border border-violet-400/40 bg-violet-500/15 px-2 py-0.5 text-[10px] font-black uppercase tracking-[0.08em] text-violet-700 dark:text-violet-200">
                    Profile P{profileId}
                  </span>
                  <span className="rounded-md border border-slate-300/70 bg-white/60 px-2 py-0.5 text-[10px] font-black uppercase tracking-[0.08em] text-slate-500 dark:border-slate-700/70 dark:bg-slate-900/60 dark:text-slate-400">
                    Expected <span className="text-slate-950 dark:text-white">{expectedNow}</span>
                  </span>
                  <GlowingBadge status="ACTIVE" pulse={false} className="text-[10px] px-2 py-0.5">
                    Group active
                  </GlowingBadge>
                </>
              )}
            </DetailPanelHeader>
            {profile ? (
              <TimetableChart
                stages={timetableStages}
                actualHistory={liveSnapshotRows}
                actualNode={
                  isSelmosNode && !isKafkaLantern && selmosRawTelemetry
                    ? selmosRawTelemetry
                    : selectedNode
                }
                actualAt={lastSeenRaw}
                actualSeriesLabel={
                  isSelmosNode && !isKafkaLantern ? 'Commanded dim' : 'Reported dim'
                }
                dutyHistoryRows={heartbeatHistoryRows}
                isNarrow={isNarrowDrawer}
              />
            ) : (
              <div className="grid flex-1 place-items-center rounded-md border border-slate-200/70 bg-slate-50/50 px-2.5 py-5 text-center text-xs font-bold text-slate-500 dark:border-slate-800 dark:bg-slate-950/35 dark:text-slate-400">
                No timetable profile available.
              </div>
            )}
          </div>
        )}
      </DrawerErrorBoundary>
    </div>
  );
}
