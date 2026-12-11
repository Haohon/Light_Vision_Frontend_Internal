/* eslint-disable react/prop-types */
import { DetailPanelHeader, DrawerErrorBoundary, TelemetryTableRow } from './drawerParts';
import { DETAIL_TAB_TELEMETRY } from './drawerTabs';
import { RadioTower, Zap } from 'lucide-react';

/*
 * Moved verbatim out of LanternDetailsDrawer.jsx (11 Nov 2026, codebase quality pass):
 * every value it reads is a prop of the same name.
 */
export default function DrawerTelemetryPanel({
  activeDetailTab,
  detailPanelDomId,
  detailTabDomId,
  electricalDetails,
  historyContext,
  isKafkaReading,
  isSelmosFallback,
  isSelmosNode,
  rawTelemetryEntries,
  rawTelemetryError,
  rawTelemetryLoading,
  rawTelemetrySourceLabel,
  rawTelemetryStaleNote,
  readingGatewayId,
  selectedNodeKey,
  selmosTelemetryMeta,
  telemetryTable,
}) {
  return (
    <div
      id={detailPanelDomId(DETAIL_TAB_TELEMETRY)}
      role="tabpanel"
      aria-labelledby={detailTabDomId(DETAIL_TAB_TELEMETRY)}
      className="absolute inset-0 flex min-h-0 min-w-0 flex-col"
    >
      <DrawerErrorBoundary
        resetKey={`${selectedNodeKey}:${activeDetailTab}`}
        message="Unable to show the telemetry for this lantern."
      >
        <DetailPanelHeader
          title="Latest Telemetry"
          subtitle={`${historyContext ? 'Newest heartbeat by the end of the reviewed window' : 'Most recent values from this lantern'} · ${rawTelemetrySourceLabel}`}
        >
          {isKafkaReading && (
            <span
              title={`Received from this lantern's gateway heartbeat on Kafka${readingGatewayId ? ` (${readingGatewayId})` : ''}, not from SELMOS`}
              className="inline-flex items-center gap-1 rounded-md border border-emerald-400/40 bg-emerald-500/15 px-2 py-0.5 text-[10px] font-black uppercase tracking-[0.08em] text-emerald-700 dark:text-emerald-200"
            >
              <RadioTower className="h-3 w-3" aria-hidden="true" />
              Kafka heartbeat
            </span>
          )}
          {rawTelemetryEntries.length > 0 && (
            <span className="rounded-md border border-violet-400/40 bg-violet-500/15 px-2 py-0.5 text-[10px] font-black uppercase tracking-[0.08em] text-violet-700 dark:text-violet-200">
              {rawTelemetryEntries.length} field
              {rawTelemetryEntries.length === 1 ? '' : 's'}
            </span>
          )}
        </DetailPanelHeader>
        {/* The electrical readings the card used to carry
            (user spec 2026-10-19: on this tab only), from
            the same reading as the card's Last Update. */}
        <div className="mb-1.5 min-w-0 rounded-lg border border-amber-400/20 bg-amber-50/45 px-2 py-1 dark:border-amber-400/20 dark:bg-slate-950/40">
          <div className="flex items-center gap-1.5">
            <Zap
              className="h-3 w-3 shrink-0 text-amber-600 dark:text-amber-300"
              aria-hidden="true"
            />
            <h3 className="text-[9px] font-black uppercase tracking-[0.1em] text-amber-700 dark:text-amber-300">
              Electrical
            </h3>
          </div>
          <div className="mt-0.5 grid min-w-0 grid-cols-2 gap-x-2.5 gap-y-0.5 sm:grid-cols-4">
            {electricalDetails.map(([label, value]) => (
              <div key={label} className="min-w-0">
                <div
                  className="truncate text-[8.5px] font-black uppercase tracking-[0.06em] text-slate-500 dark:text-slate-400"
                  title={label}
                >
                  {label}
                </div>
                <div
                  className="truncate text-xs sm:text-[13px] font-black leading-tight text-amber-600 dark:text-amber-300"
                  title={String(value)}
                >
                  {value}
                </div>
              </div>
            ))}
          </div>
        </div>
        {rawTelemetryStaleNote && (
          <div
            className="mb-1 truncate text-[10px] font-bold text-amber-600 dark:text-amber-300"
            title={rawTelemetryStaleNote}
          >
            {rawTelemetryStaleNote}
          </div>
        )}
        {rawTelemetryLoading && rawTelemetryEntries.length > 0 && (
          <div className="mb-1 rounded-md border border-cyan-400/30 bg-cyan-500/10 px-2 py-1 text-[10px] font-bold text-cyan-700 dark:text-cyan-200">
            Refreshing telemetry. The last record stays on screen until the refresh finishes.
          </div>
        )}
        {!rawTelemetryLoading && rawTelemetryError && !rawTelemetryEntries.length && (
          <div className="mb-1 rounded-md border border-rose-400/30 bg-rose-500/10 px-2 py-1 text-[10px] font-bold text-rose-700 dark:text-rose-200">
            {rawTelemetryError}
          </div>
        )}
        {!rawTelemetryLoading && rawTelemetryError && rawTelemetryEntries.length > 0 && (
          <div className="mb-1 rounded-md border border-amber-400/30 bg-amber-500/10 px-2 py-1 text-[10px] font-bold text-amber-700 dark:text-amber-200">
            {isSelmosNode
              ? 'Live SELMOS raw telemetry is temporarily unavailable. Showing the latest stored lantern telemetry.'
              : 'The latest heartbeat could not be fetched. Showing the telemetry stored with this lantern.'}
          </div>
        )}
        {!rawTelemetryLoading &&
          !rawTelemetryError &&
          isSelmosFallback &&
          rawTelemetryEntries.length > 0 && (
            <div className="mb-1 rounded-md border border-amber-400/30 bg-amber-500/10 px-2 py-1 text-[10px] font-bold text-amber-700 dark:text-amber-200">
              SELMOS status-history was unavailable for this refresh. Values supplied by the live or
              stored bulk fallback are shown; fields that endpoint does not provide are shown as —.
            </div>
          )}
        {!rawTelemetryLoading &&
          !rawTelemetryError &&
          selmosTelemetryMeta.providerPlaceholder &&
          rawTelemetryEntries.length > 0 && (
            <div className="mb-1 rounded-md border border-rose-400/30 bg-rose-500/10 px-2 py-1 text-[10px] font-bold text-rose-700 dark:text-rose-200">
              SELMOS status-history returned ack_code FAKE for this node. Fields shown as — are
              empty in the provider response; they were not generated by this application.
            </div>
          )}
        <div className="min-h-0 flex-1 overflow-auto custom-scrollbar rounded-lg border border-violet-400/25 bg-white/70 dark:bg-slate-950/45">
          {rawTelemetryLoading && !rawTelemetryEntries.length && (
            <div className="grid h-full min-h-[80px] place-items-center text-xs font-bold text-violet-600 dark:text-violet-300">
              Loading telemetry…
            </div>
          )}
          {!rawTelemetryLoading && !rawTelemetryEntries.length && (
            <div className="grid h-full min-h-[80px] place-items-center px-3 text-center text-xs font-bold text-slate-500 dark:text-slate-400">
              {historyContext
                ? 'No heartbeat from this lantern by the end of the reviewed window.'
                : 'No raw telemetry is available for this lantern.'}
            </div>
          )}
          {telemetryTable && rawTelemetryEntries.length > 0 && (
            <table className="w-full table-fixed border-collapse text-left">
              <colgroup>
                <col className="w-[36%]" />
                <col className="w-[28%]" />
                <col className="w-[12%]" />
                <col className="w-[24%]" />
              </colgroup>
              <thead>
                <tr className="text-[9px] font-black uppercase tracking-[0.08em] text-violet-700 dark:text-violet-300">
                  {['Parameter', 'Value', 'Unit', 'Status'].map((heading) => (
                    <th
                      key={heading}
                      scope="col"
                      className={`sticky top-0 z-10 border-b border-violet-400/25 bg-violet-50 px-2 py-1.5 dark:bg-slate-900 ${heading === 'Value' ? 'text-right' : ''}`}
                    >
                      {heading}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200/80 dark:divide-slate-800">
                {telemetryTable.readings.map((row) => (
                  <TelemetryTableRow key={row.key} row={row} known />
                ))}
                {telemetryTable.others.length > 0 && (
                  <tr>
                    <th
                      scope="rowgroup"
                      colSpan={4}
                      className="bg-slate-100/90 px-2 py-1 text-left text-[9px] font-black uppercase tracking-[0.08em] text-slate-500 dark:bg-slate-900/80 dark:text-slate-400"
                    >
                      Other fields ({telemetryTable.others.length})
                    </th>
                  </tr>
                )}
                {telemetryTable.others.map((row) => (
                  <TelemetryTableRow key={row.key} row={row} known={false} />
                ))}
              </tbody>
            </table>
          )}
        </div>
      </DrawerErrorBoundary>
    </div>
  );
}
